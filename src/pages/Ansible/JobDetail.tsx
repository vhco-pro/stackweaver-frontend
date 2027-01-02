// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { apiErrorDetail, hasStatus } from '@/lib/apiError';
import { ReadError } from '@/components/layout/ReadError';
import { useState, useMemo, type ReactNode } from 'react';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { Link, useParams, useNavigate } from 'react-router-dom';
import {
  ansibleJobsApi,
  ansiblePlaybooksApi,
  ansibleInventoriesApi,
  ansibleInventorySyncsApi,
  type AnsibleAgentPoolSource,
  type AnsibleJobWait,
  type AnsibleJob,
  type AnsibleJobEvent,
} from '@/api/ansible';
import {
  getAnsibleJobFromJsonApi,
  getAnsiblePlaybookFromJsonApi,
  getAnsibleInventoryFromJsonApi,
  getAnsibleJobEventFromJsonApi,
} from '@/utils/ansible-jsonapi';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
} from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  ArrowLeft,
  RefreshCw,
  XCircle,
  Loader2,
  CheckCircle,
  AlertCircle,
  AlertTriangle,
  Clock,
  Ban,
  Info,
  Server,
  ChevronDown,
  ChevronUp,
  Cpu,
  HardDrive,
  Monitor,
  Copy,
  Check,
  LayoutGrid,
} from 'lucide-react';
import { eventOutput } from './run-viewer/adapter';
import { RunView } from './run-viewer/RunView';
import { formatForks } from '@/lib/ansibleForks';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { dangerOutline, inlineLink } from '@/lib/surfaces';
import { CommitCell } from '@/components/ansible/CommitCell';
import { jobCommitUrl } from '@/components/ansible/commitUrl';
import { HostStatusRow } from '@/components/ansible/HostStatus';
import { JobTimeLimit, JobTimedOutNotice } from '@/components/ansible/JobTimeLimit';
import { JobArtifactsPanel } from '@/components/ansible/JobArtifactsPanel';
import { JobLaunch } from '@/components/ansible/JobLaunch';
import { InventorySyncWarningsAlert } from '@/components/ansible/InventorySyncWarningsAlert';
import { MetaChip } from '@/components/runs/MetaChip';
import { metaIconTone } from '@/lib/metaChip';
import { shortSha } from '@/components/ansible/playbook-detail/model';
import { JobPlaybookLabel } from '@/components/ansible/JobPlaybookLabel';
import { JobTypeBadge } from '@/components/ansible/JobTypeBadge';
import { SOURCE_MODE_NAMES } from '@/components/ansible/launch-prompts';
import { canRelaunchJob, jobPlaybookState, relaunchRefusal } from '@/components/ansible/jobPlaybook';
import { PlacementRecord, QueueReasonNotice } from '@/components/runners/PlacementRecord';
import { hasPlacement } from '@/lib/placement';
import { formatBytes } from '@/lib/runPlacement';
import { ANSIBLE_HOST_STATUSES, type HostStatus } from '@/components/ansible/hostStatus';
import { CodeBlock } from '@/components/code/CodeBlock';

// Date formatting helpers
function formatDateTime(dateString: string): string {
  return new Date(dateString).toLocaleString();
}

/** Where a job's pool came from, as the details name it beside the pool (#1376). */
const POOL_SOURCE_LABELS: Record<Exclude<AnsibleAgentPoolSource, ''>, string> = {
  job: 'Chosen at launch',
  template: 'Set on the template',
  project: 'Project default',
  organization: 'Organization default',
  hosted: 'Hosted capacity, no pool default set',
};

/** The server's own page-size cap for events. */
const EVENTS_PAGE_SIZE = 500;
/**
 * Above this many events the history is fetched in the server's summary
 * projection - a fleet run's full events are megabytes of module output, and
 * the viewer only needs the full one the drawer is showing.
 */
const SUMMARY_ABOVE_EVENTS = 5000;

const isActive = (status?: string) => ['pending', 'running'].includes(status ?? '');
const INITIAL_EVENT_RETRY_WINDOW_MS = 15_000;

const CANCEL_MARKER = 'Stackweaver: the job was canceled.';
const CANCEL_REPORT_WAIT_MS = 5 * 60_000;
const OLD_CANCEL_MS = 2 * CANCEL_REPORT_WAIT_MS;

interface EventProgress {
  events: AnsibleJobEvent[];
  settled: boolean;
}

const cancelKey = (jobId: string) => ['jobCancelSeenAt', jobId];

function observeCancellation(queryClient: QueryClient, job: AnsibleJob) {
  if (job.status !== 'canceled' || !job.started_at || !job.finished_at) return;
  const key = cancelKey(job.id);
  if (queryClient.getQueryData<number>(key) !== undefined) return;

  const now = Date.now();
  if (now - Date.parse(job.finished_at) >= OLD_CANCEL_MS) {
    const previous = queryClient.getQueryData<{ job: AnsibleJob }>(['jobDetail', job.id])?.job;
    const wasActive = isActive(previous?.status) || (!!job.slice_group_id && queryClient
      .getQueriesData<SiblingSlice[]>({ queryKey: ['jobSlices', job.project_id, job.slice_group_id] })
      .some(([, slices]) => slices?.some((slice) => slice.jobId === job.id && isActive(slice.status))));
    if (!wasActive) return;
  }
  // Time the wait from the status response, before asking for the remaining events.
  queryClient.setQueryData(key, now);
}

function eventProgress(queryClient: QueryClient, job: AnsibleJob, events: AnsibleJobEvent[]): EventProgress {
  if (isActive(job.status)) return { events, settled: false };
  if (job.status !== 'canceled' || !job.started_at || !job.finished_at
    || events.some((event) => event.stdout === CANCEL_MARKER)) return { events, settled: true };

  const cancelSeenAt = queryClient.getQueryData<number>(cancelKey(job.id));
  return { events, settled: cancelSeenAt === undefined || Date.now() - cancelSeenAt >= CANCEL_REPORT_WAIT_MS };
}

async function readNewEvents(jobId: string, known: AnsibleJobEvent[], summary: boolean, drain: boolean) {
  const events: AnsibleJobEvent[] = [];
  let after = known.reduce((max, event) => Math.max(max, event.counter), 0);
  for (;;) {
    const response = await ansibleJobsApi.getEvents(jobId, { after, summary });
    const page = (response.data ?? []).map(getAnsibleJobEventFromJsonApi).filter((event) => event.counter > after);
    if (page.length === 0) return events;
    events.push(...page);
    if (!drain || (!summary && known.length + events.length > SUMMARY_ABOVE_EVENTS)) return events;
    after = page.reduce((max, event) => Math.max(max, event.counter), after);
  }
}

interface SiblingSlice extends EventProgress {
  sliceNumber: number;
  jobId: string;
  status: AnsibleJob['status'];
}

