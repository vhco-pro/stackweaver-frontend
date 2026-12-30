// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// A sync an edit or delete stopped is "canceled" (#1166, AC-12): it is its own state, ranked just
// below a failure, and an API that never sends it buckets exactly as before.

import { describe, it, expect } from 'vitest';
import { normalizeSyncState, syncStateRank } from './syncStatus';

describe('normalizeSyncState', () => {
  it('maps canceled to its own state', () => {
    expect(normalizeSyncState('canceled')).toBe('canceled');
  });

  it('keeps the states an API without canceled sends', () => {
    expect(normalizeSyncState('successful')).toBe('success');
    expect(normalizeSyncState('syncing')).toBe('syncing');
    expect(normalizeSyncState('pending')).toBe('syncing');
    expect(normalizeSyncState('failed')).toBe('failed');
    expect(normalizeSyncState('never_synced')).toBe('never');
    expect(normalizeSyncState(undefined)).toBe('unknown');
  });

  it('ranks canceled below failed and above syncing', () => {
    expect(syncStateRank('failed')).toBeGreaterThan(syncStateRank('canceled'));
    expect(syncStateRank('canceled')).toBeGreaterThan(syncStateRank('syncing'));
  });
});

it('marks a pending sync with a reason as failed', () => {
  expect(normalizeSyncState('pending', 'Could not request a sync')).toBe('failed');
});
