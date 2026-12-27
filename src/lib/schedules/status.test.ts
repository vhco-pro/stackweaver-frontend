// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// How a workflow schedule's last run reads, with and without last-workflow-job: a workflow that ran
// and failed is a failure, and a launch that started none is refused.

import { describe, it, expect } from 'vitest';
import type { AnsibleSchedule, ScheduleRunCounts } from '@/api/ansible';
import { areRunsWithheld, isLastOccurrenceSkipped, isLaunchRefused, isRunInProgress, lastWorkflowRunOf, latestFailureOf, nextRunOf, scheduleRefreshInterval } from './status';
import type { Upcoming } from './api';

const counts = (o: Partial<ScheduleRunCounts> = {}): ScheduleRunCounts => ({ pending: 0, running: 0, successful: 0, failed: 0, canceled: 0, ...o });

const workflowSchedule = (o: Partial<AnsibleSchedule>): AnsibleSchedule => ({
  id: 's', organization_id: 'o', name: 'nightly', type: 'workflow', status: 'enabled', workflow_id: 'wf-1', cron: '0 2 * * *', timezone: 'UTC',
  run_count: 1, created_at: '', updated_at: '', last_run_status: 'failed', last_run_at: '2027-03-27T02:00:00Z', ...o,
});

describe("a workflow schedule's last run", () => {
  it('is a failure when its workflow ran and failed', () => {
    const failure = { kind: 'workflow' as const, id: 'run-1', createdAt: '2027-03-27T02:00:00Z' };
    const schedule = workflowSchedule({ last_workflow_job_id: 'run-1', recent_run_counts: counts({ failed: 1 }), latest_failure: failure });
    expect(isLaunchRefused(schedule)).toBe(false);
    expect(latestFailureOf(schedule)).toEqual(failure);
  });

  it('is refused when the launch started no workflow job', () => {
    const schedule = workflowSchedule({ last_workflow_job_id: null, recent_run_counts: counts(), latest_failure: null });
    expect(isLaunchRefused(schedule)).toBe(true);
    expect(latestFailureOf(schedule)).toBeNull();
  });

  it('reads as before without the key', () => {
    const schedule = workflowSchedule({ recent_run_counts: counts(), latest_failure: null });
    expect(isLaunchRefused(schedule)).toBe(true);
    expect(latestFailureOf(schedule)).toBeNull();
  });

  it('is a failure, not a refusal, when the API withholds the runs', () => {
    const schedule = workflowSchedule({ run_count: 0, last_run_followed: false });
    expect(areRunsWithheld(schedule)).toBe(true);
    expect(isLaunchRefused(schedule)).toBe(false);
    expect(latestFailureOf(schedule)).toBeNull();
  });

  it('withholds nothing on an API without the key, with recent runs or before them', () => {
    expect(areRunsWithheld(workflowSchedule({ last_run_followed: false, recent_run_counts: counts() }))).toBe(false);
    expect(areRunsWithheld(workflowSchedule({}))).toBe(false);
    expect(isLaunchRefused(workflowSchedule({}))).toBe(true);
    expect(areRunsWithheld(workflowSchedule({ type: 'job_template', last_run_followed: false }))).toBe(false);
  });

  it('links to its workflow run unless the history shows that the run was deleted', () => {
    const now = Date.parse('2027-03-27T03:00:00Z');
    const listed = { kind: 'workflow' as const, id: 'run-1', status: 'failed' as const, createdAt: '2027-03-27T02:00:00Z', scheduledFor: null, finishedAt: null };
    const ran = workflowSchedule({ last_workflow_job_id: 'run-1', recent_run_counts: counts(), recent_runs: [listed] });
    expect(lastWorkflowRunOf(ran, now)).toBe('run-1');
    expect(lastWorkflowRunOf({ ...ran, recent_runs: [] }, now)).toBeUndefined();
    expect(lastWorkflowRunOf({ ...ran, recent_runs: [], recent_runs_truncated: true }, now)).toBe('run-1');
    expect(lastWorkflowRunOf({ ...ran, recent_runs: [] }, Date.parse('2027-03-28T03:00:00Z'))).toBe('run-1');
    expect(lastWorkflowRunOf(workflowSchedule({ last_workflow_job_id: null, recent_run_counts: counts(), recent_runs: [] }), now)).toBeUndefined();
  });

  it('is asked for again quickly while a run is on its way, slowly while the schedule may start one', () => {
    const settled = workflowSchedule({ last_workflow_job_id: 'run-1', last_run_status: 'successful' });
    expect(scheduleRefreshInterval([{ ...settled, last_run_status: 'running' }, settled])).toBe(5000);
    expect(scheduleRefreshInterval([{ ...settled, status: 'disabled' }, settled])).toBe(60_000);
    expect(scheduleRefreshInterval([{ ...settled, status: 'disabled' }])).toBe(false);
    expect(scheduleRefreshInterval([])).toBe(false);
  });

  it('is in progress while an older run of the workflow is, so the page follows both', () => {
    const settled = workflowSchedule({ last_workflow_job_id: 'run-2', last_run_status: 'successful' });
    expect(isRunInProgress({ ...settled, recent_run_counts: counts({ successful: 1, running: 1 }) })).toBe(true);
    expect(isRunInProgress({ ...settled, recent_run_counts: counts({ successful: 2 }) })).toBe(false);
  });
});

