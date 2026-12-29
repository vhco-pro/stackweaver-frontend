// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ansibleSchedulesApi, ansibleWorkflowsApi, isWorkflowRunQueued, workflowRunPermissions, type WorkflowRunPermissions,
} from '@/api/ansible';
import { nodeArtifactNames, type NodeArtifactNames } from '@/components/ansible/nodeArtifactNames';
import { WorkflowNodeArtifacts } from '@/components/ansible/WorkflowNodeArtifacts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Ban, CheckCircle, ChevronLeft, Clock, Loader2, RotateCcw, ThumbsDown, ThumbsUp, XCircle } from 'lucide-react';
import { toast } from '@/lib/toast';
import { zoneAbbreviation } from '@/lib/schedules/status';
import { longDay, showClock, zonedParts } from '@/lib/schedules/time';
import { getAnsibleScheduleFromJsonApi } from '@/utils/ansible-jsonapi';
import { getRelationship, type JsonApiResource } from '@/utils/jsonapi';

interface WorkflowRun {
  id: string;
  name: string;
  status: string;
  cancelRequested: boolean;
  launchedBy?: string;
  relaunchedFrom?: string;
  /** Undefined from an API without run control; the dialog then shows no actions, launcher or origin. */
  permissions?: WorkflowRunPermissions;
}

function workflowRunFromJsonApi(run: JsonApiResource): WorkflowRun {
  return {
    id: run.id,
    name: (run.attributes?.name as string) || '',
    status: (run.attributes?.status as string) || '',
    cancelRequested: Boolean(run.attributes?.['cancel-requested-at']),
    launchedBy: (run.attributes?.['launched-by'] as string | null | undefined) ?? undefined,
    relaunchedFrom: getRelationship(run, 'relaunched-from')?.id,
    permissions: workflowRunPermissions(run),
  };
}

/** One run as its own page of the dialog shows it. */
interface WorkflowRunDetail {
  run: WorkflowRun;
  /** The schedule that started the run; undefined for a direct launch and for a caller who may not read schedules. */
  scheduleId?: string;
  /** The due time the run was started for: null for Run now, undefined when no schedule started it. */
  scheduledFor?: string | null;
  nodes: WorkflowNodeRun[];
}

interface WorkflowNodeRun {
  id: string;
  status: string;
  statusReason?: string;
  node_type: string;
  identifier: string;
  job_id?: string;
  denied: boolean;
  artifacts?: NodeArtifactNames;
}

interface WorkflowRunsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workflowId: string;
  workflowName: string;
  orgName: string;
  canExecute: boolean;
  /** The run the dialog opens on, instead of the list. */
  initialRunId?: string;
}

/** The run identifier as the schedule pages shorten it. */
const shortId = (id: string) => id.slice(0, 12);

const STATUS_LABELS: Record<string, string> = {
  pending: 'Queued', waiting: 'Waiting', running: 'Running', successful: 'Successful', failed: 'Failed', canceled: 'Canceled', skipped: 'Skipped',
};

/** The status of a run or a step; labeled is false against an API without run control. */
function statusBadge(status: string, labeled: boolean, canceling = false) {
  if (canceling) return <Badge variant="outline" className="gap-1"><Loader2 className="h-3 w-3 animate-spin" />Canceling</Badge>;
  const label = labeled ? STATUS_LABELS[status] ?? status : status;
  switch (status) {
    case 'successful':
      return <Badge variant="secondary" className="gap-1"><CheckCircle className="h-3 w-3" />{label}</Badge>;
    case 'failed':
      return <Badge variant="destructive" className="gap-1"><XCircle className="h-3 w-3" />{label}</Badge>;
    case 'running':
      return <Badge variant="outline" className="gap-1"><Loader2 className="h-3 w-3 animate-spin" />{label}</Badge>;
    case 'canceled':
      return <Badge variant="outline" className="gap-1"><Ban className="h-3 w-3" />{label}</Badge>;
    case 'skipped':
      return <Badge variant="outline">{label}</Badge>;
    default:
      return <Badge variant="outline" className="gap-1"><Clock className="h-3 w-3" />{label}</Badge>;
  }
}

