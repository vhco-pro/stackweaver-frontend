// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { runsApi, type LogChunk, type Run } from '@/api/client';
import { getRunFromJsonApi } from '@/utils/jsonapi';
import { isCanceledRunStatus, isFinalRunStatus } from '@/utils/runStatus';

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
  settled: boolean;
}

// Allow the server's 90-second diagnostic window to close. Older or empty
// apply streams may never send an end marker.
const canceledApplyTailWait = 120_000;

/** Keep the assembled text and raw byte cursor together, so a failed read can retry the same tail. */
function useRunLog(
  queryKey: readonly unknown[],
  read: (offset: number) => Promise<LogChunk>,
  enabled: boolean,
  pollInterval: number,
  finalAt: number | undefined,
  tailWait = 0,
) {
  const client = useQueryClient();
  return useQuery({
    queryKey,
    queryFn: async (): Promise<RunLog> => {
      const previous = client.getQueryData<RunLog>(queryKey);
      if (previous?.done) return previous;
      const offset = previous?.offset ?? 0;
      const settled = finalAt !== undefined && Date.now() >= finalAt + tailWait;
      const chunk = await read(offset);
      return {
        text: (previous?.text ?? '') + chunk.text,
        offset: offset + chunk.bytes,
        done: chunk.done,
        settled,
      };
    },
    enabled,
    refetchInterval: (query) => {
      if (query.state.data?.done || query.state.data?.settled) return false;
      // If the final read or a read during the diagnostic wait fails, the page offers a retry.
      if (finalAt !== undefined && query.state.errorUpdatedAt >= finalAt) return false;
      return pollInterval;
    },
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
      const run = getRunFromJsonApi((await runsApi.get(runId!)).data);
      if (!signal.aborted && previous && previous.status !== run.status) onStatusChange?.(run);
      return run;
    },
    enabled: active,
    refetchInterval: (query) => isFinalRunStatus(query.state.data?.status) ? false : pollInterval,
    refetchOnWindowFocus: false,
  });
  const run = runQuery.data;
  const finalAt = isFinalRunStatus(run?.status) ? runQuery.dataUpdatedAt : undefined;
  const planned = run?.['status-timestamps']?.['planned-at'] !== undefined;
  const twoPhases = run?.operation === 'plan-and-apply' || run?.operation === 'destroy';
  const applying = run?.['status-timestamps']?.['applying-at'] !== undefined;
  const canceledDuringApply = applying && isCanceledRunStatus(run?.status);
  const planOperation = twoPhases || run?.operation === 'plan-only' || run?.operation === 'plan';

  const plan = useQuery({
    queryKey: ['run-plan-document', runId],
    queryFn: async () => {
      try {
        return await runsApi.getPlanDocument(runId!);
      } catch (error) {
        if (isMissing(error) && !planned) return null;
        throw error;
      }
    },
    enabled: active && (planned || finalAt !== undefined),
    refetchInterval: (query) => finalAt === undefined && query.state.status === 'error' ? pollInterval : false,
    refetchOnWindowFocus: false,
  });
  const planLog = useRunLog(
    ['run-plan-log', runId],
    (offset) => runsApi.getPlanLogs(runId!, { offset }),
    active && planOperation, pollInterval, finalAt,
  );
  const apply = useQuery({
    // The state read while the run applies names resources that have not finished. A key of its own reads
    // it again once the run has ended, and never shows the earlier one as the result.
    queryKey: ['run-apply-state', runId, finalAt === undefined ? 'applying' : 'final'],
    queryFn: async () => {
      try {
        const response = await runsApi.getApply(runId!);
        const resources = response['apply-resources'] as Array<{
          address: string;
          status: string;
          resource_id?: string;
          created_at?: string;
          action: string;
          error_message?: string;
          details?: string;
        }> | undefined;
        if (!resources) return null;
        const summary = response['apply-summary'] as { additions: number; changes: number; destructions: number; failed: number } | undefined;
        return { resources, summary: summary ?? {
          additions: (response['resource-additions'] as number | undefined) ?? 0,
          changes: (response['resource-changes'] as number | undefined) ?? 0,
          destructions: (response['resource-destructions'] as number | undefined) ?? 0,
          failed: 0,
        } };
      } catch (error) {
        if (isMissing(error) && !applying && run?.status !== 'applied') return null;
        throw error;
      }
    },
    enabled: active && twoPhases && (applying || run.status === 'applying' || run.status === 'applied' || run.status === 'errored' || isCanceledRunStatus(run.status)),
    refetchInterval: (query) => finalAt === undefined && query.state.status === 'error' ? pollInterval : false,
    refetchOnWindowFocus: false,
  });
  const applyLog = useRunLog(
    ['run-apply-log', runId, run?.['status-timestamps']?.['applying-at']],
    (offset) => twoPhases ? runsApi.getApplyLogs(runId!, { offset }) : runsApi.getLogs(runId!, { offset }),
    active && ((twoPhases && (run.status === 'applying' || run.status === 'applied' || canceledDuringApply)) || run?.status === 'errored'),
    pollInterval, finalAt, canceledDuringApply && run.status === 'canceled' ? canceledApplyTailWait : 0,
  );

  const output = plan.data?.output;
  return {
    run: run ?? null,
    planOutput: output && !Array.isArray(output) && Object.keys(output).length > 0 ? output : null,
    protectedPlan: plan.data?.protectedPlan === true,
    canReadPlanValues: plan.data?.canReadValues === true,
    logs: applyLog.data?.text ?? null,
    planLogs: planLog.data?.text ?? null,
    applyState: apply.data ?? null,
    runQuery,
    plan,
    planLog,
    apply,
    applyLog,
    loading: runQuery.isLoading,
    refetch: () => { void runQuery.refetch(); },
  };
}