// The late and overlapping occurrences spec, AC-15. The API says so: the times cannot, because a Run now
// moves the last run and a clock can step back.
describe("whether a schedule's most recent occurrence was skipped", () => {
  const at = '2027-03-27T09:00:00Z';
  it.each([
    ['skipped', { last_occurrence_skipped: true, last_skipped_at: at }, true],
    ['skipped, with a Run now since', { last_occurrence_skipped: true, last_run_at: '2027-03-27T10:00:00Z', last_skipped_at: at }, true],
    ['launched, although its time is before the skip', { last_occurrence_skipped: false, last_run_at: '2027-03-27T08:00:00Z', last_skipped_at: at }, false],
    ['an API without the key', { last_run_at: '2027-03-27T08:00:00Z', last_skipped_at: at }, false],
  ])('%s', (_, dates, skipped) => {
    expect(isLastOccurrenceSkipped(workflowSchedule(dates))).toBe(skipped);
  });
});

describe('nextRunOf', () => {
  const now = Date.parse('2027-03-27T10:00:00Z');
  const emptyUpcoming: Upcoming = { timezone: 'UTC', rule: 'wall-clock', runs: [], clockChanges: [], truncated: false };
  const dueUpcoming: Upcoming = {
    timezone: 'UTC', rule: 'wall-clock', clockChanges: [], truncated: false,
    runs: [{ at: '2027-03-27T09:30:00Z', utcOffsetSeconds: 0, zoneAbbreviation: 'UTC', adjustment: null, due: true }],
  };

  it('honors an empty detail response instead of falling back to next_run_at', () => {
    const expired = workflowSchedule({ next_run_at: '2027-03-27T08:00:00Z' });
    expect(nextRunOf(expired, emptyUpcoming, now)).toBeNull();
    const future = workflowSchedule({ next_run_at: '2027-03-30T02:00:00Z' });
    expect(nextRunOf(future, emptyUpcoming, now)).toBeNull();
  });

  it('falls back to next_run_at on detail when S1 is absent', () => {
    const future = workflowSchedule({ next_run_at: '2027-03-28T02:00:00Z' });
    expect(nextRunOf(future, null, now)?.at).toBe('2027-03-28T02:00:00Z');
    expect(nextRunOf(future, undefined, now)?.at).toBe('2027-03-28T02:00:00Z');
  });

  it('suppresses a past cursor fallback for an enabled schedule on a bounded list while keeping a valid future run', () => {
    const expired = workflowSchedule({ status: 'enabled', next_run_at: '2027-03-27T08:00:00Z' });
    const atNow = workflowSchedule({ status: 'enabled', next_run_at: '2027-03-27T10:00:00Z' });
    const future = workflowSchedule({ status: 'enabled', next_run_at: '2027-03-30T02:00:00Z' });
    const disabled = workflowSchedule({ status: 'disabled', next_run_at: '2027-03-27T08:00:00Z' });

    expect(nextRunOf(expired, emptyUpcoming, now, { bounded: true })).toBeNull();
    expect(nextRunOf(atNow, emptyUpcoming, now, { bounded: true })).toBeNull();
    expect(nextRunOf(future, emptyUpcoming, now, { bounded: true })?.at).toBe('2027-03-30T02:00:00Z');
    expect(nextRunOf(disabled, emptyUpcoming, now, { bounded: true })?.at).toBe('2027-03-27T08:00:00Z');
  });

  it('keeps an overdue due run when S1 explicitly returns it', () => {
    const due = workflowSchedule({ status: 'enabled', next_run_at: '2027-03-27T09:30:00Z' });
    expect(nextRunOf(due, dueUpcoming, now)?.at).toBe('2027-03-27T09:30:00Z');
    expect(nextRunOf(due, dueUpcoming, now, { bounded: true })?.at).toBe('2027-03-27T09:30:00Z');
  });
});