interface JobEventsData extends EventProgress {
  /** Concatenated raw runner output; empty in summary mode, which omits stdout and stderr. */
  output: string;
  /** True when the events were fetched in the reduced projection. */
  summary: boolean;
}

/** One host's line of the play recap (`v2_playbook_on_stats`). */
interface PlaybookStats {
  ok: number;
  changed: number;
  failures: number;
  skipped: number;
  unreachable: number;
  rescued: number;
  ignored: number;
}

/** The recap's per-host counters, read through the shared status vocabulary. */
function recapCount(stats: PlaybookStats | undefined, status: HostStatus): number {
  if (!stats) return 0;
  switch (status) {
    case 'ok':
      return stats.ok;
    case 'changed':
      return stats.changed;
    case 'failed':
      return stats.failures;
    case 'unreachable':
      return stats.unreachable;
    case 'skipped':
      return stats.skipped;
    case 'rescued':
      return stats.rescued;
    case 'ignored':
      return stats.ignored;
  }
}

/** How the page words each thing a job waits for. */
const WAIT_LABELS: Record<AnsibleJobWait, string> = {
  'inventory-refresh': 'an inventory refresh',
  'playbook-capture': "the playbook's update from Git",
  'template-job': 'another job of this template',
  'template-disabled': 'its template to be enabled',
  launcher: 'a launcher',
};

const waitList = new Intl.ListFormat('en-GB', { type: 'conjunction' });

