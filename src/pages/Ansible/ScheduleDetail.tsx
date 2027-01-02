// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

/**
 * A schedule's page, as the Schedules lab draws it (docs/internal/design/schedules-decisions.md,
 * Schedule detail 1 to 8): the header and its actions, a banner when it starts nothing, the "when
 * and what" identity card with its launch values, three tiles, the section bar, the latest failure,
 * and the Upcoming, Runs and Launch values sections. Run times come from the scheduler (S1).
 */

import { useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowRight, CalendarClock, CalendarRange, CheckCircle2, ChevronDown, Clock, Globe, Info, Pause, Pencil, Play,
  Repeat, SlidersHorizontal, Sun, Trash2, TriangleAlert, XCircle,
} from 'lucide-react';
import { toast } from '@/lib/toast';
import { useAuth } from '@/contexts/AuthContext';
import { usePermissions } from '@/hooks/usePermissions';
import { useNow } from '@/hooks/useNow';
import { ansibleJobsApi, ansibleJobTemplatesApi, ansibleSchedulesApi, type AnsibleJob, type AnsibleSchedule } from '@/api/ansible';
import { getAnsibleJobFromJsonApi, getAnsibleJobTemplateFromJsonApi, getAnsibleScheduleFromJsonApi } from '@/utils/ansible-jsonapi';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { SectionSelectorBar, SectionSelectorTrigger } from '@/components/layout/SectionSelectorBar';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { RecentJobsTable } from '@/components/ansible/RecentJobsTable';
import { RunPill, RunStrip } from '@/components/ansible/playbook-detail/RunStatus';
import { useFailureDismissal } from '@/components/ansible/playbook-detail/failureDismissal';
import { outcomeOf } from '@/components/ansible/playbook-detail/model';
import { th as labTh, td as labTd, row as labRow, foot as labFoot } from '@/components/ansible/playbook-detail/tableStyle';
import { FailureActions, LastStatus, SkippedRow } from '@/components/ansible/schedules/ScheduleBits';
import { pillBase, pillTone } from '@/components/ansible/playbook-detail/pillStyle';
import { describeRecurrence } from '@/lib/schedules/recurrence';
import { invalidateScheduleQueries } from '@/lib/schedules/queries';
import { fetchScheduleUpcoming, hasRecentRuns } from '@/lib/schedules/api';
import { SCHEDULE_TYPE_LABEL, scheduleRunHref, useScheduleTargets, workflowRunHref } from '@/lib/schedules/targets';
import { areRunsWithheld, cutJobsNote, cutRunsNote, followedSync, isLaunchRefused, lastSkipText, lastWorkflowRunOf, latestFailureOf, MISSING_RUN_TEXT, nextRunOf, recentRunTotal, scheduleRefreshInterval, splitRecentRuns, unknownRunOf, zoneAbbreviation } from '@/lib/schedules/status';
import { distance, showClock, utcOffsetLabel, utcOffsetSecondsAt, zonedParts } from '@/lib/schedules/time';
import { upcomingFootnote, upcomingItems } from '@/lib/schedules/upcomingRows';
import { dangerQuietIcon } from '@/lib/surfaces';
import { textScale } from '@/lib/controlStyles';
import { cn } from '@/lib/utils';

type Section = 'upcoming' | 'runs' | 'values';

const cellKey = cn('flex items-center gap-1.5 font-semibold text-muted-foreground', textScale.meta);
const cellValue = cn('font-[650]', textScale.value);
const cellSub = cn('text-muted-foreground', textScale.meta);
const thCls = cn(labTh, textScale.meta);
const tdCls = cn(labTd, textScale.control);

/** The schedule's configured launch values as name and text pairs, extra vars one key each. */
function launchValues(schedule: AnsibleSchedule): { key: string; value: string; extraVar?: string }[] {
  const cfg = schedule.config ?? {};
  const out: { key: string; value: string; extraVar?: string }[] = [];
  for (const k of ['limit', 'tags', 'skip_tags'] as const) {
    if (typeof cfg[k] === 'string') out.push({ key: k, value: cfg[k] });
  }
  const vars = cfg.extra_vars;
  if (vars && typeof vars === 'object') {
    for (const [k, v] of Object.entries(vars as Record<string, unknown>)) {
      out.push({ key: `extra_vars.${k}`, value: typeof v === 'string' ? v : JSON.stringify(v), extraVar: k });
    }
  }
  return out;
}

function isoDate(iso: string, timeZone?: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone });
}

export default function ScheduleDetail() {
  const { orgName = '', scheduleId = '' } = useParams<{ orgName: string; scheduleId: string }>();
  return <SchedulePage key={`${orgName}/${scheduleId}`} orgName={orgName} scheduleId={scheduleId} />;
}

