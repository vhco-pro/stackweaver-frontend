// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const get = vi.fn();
vi.mock('@/api/client', () => ({
  apiClient: { get: (...args: unknown[]) => get(...args) },
}));

import {
  fetchScheduleUpcoming,
  fetchSchedulesUpcoming,
  fetchSchedulePreview,
  parseUpcoming,
  scheduleListCapabilities,
  hasRecentRuns,
} from './api';
import { getAnsibleScheduleFromJsonApi, getAnsibleJobFromJsonApi } from '@/utils/ansible-jsonapi';

const brusselsSpring = {
  timezone: 'Europe/Brussels',
  rule: 'wall-clock',
  runs: [
    { at: '2027-03-27T21:00:00Z', 'utc-offset-seconds': 3600, 'zone-abbreviation': 'CET', adjustment: null },
    { at: '2027-03-28T01:00:00Z', 'utc-offset-seconds': 7200, 'zone-abbreviation': 'CEST', adjustment: 'moved', slot: '02:00' },
  ],
  'clock-changes': [
    {
      at: '2027-03-28T01:00:00Z', 'offset-before-seconds': 3600, 'offset-after-seconds': 7200,
      'abbreviation-before': 'CET', 'abbreviation-after': 'CEST', 'local-from': '02:00', 'local-to': '03:00', kind: 'skipped',
    },
  ],
};

function notFound(): Error {
  return Object.assign(new Error('Not Found'), { status: 404 });
}

beforeEach(() => { get.mockReset(); });

// The Schedules spec, S1 and S3: the documents read into one shape.
describe('parseUpcoming', () => {
  it('reads runs, adjustments and clock changes', () => {
    const u = parseUpcoming(brusselsSpring);
    expect(u.timezone).toBe('Europe/Brussels');
    expect(u.rule).toBe('wall-clock');
    expect(u.runs[0]).toEqual({ at: '2027-03-27T21:00:00Z', utcOffsetSeconds: 3600, zoneAbbreviation: 'CET', adjustment: null, slot: undefined, due: false });
    expect(u.runs[1].adjustment).toBe('moved');
    expect(u.runs[1].slot).toBe('02:00');
    expect(u.clockChanges[0]).toEqual({
      at: '2027-03-28T01:00:00Z', offsetBeforeSeconds: 3600, offsetAfterSeconds: 7200,
      abbreviationBefore: 'CET', abbreviationAfter: 'CEST', localFrom: '02:00', localTo: '03:00', kind: 'skipped',
    });
    expect(u.truncated).toBe(false);
    expect(u.storedTimezone).toBeUndefined();
  });

  it('reads a due cursor, a fallback zone and truncation', () => {
    const u = parseUpcoming({
      timezone: 'UTC', 'stored-timezone': 'Mars/Olympus_Mons', rule: 'elapsed', truncated: true, 'clock-changes': [],
      runs: [{ at: '2027-05-01T02:00:00Z', 'utc-offset-seconds': 0, 'zone-abbreviation': 'UTC', adjustment: null, due: true }],
    });
    expect(u.storedTimezone).toBe('Mars/Olympus_Mons');
    expect(u.runs[0].due).toBe(true);
    expect(u.truncated).toBe(true);
  });
});

