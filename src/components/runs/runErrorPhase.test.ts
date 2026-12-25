// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// Where the run page shows why a run errored. A run can error after its plan finished and before
// any apply started (an empty apply whose plan could not be read, a failed pre-apply stage); the
// apply phase is not shown then, so the reason belongs to the plan phase.

import { describe, it, expect } from 'vitest';
import { runErrorPhase } from './runErrorPhase';

const at = '2026-12-22T08:00:00Z';

describe('runErrorPhase', () => {
  it('is nothing for a run that did not error', () => {
    expect(runErrorPhase({ status: 'planned', 'status-timestamps': { 'planned-at': at } })).toBeNull();
  });

  it('is the plan phase, titled Plan Error, when the plan never finished', () => {
    expect(runErrorPhase({ status: 'errored', 'status-timestamps': {} })).toEqual({ phase: 'plan', title: 'Plan Error' });
    expect(runErrorPhase({ status: 'errored' })).toEqual({ phase: 'plan', title: 'Plan Error' });
  });

  it('is the plan phase, titled Run Error, when the run errored after its plan and before any apply', () => {
    expect(runErrorPhase({ status: 'errored', 'status-timestamps': { 'planned-at': at } })).toEqual({
      phase: 'plan',
      title: 'Run Error',
    });
  });

  it('is the apply phase once the apply started', () => {
    const timestamps = { 'planned-at': at, 'applying-at': at };
    expect(runErrorPhase({ status: 'errored', 'status-timestamps': timestamps })).toEqual({
      phase: 'apply',
      title: 'Apply Error',
    });
    expect(runErrorPhase({ status: 'errored', operation: 'destroy', 'status-timestamps': timestamps })).toEqual({
      phase: 'apply',
      title: 'Destroy Error',
    });
  });
});
