// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Net for WorkspaceDetail's `purity` warnings: calculateRunDuration called Date.now()
// during render. It was extracted here as a pure function taking `now`, so the value
// can be supplied by a ticking clock (useNow) instead. These cases pin the duration
// math across operations and the finished-vs-running paths.

import { describe, it, expect } from 'vitest';
import type { Run } from '@/api/client';
import { calculateRunDuration, formatDuration, isRunActive, runMatchesStatusFilter, RUN_ACTIVE_STATUSES, workspaceRunsPollInterval } from './WorkspaceDetail.helpers';

const T0 = Date.parse('2026-06-13T10:00:00.000Z');

function mkRun(partial: Partial<Run>): Run {
  const base: Run = {
    id: 'r1', workspace_id: 'w1', status: 'planned', operation: 'plan-and-apply',
    created_at: '', updated_at: '',
  };
  return { ...base, ...partial };
}

describe('formatDuration', () => {
  it('formats across magnitude boundaries', () => {
    expect(formatDuration(500)).toBe('500ms');
    expect(formatDuration(5000)).toBe('5s');
    expect(formatDuration(65000)).toBe('1m 5s');
    expect(formatDuration(3 * 3600_000 + 4 * 60_000)).toBe('3h 4m');
  });
});

it('lists a waiting saved plan under On Hold', () => {
  const run = mkRun({ status: 'planned_and_saved' });
  expect(runMatchesStatusFilter(run, 'on_hold')).toBe(true);
});

describe('isRunActive', () => {
  it('is true for in-progress statuses, false for terminal', () => {
    for (const status of RUN_ACTIVE_STATUSES) {
      expect(isRunActive({ status } as Pick<Run, 'status'>)).toBe(true);
    }
    expect(isRunActive({ status: 'applied' })).toBe(false);
    expect(isRunActive({ status: 'errored' })).toBe(false);
  });
});

describe('calculateRunDuration', () => {
  it('plan-and-apply finished: planning-at → applied-at', () => {
    const run = mkRun({
      operation: 'plan-and-apply',
      'status-timestamps': {
        'planning-at': new Date(T0).toISOString(),
        'applied-at': new Date(T0 + 65_000).toISOString(),
      },
    });
    // `now` is ignored because the run has an end timestamp.
    expect(calculateRunDuration(run, T0 + 999_999)).toBe('1m 5s');
  });

  it('plan-and-apply running: uses `now` as the end time', () => {
    const run = mkRun({
      operation: 'plan-and-apply',
      status: 'applying',
      'status-timestamps': { 'planning-at': new Date(T0).toISOString() },
    });
    expect(calculateRunDuration(run, T0 + 5_000)).toBe('5s');
  });

  it('plan-only finished: planning-at → planned-at', () => {
    const run = mkRun({
      operation: 'plan-only',
      'status-timestamps': {
        'planning-at': new Date(T0).toISOString(),
        'planned-at': new Date(T0 + 30_000).toISOString(),
      },
    });
    expect(calculateRunDuration(run, T0)).toBe('30s');
  });

  it('destroy running: uses `now`', () => {
    const run = mkRun({
      operation: 'destroy',
      status: 'applying',
      'status-timestamps': { 'planning-at': new Date(T0).toISOString() },
    });
    expect(calculateRunDuration(run, T0 + 120_000)).toBe('2m 0s');
  });

  it('falls back to started_at/completed_at when status-timestamps absent', () => {
    const run = mkRun({
      operation: 'plan-and-apply',
      started_at: new Date(T0).toISOString(),
      completed_at: new Date(T0 + 10_000).toISOString(),
    });
    expect(calculateRunDuration(run, T0)).toBe('10s');
  });

  it('returns null when no usable timestamps exist', () => {
    expect(calculateRunDuration(mkRun({ operation: 'plan-and-apply' }), T0)).toBeNull();
  });
});

// FDC-25 (docs/internal/analysis/frontend-data-correctness-analysis.md): the workspace page polled
// on its own list of statuses, two of which do not exist, and stopped during run tasks.
describe('workspaceRunsPollInterval', () => {
  const runs = (...statuses: string[]) => statuses.map((status) => ({ status }) as Pick<Run, 'status'>);

  it.each(['pending', 'planning', 'applying', 'pre_plan_running', 'pre_plan_completed', 'post_plan_running', 'pre_apply_running', 'post_apply_running', 'post_apply_completed'])(
    'polls every 5 seconds while a run is %s',
    (status) => {
      expect(workspaceRunsPollInterval(runs('applied', status))).toBe(5000);
    },
  );

  it('stops when every run is final', () => {
    expect(workspaceRunsPollInterval(runs('applied', 'errored', 'canceled', 'discarded'))).toBe(false);
    expect(workspaceRunsPollInterval([])).toBe(false);
  });

  // An auto-apply run goes straight from planning (or a passed post-plan stage) to applying, so a
  // run that rests at planned waits for a person, whatever the workspace's auto-apply setting.
  it('stops for a plan that waits for confirmation', () => {
    expect(workspaceRunsPollInterval(runs('planned'))).toBe(false);
    expect(workspaceRunsPollInterval(runs('post_plan_completed'))).toBe(false);
  });
});

it.each(['canceled', 'force_canceled'] as const)('lists a %s run under Canceled, like its badge', (status) => {
  expect(runMatchesStatusFilter({ status }, 'canceled')).toBe(true);
});

it.each(['pending', 'pre_plan_completed'] as const)('lists a %s run under Pending, like its badge', (status) => {
  expect(runMatchesStatusFilter({ status }, 'pending')).toBe(true);
});