/** One thing that holds the job, as a line of its own. */
function WaitNotice({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <div
      role="status"
      data-testid={testId}
      className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-700 dark:text-amber-300"
    >
      <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}

/** What a pending job waits for, in one line. Renders nothing when nothing holds the job. */
function WaitingLine({ waits }: { waits: AnsibleJobWait[] }) {
  if (waits.length === 0) return null;
  return <WaitNotice testId="waiting-for">Waiting for {waitList.format(waits.map((wait) => WAIT_LABELS[wait]))}</WaitNotice>;
}

/** Where a provisioning callback came from, and that its job has no host yet. Renders nothing for any other job. */
function CallbackLines({ job, active }: { job: AnsibleJob; active: boolean }) {
  if (!job.callback_address) return null;
  return (
    <>
      <p data-testid="callback-address" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Server className={cn('h-4 w-4 shrink-0', metaIconTone.inventory)} aria-hidden="true" />
        <span className="min-w-0 break-words">{`Started by a provisioning callback from ${job.callback_address}`}</span>
      </p>
      {active && !job.limit && (
        <WaitNotice testId="callback-host">Waiting for the inventory to list the host that called</WaitNotice>
      )}
    </>
  );
}

/** Whether only a launcher keeps the job; true too for an API that does not say what a job waits for. */
function waitsForLauncherOnly(job: AnsibleJob): boolean {
  return job.waiting_for === undefined || (job.waiting_for.length === 1 && job.waiting_for[0] === 'launcher');
}

/** The commit the job is bound to, or when it will be; null for a job that has none and waits for none. */
function jobCommit(job: AnsibleJob): ReactNode {
  if (job.source_commit) {
    return <span className="font-mono text-xs"><CommitCell commit={job.source_commit} url={jobCommitUrl(job)} /></span>;
  }
  if (job.status !== 'pending' || !job.waiting_for?.includes('playbook-capture')) return null;
  return <span className="text-muted-foreground">The commit is fixed when the playbook&apos;s update from Git finishes</span>;
}

/** Whether the job failed without running, because its inventory requires a successful refresh. */
function stoppedByInventory(job: AnsibleJob): boolean {
  return job.status === 'failed' &&
    (job.error_message ?? '').startsWith('This job did not run. Its inventory requires a successful refresh');
}

export default function JobDetail() {
  const { orgName, jobId } = useParams<{ orgName: string; jobId: string }>();
  const navigate = useNavigate();

  const queryClient = useQueryClient();
  const [canceling, setCanceling] = useState(false);
  const [relaunching, setRelaunching] = useState(false);
  const [activeTab, setActiveTab] = useState('run');
  const [showWarnings, setShowWarnings] = useState(false);
  const [copied, setCopied] = useState(false);
  const [errorCopied, setErrorCopied] = useState(false);


  const jobDetailQuery = useQuery({
    queryKey: ['jobDetail', jobId],
    queryFn: async () => {
      const job = getAnsibleJobFromJsonApi((await ansibleJobsApi.get(jobId!)).data);
      observeCancellation(queryClient, job);
      return { job };
    },
    enabled: !!jobId,
    refetchInterval: (query) => (isActive(query.state.data?.job.status) ? 3000 : false),
  });
  const playbookId = jobDetailQuery.data?.job.playbook_id;
  const inventoryId = jobDetailQuery.data?.job.inventory_id;
  const playbookQuery = useQuery({
    queryKey: ['job-detail-playbook', playbookId],
    queryFn: async () => getAnsiblePlaybookFromJsonApi((await ansiblePlaybooksApi.get(playbookId!)).data),
    enabled: !!playbookId,
  });
  const inventoryQuery = useQuery({
    queryKey: ['job-detail-inventory', inventoryId],
    queryFn: async () => getAnsibleInventoryFromJsonApi((await ansibleInventoriesApi.get(inventoryId!)).data),
    enabled: !!inventoryId,
  });

  // Fetch the full event history on initial load and derive the output from it.
  // Output is the concatenation of every event's stdout and stderr (identical to the
  // server's GetJobOutput), so deriving both the Events tab and the Output pane
  // from the one paginated event stream keeps them consistent and lets the
  // poll below append with `?after=<counter>` without any chance of drift or
  // duplication (a separate full-output endpoint would re-count lines the poll
  // also appends). Paginating also fixes the Events tab being capped at the
  // first 100 events for already-finished jobs.
  //
  // While the job runs, the 3s refetch appends only what is new: the query
  // function reads its own cached result and asks for `?after=<last counter>`,
  // so long runs stay cheap for the browser and the API. One extra fetch runs
  // after the job reaches a terminal status, to pick up events written between
  // the last poll and the status flip. The first event fetch waits for the job
  // status, which is what tells the query whether it needs to poll at all -
  // without it, opening an already-finished job would poll once for nothing.
  //
  // Past SUMMARY_ABOVE_EVENTS the history is fetched in the server's summary
  // projection instead: enough to draw the run, without the stdout and gathered
  // facts that make a fleet-sized job megabytes. The drawer then fetches the one
  // event it is showing in full (`filter[counter]`).
  const eventJob = jobDetailQuery.data?.job;
  const jobStatus = eventJob?.status;
  const jobRunning = isActive(jobStatus);
  const jobEventsQuery = useQuery({
    queryKey: ['jobEvents', jobId],
    queryFn: async () => {
      const cached = queryClient.getQueryData<JobEventsData>(['jobEvents', jobId]);

      let switchToSummary = false;
      // An empty read has no cursor and may precede the first large batch of events.
      if (cached && cached.events.length > 0) {
        const freshEvents = await readNewEvents(jobId!, cached.events, cached.summary, !jobRunning);
        switchToSummary = !cached.summary && cached.events.length + freshEvents.length > SUMMARY_ABOVE_EVENTS;
        if (!switchToSummary) {
          const events = freshEvents.length ? [...cached.events, ...freshEvents] : cached.events;
          return {
            ...eventProgress(queryClient, eventJob!, events),
            summary: cached.summary,
            output: cached.output + freshEvents.map(eventOutput).join(''),
          };
        }
      }

      // The first page doubles as the size probe: its `total-count` decides
      // whether the rest of the history is worth fetching in full. Only a job
      // over the threshold pays for the probe twice.
      const firstPage = await ansibleJobsApi.getEvents(jobId!, {
        page: 1, pageSize: EVENTS_PAGE_SIZE, ...(switchToSummary && { summary: true }),
      });
      const total = firstPage.meta?.pagination?.['total-count'] ?? firstPage.data?.length ?? 0;
      const summary = switchToSummary || total > SUMMARY_ABOVE_EVENTS;
      const start = summary && !switchToSummary
        ? await ansibleJobsApi.getEvents(jobId!, { page: 1, pageSize: EVENTS_PAGE_SIZE, summary: true })
        : firstPage;
      const totalPages = start.meta?.pagination?.['total-pages'] ?? 1;
      const resources = [...(start.data ?? [])];
      for (let page = 2; page <= totalPages; page++) {
        const response = await ansibleJobsApi.getEvents(jobId!, { page, pageSize: EVENTS_PAGE_SIZE, summary });
        resources.push(...(response.data ?? []));
      }

      const eventsData = resources.map(getAnsibleJobEventFromJsonApi);
      const outputData = eventsData.map(eventOutput).join('');
      return { ...eventProgress(queryClient, eventJob!, eventsData), output: outputData, summary };
    },
    enabled: !!jobId && jobStatus !== undefined,
    refetchInterval: ({ state }) => {
      if (jobRunning || state.data?.settled === false) return 3000;
      // Allow a short recovery window after seeing the terminal status, even if earlier reads failed.
      const awaitingFirstRead = state.status === 'error' && !state.data &&
        state.errorUpdatedAt < jobDetailQuery.dataUpdatedAt + INITIAL_EVENT_RETRY_WINDOW_MS &&
        ![401, 403, 404].some(status => hasStatus(state.error, status));
      return awaitingFirstRead ? 3000 : false;
    },
  });

  // A sliced launch is one run to the person who launched it and N jobs to the
  // database. When this job is a slice, its siblings' events are fetched too so
  // the Run tab can show the whole fleet; the merge lives in run-viewer/slices.
  const sliceGroupId = jobDetailQuery.data?.job.slice_group_id;
  const sliceProjectId = jobDetailQuery.data?.job.project_id;
  const slicesKey = ['jobSlices', sliceProjectId, sliceGroupId, jobId];
  const siblingSlicesQuery = useQuery({
    queryKey: slicesKey,
    queryFn: async () => {
      const response = await ansibleJobsApi.listSliceGroup(sliceProjectId!, sliceGroupId!);
      const siblings = (response.data || []).map(getAnsibleJobFromJsonApi).filter((sibling) => sibling.id !== jobId);

      const known = queryClient.getQueryData<SiblingSlice[]>(slicesKey);
      return Promise.all(
        siblings.map(async (sibling): Promise<SiblingSlice> => {
          const cached = known?.find((slice) => slice.jobId === sibling.id);
          if (cached?.settled) return cached;
          if (cached?.status !== 'canceled') observeCancellation(queryClient, sibling);
          const identity = { sliceNumber: sibling.slice_number ?? 0, jobId: sibling.id, status: sibling.status };
          if (cached) {
            const fresh = await readNewEvents(sibling.id, cached.events, true, !isActive(sibling.status));
            const events = fresh.length ? [...cached.events, ...fresh] : cached.events;
            return { ...identity, ...eventProgress(queryClient, sibling, events) };
          }
          // Siblings are always fetched in the summary projection: the merged
          // grid only needs their shape, and the drawer fetches the one event
          // it opens from whichever slice owns it.
          const first = await ansibleJobsApi.getEvents(sibling.id, { page: 1, pageSize: EVENTS_PAGE_SIZE, summary: true });
          const events = (first.data ?? []).map(getAnsibleJobEventFromJsonApi);
          const totalPages = first.meta?.pagination?.['total-pages'] ?? 1;
          for (let page = 2; page <= totalPages; page++) {
            const response = await ansibleJobsApi.getEvents(sibling.id, { page, pageSize: EVENTS_PAGE_SIZE, summary: true });
            events.push(...(response.data ?? []).map(getAnsibleJobEventFromJsonApi));
          }
          return { ...identity, ...eventProgress(queryClient, sibling, events) };
        }),
      );
    },
    enabled: !!sliceGroupId && !!sliceProjectId,
    staleTime: 30_000,
    refetchInterval: (query) => query.state.data?.some((slice) => !slice.settled) ? 5000 : false,
  });

  // The sync whose applied change started the job names the commit. A sync goes with its inventory,
  // so a refused read only leaves the commit out.
  const triggerSyncId = jobDetailQuery.data?.job.inventory_sync_id;
  const { data: triggerCommit } = useQuery({
    queryKey: ['jobTriggerCommit', triggerSyncId],
    queryFn: async () => {
      const response = await ansibleInventorySyncsApi.get(triggerSyncId!);
      return (response.data.attributes?.commit as string | undefined) ?? '';
    },
    enabled: !!triggerSyncId,
    retry: false,
    staleTime: Infinity,
  });

  // Derive server data from query results
  const loading = jobDetailQuery.isLoading;
  const job = jobDetailQuery.data?.job ?? null;
  const playbook = playbookQuery.data ?? null;
  const inventory = inventoryQuery.data ?? null;
  // Stable identity so the parsing below (and the run viewer's model) rebuild
  // only when events actually arrive.
  const events = useMemo(() => jobEventsQuery.data?.events ?? [], [jobEventsQuery.data]);
  const output = jobEventsQuery.data?.output ?? '';

  const refreshRelatedJobs = (templateId?: string) => {
    void queryClient.invalidateQueries({ queryKey: ['jobs', orgName] });
    void queryClient.invalidateQueries({ queryKey: ['jobTemplates', orgName] });
    void queryClient.invalidateQueries({ queryKey: ['playbook-jobs', orgName] });
    void queryClient.invalidateQueries({ queryKey: ['playbook-templates', orgName] });
    if (templateId) void queryClient.invalidateQueries({ queryKey: ['jobTemplateDetail', templateId, orgName] });
  };

  const handleCancel = async () => {
    if (!job) return;

    setCanceling(true);
    try {
      const response = await ansibleJobsApi.cancel(job.id);
      const canceledJob = getAnsibleJobFromJsonApi(response.data);
      observeCancellation(queryClient, canceledJob);
      queryClient.setQueryData(['jobDetail', jobId], (prev: typeof jobDetailQuery.data) => prev ? { ...prev, job: canceledJob } : prev);
      refreshRelatedJobs(canceledJob.job_template_id ?? job.job_template_id);
      toast.success('Job canceled successfully');
    } catch (err) {
      console.error('Failed to cancel job:', err);
      if (hasStatus(err, 400)) {
        void jobDetailQuery.refetch();
        refreshRelatedJobs(job.job_template_id);
      }
      toast.error(apiErrorDetail(err, 'Could not cancel job'));
    } finally {
      setCanceling(false);
    }
  };

  const handleRelaunch = async () => {
    if (!job) return;

    setRelaunching(true);
    try {
      const response = await ansibleJobsApi.relaunch(job.id);
      const newJob = getAnsibleJobFromJsonApi(response.data);
      refreshRelatedJobs(newJob.job_template_id ?? job.job_template_id);
      toast.success('Job relaunched successfully');
      void Promise.resolve(navigate(`/app/${orgName}/ansible/jobs/${newJob.id}`));
    } catch (err) {
      console.error('Failed to relaunch job:', err);
      toast.error('Failed to relaunch job', { description: relaunchRefusal(err) });
    } finally {
      setRelaunching(false);
    }
  };

  // Parse individual warnings from text
  const parseWarnings = (text: string): { type: 'warning' | 'deprecation'; message: string }[] => {
    const result: { type: 'warning' | 'deprecation'; message: string }[] = [];
    // Match both [WARNING] and [DEPRECATION WARNING] blocks
    const regex = /\[(DEPRECATION )?WARNING\]:\s*([^[\]]+)/g;
    let match;
    while ((match = regex.exec(text)) !== null) {
      result.push({
        type: match[1] ? 'deprecation' : 'warning',
        message: match[2].trim().replace(/\s+/g, ' ')
      });
    }
    return result;
  };

  // Interface for host facts extracted from Gathering Facts
  interface HostFacts {
    hostname: string;
    os: string;
    osVersion: string;
    distribution: string;
    kernel: string;
    architecture: string;
    processor: string;
    processorCores: number;
    memoryTotalMb: number;
    memoryFreeMb: number;
    interfaces: { name: string; ipv4Addresses: string[] }[];
    mounts: { device: string; mount: string; fstype: string; size_total?: number }[];
    uptime?: number;
    virtualization?: string;
    rawFacts?: Record<string, unknown>;
  }

  // Warnings, host facts and the play recap: everything the Details and Host
  // Facts tabs need. The Run tab derives its own model from the same events
  // (see run-viewer/adapter.ts), which is what carries the per-task results.
  const { parsedWarnings, hostFacts, playbookStats } = useMemo(() => {
    const allWarnings: { type: 'warning' | 'deprecation'; message: string }[] = [];
    const hostFactsMap = new Map<string, HostFacts>();
    const statsMap = new Map<string, PlaybookStats>();

    for (const event of events) {
      // Check both stderr and stdout for warnings
      const stderrWarnings = event.stderr ? parseWarnings(event.stderr) : [];
      const stdoutWarnings = event.stdout ? parseWarnings(event.stdout) : [];

      if (stderrWarnings.length > 0 || stdoutWarnings.length > 0) {
        allWarnings.push(...stderrWarnings, ...stdoutWarnings);
      } else {
        // Extract hosts from event_data.hosts (JSONL format)
        const eventHosts = event.event_data?.hosts as Record<string, Record<string, unknown>> | undefined;
        const eventType = event.event_data?._event as string | undefined;
        
        // Extract playbook stats from v2_playbook_on_stats event
        // Note: stats are in event_data.stats, not event_data.hosts!
        if (eventType === 'v2_playbook_on_stats') {
          const eventStats = event.event_data?.stats as Record<string, Record<string, unknown>> | undefined;
          if (eventStats) {
            for (const [hostname, hostResult] of Object.entries(eventStats)) {
              statsMap.set(hostname, {
                ok: Number(hostResult.ok) || 0,
                changed: Number(hostResult.changed) || 0,
                failures: Number(hostResult.failures) || 0,
                skipped: Number(hostResult.skipped) || 0,
                unreachable: Number(hostResult.unreachable) || 0,
                rescued: Number(hostResult.rescued) || 0,
                ignored: Number(hostResult.ignored) || 0
              });
            }
          }
        }
        
        // Extract ansible_facts from Gathering Facts task (v2_runner_on_ok)
        if (event.task === 'Gathering Facts' && eventHosts) {
          for (const [hostname, hostResult] of Object.entries(eventHosts)) {
            const facts = (hostResult)?.ansible_facts as Record<string, unknown> | undefined;
            if (facts) {
              const interfaces: { name: string; ipv4Addresses: string[] }[] = [];
              const allIpsFromFacts: string[] = [];
              
              // First, collect all IP addresses from ansible_all_ipv4_addresses
              if (facts.ansible_all_ipv4_addresses && Array.isArray(facts.ansible_all_ipv4_addresses)) {
                for (const addr of facts.ansible_all_ipv4_addresses) {
                  const addrStr = String(addr);
                  if (addrStr && !allIpsFromFacts.includes(addrStr)) {
                    allIpsFromFacts.push(addrStr);
                  }
                }
              }
              
              // Also get default IPv4 address
              const defaultIpv4 = facts.ansible_default_ipv4 as { address?: string } | undefined;
              if (defaultIpv4?.address && !allIpsFromFacts.includes(defaultIpv4.address)) {
                allIpsFromFacts.push(defaultIpv4.address);
              }
              
              // Extract interfaces and try to map IPs to them
              if (facts.ansible_interfaces && Array.isArray(facts.ansible_interfaces)) {
                const interfaceNames = facts.ansible_interfaces as string[];
                for (const ifaceName of interfaceNames) {
                  const ifaceKey = `ansible_${ifaceName}`;
                  const ifaceData = facts[ifaceKey] as Record<string, unknown> | undefined;
                  const ipv4Addresses: string[] = [];
                  
                  // Extract IPv4 addresses from this interface
                  // Try different possible structures
                  if (ifaceData) {
                    // Structure 1: ipv4 is an array of objects with address property
                    if (ifaceData.ipv4 && Array.isArray(ifaceData.ipv4)) {
                      for (const ipv4 of ifaceData.ipv4 as Array<{ address?: string }>) {
                        if (ipv4.address) {
                          ipv4Addresses.push(ipv4.address);
                        }
                      }
                    }
                    
                    // Structure 2: ipv4_addresses is an array of strings
                    if (ifaceData.ipv4_addresses && Array.isArray(ifaceData.ipv4_addresses)) {
                      for (const addr of ifaceData.ipv4_addresses as string[]) {
                        if (addr && !ipv4Addresses.includes(addr)) {
                          ipv4Addresses.push(addr);
                        }
                      }
                    }
                    
                    // Structure 3: ipv4 is an object with address property
                    if (ifaceData.ipv4 && !Array.isArray(ifaceData.ipv4)) {
                      const ipv4Obj = ifaceData.ipv4 as { address?: string };
                      if (ipv4Obj?.address) {
                        ipv4Addresses.push(ipv4Obj.address);
                      }
                    }
                  }
                  
                  interfaces.push({
                    name: ifaceName,
                    ipv4Addresses
                  });
                }
              }
              
              // If we have IPs but no interfaces, or if interfaces don't have IPs, 
              // add IPs that weren't assigned to any interface
              if (allIpsFromFacts.length > 0) {
                const assignedIps = new Set<string>();
                interfaces.forEach(iface => {
                  iface.ipv4Addresses.forEach(ip => assignedIps.add(ip));
                });
                
                const unassignedIps = allIpsFromFacts.filter(ip => !assignedIps.has(ip));
                if (unassignedIps.length > 0) {
                  // Add unassigned IPs to the first interface that has no IPs, or create a new entry
                  const interfaceWithoutIp = interfaces.find(iface => iface.ipv4Addresses.length === 0);
                  if (interfaceWithoutIp) {
                    interfaceWithoutIp.ipv4Addresses.push(...unassignedIps);
                  } else {
                    interfaces.push({
                      name: 'unknown',
                      ipv4Addresses: unassignedIps
                    });
                  }
                }
              }
              
              // If we still have no interfaces but have IPs, create a generic entry
              if (interfaces.length === 0 && allIpsFromFacts.length > 0) {
                interfaces.push({
                  name: 'unknown',
                  ipv4Addresses: allIpsFromFacts
                });
              }
              
              // Extract mount information
              const mounts: { device: string; mount: string; fstype: string; size_total?: number }[] = [];
              if (facts.ansible_mounts && Array.isArray(facts.ansible_mounts)) {
                for (const mount of facts.ansible_mounts) {
                  const mountData = mount as Record<string, unknown>;
                  mounts.push({
                    device: (mountData.device as string) || 'unknown',
                    mount: (mountData.mount as string) || '/',
                    fstype: (mountData.fstype as string) || 'unknown',
                    size_total: mountData.size_total as number | undefined
                  });
                }
              }
              
              const memoryMb = facts.ansible_memory_mb as { real?: { free?: number } } | undefined;
              hostFactsMap.set(hostname, {
                hostname,
                os: (facts.ansible_system as string | undefined) || (facts.ansible_os_family as string | undefined) || 'Unknown',
                osVersion: (facts.ansible_distribution_version as string | undefined) || '',
                distribution: (facts.ansible_distribution as string | undefined) || (facts.ansible_os_family as string | undefined) || 'Unknown',
                kernel: (facts.ansible_kernel as string | undefined) || '',
                architecture: (facts.ansible_architecture as string | undefined) || (facts.ansible_machine as string | undefined) || '',
                processor: facts.ansible_processor ? 
                  (Array.isArray(facts.ansible_processor) ? (facts.ansible_processor as unknown[])[2] || (facts.ansible_processor as unknown[])[0] : facts.ansible_processor) as string
                  : '',
                processorCores: (facts.ansible_processor_vcpus as number | undefined) || (facts.ansible_processor_cores as number | undefined) || 0,
                memoryTotalMb: (facts.ansible_memtotal_mb as number | undefined) || 0,
                // Use memory_mb.real.free (available memory including buffers/cache) if available,
                // otherwise fall back to memfree_mb (actual free, often very low due to caching)
                memoryFreeMb: memoryMb?.real?.free || (facts.ansible_memfree_mb as number | undefined) || 0,
                interfaces,
                mounts,
                uptime: facts.ansible_uptime_seconds as number | undefined,
                virtualization: facts.ansible_virtualization_type as string | undefined,
                rawFacts: facts
              });
            }
          }
        }
        
      }
    }

    // Deduplicate warnings by message
    const uniqueWarnings = allWarnings.filter((w, i, arr) =>
      arr.findIndex(x => x.message === w.message) === i
    );

    return {
      parsedWarnings: uniqueWarnings,
      hostFacts: hostFactsMap,
      playbookStats: statsMap
    };
  }, [events]);

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'pending':
        return <Clock className="h-4 w-4" />;
      case 'running':
        return <Loader2 className="h-4 w-4 animate-spin" />;
      case 'successful':
        return <CheckCircle className="h-4 w-4" />;
      case 'failed':
      case 'error':
        return <AlertCircle className="h-4 w-4" />;
      case 'canceled':
        return <Ban className="h-4 w-4" />;
      default:
        return <Clock className="h-4 w-4" />;
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'pending':
        return 'bg-yellow-500/10 text-yellow-600 border-yellow-500/20';
      case 'running':
        return 'bg-blue-500/10 text-blue-600 border-blue-500/20';
      case 'successful':
        return 'bg-green-500/10 text-green-600 border-green-500/20';
      case 'failed':
      case 'error':
        return 'bg-red-500/10 text-red-600 border-red-500/20';
      case 'canceled':
        return 'bg-gray-500/10 text-gray-600 border-gray-500/20';
      default:
        return 'bg-gray-500/10 text-gray-600 border-gray-500/20';
    }
  };

  const formatDuration = (startedAt?: string, finishedAt?: string) => {
    if (!startedAt) return '-';
    const start = new Date(startedAt);
    const end = finishedAt ? new Date(finishedAt) : new Date();
    const durationMs = end.getTime() - start.getTime();
    const seconds = Math.floor(durationMs / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);

    if (hours > 0) {
      return `${hours}h ${minutes % 60}m ${seconds % 60}s`;
    } else if (minutes > 0) {
      return `${minutes}m ${seconds % 60}s`;
    } else {
      return `${seconds}s`;
    }
  };

  const handleCopyOutput = async () => {
    if (!output) {
      toast.error('No output to copy');
      return;
    }

    try {
      await navigator.clipboard.writeText(output);
      setCopied(true);
      toast.success('Output copied to clipboard');
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy output:', err);
      toast.error('Failed to copy output');
    }
  };

  const handleCopyError = async () => {
    if (!job?.error_message) {
      toast.error('No error message to copy');
      return;
    }

    try {
      await navigator.clipboard.writeText(job.error_message);
      setErrorCopied(true);
      toast.success('Error message copied to clipboard');
      setTimeout(() => setErrorCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy error message:', err);
      toast.error('Failed to copy error message');
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!job && jobDetailQuery.isError && (jobDetailQuery.error as { status?: number })?.status !== 404) {
    return <ReadError message="Could not load job" retry={() => { void jobDetailQuery.refetch(); }} fetching={jobDetailQuery.isFetching} />;
  }

  if (!job) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px]">
        <AlertCircle className="h-12 w-12 text-muted-foreground mb-4" />
        <h2 className="text-xl font-semibold mb-2">Job not found</h2>
        <p className="text-muted-foreground mb-4">
          The job you're looking for doesn't exist or has been deleted.
        </p>
        <Button variant="outline" onClick={() => { void navigate(`/app/${orgName}/ansible/jobs`); }}>
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back to Jobs
        </Button>
      </div>
    );
  }

  const playbookState = jobPlaybookState(job, playbook);
  const commit = jobCommit(job);
  const launcher = job.runner_name && job.agent_pool_name
    ? `${job.runner_name} (${job.agent_pool_name})`
    : job.runner_name || job.agent_pool_name;

  const hasExtraVars = Object.keys(job.extra_vars ?? {}).length > 0;

  return (
    <Page className="space-y-4">
      <PageHeader
        backTo={{ to: `/app/${orgName}/ansible/jobs`, label: 'Back to jobs' }}
        title={job.name || `Job ${job.id.slice(0, 8)}`}
        subtitle={
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              className={cn("capitalize", getStatusColor(job.status))}
            >
              {getStatusIcon(job.status)}
              <span className="ml-1">{job.status}</span>
            </Badge>
            <JobTypeBadge jobType={job.job_type} checkMode={job.check_mode} />

            <MetaChip title="Duration" icon={<Clock className={cn('h-3.5 w-3.5 shrink-0', metaIconTone.person)} />}>
              {formatDuration(job.started_at, job.finished_at)}
            </MetaChip>
            <JobPlaybookLabel state={playbookState} orgName={orgName ?? ''} variant="header" />
            <MetaChip
              title={`Inventory: ${inventory?.name ?? 'Unknown'}`}
              icon={<Server className={cn('h-3.5 w-3.5 shrink-0', metaIconTone.inventory)} />}
              onClick={inventory ? () => { void navigate(`/app/${orgName}/ansible/inventories/${inventory.id}`); } : undefined}
              className={inventory ? 'min-h-11 md:min-h-0' : undefined}
            >
              {inventory?.name ?? 'Unknown'}
            </MetaChip>
            {launcher && (
              <MetaChip
                title={`Launcher: ${launcher}`}
                icon={<Cpu className={cn('h-3.5 w-3.5 shrink-0', metaIconTone.launcher)} />}
              >
                {launcher}
              </MetaChip>
            )}
          </div>
        }
        actions={
          ['pending', 'running'].includes(job.status) && (
            <Button
              variant="outline"
              size="sm"
              className={cn(dangerOutline, 'shrink-0 max-sm:min-w-11')}
              aria-label="Cancel job"
              onClick={() => { void handleCancel(); }}
              disabled={canceling}
            >
              {canceling ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <XCircle className="h-4 w-4" />
              )}
              <span className="ml-1.5 hidden sm:inline">Cancel</span>
            </Button>
          )
        }
        action={
          ['successful', 'failed', 'canceled', 'error'].includes(job.status) && (
            <GradientButton
              ramp="app"
              className="w-auto px-4 py-2"
              onClick={() => { void handleRelaunch(); }}
              disabled={relaunching || !canRelaunchJob(job)}
              title={canRelaunchJob(job) ? undefined : 'The playbook this job ran has been deleted, so it cannot be relaunched'}
            >
              {relaunching ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              <span className="ml-1.5 hidden sm:inline">Relaunch</span>
            </GradientButton>
          )
        }
      />

      {/* Stopped by its time limit: said in place of the failure banner, whose message says the same */}
      <JobTimedOutNotice job={job} />

      {/* Failure banner - the job's own error, not any host's */}
      {['failed', 'error'].includes(job.status) && job.error_message && !(job.timed_out && job.timeout_seconds) && (
        <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/5 px-4 py-3 text-red-700 dark:text-red-400">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="flex-1 text-sm">
            <span className="font-medium">Job failed: </span>
            <span className="min-w-0 wrap-anywhere opacity-90">{job.error_message}</span>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-8 shrink-0 text-red-600 hover:bg-red-200/50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-900/50 dark:hover:text-red-300"
            onClick={() => { void handleCopyError(); }}
            aria-label="Copy error message to clipboard"
            title="Copy error message to clipboard"
          >
            {errorCopied ? <Check className="h-4 w-4 text-green-400" /> : <Copy className="h-4 w-4" />}
          </Button>
        </div>
      )}

      {([
        ['job', jobDetailQuery],
        ['playbook', playbookQuery],
        ['inventory', inventoryQuery],
      ] as const).map(([name, query]) => query.isError && (
        <ReadError key={name} message={`Could not load ${name}`} retry={() => { void query.refetch(); }} fetching={query.isFetching} />
      ))}

      {siblingSlicesQuery.isError && (
        <ReadError message={siblingSlicesQuery.isRefetchError ? 'Could not refresh sibling job slices' : 'Could not load sibling job slices'}
          retry={() => { void siblingSlicesQuery.refetch(); }} fetching={siblingSlicesQuery.isFetching} />
      )}
      {jobEventsQuery.isRefetchError && (
        <ReadError message="Could not refresh job output"
          retry={() => { void jobEventsQuery.refetch(); }} fetching={jobEventsQuery.isFetching} />
      )}

      {/* Ran on inventory a refresh before it did not update, or was stopped because of that */}
      <InventorySyncWarningsAlert warnings={job.inventory_sync_warnings ?? []} didNotRun={stoppedByInventory(job)} />

      <CallbackLines job={job} active={isActive(job.status)} />

      {/* What the job waits for (#1610), then why it waits on its hosted pool (#933, AC56), which says
          nothing true of a job another gate holds. Where it ran is on the Details tab */}
      {job.status === 'pending' && <WaitingLine waits={job.waiting_for ?? []} />}
      {(waitsForLauncherOnly(job) || (isActive(job.status) && job.placement?.image_pull)) && <QueueReasonNotice placement={job.placement} />}

      {/* Warnings Banner (collapsible) */}
      {parsedWarnings.length > 0 && (
        <div className="border border-yellow-500/30 bg-yellow-500/5 rounded-lg overflow-hidden">
          <button
            onClick={() => setShowWarnings(!showWarnings)}
            className="w-full flex items-center justify-between px-4 py-2 hover:bg-yellow-500/10 transition-colors"
          >
            <div className="flex items-center gap-2 text-yellow-600">
              <AlertTriangle className="h-4 w-4" />
              <span className="font-medium text-sm">
                {parsedWarnings.length} Warning{parsedWarnings.length > 1 ? 's' : ''} / Deprecation{parsedWarnings.length > 1 ? 's' : ''}
              </span>
            </div>
            {showWarnings ? <ChevronUp className="h-4 w-4 text-yellow-600" /> : <ChevronDown className="h-4 w-4 text-yellow-600" />}
          </button>
          {showWarnings && (
            <div className="border-t border-yellow-500/20 px-2 py-2 max-h-48 overflow-y-auto space-y-1">
              {parsedWarnings.map((warning, idx) => (
                <div 
                  key={idx} 
                  className={`flex items-start gap-2 px-2 py-1.5 rounded-sm text-xs ${
                    warning.type === 'deprecation' 
                      ? 'bg-orange-500/10 border border-orange-500/20' 
                      : 'bg-yellow-500/10 border border-yellow-500/20'
                  }`}
                >
                  <span className={`shrink-0 px-1.5 py-0.5 rounded-sm text-[10px] font-medium uppercase ${
                    warning.type === 'deprecation' 
                      ? 'bg-orange-500/20 text-orange-600' 
                      : 'bg-yellow-500/20 text-yellow-600'
                  }`}>
                    {warning.type === 'deprecation' ? 'DEPRECATED' : 'WARNING'}
                  </span>
                  <span className="text-foreground/80">{warning.message}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Main Content - Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="flex-1">
        <div className="flex items-center justify-between">
          <TabsList>
            <TabsTrigger value="run" className="flex items-center gap-1.5">
              <LayoutGrid className="h-4 w-4" />
              Run
              {['pending', 'running'].includes(job.status) && (
                <Loader2 className="h-3 w-3 animate-spin ml-1" />
              )}
            </TabsTrigger>
            <TabsTrigger value="details" className="flex items-center gap-1.5">
              <Info className="h-4 w-4" />
              Details
            </TabsTrigger>
            {(hostFacts.size > 0 || jobEventsQuery.data?.summary) && (
              <TabsTrigger value="hostfacts" className="flex items-center gap-1.5">
                <Monitor className="h-4 w-4" />
                Host Facts
              </TabsTrigger>
            )}
          </TabsList>
        </div>

        <TabsContent value="run" className="mt-3">
          <RunView
            events={events}
            siblingSlices={siblingSlicesQuery.data}
            thisSliceNumber={job.slice_number}
            jobId={job.id}
            summaryMode={jobEventsQuery.data?.summary ?? false}
            jobStatus={job.status}
            isLoading={jobEventsQuery.isPending}
            isError={jobEventsQuery.isLoadingError}
            onRetry={() => { void jobEventsQuery.refetch(); }}
            rawOutput={output}
            onCopyOutput={() => { void handleCopyOutput(); }}
            outputCopied={copied}
          />
        </TabsContent>

        <TabsContent value="details" className="mt-3 space-y-3">
          <Card>
            <CardContent className="p-4">
              <dl className="grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-4 3xl:grid-cols-6 gap-x-6 gap-y-3 text-sm">
                <div>
                  <dt className="text-muted-foreground">Job ID</dt>
                  <dd className="font-mono text-xs mt-0.5">{job.id}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Created</dt>
                  <dd className="mt-0.5">{formatDateTime(job.created_at)}</dd>
                </div>
                {job.inventory_sync_id && (
                  <div>
                    <dt className="text-muted-foreground">Started by</dt>
                    <dd className="mt-0.5">
                      <Link
                        to={`/app/${orgName}/ansible/inventories/${job.inventory_id}?tab=syncs`}
                        className={inlineLink}
                      >
                        Change to {inventory?.name ?? 'its inventory'}
                        {triggerCommit && <> at <span className="font-mono">{shortSha(triggerCommit)}</span></>}
                      </Link>
                    </dd>
                  </div>
                )}
                <div>
                  <dt className="text-muted-foreground">Started</dt>
                  <dd className="mt-0.5">{job.started_at ? formatDateTime(job.started_at) : '-'}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Finished</dt>
                  <dd className="mt-0.5">{job.finished_at ? formatDateTime(job.finished_at) : '-'}</dd>
                </div>
                <JobLaunch job={job} orgName={orgName ?? ''} />
                <JobTimeLimit job={job} />
                <div>
                  <dt className="text-muted-foreground">Playbook</dt>
                  <dd className="mt-0.5">
                    <JobPlaybookLabel state={playbookState} orgName={orgName ?? ''} variant="detail" />
                  </dd>
                </div>
                {commit && (
                  <div>
                    <dt className="text-muted-foreground">Commit</dt>
                    <dd className="mt-0.5">{commit}</dd>
                  </div>
                )}
                {job.source_mode && (
                  <div>
                    <dt className="text-muted-foreground">Playbook source</dt>
                    <dd className="mt-0.5">{SOURCE_MODE_NAMES[job.source_mode]}</dd>
                  </div>
                )}
                <div>
                  <dt className="text-muted-foreground">Inventory</dt>
                  <dd className="mt-0.5">
                    {inventory ? (
                      <button 
                        onClick={() => { void navigate(`/app/${orgName}/ansible/inventories/${inventory.id}`); }}
                        className={cn(inlineLink, 'max-sm:flex max-sm:min-h-11 max-sm:min-w-11 max-sm:items-center max-sm:text-left')}
                      >
                        {inventory.name}
                      </button>
                    ) : '-'}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Verbosity</dt>
                  <dd className="mt-0.5">{job.verbosity}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Forks</dt>
                  <dd className="mt-0.5">{formatForks(job.forks)}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Become</dt>
                  <dd className="mt-0.5">
                    {job.become ? `Yes (${job.become_user || 'root'})` : 'No'}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Agent pool</dt>
                  <dd className="mt-0.5">
                    {job.agent_pool_name ? (
                      <span className="inline-flex items-center gap-1.5">
                        <Cpu className="h-3.5 w-3.5 text-teal-500" />
                        {job.agent_pool_name}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">Hosted capacity</span>
                    )}
                    {job.agent_pool_source && (
                      <span className="block text-xs text-muted-foreground">
                        {POOL_SOURCE_LABELS[job.agent_pool_source]}
                      </span>
                    )}
                  </dd>
                </div>
                {/* The launcher that ran it; opens the placement record once the job was placed (#933, AC77) */}
                {(job.runner_name || hasPlacement(job.placement)) && (
                  <div>
                    <dt className="text-muted-foreground">{job.runner_name ? 'Launcher' : 'Placement'}</dt>
                    <dd className="mt-0.5">
                      <PlacementRecord placement={job.placement} runnerName={job.runner_name || undefined} />
                    </dd>
                  </div>
                )}
                {job.limit && (
                  <div>
                    <dt className="text-muted-foreground">Limit</dt>
                    <dd className="font-mono text-xs mt-0.5">{job.limit}</dd>
                  </div>
                )}
                {job.tags && (
                  <div>
                    <dt className="text-muted-foreground">Tags</dt>
                    <dd className="font-mono text-xs mt-0.5">{job.tags}</dd>
                  </div>
                )}
                {job.skip_tags && (
                  <div>
                    <dt className="text-muted-foreground">Skip Tags</dt>
                    <dd className="font-mono text-xs mt-0.5">{job.skip_tags}</dd>
                  </div>
                )}
              </dl>
              
              {(hasExtraVars || job.extra_vars_withheld) && (
                <div className="mt-4 pt-4 border-t">
                  <p className="text-sm text-muted-foreground mb-2">Extra Variables</p>
                  {hasExtraVars && (
                    <CodeBlock
                      code={JSON.stringify(job.extra_vars, null, 2)}
                      language="json"
                      maxHeight="20rem"
                      label="Extra variables"
                    />
                  )}
                  {job.extra_vars_withheld && (
                    <p className="text-sm text-muted-foreground mt-2">
                      Some variables are hidden based on your access to variable sets. The job still uses them.
                    </p>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
          <JobArtifactsPanel job={job} />
        </TabsContent>

        {/* Host Facts Tab - Shows system information gathered from each host */}
        <TabsContent value="hostfacts" className="mt-3">
          <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3 3xl:grid-cols-4">
            {Array.from(hostFacts.values()).map((facts) => (
              <Card key={facts.hostname} className="overflow-hidden">
                <div className="bg-muted/50 border-b px-4 py-2 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Server className="h-4 w-4 text-muted-foreground" />
                    <span className="font-medium">{facts.hostname}</span>
                  </div>
                  {playbookStats.has(facts.hostname) && (
                    <HostStatusRow
                      className="text-xs"
                      counts={Object.fromEntries(
                        ANSIBLE_HOST_STATUSES.map((status) => [status, recapCount(playbookStats.get(facts.hostname), status)]),
                      )}
                    />
                  )}
                </div>
                <CardContent className="p-4 space-y-4">
                  {/* OS Information */}
                  <div>
                    <h4 className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-2">Operating System</h4>
                    <div className="flex items-center gap-2 text-sm">
                      <Monitor className="h-4 w-4 text-blue-500 shrink-0" />
                      <div>
                        <span className="font-medium">{facts.distribution} {facts.osVersion}</span>
                        <span className="text-muted-foreground text-xs ml-2">
                          {facts.kernel} ({facts.architecture})
                        </span>
                      </div>
                    </div>
                    {facts.virtualization && (
                      <Badge variant="outline" className="mt-2 text-xs">
                        {facts.virtualization}
                      </Badge>
                    )}
                  </div>

                  {/* Hardware - CPU & Memory in a cleaner grid */}
                  <div>
                    <h4 className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-2">Hardware</h4>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="flex items-center gap-2">
                        <Cpu className="h-4 w-4 text-purple-500 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-medium text-sm">{facts.processorCores} vCPUs</div>
                          {facts.processor && (
                            <div className="text-xs text-muted-foreground truncate" title={facts.processor}>
                              {facts.processor}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <HardDrive className="h-4 w-4 text-orange-500 shrink-0" />
                        <div>
                          <div className="font-medium text-sm">{Math.round(facts.memoryTotalMb / 1024 * 10) / 10} GB RAM</div>
                          {facts.memoryFreeMb > 0 && (
                            <div className="text-xs text-muted-foreground">
                              {Math.round(facts.memoryFreeMb / 1024 * 10) / 10} GB free
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Networks - Interfaces with their IP addresses */}
                  {facts.interfaces.filter(iface => iface.name !== 'lo').length > 0 && (
                    <div>
                      <h4 className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-2">Networks</h4>
                      <div className="flex flex-wrap gap-1.5">
                        {facts.interfaces
                          .filter(iface => iface.name !== 'lo')
                          .map((iface) => {
                            if (iface.ipv4Addresses.length > 0) {
                              // Show each IP as a separate badge with interface name
                              return iface.ipv4Addresses.map((ip) => (
                                <Badge key={`${iface.name}-${ip}`} variant="secondary" className="font-mono text-xs px-2 py-1">
                                  <span className="text-muted-foreground">{iface.name}</span>
                                  <span className="mx-1.5">:</span>
                                  <span>{ip}</span>
                                </Badge>
                              ));
                            } else {
                              // Interface without IP
                              return (
                                <Badge key={iface.name} variant="outline" className="font-mono text-xs text-muted-foreground px-2 py-1">
                                  {iface.name}
                                </Badge>
                              );
                            }
                          })}
                      </div>
                    </div>
                  )}

                  {/* Storage - Show all mounts in a clean table */}
                  {facts.mounts.length > 0 && (
                    <div>
                      <h4 className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-2">Storage</h4>
                      <details className="text-xs" open={facts.mounts.filter(m => m.size_total && m.size_total > 1024 * 1024 * 1024).length <= 3}>
                        <summary className="text-muted-foreground cursor-pointer hover:text-foreground mb-1">
                          {facts.mounts.length} mount{facts.mounts.length !== 1 ? 's' : ''}
                        </summary>
                        <div className="space-y-1 max-h-32 overflow-y-auto">
                          {facts.mounts
                            .filter(m => m.size_total && m.size_total > 100 * 1024 * 1024) // > 100MB
                            .sort((a, b) => (b.size_total || 0) - (a.size_total || 0))
                            .map((mount) => (
                              <div key={mount.mount} className="flex items-center justify-between text-xs py-0.5">
                                <span className="font-mono text-muted-foreground truncate max-w-[60%]" title={mount.mount}>
                                  {mount.mount}
                                </span>
                                <span className="text-right shrink-0">
                                  {mount.size_total ? formatBytes(mount.size_total) : ''} 
                                  <span className="text-muted-foreground ml-1">{mount.fstype}</span>
                                </span>
                              </div>
                            ))}
                        </div>
                      </details>
                    </div>
                  )}

                  {/* Uptime */}
                  {facts.uptime && (
                    <div className="text-xs text-muted-foreground pt-2 border-t">
                      Uptime: {Math.floor(facts.uptime / 86400)}d {Math.floor((facts.uptime % 86400) / 3600)}h {Math.floor((facts.uptime % 3600) / 60)}m
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
          {hostFacts.size === 0 && (
            <Card>
              <CardContent className="p-8 text-center text-muted-foreground">
                <Monitor className="h-8 w-8 mx-auto mb-2 opacity-50" />
                {jobEventsQuery.data?.summary ? (
                  <>
                    <p>The summary omits host facts.</p>
                    <p className="text-xs mt-1">Open a host's "Gathering Facts" result in the run to read them.</p>
                  </>
                ) : (
                  <>
                    <p>No host facts available.</p>
                    <p className="text-xs mt-1">Facts are collected during the "Gathering Facts" task.</p>
                  </>
                )}
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>
    </Page>
  );
}
