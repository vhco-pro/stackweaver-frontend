// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { runsApi, type LogChunk, type Run } from '@/api/client';
import { isLostApply } from '@/lib/lostApply';
import { getRunFromJsonApi } from '@/utils/jsonapi';
import { isCanceledRunStatus, isFinalRunStatus } from '@/utils/runStatus';
import type { StoredApplyResource } from '@/components/runs/applyOutputParsing';

const FINAL_DRAIN_MS = 30_000;
// Allow the server's 90-second diagnostic window to close after cancellation.
const CANCELED_APPLY_DRAIN_MS = 120_000;
// The archive sweep waits two minutes and runs once a minute. Allow time for the copy too.
const LOST_APPLY_DRAIN_MS = 240_000;

function canDrain(finalAt: number | undefined, drainMs = FINAL_DRAIN_MS) {
  return finalAt === undefined || Date.now() - finalAt < drainMs;
}

interface UseRunPollingOptions {
  runId: string | null;
  enabled?: boolean;
  pollInterval?: number;
  onStatusChange?: (run: Run) => void;
}

interface RunLog {
  text: string;
  offset: number;
  done: boolean;
}

/** Keep the assembled text and raw byte cursor together, so a failed read can retry the same tail. */
function useRunLog(
  queryKey: readonly unknown[],
  read: (offset: number, signal: AbortSignal) => Promise<LogChunk>,
  enabled: boolean,
  pollInterval: number,
  finalAt: number | undefined,
  drainMs = FINAL_DRAIN_MS,
) {
  const client = useQueryClient();
  return useQuery({
    queryKey,
    queryFn: async ({ signal }): Promise<RunLog> => {
      const previous = client.getQueryData<RunLog>(queryKey);
      if (previous?.done) return previous;
      const offset = previous?.offset ?? 0;
      const chunk = await read(offset, signal);
      return {
        text: (previous?.text ?? '') + chunk.text,
        offset: offset + chunk.bytes,
        done: chunk.done,
      };
    },
    enabled,
    refetchInterval: (query) => !query.state.data?.done && canDrain(finalAt, drainMs) ? pollInterval : false,
    refetchOnWindowFocus: false,
  });
}

function isMissing(error: unknown) {
  return (error as { status?: number } | null)?.status === 404;
}