// Runtime detection: each addition reads as absent against an API without it.
describe('runtime detection', () => {
  it('S1 answers the runs, and 404 means an API without it', async () => {
    get.mockResolvedValueOnce({ meta: { 'upcoming-runs': brusselsSpring } });
    expect((await fetchScheduleUpcoming('s1', 5))?.runs).toHaveLength(2);
    expect(get).toHaveBeenLastCalledWith('/ansible/schedules/s1/upcoming-runs?count=5');

    get.mockRejectedValueOnce(notFound());
    expect(await fetchScheduleUpcoming('s1', 5)).toBeNull();
  });

  it('a server error is not read as absence', async () => {
    get.mockRejectedValueOnce(Object.assign(new Error('boom'), { status: 500 }));
    await expect(fetchScheduleUpcoming('s1', 5)).rejects.toThrow('boom');
  });

  it('the S1 list form asks in requests of 100 and merges them', async () => {
    const ids = Array.from({ length: 150 }, (_, i) => `id-${i}`);
    get.mockImplementation((url: string) => {
      const asked = decodeURIComponent(url.split('filter[schedule-id]=')[1].split('&')[0]).split(',');
      return Promise.resolve({ meta: { 'upcoming-runs': Object.fromEntries(asked.map((id) => [id, brusselsSpring])) } });
    });
    const out = await fetchSchedulesUpcoming('acme', ids, '2027-03-28T12:00:00Z');
    expect(get).toHaveBeenCalledTimes(2);
    expect(get.mock.calls[0][0]).toContain('/organizations/acme/ansible/schedules/upcoming-runs?');
    expect(get.mock.calls[0][0]).toContain('until=2027-03-28T12%3A00%3A00Z');
    expect(Object.keys(out ?? {})).toHaveLength(150);
  });

  it('the S1 list form reads 404 as absent and asks nothing for no ids', async () => {
    expect(await fetchSchedulesUpcoming('acme', [], undefined)).toEqual({});
    expect(get).not.toHaveBeenCalled();
    get.mockRejectedValueOnce(notFound());
    expect(await fetchSchedulesUpcoming('acme', ['a'], undefined)).toBeNull();
  });

  it('S3 previews unsaved timing; 404 means absent; 400 is thrown for the field', async () => {
    get.mockResolvedValueOnce({ meta: { 'upcoming-runs': brusselsSpring } });
    const preview = await fetchSchedulePreview('acme', { cron: '0 */2 * * *', timezone: 'Europe/Brussels', count: 5 });
    expect(preview?.runs).toHaveLength(2);
    expect(get.mock.calls[0][0]).toBe('/organizations/acme/ansible/schedules/preview?cron-expression=0+*%2F2+*+*+*&timezone=Europe%2FBrussels&count=5');

    get.mockRejectedValueOnce(notFound());
    expect(await fetchSchedulePreview('acme', { cron: '0 * * * *', timezone: 'UTC', count: 5 })).toBeNull();

    get.mockRejectedValueOnce(Object.assign(new Error('invalid timezone: unknown time zone Mars'), { status: 400 }));
    await expect(fetchSchedulePreview('acme', { cron: '0 * * * *', timezone: 'Mars', count: 5 })).rejects.toThrow('invalid timezone');
  });

  it('the list meta names the types, whether a PATCH writes the dates and whether a create takes a status', () => {
    expect(scheduleListCapabilities({ 'schedule-types': ['job_template', 'inventory_sync'], 'schedule-patch-attributes': ['name', 'start-date-time', 'end-date-time'], 'schedule-create-attributes': ['status'] }))
      .toEqual({ types: ['job_template', 'inventory_sync'], patchesWindow: true, createsDisabled: true, createsGrace: false, patchesGrace: false });
    // An API without the meta keeps the four types it always had, a read-only window and no status on create.
    expect(scheduleListCapabilities(undefined)).toEqual({ types: ['job_template', 'inventory_source', 'playbook_sync', 'workflow'], patchesWindow: false, createsDisabled: false, createsGrace: false, patchesGrace: false });
    expect(scheduleListCapabilities({ 'schedule-patch-attributes': ['name', 'start-date-time'] }).patchesWindow).toBe(false);
  });

  it('the list meta says per operation whether the API takes the limit on a late occurrence', () => {
    expect(scheduleListCapabilities({ 'schedule-create-attributes': ['misfire-grace'] })).toMatchObject({ createsGrace: true, patchesGrace: false });
    expect(scheduleListCapabilities({ 'schedule-patch-attributes': ['misfire-grace'] })).toMatchObject({ createsGrace: false, patchesGrace: true });
  });

  it('a schedule carries its recent runs only where the API serves them', () => {
    const withRuns = getAnsibleScheduleFromJsonApi({
      id: 's', type: 'schedules',
      attributes: {
        'schedule-type': 'workflow', 'recent-runs': [{ kind: 'job', id: 'j', status: 'failed', 'created-at': '2027-01-01T00:00:00Z', 'scheduled-for': null, 'finished-at': null }],
        'recent-runs-truncated': false, 'recent-run-counts': { pending: 0, running: 0, successful: 0, failed: 1, canceled: 0 },
        'latest-failure': { kind: 'job', id: 'j', 'created-at': '2027-01-01T00:00:00Z' },
      },
      relationships: { workflow: { data: { type: 'ansible-workflows', id: 'w' } } },
    });
    expect(hasRecentRuns(withRuns)).toBe(true);
    expect(withRuns.workflow_id).toBe('w');
    expect(withRuns.recent_runs?.[0]).toEqual({ kind: 'job', id: 'j', status: 'failed', createdAt: '2027-01-01T00:00:00Z', scheduledFor: null, finishedAt: null });
    expect(withRuns.latest_failure).toEqual({ kind: 'job', id: 'j', createdAt: '2027-01-01T00:00:00Z' });

    const older = getAnsibleScheduleFromJsonApi({ id: 's', type: 'schedules', attributes: { 'schedule-type': 'workflow' } });
    expect(hasRecentRuns(older)).toBe(false);
    expect(older.workflow_id).toBeUndefined();
  });

  it('a job names the schedule that started it and its slot', () => {
    const job = getAnsibleJobFromJsonApi({
      id: 'j', type: 'ansible-jobs', attributes: { 'scheduled-for': '2027-03-28T01:00:00Z' },
      relationships: { schedule: { data: { type: 'schedules', id: 's' } } },
    });
    expect(job.schedule_id).toBe('s');
    expect(job.scheduled_for).toBe('2027-03-28T01:00:00Z');
    const manual = getAnsibleJobFromJsonApi({ id: 'm', type: 'ansible-jobs', attributes: {} });
    expect(manual.schedule_id).toBeUndefined();
  });
});
