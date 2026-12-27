// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// A schedule's state as the Schedules pages read it: a refused launch, a followed sync and the next
// run in local time, from the scheduler's upcoming runs when the API serves them.

import type { AnsibleSchedule, ScheduleFailure, ScheduleRun, ScheduleRunCounts } from '@/api/ansible';
import type { Upcoming } from './api';
import { dayLabel, distance, showClock, wallDayAt, wallTimeAt, zonedParts } from './time';

/**
 * Whether the schedule's last run is still on its way, so a page showing it asks again. Runs of a
 * workflow may overlap, so an older one that is still running counts too.
 */
export function isRunInProgress(schedule: AnsibleSchedule): boolean {
  const counts = schedule.type === 'workflow' ? schedule.recent_run_counts : undefined;
  if (counts && counts.pending + counts.running > 0) return true;
  return schedule.last_run_status === 'pending' || schedule.last_run_status === 'running';
}

/**
 * How often a page showing these schedules asks for them again: quickly while a run is on its way,
 * slowly while an enabled schedule may start one, and not at all otherwise.
 */
export function scheduleRefreshInterval(schedules: AnsibleSchedule[]): number | false {
  if (schedules.some(isRunInProgress)) return 5000;
  return schedules.some((s) => s.status === 'enabled') ? 60_000 : false;
}

/**
 * Whether the API withholds a workflow schedule's runs: the caller may not read them, or the workflow
 * was deleted. It then sends neither last-workflow-job nor recent runs. An API older than that key
 * sends recent runs, and one older than those does not send last-run-followed either.
 */
export function areRunsWithheld(schedule: AnsibleSchedule): boolean {
  return schedule.type === 'workflow' && schedule.last_workflow_job_id === undefined && !schedule.recent_run_counts && schedule.last_run_followed !== undefined;
}

/**
 * The workflow run to link the schedule's last run to. None when the run is missing from the complete
 * history of the last 24 hours that should list it, because it was deleted.
 */
export function lastWorkflowRunOf(schedule: AnsibleSchedule, now: number): string | undefined {
  const id = schedule.last_workflow_job_id;
  if (!id) return undefined;
  const listed = schedule.recent_runs && !schedule.recent_runs_truncated && now - Date.parse(schedule.last_run_at ?? '') < 23 * 3600_000;
  return listed && !schedule.recent_runs?.some((r) => r.id === id) ? undefined : id;
}

/**
 * A launch the scheduler refused before any job, work item or workflow run existed (#1318). When the
 * runs are withheld it cannot be told from a run that failed, so it reads as a failure.
 */
export function isLaunchRefused(schedule: AnsibleSchedule): boolean {
  if (areRunsWithheld(schedule)) return false;
  return schedule.last_run_status === 'failed' && !schedule.last_job_id && !schedule.last_work_item_id && !schedule.last_workflow_job_id;
}

/**
 * The schedule's latest failure: latest-failure where the API serves recent runs; against an API
 * without them, the last run when its own status is failed, a job or a sync work item. A launch
 * refused before any job or work item existed is not a failure of a run (isLaunchRefused).
 */
export function latestFailureOf(schedule: AnsibleSchedule): ScheduleFailure | null {
  if (schedule.latest_failure) return schedule.latest_failure;
  if (schedule.recent_run_counts || schedule.last_run_status !== 'failed' || !schedule.last_run_at) return null;
  if (schedule.last_job_id) return { kind: 'job', id: schedule.last_job_id, createdAt: schedule.last_run_at };
  if (!schedule.last_work_item_id) return null;
  const kind = schedule.type === 'inventory_source' ? 'inventory-sync' : schedule.type === 'playbook_sync' ? 'playbook-sync' : 'inventory-file-sync';
  return { kind, id: schedule.last_work_item_id, createdAt: schedule.last_run_at };
}

/**
 * Whether the schedule's last run followed a sync someone else started: last-run-followed where the
 * API serves it, whatever the run's age. Against an API without it, the last work item is not among
 * the runs the schedule created in the last 24 hours, so it is known only within that window.
 */
