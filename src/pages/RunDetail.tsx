// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// eslint-disable-next-line no-restricted-imports -- legitimate dependency-based effect
import { useEffect, useState, useRef, useMemo, type MouseEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useParams, Link } from 'react-router-dom';
import { runsApi } from '@/api/client';
import { getRunFromJsonApi } from '@/utils/jsonapi';
import { OutputViewer } from '@/components/runs/OutputViewer';
import { ProtectedPlanViewer } from '@/components/runs/ProtectedPlanViewer';
import { ApplyOutputViewer } from '@/components/runs/ApplyOutputViewer';
import { RunSourceDisplay } from '@/components/runs/RunSourceDisplay';
import { MetaChip } from '@/components/runs/MetaChip';
import { ConfigurationContent } from '@/components/runs/ConfigurationContent';
import { BrandIcon } from '@/components/brand/BrandIcon';
import { brandById } from '@/lib/brands';
import { UnifiedPhaseTimeline } from '@/components/runs/UnifiedPhaseTimeline';
import { PreparePhase } from '@/components/runs/PreparePhase';
import { usePreparation } from '@/hooks/usePreparation';
import { ToolName } from '@/components/workspace/WorkspacePreparation';
import { RunTaskStages } from '@/components/runs/RunTaskStages';
import { ProviderLockPanel } from '@/components/runs/ProviderLockPanel';
import { PlacementRecord, QueueReasonNotice } from '@/components/runners/PlacementRecord';
import { hasPlacement } from '@/lib/placement';
import { ErrorDisplay } from '@/components/runs/ErrorDisplay';
import { EndingApplyNotice, UndeliveredApplyNotice } from '@/components/runs/EndingApplyNotice';
import { KeptStateNotice } from '@/components/runs/KeptStates';
import { LostApplyRequeue } from '@/components/runs/LostApplyRequeue';
import { endingApplyFromPlacement } from '@/lib/endingApply';
import { isLostApply, missesAnApply, withoutRequeueAdvice } from '@/lib/lostApply';
import { WarningDisplay } from '@/components/runs/WarningDisplay';
import { RunOptionsNotice } from '@/components/runs/RunOptionsNotice';
import { useRunPolling } from '@/hooks/useRunPolling';
import { useRunDisplayPreferences } from '@/contexts/RunDisplayPreferencesContext';
import { TerminalOutput } from '@/components/runs/TerminalOutput';
import { Button } from '@/components/ui/button';
import { Surface } from '@/components/ui/surface';
import { GradientButton } from '@/components/ui/gradient-button';
import { ReadError } from '@/components/layout/ReadError';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import {
  X,
  Copy,
  Check,
  Loader2,
  XCircle,
  CheckCircle2,
} from 'lucide-react';
import { StatusBadge } from '@/components/runs/StatusBadge';
import { computeDisplayStatus } from '@/utils/runStatus';
import { apiErrorDetail, hasStatus } from '@/lib/apiError';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { dangerOutline } from '@/lib/surfaces';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { isRunSettled } from '@/lib/runSettled';
import { resolveApplyRows } from '@/components/runs/applyOutputParsing';
import { applyCounts } from '@/components/runs/phaseSummary';
import { runErrorPhase } from '@/components/runs/runErrorPhase';

const opentofuBrand = brandById('opentofu');
const protectedApplyLogHeader = 'OpenTofu apply started.\nProtected plan delivery\n';

export default function RunDetail() {
  const { runId, orgName, workspaceName } = useParams<{
    runId: string;
    orgName: string;
    workspaceName: string;
  }>();
  return <RunPage key={`${runId}/${orgName}/${workspaceName}`} runId={runId} orgName={orgName} workspaceName={workspaceName} />;
}