const runBadge = (run: WorkflowRun) =>
  statusBadge(run.status, run.permissions !== undefined, run.status === 'running' && run.cancelRequested);

/**
 * What started a scheduled run: the schedule, linked, and the time it was due in the schedule's zone.
 * The run outlives its schedule, and a caller may read the one without the other.
 */
function StartedBySchedule({ orgName, scheduleId, scheduledFor }: { orgName: string; scheduleId?: string; scheduledFor: string | null }) {
  const { data: schedule, error } = useQuery({
    queryKey: ['schedule', scheduleId],
    enabled: !!scheduleId,
    queryFn: async () => getAnsibleScheduleFromJsonApi((await ansibleSchedulesApi.get(scheduleId!)).data),
    retry: false,
  });
  const deleted = (error as { status?: number } | null)?.status === 404;
  const zone = schedule?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const due = scheduledFor ? zonedParts(scheduledFor, zone) : null;
  return (
    <p className="text-sm text-muted-foreground">
      Started by schedule
      {deleted ? ' (deleted)' : scheduleId ? (
        <>
          {' '}
          <Link to={`/app/${orgName}/ansible/schedules/${scheduleId}`} className="font-medium text-foreground underline underline-offset-2">
            {schedule?.name || scheduleId.slice(0, 8)}
          </Link>
        </>
      ) : null}
      {' · '}
      {due && scheduledFor ? `due ${longDay(due.day)}, ${showClock(due.time)} ${zoneAbbreviation(scheduledFor, zone)}` : 'Run now'}
    </p>
  );
}

/**
 * Run history for a workflow: list of runs, drill-down into one run's node
 * statuses, cancel and relaunch, and approve/deny actions for approval gates. Polls while open so
 * progression is visible live.
 */