export function followedSync(schedule: AnsibleSchedule, now: number): boolean {
  if (!schedule.last_work_item_id || !schedule.last_run_at) return false;
  if (schedule.last_run_followed !== undefined) return schedule.last_run_followed;
  if (!schedule.recent_runs) return false;
  if (now - Date.parse(schedule.last_run_at) > 24 * 3600_000) return false;
  return !schedule.recent_runs.some((r) => r.id === schedule.last_work_item_id);
}

const SKIP_REASONS: Record<string, string> = {
  late: 'Reached too late',
  previous_occurrence_queued: 'An earlier occurrence had not started',
  queue_full: "The workflow's queue was full",
};

/** Why an occurrence was skipped, in words, or undefined for a reason this page does not know. */
export function skipReasonText(reason: string | undefined): string | undefined {
  return reason !== undefined && Object.hasOwn(SKIP_REASONS, reason) ? SKIP_REASONS[reason] : undefined;
}

/** The last occurrence the schedule skipped and why, or null. A reason this page does not know is left out. */
export function lastSkipText(schedule: AnsibleSchedule, now: number): string | null {
  if (!schedule.last_skipped_at) return null;
  const reason = skipReasonText(schedule.last_skip_reason);
  return `Skipped ${distance(schedule.last_skipped_at, now)}${reason ? `: ${reason.charAt(0).toLowerCase()}${reason.slice(1)}` : ''}`;
}

/** Whether the schedule's most recent occurrence was skipped, as the API says; a Run now is no occurrence. */
export function isLastOccurrenceSkipped(schedule: AnsibleSchedule): boolean {
  return schedule.last_occurrence_skipped === true;
}

/** The schedule's recent runs without the occurrences it skipped, and those skips; both newest first. */
export function splitRecentRuns(schedule: AnsibleSchedule): { runs: ScheduleRun[]; skips: ScheduleRun[] } {
  const recent = schedule.recent_runs ?? [];
  return { runs: recent.filter((r) => r.kind !== 'skipped'), skips: recent.filter((r) => r.kind === 'skipped') };
}

/** How many runs the schedule had in the last 24 hours, whatever the list of them leaves out; a skip is none. */
export function recentRunTotal(counts: ScheduleRunCounts): number {
  return counts.pending + counts.running + counts.successful + counts.failed + counts.canceled;
}

/** How many of a job template schedule's jobs the Runs tab leaves out, or null when it lists them all. */
export function cutJobsNote(listed: number, total: number | null): string | null {
  return total !== null && listed < total ? `Lists the newest ${listed} of ${total} jobs from this schedule.` : null;
}

/**
 * What the Runs tab leaves out of the last 24 hours, or null when it is complete. A job template
 * schedule's jobs are read apart from the recent runs (cutJobsNote), so there only its skips are cut.
 */
export function cutRunsNote(schedule: AnsibleSchedule): string | null {
  const counts = schedule.recent_run_counts;
  if (!counts || !schedule.recent_runs_truncated) return null;
  const skipped = counts.skipped ?? 0;
  if (schedule.type === 'job_template') {
    const listed = splitRecentRuns(schedule).skips.length;
    return listed < skipped ? `Lists the newest ${listed} of ${skipped} skipped occurrences in the last 24 hours.` : null;
  }
  return `Lists the newest ${schedule.recent_runs?.length ?? 0} of ${recentRunTotal(counts) + skipped} runs${skipped ? ' and skipped occurrences' : ''} in the last 24 hours.`;
}

/**
 * The schedule's next run as a local time with its zone abbreviation, from S1 when served.
 * An empty detail response (`bounded: false`) is authoritative and returns null. A horizon-bounded
 * list response (`bounded: true`) falls back to `next_run_at` only for valid later runs: for an
 * enabled schedule, a cursor already at or before `now` is suppressed because S1 would have
 * returned it as due if it were still runnable.
 */