function SchedulePage({ orgName, scheduleId }: { orgName: string; scheduleId: string }) {
  const navigate = useNavigate();
  const { session } = useAuth();
  const { canManageAnsible } = usePermissions(orgName);
  const now = useNow(true, 30_000);
  const [section, setSection] = useState<Section>('upcoming');
  const [busy, setBusy] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [dismissed, dismiss] = useFailureDismissal(session?.user.id ?? 'anonymous', `schedule:${scheduleId}`);

  const scheduleQuery = useQuery({
    queryKey: ['schedule', scheduleId],
    enabled: !!scheduleId,
    queryFn: async () => getAnsibleScheduleFromJsonApi((await ansibleSchedulesApi.get(scheduleId)).data),
    refetchInterval: (query) => scheduleRefreshInterval(query.state.data ? [query.state.data] : []),
  });
  const schedule = scheduleQuery.data;
  const upcomingQuery = useQuery({
    queryKey: ['schedule-upcoming', scheduleId],
    enabled: !!scheduleId,
    queryFn: () => fetchScheduleUpcoming(scheduleId, 5),
    refetchInterval: 60_000,
  });
  const upcoming = upcomingQuery.data;
  const isTemplate = schedule?.type === 'job_template';
  const jobsQuery = useQuery({
    // A new run of the schedule reads the list again, and the old one stays in view meanwhile.
    queryKey: ['schedule-jobs', orgName, scheduleId, schedule?.last_run_at ?? null],
    placeholderData: keepPreviousData,
    enabled: !!schedule && isTemplate,
    queryFn: async () => {
      const res = await ansibleJobsApi.listByOrganization(orgName, { page: 1, pageSize: 10 }, { scheduleId });
      return { jobs: (res.data ?? []).map(getAnsibleJobFromJsonApi), total: res.meta?.pagination?.['total-count'] ?? null };
    },
    refetchInterval: (query) => (query.state.data?.jobs.some((j) => j.status === 'running' || j.status === 'pending') ? 5000 : false),
  });
  // An API that ignores filter[schedule-id] answers other jobs, and counts them: keep only this schedule's.
  const read = jobsQuery.data?.jobs ?? [];
  const jobs = read.filter((j) => j.schedule_id === scheduleId);
  const jobsNote = jobs.length === read.length ? cutJobsNote(jobs.length, jobsQuery.data?.total ?? null) : null;
  const templateQuery = useQuery({
    queryKey: ['job-template', schedule?.job_template_id],
    enabled: !!schedule?.job_template_id,
    queryFn: async () => getAnsibleJobTemplateFromJsonApi((await ansibleJobTemplatesApi.get(schedule!.job_template_id!)).data),
  });
  const { targetOf } = useScheduleTargets(orgName, schedule ? [schedule] : []);

  const queryClient = useQueryClient();
  const refresh = () => { invalidateScheduleQueries(queryClient, orgName, scheduleId); };

  const toggle = async () => {
    if (!schedule) return;
    setBusy(true);
    try {
      await (schedule.status === 'enabled' ? ansibleSchedulesApi.disable(schedule.id) : ansibleSchedulesApi.enable(schedule.id));
      refresh();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to change the schedule');
    } finally {
      setBusy(false);
    }
  };
  const runNow = async () => {
    if (!schedule) return;
    setBusy(true);
    try {
      const ran = getAnsibleScheduleFromJsonApi((await ansibleSchedulesApi.runNow(schedule.id)).data);
      if (ran.last_run_status === 'failed') toast.error(ran.last_run_error || 'The schedule ran and failed');
      else toast.success(`${schedule.name} started`);
      setSection('runs');
      refresh();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to run the schedule');
      refresh(); // the schedule records a refused launch as its last run
    } finally {
      setBusy(false);
    }
  };
  const confirmDelete = async () => {
    if (!schedule) return;
    try {
      await ansibleSchedulesApi.delete(schedule.id);
      refresh();
      toast.success(`${schedule.name} deleted`);
      void navigate(`/app/${orgName}/ansible/schedules`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete the schedule');
    }
  };

  const back = { to: `/app/${orgName}/ansible/schedules`, label: 'Back to schedules' };
  if (scheduleQuery.isLoading) {
    return (
      <Page>
        <PageHeader title="Schedule" backTo={back} />
        <div className="space-y-3" aria-busy="true" aria-label="Loading the schedule">
          <Skeleton className="h-32 rounded-xl" />
          <Skeleton className="h-80 rounded-xl" />
        </div>
      </Page>
    );
  }
  if (!schedule) {
    return (
      <Page>
        <PageHeader title="Schedule" backTo={back} />
        <PageEmptyState
          icon={CalendarClock}
          title="Schedule not found"
          description="It may have been deleted, or it belongs to another organization."
          action={<Button variant="outline" onClick={() => { void scheduleQuery.refetch(); }}>Retry</Button>}
        />
      </Page>
    );
  }

  const target = targetOf(schedule);
  const enabled = schedule.status === 'enabled';
  const active = enabled && !target.disabled;
  const values = launchValues(schedule);
  const template = templateQuery.data;
  const next = active ? nextRunOf(schedule, upcoming, now) : null;
  // Without a next run, only an answer that is there says that none is left.
  const unknownRun = active && !next ? unknownRunOf(upcomingQuery) : undefined;
  const tzNow = zonedParts(now, schedule.timezone);
  const offsetNow = utcOffsetSecondsAt(now, schedule.timezone);
  const abbrNow = zoneAbbreviation(new Date(now).toISOString(), schedule.timezone);
  const recent = schedule.recent_runs ?? [];
  const { runs: ran, skips } = splitRecentRuns(schedule);
  const ranTotal = schedule.recent_run_counts ? recentRunTotal(schedule.recent_run_counts) : 0;
  const recentOk = schedule.recent_run_counts?.successful ?? 0;
  const cutNotes = [jobsNote, cutRunsNote(schedule)].filter((note) => note !== null);
  const latest = latestFailureOf(schedule);
  const failure = latest && dismissed !== latest.id ? latest : null;
  const lastSkip = lastSkipText(schedule, now);
  const failureHref = failure ? scheduleRunHref(orgName, schedule, failure) : undefined;
  const failureJob = failure && failure.kind === 'job' ? jobs.find((j) => j.id === failure.id) : undefined;
  const items = upcoming ? upcomingItems(upcoming, now) : [];
  const footnote = upcoming ? upcomingFootnote(upcoming, now) : null;
  const targetWord = schedule.type === 'job_template' ? 'job template' : schedule.type === 'inventory_source' ? 'inventory source' : 'target';
  const isWorkflow = schedule.type === 'workflow';
  // The API leaves a workflow schedule's runs out for a caller who may not read the workflow's.
  const runsHidden = isWorkflow && schedule.last_workflow_job_id === undefined;
  const withheld = areRunsWithheld(schedule);
  const withheldWhy = withheld && !schedule.workflow_id ? 'The workflow was deleted' : 'Needs read access to the workflow';
  const lastWorkflowRun = lastWorkflowRunOf(schedule, now);
  const runCount = withheld ? undefined : hasRecentRuns(schedule) || isWorkflow ? schedule.run_count : jobs.length;

  return (
    <Page>
      <PageHeader
        title={schedule.name}
        subtitle={schedule.description || undefined}
        backTo={back}
        actions={
          <>
            <label className="inline-flex min-h-11 items-center gap-2 sm:min-h-0">
              <Switch
                checked={enabled}
                disabled={!canManageAnsible || busy}
                onCheckedChange={() => { void toggle(); }}
                aria-label={`${enabled ? 'Disable' : 'Enable'} this schedule`}
              />
              <span className={cn('text-muted-foreground', textScale.bodySm)}>{enabled ? 'Enabled' : 'Disabled'}</span>
            </label>
            <Button variant="outline" disabled={!canManageAnsible} onClick={() => { void navigate(`/app/${orgName}/ansible/schedules/${schedule.id}/edit`); }}>
              <Pencil className="h-4 w-4" />
              <span className="max-sm:sr-only">Edit</span>
            </Button>
            <Button variant="ghost" size="icon" className={dangerQuietIcon} aria-label="Delete schedule" title="Delete schedule" disabled={!canManageAnsible} onClick={() => { setConfirmingDelete(true); }}>
              <Trash2 className="h-4 w-4" />
            </Button>
          </>
        }
        action={
          <GradientButton ramp="app" disabled={!canManageAnsible || !active || busy} onClick={() => { void runNow(); }} className="w-auto px-4 py-2">
            <Play className="mr-2 h-4 w-4" />
            Run now
          </GradientButton>
        }
      />

      <div className="space-y-4">
        {!enabled && (
          <div role="note" className="flex items-start gap-3 rounded-[14px] border border-amber-500/35 bg-amber-500/[0.08] px-3.5 py-3">
            <Pause aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="min-w-0">
              <div className="font-[650]">This schedule is disabled</div>
              <div className={cn('mt-0.5 text-slate-700 dark:text-slate-300', textScale.control)}>It starts no runs. The upcoming times are when it would run once it is enabled again.</div>
            </div>
          </div>
        )}
        {enabled && target.disabled && (
          <div role="note" className="flex items-start gap-3 rounded-[14px] border border-amber-500/35 bg-amber-500/[0.08] px-3.5 py-3">
            <TriangleAlert aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="min-w-0">
              <div className="font-[650]">Its {targetWord} is disabled</div>
              <div className={cn('mt-0.5 text-slate-700 dark:text-slate-300', textScale.control)}>
                This schedule stays enabled but starts nothing until{' '}
                {target.href ? <Link to={target.href} className="font-semibold underline-offset-2 hover:underline">{target.name}</Link> : target.name}{' '}
                is enabled again. Its own page owns that switch.
              </div>
            </div>
          </div>
        )}

        <Card className="p-0" data-testid="schedule-identity">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex flex-col gap-1 border-slate-200 px-4 py-3.5 dark:border-white/10 max-lg:border-b lg:border-r">
              <span className={cellKey}><Repeat aria-hidden="true" className="h-3.5 w-3.5" />Runs</span>
              <span className={cellValue}>{describeRecurrence(schedule.cron)}</span>
              <span className={cn(cellSub, 'font-mono')}>{schedule.cron}</span>
            </div>
            <div className="flex flex-col gap-1 border-slate-200 px-4 py-3.5 dark:border-white/10 max-lg:border-b lg:border-r">
              <span className={cellKey}><Globe aria-hidden="true" className="h-3.5 w-3.5" />Time zone</span>
              <span className={cellValue}>{upcoming?.storedTimezone ?? schedule.timezone}</span>
              <span className={cellSub}>
                {upcoming?.storedTimezone ? 'Not a zone this server knows; runs follow UTC' : `${abbrNow ? `${abbrNow}, ${utcOffsetLabel(offsetNow)} ` : ''}now · ${showClock(tzNow.time)} there`}
              </span>
            </div>
            <div className="flex min-w-0 flex-col gap-1 border-slate-200 px-4 py-3.5 dark:border-white/10 max-lg:border-b lg:border-r">
              <span className={cellKey}><Play aria-hidden="true" className="h-3.5 w-3.5" />Target</span>
              <span className={cn(cellValue, 'truncate')}>
                {target.href && !target.missing ? <Link to={target.href} className="underline-offset-2 hover:underline max-sm:flex max-sm:min-h-11 max-sm:items-center"><span className="max-sm:truncate">{target.name || '…'}</span></Link> : target.missing ? 'Deleted target' : target.name || 'Not available from this API version'}
              </span>
              <span className={cellSub}>{SCHEDULE_TYPE_LABEL[schedule.type]}</span>
            </div>
            <div className="flex flex-col gap-1 px-4 py-3.5">
              <span className={cellKey}><CalendarRange aria-hidden="true" className="h-3.5 w-3.5" />Active</span>
              <span className={cellValue}>
                {schedule.start_date_time || schedule.end_date_time
                  ? `${schedule.start_date_time ? isoDate(schedule.start_date_time, schedule.timezone) : 'Now'} to ${schedule.end_date_time ? isoDate(schedule.end_date_time, schedule.timezone) : 'no end'}`
                  : 'Always'}
              </span>
              <span className={cellSub}>{schedule.start_date_time || schedule.end_date_time ? 'start and end included' : 'no start or end date'}</span>
            </div>
          </div>
          {isTemplate && (
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 px-4 py-2.5 dark:border-white/10">
              <span className={cn(cellKey, 'mr-1')} title="Values a scheduled run passes over the template's own. Inventory and credentials always come from the template.">
                <SlidersHorizontal aria-hidden="true" className="h-3.5 w-3.5" />Launch values
              </span>
              {values.length ? values.map((v) => (
                <span key={v.key} className={cn('inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white/75 px-2 py-0.5 dark:border-white/15 dark:bg-white/5', textScale.mono)}>
                  <span className="text-muted-foreground">{v.key}</span>
                  <span className="font-mono">{v.value}</span>
                </span>
              )) : <span className={cellSub}>None. Scheduled runs use the template&apos;s own launch options.</span>}
            </div>
          )}
        </Card>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3 max-sm:gap-0" data-testid="schedule-tiles">
          <Card className="p-0">
            <button type="button" onClick={() => { setSection('upcoming'); }} className="flex w-full flex-col items-start gap-1.5 rounded-xl px-[15px] py-[13px] text-left hover:bg-slate-900/[0.03] dark:hover:bg-white/[0.04]">
              <span className={cellKey}><Clock aria-hidden="true" className="h-3.5 w-3.5" />Next run</span>
              {next ? (
                <>
                  <span className={cellValue}>
                    {next.day || 'Today'} {next.time} <span className={cn('font-semibold text-muted-foreground', textScale.label)}>{next.abbreviation}</span>
                  </span>
                  <span className={cellSub}>{distance(next.at, now)} · {new Date(next.at).toISOString().slice(11, 16)} UTC</span>
                </>
              ) : unknownRun ? (
                <span className={cn(cellValue, 'font-normal text-muted-foreground')}>{MISSING_RUN_TEXT[unknownRun]}</span>
              ) : (
                <>
                  <span className={cn(cellValue, 'text-muted-foreground')}>Not running</span>
                  <span className={cellSub}>{!enabled ? 'Schedule disabled' : target.disabled ? `${SCHEDULE_TYPE_LABEL[schedule.type]} disabled` : 'No run left in its window'}</span>
                </>
              )}
            </button>
          </Card>
          <Card className="p-0">
            <button type="button" onClick={() => { setSection('runs'); }} className="flex w-full flex-col items-start gap-1.5 rounded-xl px-[15px] py-[13px] text-left hover:bg-slate-900/[0.03] dark:hover:bg-white/[0.04]">
              <span className={cellKey}><CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />Recent runs</span>
              {ranTotal > 0 ? (
                <>
                  <span className={cellValue}>
                    {ran.length > 0 ? <RunStrip outcomes={[...ran].reverse().map((r) => outcomeOf(r.status))} /> : `${ranTotal} ${ranTotal === 1 ? 'run' : 'runs'}`}
                  </span>
                  <span className={cellSub}>{recentOk} of {ranTotal} successful{ranTotal - recentOk ? `, ${ranTotal - recentOk} not` : ''} · last 24 hours</span>
                </>
              ) : (
                <>
                  <span className={cn(cellValue, 'font-normal text-muted-foreground')}>{!hasRecentRuns(schedule) && runsHidden ? 'Not shown' : 'No runs in 24 hours'}</span>
                  <span className={cellSub}>{hasRecentRuns(schedule) ? 'Runs appear here as they start' : runsHidden ? withheldWhy : 'Runs are recorded from this version on'}</span>
                </>
              )}
            </button>
          </Card>
          <Card className="p-0">
            {/* The button covers the tile; the link to the run lies above it. */}
            <div className="relative flex w-full flex-col items-start gap-1.5 rounded-xl px-[15px] py-[13px] text-left hover:bg-slate-900/[0.03] dark:hover:bg-white/[0.04]">
              <button type="button" onClick={() => { setSection('runs'); }} className={cn(cellKey, 'after:absolute after:inset-0 after:rounded-xl focus-visible:outline-hidden focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring')}>
                <Play aria-hidden="true" className="h-3.5 w-3.5" />Last run
              </button>
              {schedule.last_run_at && schedule.last_run_status ? (
                <>
                  <span className={cn(cellValue, 'flex flex-wrap items-center gap-[7px]')}>
                    {isLaunchRefused(schedule) ? (
                      <span className={cn(pillBase, pillTone.fail)}><TriangleAlert aria-hidden="true" className="h-3.5 w-3.5" />Launch refused</span>
                    ) : (
                      <RunPill outcome={outcomeOf(schedule.last_run_status)} />
                    )}
                    {schedule.last_job_id && (
                      <Link to={`/app/${orgName}/ansible/jobs/${schedule.last_job_id}`} className={cn('relative font-mono font-semibold hover:underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center', textScale.mono)}>
                        {schedule.last_job_id.slice(0, 12)}
                      </Link>
                    )}
                    {lastWorkflowRun && schedule.workflow_id && (
                      <Link to={workflowRunHref(orgName, schedule.workflow_id, lastWorkflowRun)} className={cn('relative font-mono font-semibold hover:underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center', textScale.mono)}>
                        {lastWorkflowRun.slice(0, 12)}
                      </Link>
                    )}
                  </span>
                  <span className={cellSub}>
                    {followedSync(schedule, now) ? 'Followed a sync already running · ' : ''}
                    {distance(schedule.last_run_at, now)}
                  </span>
                </>
              ) : (
                <span className={cn(cellValue, 'font-normal text-muted-foreground')}>No runs yet</span>
              )}
              {lastSkip && <span className={cellSub}>{lastSkip}</span>}
            </div>
          </Card>
        </div>

        <Tabs value={section} onValueChange={(v) => { setSection(v as Section); }} className="space-y-4">
          <SectionSelectorBar
            phoneGrid
            actions={
              section === 'runs' && isTemplate ? (
                <Button asChild variant="outline" size="sm">
                  <Link to={`/app/${orgName}/ansible/jobs?schedule=${schedule.id}`}>All jobs from this schedule<ArrowRight className="h-3.5 w-3.5" /></Link>
                </Button>
              ) : section === 'values' && isTemplate && canManageAnsible ? (
                <Button variant="outline" size="sm" onClick={() => { void navigate(`/app/${orgName}/ansible/schedules/${schedule.id}/edit`); }}>
                  <Pencil className="h-3.5 w-3.5" />Edit
                </Button>
              ) : undefined
            }
          >
            <SectionSelectorTrigger value="upcoming" icon={<CalendarClock className="h-4 w-4 text-blue-500" />} count={upcoming ? upcoming.runs.length : undefined}>
              Upcoming
            </SectionSelectorTrigger>
            <SectionSelectorTrigger value="runs" icon={<Play className="h-4 w-4 text-green-500" />} count={runCount}>
              Runs
              {schedule.last_run_status === 'failed' && <XCircle aria-label="The last run failed" className="h-3.5 w-3.5 text-red-500" />}
            </SectionSelectorTrigger>
            {isTemplate && (
              <SectionSelectorTrigger value="values" icon={<SlidersHorizontal className="h-4 w-4 text-purple-500" />} count={values.length}>
                Launch values
              </SectionSelectorTrigger>
            )}
          </SectionSelectorBar>

          {failure && (
            <div role="status" aria-label="Latest failure" data-testid="schedule-latest-failure" className="flex items-center gap-2.5 rounded-xl border border-red-500/30 bg-red-500/[0.06] py-2 pl-3.5 pr-2">
              <XCircle aria-hidden="true" className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
              <div className={cn('flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-0.5', textScale.control)}>
                <span className="font-[650]">
                  Latest failure{' '}
                  {failureHref ? <Link to={failureHref} className={cn('font-mono hover:underline', textScale.mono)}>{failure.id.slice(0, 12)}</Link> : <span className={cn('font-mono', textScale.mono)}>{failure.id}</span>}
                </span>
                <span className="text-muted-foreground">
                  {distance(failure.createdAt, now)}
                  {failureJob?.scheduled_for ? ` · scheduled ${showClock(zonedParts(failureJob.scheduled_for, schedule.timezone).time)} ${zoneAbbreviation(failureJob.scheduled_for, schedule.timezone)}` : ''}
                </span>
                {failureJob && (failureJob.hosts_unreachable > 0 || failureJob.hosts_failed > 0) && (
                  <span className="text-slate-700 dark:text-slate-300">
                    {failureJob.hosts_unreachable > 0 ? `${failureJob.hosts_unreachable} host${failureJob.hosts_unreachable === 1 ? '' : 's'} unreachable` : `${failureJob.hosts_failed} host${failureJob.hosts_failed === 1 ? '' : 's'} failed`}
                  </span>
                )}
              </div>
              <FailureActions failure={failure} href={failureHref} onDismiss={() => { dismiss(failure.id); }} />
            </div>
          )}
          {isLaunchRefused(schedule) && schedule.last_run_at && (
            <div role="status" className={cn('rounded-xl border border-red-500/30 bg-red-500/[0.06] px-3.5 py-2', textScale.control)}>
              <span className="font-[650]">Launch refused</span> <span className="text-muted-foreground">{distance(schedule.last_run_at, now)}</span>
              {schedule.last_run_error ? <span className="text-slate-700 dark:text-slate-300"> · {schedule.last_run_error}</span> : null}
            </div>
          )}

          <TabsContent value="upcoming" className="mt-0">
            <Card className="overflow-hidden p-0" data-testid="schedule-upcoming">
              {upcomingQuery.isLoading ? (
                <div className="h-60 animate-pulse" aria-busy="true" />
              ) : upcomingQuery.isError ? (
                <div className={cn('flex items-center justify-between gap-3 px-4 py-6', textScale.control)}>
                  <span className="text-muted-foreground">The upcoming runs could not be loaded.</span>
                  <Button variant="outline" size="sm" onClick={() => { void upcomingQuery.refetch(); }}>Retry</Button>
                </div>
              ) : !upcoming ? (
                <div className={cn('px-4 py-4', textScale.control)}>
                  {schedule.next_run_at ? (
                    <>Next run {showClock(zonedParts(schedule.next_run_at, schedule.timezone).time)} {zoneAbbreviation(schedule.next_run_at, schedule.timezone)}, {schedule.timezone} · {distance(schedule.next_run_at, now)}</>
                  ) : MISSING_RUN_TEXT.absent}
                </div>
              ) : items.length === 0 ? (
                <div className={cn('px-4 py-4 text-muted-foreground', textScale.control)}>No run left in its window.</div>
              ) : (
                <ul>
                  {items.map((item) =>
                    item.kind === 'change' ? (
                      <li key={item.key} role="note" className={cn('flex items-start gap-2.5 border-b border-slate-200 bg-blue-500/[0.05] px-4 py-2.5 dark:border-white/10', textScale.control)}>
                        <Sun aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                        <span>{item.text}</span>
                      </li>
                    ) : (
                      <li key={item.key} className="grid grid-cols-[88px_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-0.5 border-b border-slate-200 px-4 py-3 dark:border-white/10 sm:grid-cols-[120px_100px_110px_minmax(0,1fr)_auto]">
                        <span className={cn('font-semibold', textScale.control)}>{item.day}</span>
                        <span className={cn('tabular-nums font-[650]', textScale.value)}>
                          {item.local} <span className={cn('font-semibold text-muted-foreground', textScale.meta)}>{item.run.zoneAbbreviation}</span>
                        </span>
                        <span className={cn('tabular-nums text-muted-foreground max-sm:col-start-2 max-sm:row-start-2', textScale.meta)}>{item.utc}</span>
                        <span className={cn('min-w-0 text-amber-700 dark:text-amber-400 max-sm:col-span-3', textScale.meta, item.note?.tone === 'info' && 'text-slate-600 dark:text-slate-300')}>
                          {item.note && (
                            <span className="inline-flex items-start gap-1.5">
                              {item.note.tone === 'warn' ? <TriangleAlert aria-hidden="true" className="mt-px h-3.5 w-3.5 shrink-0" /> : <Clock aria-hidden="true" className="mt-px h-3.5 w-3.5 shrink-0" />}
                              {item.note.text}
                            </span>
                          )}
                        </span>
                        <span className={cn('text-right text-muted-foreground max-sm:col-start-3 max-sm:row-start-1', textScale.meta)}>{item.distance}</span>
                      </li>
                    ),
                  )}
                </ul>
              )}
              {footnote && (
                <div className={cn('flex items-start gap-2.5 border-b border-slate-200 px-4 py-2.5 text-muted-foreground dark:border-white/10', textScale.meta)}>
                  <Sun aria-hidden="true" className="mt-px h-3.5 w-3.5 shrink-0" />
                  <span>{footnote}</span>
                </div>
              )}
              <details className="group">
                <summary className={cn('flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 py-2.5 font-semibold [&::-webkit-details-marker]:hidden', textScale.control)}>
                  <Info aria-hidden="true" className="h-4 w-4" />
                  How clock changes affect a schedule
                  <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
                </summary>
                <ul className={cn('list-disc space-y-1.5 px-9 pb-3.5 text-slate-700 dark:text-slate-300', textScale.control)}>
                  <li>A schedule&apos;s cron expression is read in its time zone. A run at 06:00 stays at 06:00 local time all year and moves by the change in UTC.</li>
                  <li>When the clocks spring forward, a time in the skipped hour runs once, at the end of the gap.</li>
                  <li>When the clocks fall back, a time in the repeated hour runs once, at its first occurrence.</li>
                  <li>A schedule that runs every hour, such as every 15 minutes, keeps its interval: the skipped hour has no runs, and it runs in both repeated hours.</li>
                  <li>Several times that land on the same moment run once. Use UTC for a schedule that must keep exact 24-hour spacing.</li>
                </ul>
              </details>
            </Card>
          </TabsContent>

          <TabsContent value="runs" className="mt-0">
            <Card className="overflow-hidden p-0" data-testid="schedule-runs">
              {isTemplate ? (
                jobs.length || skips.length ? (
                  <RecentJobsTable
                    orgName={orgName}
                    jobs={jobs}
                    secondLine={(job: AnsibleJob) =>
                      job.scheduled_for
                        ? `scheduled ${showClock(zonedParts(job.scheduled_for, schedule.timezone).time)} ${zoneAbbreviation(job.scheduled_for, schedule.timezone)}`
                        : 'Run now'
                    }
                    otherRows={skips.map((skip) => ({
                      id: skip.id,
                      at: skip.createdAt,
                      render: (between) => <SkippedRow skip={skip} timezone={schedule.timezone} now={now} between={between} />,
                    }))}
                  />
                ) : (
                  <div className={cn('px-4 py-6 text-muted-foreground', textScale.control)}>
                    {jobsQuery.isLoading ? 'Loading runs…' : read.length > 0 ? 'Runs are recorded from this version on.' : 'No runs yet.'}
                  </div>
                )
              ) : runsHidden ? (
                <div className={cn('px-4 py-4', textScale.control)}>
                  {schedule.last_run_at ? <>Last run <LastStatus schedule={schedule} now={now} /></> : <span className="text-muted-foreground">No runs yet.</span>}
                </div>
              ) : recent.length ? (
                <Table>
                  <TableHeader className="max-sm:hidden">
                    <TableRow>
                      <TableHead className={thCls}>{isWorkflow ? 'Run' : 'Sync'}</TableHead>
                      <TableHead className={thCls}>Status</TableHead>
                      <TableHead className={cn(thCls, 'text-right')}>Started</TableHead>
                      <TableHead className={cn(thCls, 'text-right')}>Duration</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {recent.map((r) => {
                      if (r.kind === 'skipped') return <SkippedRow key={r.id} skip={r} timezone={schedule.timezone} now={now} between={0} />;
                      const startedAt = r.startedAt === undefined ? r.createdAt : r.startedAt;
                      const href = isWorkflow ? scheduleRunHref(orgName, schedule, r) : target.href;
                      return (
                        <TableRow key={r.id} className={labRow}>
                          <TableCell className={tdCls}>
                            {href ? <Link to={href} className={cn('font-mono hover:underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center', textScale.mono)}>{r.id.slice(0, 16)}</Link> : <span className="font-mono">{r.id}</span>}
                            <div className={cellSub}>{r.scheduledFor ? `scheduled ${showClock(zonedParts(r.scheduledFor, schedule.timezone).time)} ${zoneAbbreviation(r.scheduledFor, schedule.timezone)}` : 'Run now'}</div>
                          </TableCell>
                          <TableCell className={tdCls}><RunPill outcome={outcomeOf(r.status)} /></TableCell>
                          <TableCell className={cn(tdCls, 'text-right text-muted-foreground max-sm:text-left')}>{startedAt ? distance(startedAt, now) : r.status === 'pending' ? 'Queued' : 'Not started'}</TableCell>
                          <TableCell className={cn(tdCls, 'text-right tabular-nums text-muted-foreground')}>
                            {r.finishedAt ? startedAt ? `${Math.max(1, Math.round((Date.parse(r.finishedAt) - Date.parse(startedAt)) / 1000))} s` : '-' : '…'}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              ) : (
                <div className={cn('px-4 py-6 text-muted-foreground', textScale.control)}>
                  {hasRecentRuns(schedule) ? `No ${isWorkflow ? 'runs' : 'syncs'} in the last 24 hours.` : 'Runs are recorded from this version on.'}
                </div>
              )}
              {cutNotes.length > 0 && (
                <div className={cn('space-y-1 border-t border-slate-200 dark:border-white/10 px-4 py-2.5 text-muted-foreground', textScale.meta)}>
                  {cutNotes.map((note) => <p key={note}>{note}</p>)}
                </div>
              )}
            </Card>
          </TabsContent>

          {isTemplate && (
            <TabsContent value="values" className="mt-0">
              <Card className="overflow-hidden p-0" data-testid="schedule-launch-values">
                {values.length ? (
                  <Table>
                    <TableHeader className="max-sm:hidden">
                      <TableRow>
                        <TableHead className={thCls}>Value</TableHead>
                        <TableHead className={thCls}>Configured</TableHead>
                        <TableHead className={thCls}>Against the template</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {values.map((v) => {
                        const replaces = v.extraVar
                          ? template?.extra_vars && v.extraVar in template.extra_vars
                            ? 'replaces the template\'s value'
                            : 'adds a variable'
                          : `replaces the ${v.key.replace('_', ' ')} of`;
                        return (
                          <TableRow key={v.key}>
                            <TableCell className={cn(tdCls, 'font-mono')}>{v.key}</TableCell>
                            <TableCell className={cn(tdCls, 'font-mono')}>{v.value === '' ? '(empty)' : v.value}</TableCell>
                            <TableCell className={tdCls}>
                              <span className="text-muted-foreground">{replaces}</span>
                              {!v.extraVar && target.href && <> <Link to={target.href} className="underline-offset-2 hover:underline">{target.name}</Link></>}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                ) : (
                  <div className={cn('px-4 py-6', textScale.control)}>
                    <div className="font-[650]">No launch values</div>
                    <div className="text-muted-foreground">Scheduled runs use the template&apos;s own limit, tags and extra vars.</div>
                  </div>
                )}
                <div className={labFoot}>
                  Configured values are passed over the template&apos;s own. A priority variable set on the template, its project or the organization still wins for a variable it defines; see the template&apos;s{' '}
                  {target.href ? <Link to={target.href} className="underline-offset-2 hover:underline">variables</Link> : 'variables'}. Inventory and credentials always come from the template.
                </div>
              </Card>
            </TabsContent>
          )}
        </Tabs>

        <div className={cn('text-muted-foreground', textScale.meta)}>
          Created {isoDate(schedule.created_at)} · updated {distance(schedule.updated_at, now)}
        </div>
      </div>

      <ConfirmDialog
        open={confirmingDelete}
        onOpenChange={setConfirmingDelete}
        title={`Delete schedule "${schedule.name}"?`}
        description={`"${schedule.name}" will be removed and will no longer run. This action cannot be undone.`}
        confirmLabel="Delete schedule"
        variant="destructive"
        onConfirm={confirmDelete}
      />
    </Page>
  );
}