export function useRunPolling({
  runId,
  enabled = true,
  pollInterval = 2000,
  onStatusChange,
}: UseRunPollingOptions) {
  const client = useQueryClient();
  const runKey = ['polled-run', runId];
  const active = !!runId && enabled;
  const runQuery = useQuery({
    queryKey: runKey,
    queryFn: async ({ signal }) => {
      const previous = client.getQueryData<Run>(runKey);
      const run = getRunFromJsonApi((await runsApi.get(runId!, signal)).data);
      if (!signal.aborted && previous && previous.status !== run.status) onStatusChange?.(run);
      return run;
    },
    enabled: active,
    refetchInterval: (query) => isFinalRunStatus(query.state.data?.status) ? false : pollInterval,
    // A lost apply is the one final run that can go on, when someone re-queues it from another page.
    refetchOnWindowFocus: (query) => query.state.data && isLostApply(query.state.data) ? 'always' : false,
  });
  const run = runQuery.data;
  const finalAt = isFinalRunStatus(run?.status) ? runQuery.dataUpdatedAt : undefined;
  const planned = run?.['status-timestamps']?.['planned-at'] !== undefined;
  const twoPhases = run?.operation === 'plan-and-apply' || run?.operation === 'destroy';
  const applyingAt = run?.['status-timestamps']?.['applying-at'];
  const applying = applyingAt !== undefined;
  const applied = run?.status === 'applied' || run?.status === 'post_apply_running' || run?.status === 'post_apply_completed';
  const planOperation = twoPhases || run?.operation === 'plan-only' || run?.operation === 'plan';

  const plan = useQuery({
    queryKey: ['run-plan-document', runId, planned],
    queryFn: async ({ signal }) => {
      try {
        return await runsApi.getPlanDocument(runId!, signal);
      } catch (error) {
        if (isMissing(error) && !planned) return null;
        throw error;
      }
    },
    enabled: active && (planned || finalAt !== undefined),
    refetchInterval: (query) => canDrain(finalAt) && query.state.status === 'error' ? pollInterval : false,
    refetchOnWindowFocus: false,
  });
  const planLog = useRunLog(
    ['run-plan-log', runId],
    (offset, signal) => runsApi.getPlanLogs(runId!, { offset, signal }),
    active && planOperation, pollInterval, finalAt,
  );
  const streamApply = twoPhases && (applying || applied || run.status === 'applying');
  const applyDrainMs = applying && run?.status === 'canceled' ? CANCELED_APPLY_DRAIN_MS : FINAL_DRAIN_MS;
  const applyLogDrainMs = streamApply && isLostApply(run) ? LOST_APPLY_DRAIN_MS : applyDrainMs;
  const streamOther = !planOperation && run?.status === 'errored';
  const applyLog = useRunLog(
    ['run-apply-log', runId, applyingAt],
    (offset, signal) => streamApply
      ? runsApi.getApplyLogs(runId!, { offset, signal })
      : runsApi.getLogs(runId!, { offset, signal }),
    active && (streamApply || streamOther), pollInterval, finalAt, applyLogDrainMs,
  );
  const applyLogDone = applyLog.data?.done === true;
  // Observe the last fetch even when it returns no new bytes, so the retry can appear.
  const applyLogFetching = applyLog.isFetching;
  const applySettled = (applied || finalAt !== undefined) && (!streamApply || applyLogDone);
  const apply = useQuery({
    // Each attempt has its own progress, and a final run starts a fresh result read.
    queryKey: ['run-apply-state', runId, applyingAt, finalAt !== undefined],
    queryFn: async ({ signal }) => {
      try {
        const response = await runsApi.getApply(runId!, signal);
        const resources = response['apply-resources'] as StoredApplyResource[] | undefined;
        // The API also sends counts derived from the plan before apply results exist.
        if (resources === undefined) return { state: null, settled: false };
        const summary = response['apply-summary'] as { additions: number; changes: number; destructions: number; failed: number } | undefined;
        const additions = response['resource-additions'] as number | undefined;
        const changes = response['resource-changes'] as number | undefined;
        const destructions = response['resource-destructions'] as number | undefined;
        const counts = summary ?? (additions !== undefined || changes !== undefined || destructions !== undefined
          ? { additions: additions ?? 0, changes: changes ?? 0, destructions: destructions ?? 0, failed: 0 }
          : undefined);
        return { state: { resources, summary: counts }, settled: applySettled };
      } catch (error) {
        if (isMissing(error) && !applying && !applied) return { state: null, settled: applySettled };
        throw error;
      }
    },
    enabled: active && twoPhases && (applying || applied || run.status === 'applying' || run.status === 'errored' || isCanceledRunStatus(run.status)),
    refetchInterval: (query) => {
      // The final status can arrive before progress derived from the log is complete.
      return canDrain(finalAt, applyDrainMs) && (!query.state.data?.settled || query.state.status === 'error') ? pollInterval : false;
    },
    refetchOnWindowFocus: false,
  });

  const output = plan.data?.output;
  const applyLogDrainExpired = !canDrain(finalAt, applyLogDrainMs);
  return {
    run: run ?? null,
    planOutput: output && !Array.isArray(output) && Object.keys(output).length > 0 ? output : null,
    protectedPlan: plan.data?.protectedPlan === true,
    canReadPlanValues: plan.data?.canReadValues === true,
    logs: applyLog.data?.text ?? null,
    planLogs: planLog.data?.text ?? null,
    applyState: apply.data?.state ?? null,
    applyLogComplete: applyLogDone || (applyLogDrainExpired && !applyLogFetching),
    applyLogDrainExpired,
    runQuery,
    plan,
    planLog,
    apply,
    applyLog,
    loading: runQuery.isLoading,
    refetch: () => { void runQuery.refetch(); },
  };
}