export function nextRunOf(
  schedule: AnsibleSchedule,
  upcoming: Upcoming | null | undefined,
  now: number,
  options?: { bounded?: boolean },
) {
  const first = upcoming?.runs[0];
  const today = zonedParts(now, schedule.timezone).day;
  if (first) {
    const day = wallDayAt(first.at, first.utcOffsetSeconds);
    return {
      at: first.at,
      time: showClock(wallTimeAt(first.at, first.utcOffsetSeconds)),
      day: day === today ? '' : dayLabel(day, today),
      abbreviation: first.zoneAbbreviation,
      movedFrom: first.adjustment === 'moved' ? first.slot : undefined,
    };
  }
  const bounded = options?.bounded === true;
  if (upcoming && !bounded) return null;
  if (!schedule.next_run_at) return null;
  if (bounded && schedule.status === 'enabled' && !(Date.parse(schedule.next_run_at) > now)) return null;
  const p = zonedParts(schedule.next_run_at, schedule.timezone);
  return { at: schedule.next_run_at, time: showClock(p.time), day: p.day === today ? '' : dayLabel(p.day, today), abbreviation: zoneAbbreviation(schedule.next_run_at, schedule.timezone), movedFrom: undefined };
}

/** The request for the upcoming runs of the listed schedules, as far as a page tells its states apart. */
export interface UpcomingRequest {
  data: Record<string, Upcoming> | null | undefined;
  isPending: boolean;
}

/** Why the answer that holds a schedule's upcoming runs is not there. */
export type UnknownRun = 'loading' | 'failed' | 'absent';

/** Why a request for upcoming runs holds no answer, or undefined when it holds one. */
export function unknownRunOf(request: { data: unknown; isPending: boolean }): UnknownRun | undefined {
  if (request.isPending) return 'loading';
  if (request.data === null) return 'absent';
  return request.data === undefined ? 'failed' : undefined;
}

/**
 * Why an enabled schedule on the list shows no next run (nextRunOf is null). The list asks for the
 * next 24 hours, so an empty answer proves no more than that ('quiet'). The schedule has ended only
 * when its end date has passed as well, or when the scheduler stored no next run for it.
 */
export type MissingRun = 'ended' | 'quiet' | UnknownRun;

export function missingRunOf(schedule: AnsibleSchedule, request: UpcomingRequest, now: number): MissingRun {
  const unknown = unknownRunOf(request);
  if (unknown) return unknown;
  if (!request.data?.[schedule.id]) return 'failed';
  const isPastEnd = !!schedule.end_date_time && Date.parse(schedule.end_date_time) <= now;
  return isPastEnd || !schedule.next_run_at ? 'ended' : 'quiet';
}

/** The words for a next run that is not shown. 'ended' has each page's own. */
export const MISSING_RUN_TEXT: Record<Exclude<MissingRun, 'ended'>, string> = {
  quiet: 'No run in the next 24 hours',
  loading: 'Loading runs…',
  failed: 'Runs could not be loaded',
  absent: 'Not available from this API version',
};

/** The zone's short name at an instant, as the browser knows it ("CET", "GMT+1"). */
export function zoneAbbreviation(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone, timeZoneName: 'short' }).formatToParts(new Date(iso)).find((p) => p.type === 'timeZoneName')?.value ?? '';
  } catch {
    return '';
  }
}

/**
 * The enabled inventory_source schedule that syncs a source next, or undefined. It checks each
 * schedule's own relationship, so a list from an API that ignores `filter[inventory-source-id]`
 * shows no other source's sync.
 */
export function nextSyncOf(schedules: AnsibleSchedule[], sourceId: string): AnsibleSchedule | undefined {
  let next: AnsibleSchedule | undefined;
  for (const s of schedules) {
    if (s.type !== 'inventory_source' || s.inventory_source_id !== sourceId || s.status !== 'enabled' || !s.next_run_at) continue;
    if (!next || Date.parse(s.next_run_at) < Date.parse(next.next_run_at!)) next = s;
  }
  return next;
}
