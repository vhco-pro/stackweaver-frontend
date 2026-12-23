// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// A schedule's state as the Schedules pages read it: a refused launch, a followed sync and the next
// run in local time, from the scheduler's upcoming runs when the API serves them.

import type { AnsibleSchedule, ScheduleFailure } from '@/api/ansible';
import type { Upcoming } from './api';
import { dayLabel, showClock, wallDayAt, wallTimeAt, zonedParts } from './time';

/** Whether the schedule's last run is still on its way, so a page showing it asks again. */
export function isRunInProgress(schedule: AnsibleSchedule): boolean {
  return schedule.last_run_status === 'pending' || schedule.last_run_status === 'running';
}

/** A launch the scheduler refused before any job or work item existed (#1318). */
export function isLaunchRefused(schedule: AnsibleSchedule): boolean {
  return schedule.last_run_status === 'failed' && !schedule.last_job_id && !schedule.last_work_item_id;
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

/** The schedule's next run as a local time with its zone abbreviation, from S1 when served. */
export function nextRunOf(schedule: AnsibleSchedule, upcoming: Upcoming | null | undefined, now: number) {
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
  if (!schedule.next_run_at) return null;
  const p = zonedParts(schedule.next_run_at, schedule.timezone);
  return { at: schedule.next_run_at, time: showClock(p.time), day: p.day === today ? '' : dayLabel(p.day, today), abbreviation: zoneAbbreviation(schedule.next_run_at, schedule.timezone), movedFrom: undefined };
}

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