export function WorkflowRunsDialog({ open, onOpenChange, workflowId, workflowName, orgName, canExecute, initialRunId }: WorkflowRunsDialogProps) {
  const queryClient = useQueryClient();
  const [selectedRun, setSelectedRun] = useState<string | null>(initialRunId ?? null);
  const [deciding, setDeciding] = useState(false);

  const runsKey = ['workflowRuns', workflowId];
  const { data: runs = [], isLoading } = useQuery({
    queryKey: runsKey,
    queryFn: async () => {
      const res = await ansibleWorkflowsApi.listJobs(workflowId);
      return (res.data || []).map(workflowRunFromJsonApi);
    },
    enabled: open && !!workflowId,
    refetchInterval: open ? 5000 : false,
  });

  const nodesKey = ['workflowRunNodes', selectedRun];
  const { data: runDetail, isLoading: runLoading, refetch: refetchRun } = useQuery({
    queryKey: nodesKey,
    queryFn: async (): Promise<WorkflowRunDetail> => {
      const res = await ansibleWorkflowsApi.getJob(selectedRun!);
      const nodes = (res.included || []).map((n): WorkflowNodeRun => {
        const rel = n.relationships?.job as { data?: { id?: string } } | undefined;
        const statusReason: unknown = n.attributes?.['status-reason'];
        return {
          id: n.id,
          status: (n.attributes?.status as string) || '',
          statusReason: typeof statusReason === 'string' ? statusReason : undefined,
          node_type: (n.attributes?.['node-type'] as string) || '',
          identifier: (n.attributes?.identifier as string) || '',
          job_id: rel?.data?.id,
          denied: Boolean(n.attributes?.denied),
          artifacts: nodeArtifactNames(n),
        };
      });
      return {
        run: workflowRunFromJsonApi(res.data),
        scheduleId: getRelationship(res.data, 'schedule')?.id,
        scheduledFor: res.data.attributes?.['scheduled-for'] as string | null | undefined,
        nodes,
      };
    },
    enabled: open && !!selectedRun,
    refetchInterval: open && selectedRun ? 5000 : false,
  });

  const decide = async (nodeJobId: string, approve: boolean) => {
    setDeciding(true);
    try {
      if (approve) {
        await ansibleWorkflowsApi.approveNode(nodeJobId);
      } else {
        await ansibleWorkflowsApi.denyNode(nodeJobId);
      }
      toast.success(approve ? 'Step approved' : 'Step denied');
      void queryClient.invalidateQueries({ queryKey: nodesKey });
      void queryClient.invalidateQueries({ queryKey: runsKey });
    } catch (err: unknown) {
      console.error('Approval decision failed:', err);
      toast.error(err instanceof Error ? err.message : 'Decision failed');
    } finally {
      setDeciding(false);
    }
  };

  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [cancelRefused, setCancelRefused] = useState<string>();
  const runHeader = useRef<HTMLDivElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const cancelAccepted = useRef(false);
  const [acting, setActing] = useState(false);

  const cancelRun = async (runId: string) => {
    setActing(true);
    setCancelRefused(undefined);
    try {
      await ansibleWorkflowsApi.cancelRun(runId);
      cancelAccepted.current = true;
      setConfirmingCancel(false);
    } catch (err: unknown) {
      console.error('Failed to cancel the workflow run:', err);
      setCancelRefused(err instanceof Error ? err.message : 'The run could not be canceled');
    } finally {
      setActing(false);
      // A refused cancel means the run changed as well: it ended first.
      void queryClient.invalidateQueries({ queryKey: nodesKey });
      void queryClient.invalidateQueries({ queryKey: runsKey });
    }
  };

  const relaunchRun = async (runId: string) => {
    setActing(true);
    try {
      const { data: run } = await ansibleWorkflowsApi.relaunchRun(runId);
      if (isWorkflowRunQueued(run)) {
        toast.info('Run queued', { description: 'It starts when the run in progress ends.' });
      } else {
        toast.success('Run relaunched');
      }
      setSelectedRun(run.id);
      void queryClient.invalidateQueries({ queryKey: runsKey });
    } catch (err: unknown) {
      console.error('Failed to relaunch the workflow run:', err);
      toast.error(err instanceof Error ? err.message : 'The run could not be relaunched');
    } finally {
      setActing(false);
    }
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) setSelectedRun(null);
    onOpenChange(next);
  };

  const shown = runDetail?.run;

  return (
    <>
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {selectedRun ? (
              <button type="button" className="flex items-center gap-1 hover:underline" onClick={() => { setSelectedRun(null); }}>
                <ChevronLeft className="h-4 w-4" />
                Runs of {workflowName}
              </button>
            ) : (
              `Runs of ${workflowName}`
            )}
          </DialogTitle>
          <DialogDescription>
            {selectedRun ? 'The steps of this run.' : 'Recent runs of this workflow.'}
          </DialogDescription>
        </DialogHeader>

        {!selectedRun ? (
          isLoading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground py-4">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading runs...
            </div>
          ) : runs.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4">No runs yet.</p>
          ) : (
            <div className="space-y-2">
              {runs.map((run) => (
                <button
                  key={run.id}
                  type="button"
                  className="w-full flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm hover:bg-muted/50 text-left"
                  onClick={() => { setSelectedRun(run.id); }}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{run.name}</span>
                    {run.permissions && (
                      <span className="block text-xs text-muted-foreground">
                        <span className="font-mono">{shortId(run.id)}</span>
                        {run.launchedBy && ` · Launched by ${run.launchedBy}`}
                        {run.relaunchedFrom && <> · relaunched from <span className="font-mono">{shortId(run.relaunchedFrom)}</span></>}
                      </span>
                    )}
                  </span>
                  {runBadge(run)}
                </button>
              ))}
            </div>
          )
        ) : runLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground py-4">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading the run...
          </div>
        ) : !runDetail || !shown ? (
          <div className="flex items-center justify-between gap-3 py-4 text-sm text-muted-foreground">
            <span>This run could not be loaded. It may have been deleted.</span>
            <Button size="sm" variant="outline" onClick={() => { void refetchRun(); }}>Retry</Button>
          </div>
        ) : (
          <div className="space-y-2">
            <div
              ref={runHeader}
              role="group"
              aria-label={`Run ${shown.name}`}
              tabIndex={-1}
              className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-sm pb-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              data-testid="workflow-run" data-run-id={selectedRun}
            >
              <div className="min-w-0">
                {runDetail.scheduledFor !== undefined && (
                  <StartedBySchedule orgName={orgName} scheduleId={runDetail.scheduleId} scheduledFor={runDetail.scheduledFor} />
                )}
                {shown.permissions && (shown.launchedBy || shown.relaunchedFrom) && (
                  <p className="text-sm text-muted-foreground">
                    {shown.launchedBy && `Launched by ${shown.launchedBy}`}
                    {shown.relaunchedFrom && (
                      <>
                        {shown.launchedBy ? ' · relaunched from ' : 'Relaunched from '}
                        <button
                          type="button"
                          className="font-mono text-foreground underline underline-offset-2"
                          onClick={() => { setSelectedRun(shown.relaunchedFrom ?? null); }}
                        >
                          {shortId(shown.relaunchedFrom)}
                        </button>
                      </>
                    )}
                  </p>
                )}
              </div>
              <div className="ml-auto flex items-center gap-2">
                {runBadge(shown)}
                {shown.permissions?.['can-cancel'] && (
                  <Button
                    ref={cancelButton}
                    size="sm"
                    variant="outline"
                    disabled={acting}
                    onClick={() => { cancelAccepted.current = false; setCancelRefused(undefined); setConfirmingCancel(true); }}
                  >
                    <Ban className="h-3 w-3 mr-1" />
                    Cancel run
                  </Button>
                )}
                {shown.permissions?.['can-relaunch'] && (
                  <Button size="sm" variant="outline" disabled={acting} onClick={() => { void relaunchRun(shown.id); }}>
                    <RotateCcw className="h-3 w-3 mr-1" />
                    Relaunch
                  </Button>
                )}
              </div>
            </div>
            {runDetail.nodes.map((node) => (
              <div key={node.id} className="rounded-md border px-3 py-2 text-sm" data-testid={`workflow-step-${node.identifier}`}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="truncate font-medium">{node.identifier || node.node_type}</span>
                    <Badge variant="outline">{node.node_type}</Badge>
                  </div>
                  <div className="flex items-center gap-2">
                    {node.job_id && (
                      <Link to={`/app/${orgName}/ansible/jobs/${node.job_id}`} className="text-xs underline text-muted-foreground max-sm:inline-flex max-sm:min-h-11 max-sm:items-center">
                        job output
                      </Link>
                    )}
                    {statusBadge(node.status, shown.permissions !== undefined)}
                    {canExecute && node.node_type === 'approval' && node.status === 'running' && (
                      <>
                        <Button size="sm" variant="outline" disabled={deciding} onClick={() => { void decide(node.id, true); }}>
                          <ThumbsUp className="h-3 w-3 mr-1" />
                          Approve
                        </Button>
                        <Button size="sm" variant="outline" disabled={deciding} onClick={() => { void decide(node.id, false); }}>
                          <ThumbsDown className="h-3 w-3 mr-1" />
                          Deny
                        </Button>
                      </>
                    )}
                  </div>
                </div>
                {node.statusReason && (
                  <p className="mt-1 wrap-anywhere text-xs text-muted-foreground">{node.statusReason}</p>
                )}
                <WorkflowNodeArtifacts names={node.artifacts} />
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
    {shown && (
      <ConfirmDialog
        open={confirmingCancel}
        onOpenChange={setConfirmingCancel}
        title="Cancel this run?"
        description={shown.status === 'pending'
          ? 'The run is queued. It leaves the queue and starts nothing.'
          : 'Steps that have not started are canceled and running jobs are asked to stop. An inventory sync that a step started is left to finish.'}
        confirmLabel="Cancel run"
        cancelLabel="Keep the run"
        variant="destructive"
        loading={acting}
        error={cancelRefused}
        onConfirm={() => cancelRun(shown.id)}
        onCloseAutoFocus={(event) => {
          // A canceled run has no Cancel button to go back to, nor has one that ended meanwhile.
          event.preventDefault();
          const button = cancelAccepted.current ? null : cancelButton.current;
          (button ?? runHeader.current)?.focus();
        }}
      />
    )}
    </>
  );
}
