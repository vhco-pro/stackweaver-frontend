// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// The Schedules spec's API additions as the pages read them: a schedule's upcoming runs (S1), its
// organization list form, the preview of unsaved timing (S3), and the runtime detection that keeps
// the pages working against an API without them (Runtime detection). The run times are computed
// by the scheduler; the browser never reimplements the clock-change rule.

import { apiClient } from '@/api/client';
import type { AnsibleSchedule, ScheduleType } from '@/api/ansible';

/** A clock change's adjustment of one run. */
export type RunAdjustment = 'moved' | 'merged';

export interface UpcomingRun {
  /** The instant, as an RFC 3339 UTC string. */
  at: string;
  utcOffsetSeconds: number;
  zoneAbbreviation: string;
  /** null for an ordinary run. */
  adjustment: RunAdjustment | null;
  /** The wall time ("HH:MM") the expression named, present only with an adjustment. */
  slot?: string;
  /** A saved cursor already due: the next tick dispatches it. */
  due: boolean;
}

export interface ClockChange {
  at: string;
  offsetBeforeSeconds: number;
  offsetAfterSeconds: number;
  abbreviationBefore: string;
  abbreviationAfter: string;
  /** The local start and end ("HH:MM") of the skipped or repeated interval. */
  localFrom: string;
  localTo: string;
  kind: 'skipped' | 'repeated';
}

export interface Upcoming {
  timezone: string;
  /** A saved zone that no longer loads; the scheduler reads it as UTC. */
  storedTimezone?: string;
  rule: 'elapsed' | 'wall-clock';
  runs: UpcomingRun[];
  clockChanges: ClockChange[];
  /** The list form stopped at its run limit before `until`. */
  truncated: boolean;
}

type Raw = Record<string, unknown>;

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number => (typeof v === 'number' ? v : 0);

/** Reads one `upcoming-runs` object of an S1 or S3 document. */
export function parseUpcoming(raw: Raw): Upcoming {
  const runs = Array.isArray(raw.runs) ? (raw.runs as Raw[]) : [];
  const changes = Array.isArray(raw['clock-changes']) ? (raw['clock-changes'] as Raw[]) : [];
  return {
    timezone: str(raw.timezone),
    storedTimezone: typeof raw['stored-timezone'] === 'string' ? raw['stored-timezone'] : undefined,
    rule: raw.rule === 'elapsed' ? 'elapsed' : 'wall-clock',
    runs: runs.map((r) => ({
      at: str(r.at),
      utcOffsetSeconds: num(r['utc-offset-seconds']),
      zoneAbbreviation: str(r['zone-abbreviation']),
      adjustment: r.adjustment === 'moved' || r.adjustment === 'merged' ? r.adjustment : null,
      slot: typeof r.slot === 'string' ? r.slot : undefined,
      due: r.due === true,
    })),
    clockChanges: changes.map((c) => ({
      at: str(c.at),
      offsetBeforeSeconds: num(c['offset-before-seconds']),
      offsetAfterSeconds: num(c['offset-after-seconds']),
      abbreviationBefore: str(c['abbreviation-before']),
      abbreviationAfter: str(c['abbreviation-after']),
      localFrom: str(c['local-from']),
      localTo: str(c['local-to']),
      kind: c.kind === 'repeated' ? 'repeated' : 'skipped',
    })),
    truncated: raw.truncated === true,
  };
}

/** An error the API answered with a status, as apiClient throws it. */
function statusOf(err: unknown): number | undefined {
  return typeof err === 'object' && err !== null && typeof (err as { status?: unknown }).status === 'number'
    ? (err as { status: number }).status
    : undefined;
}

/** Runs read, or null when the route answers 404 (an API without it). Other errors are thrown. */
async function orAbsent<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (err: unknown) {
    if (statusOf(err) === 404) return null;
    throw err;
  }
}

interface UpcomingDocument<T> {
  meta?: { 'upcoming-runs'?: T };
}

/** S1: a saved schedule's next `count` runs (1 to 20), or null against an API without the route. */
export function fetchScheduleUpcoming(scheduleId: string, count: number): Promise<Upcoming | null> {
  return orAbsent(async () => {
    const doc = await apiClient.get<UpcomingDocument<Raw>>(`/ansible/schedules/${encodeURIComponent(scheduleId)}/upcoming-runs?count=${count}`);
    return parseUpcoming(doc.meta?.['upcoming-runs'] ?? {});
  });
}

