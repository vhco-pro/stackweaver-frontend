// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { Run } from '@/api/client';
import { getRunFromJsonApi, type JsonApiResource } from '@/utils/jsonapi';

// Run statuses that mean the run is still in progress (its duration is still
// growing). Shared by the WorkspaceDetail poll gate and the live-duration clock.
export const RUN_ACTIVE_STATUSES: readonly string[] = [
  'pending', 'planning', 'applying', 'pre_plan_running', 'pre_plan_completed', 'post_plan_running',
  'pre_apply_running', 'post_apply_running', 'post_apply_completed',
];

export function isRunActive(run: Pick<Run, 'status'>): boolean {
  return RUN_ACTIVE_STATUSES.includes(run.status);
}

/**
 * How often the workspace page refetches its runs: every 5 seconds while one is in progress, and
 * not at all once every run rests. A run waiting for confirmation rests too, even with auto-apply:
 * an auto-apply run goes from planning straight to applying, so one at planned waits for a person.
 */
export function workspaceRunsPollInterval(runs: ReadonlyArray<Pick<Run, 'status'>>): number | false {
  return runs.some(isRunActive) ? 5000 : false;
}

/** The status filters of a workspace's run list. */
export type RunStatusFilter = 'errored' | 'running' | 'on_hold' | 'success' | 'pending' | 'canceled';

const EXECUTING = ['planning', 'applying', 'pre_plan_running', 'post_plan_running', 'pre_apply_running', 'post_apply_running', 'post_apply_completed'];
const WAITING_FOR_CONFIRMATION = ['planned', 'planned_and_saved', 'post_plan_completed'];

/**
 * The run statuses behind each filter: errored; executing; on hold (queued, or a plan waiting for
 * its confirmation, which a plan-only run never does); a success (applied, or planned and finished:
 * a plan-only run or a plan with nothing to apply); and the two the menu adds, which hold every run
 * that carries that badge.
 */
export const RUN_FILTER_STATUSES: Record<RunStatusFilter, readonly string[]> = {
  errored: ['errored'],
  running: EXECUTING,
  on_hold: ['pending', 'pre_plan_completed', ...WAITING_FOR_CONFIRMATION],
  success: ['applied', 'planned_and_finished'],
  pending: ['pending', 'pre_plan_completed'],
  canceled: ['canceled', 'force_canceled'],
};

/** The run list an address asks for, in the same parameters as the Workspaces page. */
export function readRunList(params: URLSearchParams) {
  const status = params.get('status') ?? '';
  const page = Number(params.get('page'));
  return {
    q: params.get('q') ?? '',
    status: Object.hasOwn(RUN_FILTER_STATUSES, status) ? status as RunStatusFilter : 'all' as const,
    page: Number.isSafeInteger(page) && page >= 1 ? page : 1,
  };
}

/** Whether a run belongs in a status filter of the run list. */
export function runMatchesStatusFilter(run: Pick<Run, 'status'>, filter: RunStatusFilter): boolean {
  return RUN_FILTER_STATUSES[filter].includes(run.status);
}

/** Format a millisecond duration as a compact human string (e.g. "1m 5s", "2h 3m"). */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  if (minutes < 60) return `${minutes}m ${remainingSeconds}s`;
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return `${hours}h ${remainingMinutes}m`;
}

/**
 * Compute a run's elapsed duration string, or null when it can't be determined.
 *
 * `now` is passed in (rather than read via Date.now()) so this stays pure and
 * callable during render - for in-progress runs the caller supplies a ticking
 * clock (see useNow); for finished runs the end timestamp is used and `now` is
 * ignored.
 */
export function calculateRunDuration(run: Run, now: number): string | null {
  const statusTimestamps = run['status-timestamps'];

  // For plan-and-apply runs: from planning-at to applied-at (or now if still running)
  if (run.operation === 'plan-and-apply') {
    const planningAt = statusTimestamps?.['planning-at'] || run.started_at;
    const appliedAt = statusTimestamps?.['applied-at'] || run.completed_at;

    if (planningAt) {
      const startTime = new Date(planningAt).getTime();
      const endTime = appliedAt ? new Date(appliedAt).getTime() : now;
      if (endTime >= startTime) {
        return formatDuration(endTime - startTime);
      }
    }

    // Fallback: use started_at and completed_at if status-timestamps not available
    if (run.started_at) {
      const startTime = new Date(run.started_at).getTime();
      const endTime = run.completed_at ? new Date(run.completed_at).getTime() : now;
      if (endTime >= startTime) {
        return formatDuration(endTime - startTime);
      }
    }
  }

  // For plan-only runs: from planning-at to planned-at (or now if still running)
  if (run.operation === 'plan-only' || run.operation === 'plan') {
    const planningAt = statusTimestamps?.['planning-at'] || run.started_at;
    const plannedAt = statusTimestamps?.['planned-at'] || run.completed_at;

    if (planningAt) {
      const startTime = new Date(planningAt).getTime();
      const endTime = plannedAt ? new Date(plannedAt).getTime() : now;
      if (endTime >= startTime) {
        return formatDuration(endTime - startTime);
      }
    }

    // Fallback: use started_at and completed_at
    if (run.started_at) {
      const startTime = new Date(run.started_at).getTime();
      const endTime = run.completed_at ? new Date(run.completed_at).getTime() : now;
      if (endTime >= startTime) {
        return formatDuration(endTime - startTime);
      }
    }
  }

  // For destroy runs: TFE-compatible two-phase flow (same as plan-and-apply)
  if (run.operation === 'destroy') {
    const planningAt = statusTimestamps?.['planning-at'] || run.started_at;
    const appliedAt = statusTimestamps?.['applied-at'] || run.completed_at;

    if (planningAt) {
      const startTime = new Date(planningAt).getTime();
      const endTime = appliedAt ? new Date(appliedAt).getTime() : now;
      if (endTime >= startTime) {
        return formatDuration(endTime - startTime);
      }
    }

    // Fallback
    if (run.started_at) {
      const startTime = new Date(run.started_at).getTime();
      const endTime = run.completed_at ? new Date(run.completed_at).getTime() : now;
      if (endTime >= startTime) {
        return formatDuration(endTime - startTime);
      }
    }
  }

  return null;
}


/** Hide the duplicate apply row when its matching legacy plan-and-apply is in the page. */
export function listedRuns(resources: JsonApiResource[]) {
  const runs = resources.map(getRunFromJsonApi);
  const visible = runs.filter((run) => run.operation !== 'apply' || !run.configuration_version_id ||
    !runs.some((candidate) => candidate.operation === 'plan-and-apply' &&
      candidate.configuration_version_id === run.configuration_version_id &&
      Date.parse(candidate.created_at) <= Date.parse(run.created_at)));
  return [...new Map(visible.map((run) => [run.id, run])).values()];
}
