// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { CheckCircle, CircleX, EyeOff, LifeBuoy, RefreshCw, SkipForward, Unplug } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import { HOST_STATUS_META } from './hostStatus';

describe('HOST_STATUS_META icons', () => {
  it('uses the owner-chosen icons for failed, unreachable, rescued and skipped', () => {
    expect(HOST_STATUS_META.failed.Icon).toBe(CircleX);
    expect(HOST_STATUS_META.unreachable.Icon).toBe(Unplug);
    expect(HOST_STATUS_META.rescued.Icon).toBe(LifeBuoy);
    expect(HOST_STATUS_META.skipped.Icon).toBe(SkipForward);
  });

  it('keeps ok, changed and ignored as they were', () => {
    expect(HOST_STATUS_META.ok.Icon).toBe(CheckCircle);
    expect(HOST_STATUS_META.changed.Icon).toBe(RefreshCw);
    expect(HOST_STATUS_META.ignored.Icon).toBe(EyeOff);
  });

  it('keeps every label unchanged', () => {
    expect(Object.fromEntries(Object.entries(HOST_STATUS_META).map(([k, v]) => [k, v.label]))).toEqual({
      ok: 'ok',
      changed: 'changed',
      failed: 'failed',
      unreachable: 'unreachable',
      skipped: 'skipped',
      rescued: 'rescued',
      ignored: 'ignored',
    });
  });
});
