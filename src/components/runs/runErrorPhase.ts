// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/** The run fields that decide where the run page shows why a run errored. */
export interface RunErrorPhaseInput {
  status: string;
  operation?: string;
  'status-timestamps'?: { 'planned-at'?: string; 'applying-at'?: string };
}

/** The phase that shows a run's error, and the error's title. */
export interface RunErrorPlacement {
  phase: 'plan' | 'apply';
  title: string;
}

/**
 * Where the run page shows why a run errored. Once an apply started, the apply phase shows it.
 * Before that the apply phase is not shown at all, so the plan phase does, including for a run
 * that errored after its plan finished: an empty apply whose plan could not be read, or a run
 * stopped before its apply.
 */
export function runErrorPhase(run: RunErrorPhaseInput): RunErrorPlacement | null {
  if (run.status !== 'errored') return null;
  const timestamps = run['status-timestamps'];
  if (timestamps?.['applying-at']) {
    return { phase: 'apply', title: run.operation === 'destroy' ? 'Destroy Error' : 'Apply Error' };
  }
  return { phase: 'plan', title: timestamps?.['planned-at'] ? 'Run Error' : 'Plan Error' };
}