function RunPage({ runId, orgName, workspaceName }: { runId?: string; orgName?: string; workspaceName?: string }) {
  const queryClient = useQueryClient();
  const id = runId;
  const org = orgName;
  const wsName = workspaceName;
  // The run list this page was opened from, with its filter and search.
  const openedFrom = (useLocation().state as { runList?: string } | null)?.runList ?? '';
  const workspacePath = `/app/${org}/workspaces/${wsName}${openedFrom}`;
  const workspacesPath = org ? `/app/${org}/workspaces` : '/workspaces';
  const [cancelling, setCancelling] = useState(false);
  const [applying, setApplying] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [applyDialogOpen, setApplyDialogOpen] = useState(false);
  const [blockingRunID, setBlockingRunID] = useState<string>();
  const [sawActiveBlocker, setSawActiveBlocker] = useState(false);
  const [discardDialogOpen, setDiscardDialogOpen] = useState(false);
  const confirmationOpener = useRef<HTMLButtonElement>(null);
  const [openRawApply, setOpenRawApply] = useState(false);
  const runStatusRef = useRef<string | null>(null);
  const applyPhaseRef = useRef<HTMLDivElement | null>(null);
  const actionButtonsRef = useRef<HTMLDivElement | null>(null);
  const previousStatusRef = useRef<string | null>(null);
  const [isApplyStarting, setIsApplyStarting] = useState(false); // Track when apply button is clicked
  const [copiedRunId, setCopiedRunId] = useState(false);

  // Use real-time polling hook (TFE-like experience)
  // Poll more frequently during apply phase for better real-time updates
  const [pollInterval, setPollInterval] = useState(2000);
  
  const {
    run: polledRun,
    planOutput: polledPlanOutput,
    protectedPlan,
    canReadPlanValues,
    logs: polledLogs,
    planLogs: polledPlanLogs,
    applyState: polledApplyState,
    applyLogComplete,
    applyDrainExpired,
    loading: pollingLoading,
    runQuery,
    plan: planQuery,
    planLog: planLogQuery,
    apply: applyStateQuery,
    applyLog: applyLogQuery,
    refetch: refetchRun,
  } = useRunPolling({
    runId: id || null,
    enabled: !!id,
    pollInterval, // Dynamic polling interval based on run status
    onStatusChange: (updatedRun) => {
      runStatusRef.current = updatedRun.status;
      // The workspace page lists this run: going back must not show the status it had before.
      void queryClient.invalidateQueries({ queryKey: ['workspace-detail', orgName, workspaceName], refetchType: 'none' });
      void queryClient.invalidateQueries({ queryKey: ['workspace-runs'], refetchType: 'none' });
      // Show toast notification on status change: a run succeeds when it is applied, or planned
      // and finished (a plan-only run, or a plan with nothing to apply).
      const succeeded = updatedRun.status === 'applied' || updatedRun.status === 'planned_and_finished';
      if (succeeded) {
        toast.success(`${updatedRun.operation.charAt(0).toUpperCase() + updatedRun.operation.slice(1)} run completed`);
      } else if (updatedRun.status === 'errored') {
        toast.error('Run failed');
      }
    },
  });

  // Use polled data if available
  const run = polledRun;
  const planOutput = polledPlanOutput;
  const driftCount = planOutput?.resource_drift_count;
  const refreshDriftCount = run?.['refresh-only'] && typeof driftCount === 'number' && driftCount > 0 ? driftCount : 0;
  const planVersion = planOutput?.terraform_version;
  const engineVersion = run?.engine_version ?? (typeof planVersion === 'string' ? planVersion : undefined);
  const runLogs = polledLogs;
  const planLogs = polledPlanLogs;
  const loading = pollingLoading;

  // Fetch run outputs from state (TFE-aligned) when apply completes. 404 falls back to log parsing in ApplyOutputViewer.
  const outputsQuery = useQuery({
    queryKey: ['run-outputs', id],
    queryFn: async () => {
      try {
        return await runsApi.getOutputs(id!);
      } catch (e: unknown) {
        // A run whose apply saved no state has no outputs. React Query refuses undefined data.
        if ((e as { status?: number })?.status === 404) return null;
        throw e;
      }
    },
    enabled: !!id && run?.status === 'applied' && run?.operation === 'plan-and-apply',
  });

  // Where the run's latest attempt ran, and why it waits on a hosted pool (#933, AC56, AC77). The
  // record changes when a phase is placed, so it polls while the run is still moving.
  const runSettled = isRunSettled(run);
  const placementQuery = useQuery({
    queryKey: ['run-placement', id, runSettled],
    queryFn: () => runsApi.getPlacement(id!),
    enabled: !!id && !!run,
    // A run that is over can still hold its workspace, until its apply has reported or its time is up. A read
    // that failed says nothing of that, so it is tried again too.
    refetchInterval: query => (!runSettled ? 3000 : query.state.status === 'error' || endingApplyFromPlacement(query.state.data) ? 10_000 : false),
  });

  const blockingRunQuery = useQuery({
    queryKey: ['saved-plan-blocker', id, blockingRunID],
    queryFn: async ({ signal }) => {
      try {
        return getRunFromJsonApi((await runsApi.get(blockingRunID!, signal)).data);
      } catch (err: unknown) {
        if (hasStatus(err, 404)) return null;
        throw err;
      }
    },
    enabled: !!blockingRunID && run?.status === 'planned_and_saved',
    refetchInterval: ({ state: { data } }) => data === null || isRunSettled(data) ? false : 2000,
  });
  const blockingRun = blockingRunQuery.data;
  const blockerEnded = blockingRun === null || isRunSettled(blockingRun);
  if (!sawActiveBlocker && blockingRunQuery.isFetchedAfterMount && blockingRunQuery.isSuccess && blockingRun && !blockerEnded) {
    setSawActiveBlocker(true);
  }
  // An apply that started can leave a protected state mutation unsettled after the run ends.
  const blockerMayNeedRecovery = blockingRun?.['status-timestamps']?.['applying-at'] !== undefined
    && (blockingRun.status === 'canceled' || blockingRun.status === 'force_canceled' || blockingRun.status === 'errored');
  const hideBlocker = sawActiveBlocker && blockerEnded && !blockerMayNeedRecovery;

  const preparation = usePreparation(run?.preparation_id, runSettled).data;
  // Only a preparation that succeeded lets a plan start.
  const prepareFailed = !!preparation && preparation.status !== 'completed' && runSettled && !run?.['status-timestamps']?.['planned-at'];

  const runOutputs = outputsQuery.data;
  const placement = placementQuery.data;
  const blocker = placement?.blocked_by_run;
  const endingApply = endingApplyFromPlacement(placement);
  // The API refuses a re-queue while the run's lost apply may still be at work.
  const mayRequeue = placement !== undefined && endingApply?.run_id !== run?.id;
  const queueNotice = placement?.queue_reason === 'workspace_queue' && run?.status !== 'pending' ? undefined : placement;
  const imagePullFailure = run?.status === 'errored' ? placement?.image_pull : undefined;
  const errorPlacement = run ? runErrorPhase(run) : null;
  const applySucceeded = run?.status === 'applied';
  const applyFailed = errorPlacement?.phase === 'apply';
  const applyCanceled = (run?.status === 'canceled' || run?.status === 'force_canceled')
    && run['status-timestamps']?.['applying-at'] !== undefined;
  const { rows: applyRows, allErrorsOnRows, hasDiagnostics: hasApplyDiagnostics } = useMemo(() => resolveApplyRows({
    plan: planOutput, stored: polledApplyState?.resources, logs: runLogs ?? '',
    logsComplete: applyLogComplete, isApplied: applySucceeded, isFailed: applyFailed, isCancelled: applyCanceled,
  }), [planOutput, polledApplyState, runLogs, applyLogComplete, applySucceeded, applyFailed, applyCanceled]);


  // Adjust polling frequency based on run status - poll faster (750ms) during the
  // apply phase for real-time resource updates, 2s otherwise. Derived during render
  // and synced (the hook consumes pollInterval, so it can't be a plain derivation);
  // the `!==` guard makes it converge.
  const desiredPollInterval = run?.status === 'applying' ? 750 : 2000;
  if (pollInterval !== desiredPollInterval) {
    setPollInterval(desiredPollInterval);
  }

  // Get user preferences for run display
  const { preferences: runDisplayPrefs } = useRunDisplayPreferences();
  const preferenceShowTerminal = runDisplayPrefs.showTerminalDuringPlanning;

  // Local state to track terminal view (can override preference)
  const [showTerminalView, setShowTerminalView] = useState<boolean>(preferenceShowTerminal);

  // Sync with the preference when it changes (but allow a local override in between)
  // - during-render reset keyed on the previous preference value.
  const [prevPreferenceShowTerminal, setPrevPreferenceShowTerminal] = useState(preferenceShowTerminal);
  if (preferenceShowTerminal !== prevPreferenceShowTerminal) {
    setPrevPreferenceShowTerminal(preferenceShowTerminal);
    setShowTerminalView(preferenceShowTerminal);
  }

  // Plan-phase logs are streamed incrementally by useRunPolling (per-phase byte offset +
  // append), live during planning and persisted on reload, so there's no separate poll here.
  const displayPlanLogs = planLogs || '';

  // Check if plan has changes (add/change/destroy/outputs) - used for apply button and "No changes" message
  const planHasChanges = useMemo(() => {
    if (!planOutput) return false;
    // The plan resource's own answer, the API's change predicate, when it rode along.
    if (planOutput['has-changes'] === true) return true;
    // Summary counts from API (hyphenated) or stored plan (PascalCase)
    const add = (planOutput['resource-additions'] as number) ?? (planOutput.AddCount as number) ?? 0;
    const change = (planOutput['resource-changes'] as number) ?? (planOutput.ChangeCount as number) ?? 0;
    const destroy = (planOutput['resource-destructions'] as number) ?? (planOutput.DestroyCount as number) ?? 0;
    if (add > 0 || change > 0 || destroy > 0) return true;
    // Fallback: derive from resource_changes array
    // A resource a moved block renames or an import block brings in has only no-op actions, yet
    // applying it changes the state.
    const resourceChanges = (planOutput.resource_changes as Array<{ address?: string; previous_address?: string; change?: { actions?: string[]; importing?: object } }>) ?? [];
    const hasResourceChanges = resourceChanges.some(resource => {
      const actions = resource.change?.actions ?? [];
      if (actions.length > 0 && !actions.every(a => a === 'no-op')) return true;
      if (resource.previous_address && resource.address && resource.previous_address !== resource.address) return true;
      return resource.change?.importing != null && typeof resource.change.importing === 'object';
    });
    if (hasResourceChanges) return true;
    // Check for output changes
    const outputChangeCount = (planOutput.OutputChangeCount as number) ?? 0;
    if (outputChangeCount > 0) return true;
    // Fallback: derive from output_changes map
    const outputChanges = planOutput.output_changes as Record<string, { actions?: string[] }> | undefined;
    if (outputChanges && typeof outputChanges === 'object') {
      return Object.values(outputChanges).some(change => {
        const actions = change?.actions ?? [];
        return actions.length > 0 && !actions.every(a => a === 'no-op');
      });
    }
    return false;
  }, [planOutput]);

  // Note: For plan-and-apply runs, the polling hook handles fetching both plan output and apply logs for the same run

  // Once the server stops offering confirmation, its status takes over from the optimistic apply.
  if (run && run.actions?.['is-confirmable'] !== true && isApplyStarting) {
    setIsApplyStarting(false);
  }

  // Update ref when run status changes
  useEffect(() => {
    if (run) {
      runStatusRef.current = run.status;

      // Auto-scroll to action buttons when plan completes
      if (run.operation === 'plan-and-apply' &&
        previousStatusRef.current !== 'planned' &&
        run.status === 'planned' &&
        actionButtonsRef.current) {
        // Small delay to ensure DOM is updated
        setTimeout(() => {
          actionButtonsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 300);
      }

      // Auto-scroll to apply phase when it starts (status changes from 'planned' to 'applying')
      if (run.operation === 'plan-and-apply' &&
        previousStatusRef.current === 'planned' &&
        run.status === 'applying' &&
        applyPhaseRef.current) {
        // Small delay to ensure DOM is updated
        setTimeout(() => {
          applyPhaseRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 100);
      }

      previousStatusRef.current = run.status;
    }
  }, [run]);

  const handleCancel = async () => {
    if (!run || !id) return;

    // The API says which runs it cancels: queued, planning, applying, or waiting on run tasks.
    if (run.actions?.['is-cancelable'] !== true) {
      toast.error('Run cannot be cancelled in current state');
      return;
    }

    setCancelling(true);
    try {
      await runsApi.cancel(id);
      toast.success('Run cancelled successfully');
      // Refetch run to get updated status (polling hook will pick it up on next poll)
      refetchRun();
    } catch (err: unknown) {
      console.error('Failed to cancel run:', err);
      toast.error(apiErrorDetail(err, 'Failed to cancel run'));
    } finally {
      setCancelling(false);
    }
  };

  // Compute display status using unified utility
  // Handles optimistic update for "Applying" state when apply button is clicked
  // This is the authoritative computation - planOutput is the source of truth for hasChanges
  const displayStatus = useMemo(() => {
    if (!run) return 'pending';

    // Optimistic update: show "Applying" immediately when apply is starting
    if (run.operation === 'plan-and-apply' && (isApplyStarting || run.status === 'applying')) {
      return 'applying';
    }

    // Compute has-changes from plan output (source of truth)
    let hasChanges: boolean | undefined;
    if (planOutput) {
      if ('has-changes' in planOutput) {
        hasChanges = planOutput['has-changes'] as boolean;
      } else {
        // Summary counts (destroy plans have resource-destructions / DestroyCount)
        const add = (planOutput['resource-additions'] as number) ?? (planOutput.AddCount as number) ?? 0;
        const change = (planOutput['resource-changes'] as number) ?? (planOutput.ChangeCount as number) ?? 0;
        const destroy = (planOutput['resource-destructions'] as number) ?? (planOutput.DestroyCount as number) ?? 0;
        if (add > 0 || change > 0 || destroy > 0) {
          hasChanges = true;
        } else {
          const resourceChanges = (planOutput.resource_changes as Array<{ change?: { actions?: string[] } }>) ?? [];
          hasChanges = resourceChanges.some(resource => {
            const actions = resource.change?.actions ?? [];
            return actions.length > 0 && !actions.every(a => a === 'no-op');
          });
        }
      }
    } else {
      hasChanges = run['has-changes'];
    }

    return computeDisplayStatus({
      status: run.status,
      operation: run.operation,
      planOnly: run.plan_only,
      hasChanges,
      isConfirmable: run.actions?.['is-confirmable'],
    });
  }, [run, planOutput, isApplyStarting]);

  const formatTimeAgo = (dateString: string): string => {
    const date = new Date(dateString);
    const now = new Date();
    const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);

    if (diffInSeconds < 60) return 'just now';
    if (diffInSeconds < 3600) return `${Math.floor(diffInSeconds / 60)}m ago`;
    if (diffInSeconds < 86400) return `${Math.floor(diffInSeconds / 3600)}h ago`;
    if (diffInSeconds < 604800) return `${Math.floor(diffInSeconds / 86400)}d ago`;
    return date.toLocaleDateString();
  };

  if (loading) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <div className="text-center space-y-4">
          <Loader2 className="h-8 w-8 animate-spin mx-auto text-muted-foreground" />
          <p className="text-muted-foreground">Loading run details...</p>
        </div>
      </div>
    );
  }

  if (!run && runQuery.isError && (runQuery.error as { status?: number })?.status !== 404) {
    return <ReadError message="Could not load run" retry={refetchRun} fetching={runQuery.isFetching} />;
  }

  if (!run) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <Surface variant="panel" glow="none" className="text-center space-y-4 p-12">
          <h3 className="text-2xl font-semibold mb-2">Run not found</h3>
          <p className="text-muted-foreground mb-6">
            The run you're looking for doesn't exist or you don't have access to it.
          </p>
          <Button variant="outline" asChild>
            <Link to={workspacesPath}>Back to Workspaces</Link>
          </Button>
        </Surface>
      </div>
    );
  }

  // The run's actions say what its status accepts and its permissions what the caller may do
  // (TFE run actions and permissions); a button shows when both allow it.
  const canCancel = run.actions?.['is-cancelable'] === true && run.permissions?.['can-cancel'] !== false;

  // A plan waiting for its confirmation. A plan with nothing to apply is planned_and_finished
  // and never confirmable.
  // The API decides whether the plan can be confirmed (is-confirmable), with the same change
  // predicate the plan's completion used, so the button does not second-guess it.
  const canApply = run.actions?.['is-confirmable'] === true && run.permissions?.['can-apply'] === true;
  const confirmable = run.actions?.['is-confirmable'] === true;
  const savedPlan = run.status === 'planned_and_saved';
  const warnsOfMissedApply = confirmable && missesAnApply(run.status_detail);
  const showStatusDetail = run.status_detail && !warnsOfMissedApply && (confirmable || run.status === 'discarded');
  const planDeadline = savedPlan || confirmable || run.status === 'post_plan_running' ? run.plan_expires_at : undefined;

  // Saved plans can be discarded even before the API supports confirming them.
  const canDiscard = (savedPlan || confirmable)
    && run.actions?.['is-discardable'] === true
    && run.permissions?.['can-discard'] === true;

  const handleApplyClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (!run || !id || applying) return;
    confirmationOpener.current = event.currentTarget;
    setApplyDialogOpen(true);
  };

  const restoreConfirmationFocus = (event: Event) => {
    const opener = confirmationOpener.current;
    if (opener?.isConnected && !opener.disabled) {
      event.preventDefault();
      opener.focus();
    }
  };

  const handleApply = () => {
    if (!run || !id || applying) return;

    setApplyDialogOpen(false);
    setBlockingRunID(undefined);
    setSawActiveBlocker(false);
    setApplying(true);
    setIsApplyStarting(true); // Mark that apply is starting

    void runsApi.apply(id)
      .then((applyRunRes) => {
        const updatedRun = getRunFromJsonApi(applyRunRes.data);
        toast.success(run.operation === 'destroy' ? 'Destroy phase started' : 'Apply phase started');

        if (updatedRun.status === 'applying' || updatedRun.status === 'pre_apply_running') {
          setIsApplyStarting(false);
        }

        // Refetch to get updated status (polling hook will pick it up on next poll)
        refetchRun();
        // Immediately scroll to apply phase
        setTimeout(() => {
          applyPhaseRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 100);
      })
      .catch((err: unknown) => {
        if (savedPlan && hasStatus(err, 409) && 'errorMeta' in err && err.errorMeta && typeof err.errorMeta === 'object'
          && 'blocking-run-id' in err.errorMeta && typeof err.errorMeta['blocking-run-id'] === 'string') {
          setBlockingRunID(err.errorMeta['blocking-run-id']);
        }
        console.error('Applying run:', err);
        toast.error(apiErrorDetail(err, 'Could not apply run'));
        refetchRun();
        setIsApplyStarting(false); // Clear flag on error
      })
      .finally(() => {
        setApplying(false);
      });
  };

  const handleDiscardClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (!run || !id || discarding) return;
    confirmationOpener.current = event.currentTarget;
    setDiscardDialogOpen(true);
  };

  const handleDiscard = () => {
    if (!run || !id || discarding) return;

    setDiscardDialogOpen(false);
    setDiscarding(true);
    void runsApi.discard(id)
      .then(() => {
        toast.success('Plan discarded successfully');
        // Refetch run to get updated status (polling hook will pick it up on next poll)
        refetchRun();
      })
      .catch((err: unknown) => {
        console.error('Discarding plan:', err);
        toast.error(apiErrorDetail(err, 'Could not discard plan'));
      })
      .finally(() => {
        setDiscarding(false);
      });
  };

  if (!run || !run.id) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <div className="text-center space-y-4">
          <Loader2 className="h-8 w-8 animate-spin mx-auto text-primary" />
          <p className="text-muted-foreground">Loading run...</p>
        </div>
      </div>
    );
  }

  const finishedApply = run.status === 'applied' || run.status === 'post_apply_running' || run.status === 'post_apply_completed';
  const storedSummary = polledApplyState?.summary;
  const storedCounts = storedSummary && {
    add: storedSummary.additions, change: storedSummary.changes, destroy: storedSummary.destructions,
  };
  const phaseSummary = applyFailed || finishedApply ? applyCounts(applyRows, applyFailed) ?? storedCounts : undefined;
  const applyOutputReady = !!polledApplyState || (!!planOutput && applyLogQuery.data?.done === true);
  // Protected apply logs can arrive before the plan, which has a separate access check.
  const publicApplyLog = !!runLogs && (runLogs.startsWith(protectedApplyLogHeader)
    || (!applyLogQuery.data?.done && protectedApplyLogHeader.startsWith(runLogs)));
  const platformError = imagePullFailure || (mayRequeue ? run.error_message : withoutRequeueAdvice(run.error_message));
  const applyError = applyFailed
    ? imagePullFailure || (hasApplyDiagnostics ? runLogs : platformError || runLogs)
    : undefined;

  return (
    <Page>
      {([
        ['run', runQuery],
        ['plan output', planQuery],
        ['plan log', planLogQuery],
        ['apply state', applyStateQuery],
        ['apply log', applyLogQuery],
        ['run outputs', outputsQuery],
        ['run placement', placementQuery],
      ] as const).map(([name, query]) => query.isError && (
        <ReadError
          key={name}
          message={(name === 'run outputs' && query.error.message) || `Could not load ${name}`}
          retry={() => { void query.refetch(); }}
          fetching={query.isFetching}
        />
      ))}
      {/* Breadcrumb */}
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground wrap-anywhere">
        {org && wsName ? (
          <>
            <span>{org}</span>
            <span>/</span>
            <Link to={workspacePath} className="touch-target hover:text-foreground transition-colors">
              {wsName}
            </Link>
            <span>/</span>
            <span className="text-foreground font-medium">{run.id}</span>
          </>
        ) : (
          <>
            <Link to={workspacesPath} className="touch-target hover:text-foreground transition-colors">
              Workspaces
            </Link>
            <span>/</span>
            <span className="text-foreground font-medium">{run.id}</span>
          </>
        )}
      </div>

      <PageHeader
        backTo={org && wsName ? { to: workspacePath, label: 'Back to workspace' } : undefined}
        title={
          run.operation === 'plan-and-apply' ? 'Plan and Apply' :
            run.operation === 'plan-only' ? 'Plan Only' :
              run.operation === 'destroy' ? 'Destroy' :
                run.operation.charAt(0).toUpperCase() + run.operation.slice(1)
        }
        subtitle={
          <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
            {run.status === 'pending' && (run['position-in-queue'] ?? 0) > 0
              ? <StatusBadge status="pending" label={`Queued (${run['position-in-queue']})`} />
              : <StatusBadge status={displayStatus} />}
            <span className="text-xs sm:text-sm text-muted-foreground">
              {formatTimeAgo(run.created_at)}
            </span>
          </div>
        }
        stats={
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <RunSourceDisplay run={run} className="contents" />
            <ConfigurationContent configurationVersionId={run.configuration_version_id} />
            {preparation && <MetaChip><ToolName id={preparation.tool} /></MetaChip>}
            {engineVersion && (
              <MetaChip
                title={`OpenTofu v${engineVersion}`}
                icon={opentofuBrand ? <BrandIcon brand={opentofuBrand} className="text-sm" /> : undefined}
              >
                v{engineVersion}
              </MetaChip>
            )}
            {/* The launcher that ran it; opens the placement record once the run was placed */}
            {(run.runner_name || hasPlacement(placement)) && (
              <PlacementRecord placement={placement} runnerName={run.runner_name || undefined} />
            )}
            <ProviderLockPanel runId={run.id} status={run.status} />
            <MetaChip
              className="max-sm:h-11"
              trailing={<button
                onClick={() => {
                  void (async () => {
                    try {
                      await navigator.clipboard.writeText(run.id);
                      setCopiedRunId(true);
                      toast.success('Run ID copied to clipboard');
                      setTimeout(() => setCopiedRunId(false), 2000);
                    } catch {
                      toast.error('Failed to copy run ID');
                    }
                  })();
                }}
                className="touch-target inline-flex shrink-0 items-center justify-center rounded-full p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground max-sm:h-11 max-sm:w-11"
                title="Copy run ID"
                aria-label="Copy run ID"
              >
                {copiedRunId ? (
                  <Check className="h-3 w-3 text-green-500" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
              </button>}
            >
              <span className="font-mono">{run.id}</span>
            </MetaChip>
          </div>
        }
        actions={
          canCancel && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => { void handleCancel(); }}
              disabled={cancelling}
              aria-label="Cancel run"
              className={cn(dangerOutline, 'shrink-0 whitespace-nowrap max-sm:min-w-11')}
            >
              {cancelling ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  <span className="hidden sm:inline">Cancelling...</span>
                  <span className="sm:hidden">...</span>
                </>
              ) : (
                <>
                  <X className="h-4 w-4 sm:mr-2" />
                  <span className="hidden sm:inline">Cancel Run</span>
                </>
              )}
            </Button>
          )
        }
      />

      {/* Unified Timeline and Content */}
      <div className="flex-1 min-w-0 space-y-6 overflow-hidden">
        {/* Warnings Banner */}
        <WarningDisplay
          planOutput={planOutput}
          planLogs={displayPlanLogs}
        />

        {/* Unified Phase Timeline */}
        {/* Run-task stage gates (renders nothing for runs without task stages) */}
        {id && <RunTaskStages runId={id} runStatus={run.status} />}

        {endingApply && (
          <EndingApplyNotice
            apply={endingApply}
            runPath={endingApply.run_id === run.id ? undefined : `/app/${orgName}/workspaces/${workspaceName}/runs/${endingApply.run_id}`}
            onForced={endingApply.run_id === run.id && run.actions?.['is-force-cancelable'] && run.permissions?.['can-force-cancel']
              ? () => { refetchRun(); void placementQuery.refetch(); }
              : undefined}
          />
        )}
        {!runSettled && !endingApply && (
          <QueueReasonNotice
            placement={queueNotice}
            blockerHref={blocker ? `/app/${orgName}/workspaces/${workspaceName}/runs/${blocker}` : undefined}
            runsAhead={run['position-in-queue']}
          />
        )}

        {/* A plan never writes state, so only a run that applies can have one kept. */}
        {!run.plan_only && run.operation !== 'plan-only' && run.workspace_id && (
          <KeptStateNotice runId={run.id} workspaceId={run.workspace_id} settled={runSettled} />
        )}
        {warnsOfMissedApply && run.status_detail && <UndeliveredApplyNotice detail={run.status_detail} />}
        <div role="status" className={savedPlan || showStatusDetail || planDeadline ? undefined : 'sr-only'}>
          {confirmable && !showStatusDetail && <p className="sr-only">Plan is ready and waiting for approval.</p>}
          {(savedPlan || showStatusDetail || planDeadline) && (
            <Surface className="space-y-1 px-4 py-3 text-sm">
              {savedPlan && <p>This saved plan leaves the workspace free until you confirm it.</p>}
              {showStatusDetail && <p>{run.status_detail}</p>}
              {planDeadline && (
                <p>Plan expires <time dateTime={planDeadline}>{new Date(planDeadline).toLocaleString()}</time>.</p>
              )}
              {savedPlan && blockingRunID && !hideBlocker && orgName && workspaceName && (
                <p>
                  Confirmation was blocked by run{' '}
                  <Link
                    className="underline"
                    to={`/app/${encodeURIComponent(orgName)}/workspaces/${encodeURIComponent(workspaceName)}/runs/${encodeURIComponent(blockingRunID)}`}
                  >
                    {blockingRunID}
                  </Link>.
                </p>
              )}
            </Surface>
          )}
        </div>
        <RunOptionsNotice run={run} planOutput={planOutput ?? undefined} />

        <UnifiedPhaseTimeline
          run={run}
          planOutput={planOutput}
          applyOutput={runLogs || null}
          planOutputLoading={planQuery.isLoading}
          applyOutputLoading={applyLogQuery.isLoading}
          isApplyStarting={isApplyStarting}
          canApply={canApply}
          canDiscard={canDiscard}
          onApplyClick={handleApplyClick}
          onDiscardClick={handleDiscardClick}
          applying={applying}
          discarding={discarding}
          actionButtonsRef={actionButtonsRef}
          applyPhaseRef={applyPhaseRef}
          planHasChanges={planHasChanges}
          preparePhase={run.preparation_id && <PreparePhase preparationId={run.preparation_id} runSettled={runSettled} />}
          prepareFailed={prepareFailed}
          applySummary={phaseSummary}
          onApplyCollapse={() => { setOpenRawApply(false); }}
          collapsedApplyContent={applyError && errorPlacement ? (expand) => (
            <ErrorDisplay
              logs={applyError}
              title={errorPlacement.title}
              collapsed
              trace={runLogs ?? ''}
              publicLog={publicApplyLog}
              onViewRawOutput={runLogs?.trim() ? () => { setOpenRawApply(true); expand(); } : undefined}
            />
          ) : undefined}
          children={{
            planPhaseContent: prepareFailed ? <p className="text-sm text-muted-foreground">Not started.</p> : (
              <>
                {/* Show cancelled indicator when plan was cancelled before completion */}
                {(run.status === 'canceled' || run.status === 'force_canceled') && !run['status-timestamps']?.['planned-at'] && (
                  <div className="border rounded-lg p-8 text-center text-muted-foreground">
                    <XCircle className="h-12 w-12 mx-auto mb-3 text-gray-400" />
                    <p className="text-lg font-medium mb-1">Plan Cancelled</p>
                    <p className="text-sm">The plan operation was cancelled before completion.</p>
                  </div>
                )}
                {run.status === 'discarded' && !run['status-timestamps']?.['planned-at'] && (
                  <div className="border rounded-lg p-8 text-center text-muted-foreground">
                    <XCircle className="h-12 w-12 mx-auto mb-3 text-gray-400" />
                    <p className="text-lg font-medium mb-1">Run Discarded</p>
                    <p className="text-sm">The run was discarded before it started planning.</p>
                  </div>
                )}
                {/* Show terminal view when planning and terminal view enabled, otherwise show spinner */}
                {run.status === 'planning' && !planOutput && showTerminalView && displayPlanLogs ? (
                  <TerminalOutput content={displayPlanLogs} isStreaming={true} />
                ) : (run.status === 'pending' || run.status === 'planning') && !planOutput ? (
                  <div className="border rounded-lg p-8 text-center text-muted-foreground">
                    <Loader2 className={cn("h-6 w-6 animate-spin mx-auto mb-2", run.status === 'planning' ? "text-blue-500" : "text-muted-foreground")} />
                    <p>{run.status === 'pending' ? 'Waiting to start...' : 'Planning in progress...'}</p>
                  </div>
                ) : null}
                {/* The plan phase shows why a run errored before any apply started, including after its plan finished */}
                {errorPlacement?.phase === 'plan' && (platformError || planLogs || runLogs) && (
                  <ErrorDisplay logs={platformError || planLogs || runLogs || ''} title={errorPlacement.title} />
                )}
                {/* Hide OutputViewer if plan failed (no planned-at timestamp) to avoid showing "No changes detected" alongside errors */}
                {/* Only show plan output/no changes message when plan has actually completed (has planned-at timestamp) */}
                {/* This ensures we don't show "No changes detected" while plan is still pending/planning */}
                {run['status-timestamps']?.['planned-at'] && !(run.status === 'errored' && !run['status-timestamps']?.['planned-at']) && (
                  planOutput ? (
                    protectedPlan && id ? (
                      <ProtectedPlanViewer
                        key={id}
                        runId={id}
                        summary={planOutput}
                        canReadValues={canReadPlanValues}
                        refreshDriftCount={refreshDriftCount}
                        confirmable={confirmable}
                      />
                    ) : <OutputViewer
                      data={planOutput}
                      refreshDriftCount={refreshDriftCount}
                      confirmable={confirmable}
                      showJsonViewer={true}
                      title="OpenTofu Plan"
                      logs={displayPlanLogs || undefined}
                      runId={id || undefined}
                    />
                  ) : planQuery.isSuccess && !run.error_message && !runLogs ? (
                    <div className="border rounded-lg p-8 text-center text-muted-foreground">
                      <CheckCircle2 className="h-12 w-12 mx-auto mb-3 opacity-50" />
                      <p className="font-medium">No changes detected</p>
                      <p className="text-sm mt-1">This plan would make no changes to your infrastructure.</p>
                    </div>
                  ) : null
                )}
                {run['status-timestamps']?.['planned-at'] && !planOutput && planQuery.isLoading && (
                  <div className="border rounded-lg p-8 text-center text-muted-foreground">
                    <Loader2 className="h-6 w-6 animate-spin mx-auto mb-2" />
                    <p>Loading plan output...</p>
                  </div>
                )}
              </>
            ),
            applyPhaseContent: (
              <>
                {/* Show cancelled indicator when apply/destroy was cancelled during execution */}
                {(run.status === 'canceled' || run.status === 'force_canceled') && run['status-timestamps']?.['applying-at'] && (
                  <div className="border rounded-lg p-8 text-center text-muted-foreground">
                    <XCircle className="h-12 w-12 mx-auto mb-3 text-gray-400" />
                    <p className="text-lg font-medium mb-1">{run.operation === 'destroy' ? 'Destroy Cancelled' : 'Apply Cancelled'}</p>
                    <p className="text-sm">The {run.operation === 'destroy' ? 'destroy' : 'apply'} operation was cancelled during execution.</p>
                  </div>
                )}
                {/* A lost apply is re-queued by a person, never on its own (decision 16) */}
                {id && isLostApply(run) && mayRequeue && <LostApplyRequeue runId={id} canApply={run.permissions?.['can-apply'] === true} onRequeued={() => { refetchRun(); }} />}
                {/* The apply phase shows why a run errored once its apply started */}
                {applyError && errorPlacement && (!allErrorsOnRows || imagePullFailure) && (
                  <ErrorDisplay logs={applyError} title={errorPlacement.title} trace={runLogs ?? ''} publicLog={publicApplyLog} />
                )}
                {/* Show ApplyOutputViewer if we have planOutput, runLogs, or applyState (for cancelled runs) */}
                {/* Only pass apply logs (runLogs) - never pass plan logs to ApplyOutputViewer */}
                {(planOutput || runLogs || polledApplyState) ? (
                  <ApplyOutputViewer
                    logs={runLogs || ''}
                    showJsonViewer={!applyLogQuery.isError || !!runLogs}
                    outputReady={applyOutputReady}
                    resourceReadFailed={planQuery.isError || applyStateQuery.isError || applyLogQuery.isError
                      || (applyDrainExpired && !applyOutputReady)}
                    planOutput={planOutput || undefined}
                    refreshedResourceCount={run.status === 'applied' ? refreshDriftCount : 0}
                    isApplied={applySucceeded}
                    isApplying={run.status === 'applying' || isApplyStarting}
                    isCancelled={(run.status === 'canceled' || run.status === 'force_canceled') && run['status-timestamps']?.['applying-at'] !== undefined}
                    isFailed={run.status === 'errored' && run['status-timestamps']?.['applying-at'] !== undefined}
                    applyState={polledApplyState || undefined}
                    runId={id || undefined}
                    runOutputs={runOutputs ?? undefined}
                    applyRows={applyRows}
                    openRawOutput={openRawApply}
                    onRawOutputChange={() => { setOpenRawApply(false); }}
                  />
                ) : !applyStateQuery.isError && !applyLogQuery.isError && (
                  <div className="border rounded-lg p-8 text-center text-muted-foreground">
                    {!applyDrainExpired && <Loader2 className="h-6 w-6 animate-spin mx-auto mb-2" />}
                    <p>{applyDrainExpired ? 'Apply resource results are unavailable.' : 'Loading apply output...'}</p>
                  </div>
                )}
              </>
            ),
          }}
        />
      </div>

      {/* Apply/Destroy Confirmation Dialog */}
      <Dialog open={applyDialogOpen} onOpenChange={setApplyDialogOpen}>
        <DialogContent onCloseAutoFocus={restoreConfirmationFocus}>
          <DialogHeader>
            <DialogTitle>{run?.operation === 'destroy' ? 'Confirm Destroy' : 'Apply Plan'}</DialogTitle>
            <DialogDescription>
              {run?.operation === 'destroy'
                ? 'Are you sure you want to destroy the planned resources? This action cannot be undone.'
                : run?.['refresh-only']
                  ? 'Applying this plan saves the refreshed values to the workspace state.'
                  : 'Are you sure you want to apply this plan? This will execute the infrastructure changes.'}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setApplyDialogOpen(false)}
              disabled={applying}
            >
              Cancel
            </Button>
            {/* Solid red confirms a destroy; an apply takes the gradient ring. */}
            {run?.operation === 'destroy' ? (
              <Button
                variant="destructive"
                onClick={() => { void handleApply(); }}
                disabled={applying}
              >
                {applying ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Destroying...
                  </>
                ) : (
                  'Confirm Destroy'
                )}
              </Button>
            ) : (
              <GradientButton
                ramp="app"
                className="w-auto px-4 py-2"
                onClick={() => { void handleApply(); }}
                disabled={applying}
              >
                {applying ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Applying...
                  </>
                ) : (
                  savedPlan ? 'Confirm & apply' : 'Apply Plan'
                )}
              </GradientButton>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Discard Plan Confirmation Dialog */}
      <Dialog open={discardDialogOpen} onOpenChange={setDiscardDialogOpen}>
        <DialogContent onCloseAutoFocus={restoreConfirmationFocus}>
          <DialogHeader>
            <DialogTitle>Discard Plan</DialogTitle>
            <DialogDescription>
              Are you sure you want to discard this plan? This will cancel the plan and allow you to make changes before creating a new plan.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDiscardDialogOpen(false)}
              disabled={discarding}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => { void handleDiscard(); }}
              disabled={discarding}
            >
              {discarding ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Discarding...
                </>
              ) : (
                'Discard Plan'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}