/** The most schedules the list form answers in one request. */
export const UPCOMING_BATCH = 100;

/**
 * The S1 list form: each schedule's runs up to `until` (default 24 hours ahead, at most 48), in
 * requests of 100 ids, by schedule id. null against an API without the route.
 */
export async function fetchSchedulesUpcoming(orgName: string, ids: string[], until: string | undefined): Promise<Record<string, Upcoming> | null> {
  if (ids.length === 0) return {};
  const batches: string[][] = [];
  for (let i = 0; i < ids.length; i += UPCOMING_BATCH) batches.push(ids.slice(i, i + UPCOMING_BATCH));
  return orAbsent(async () => {
    const answers = await Promise.all(batches.map((batch) => {
      const params = new URLSearchParams({ 'filter[schedule-id]': batch.join(',') });
      if (until) params.set('until', until);
      return apiClient.get<UpcomingDocument<Record<string, Raw>>>(
        `/organizations/${encodeURIComponent(orgName)}/ansible/schedules/upcoming-runs?${params.toString().replace('filter%5Bschedule-id%5D', 'filter[schedule-id]')}`,
      );
    }));
    const out: Record<string, Upcoming> = {};
    for (const doc of answers) {
      for (const [id, raw] of Object.entries(doc.meta?.['upcoming-runs'] ?? {})) out[id] = parseUpcoming(raw);
    }
    return out;
  });
}

export interface PreviewInput {
  cron: string;
  timezone: string;
  start?: string;
  end?: string;
  count: number;
}

/**
 * S3: the runs unsaved timing would make, or null against an API without the route. A 400 is
 * thrown with the server's message, which the editor shows at the field it names.
 */
export function fetchSchedulePreview(orgName: string, input: PreviewInput): Promise<Upcoming | null> {
  const params = new URLSearchParams({ 'cron-expression': input.cron, timezone: input.timezone });
  if (input.start) params.set('start-date-time', input.start);
  if (input.end) params.set('end-date-time', input.end);
  params.set('count', String(input.count));
  return orAbsent(async () => {
    const doc = await apiClient.get<UpcomingDocument<Raw>>(`/organizations/${encodeURIComponent(orgName)}/ansible/schedules/preview?${params.toString()}`);
    return parseUpcoming(doc.meta?.['upcoming-runs'] ?? {});
  });
}

/** The types an API without the `schedule-types` meta accepts. */
const LEGACY_TYPES: ScheduleType[] = ['job_template', 'inventory_source', 'playbook_sync', 'workflow'];

export interface ScheduleListCapabilities {
  /** The schedule types the API accepts, in its order. */
  types: ScheduleType[];
  /** Whether a PATCH writes start-date-time and end-date-time. */
  patchesWindow: boolean;
  /** Whether a create accepts a status, so a schedule can start disabled (#1324). */
  createsDisabled: boolean;
  /** Whether a create, and whether a PATCH, takes the limit on a late occurrence (misfire-grace). */
  createsGrace: boolean;
  patchesGrace: boolean;
}

/** What the schedule list's meta says the API does; an older API keeps what it always had. */
export function scheduleListCapabilities(meta: Record<string, unknown> | undefined): ScheduleListCapabilities {
  const types = Array.isArray(meta?.['schedule-types']) ? (meta['schedule-types'] as ScheduleType[]) : LEGACY_TYPES;
  const patch = Array.isArray(meta?.['schedule-patch-attributes']) ? (meta['schedule-patch-attributes'] as string[]) : [];
  const create = Array.isArray(meta?.['schedule-create-attributes']) ? (meta['schedule-create-attributes'] as string[]) : [];
  return {
    types,
    patchesWindow: patch.includes('start-date-time') && patch.includes('end-date-time'),
    createsDisabled: create.includes('status'),
    createsGrace: create.includes('misfire-grace'),
    patchesGrace: patch.includes('misfire-grace'),
  };
}

/** Whether the API served the schedule's recent runs (the `recent-run-counts` attribute). */
export function hasRecentRuns(schedule: AnsibleSchedule): boolean {
  return schedule.recent_run_counts !== undefined;
}
