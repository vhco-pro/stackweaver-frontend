// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { expect, it } from 'vitest';
import { applyCounts, planCounts } from './phaseSummary';

it('falls back to counting managed plan changes, counting both sides of a replacement', () => {
  expect(planCounts({ resource_changes: [
    { change: { actions: ['create'] } },
    { change: { actions: ['delete', 'create'] } },
    { change: { actions: ['update'] } },
    { change: { actions: ['no-op'] } },
    { mode: 'data', change: { actions: ['delete'] } },
  ] })).toEqual({ add: 2, change: 1, destroy: 1 });
});

it('counts both sides of a completed apply replacement and counts unfinished rows separately', () => {
  expect(applyCounts([
    { address: 'terraform_data.replaced', action: 'replace', status: 'completed' },
    { address: 'terraform_data.updated', action: 'update', status: 'completed' },
    { address: 'terraform_data.failed', action: 'replace', status: 'failed' },
    { address: 'terraform_data.unstarted', action: 'delete', status: 'pending' },
  ], true)).toEqual({ add: 1, change: 1, destroy: 1, failed: 1, notStarted: 1 });
});
