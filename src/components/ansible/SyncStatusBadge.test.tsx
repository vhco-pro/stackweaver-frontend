// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { STATUS_TONES } from '@/lib/ramps';
import { SyncStatusBadge } from './SyncStatusBadge';

const toneClasses = (tone: keyof typeof STATUS_TONES) => STATUS_TONES[tone].split(' ');

describe('SyncStatusBadge', () => {
  it.each([
    ['successful', 'Synced', 'ok'],
    ['syncing', 'Syncing', 'run'],
    ['pending', 'Syncing', 'run'],
    ['running', 'Syncing', 'run'],
    ['failed', 'Failed', 'fail'],
    ['canceled', 'Canceled', 'warn'],
    ['never_synced', 'Never synced', 'idle'],
    [undefined, 'Never synced', 'idle'],
  ] as const)('shows %s as %s in the %s tone', (status, label, tone) => {
    render(<SyncStatusBadge status={status} />);
    const badge = screen.getByText(label);
    for (const cls of toneClasses(tone)) expect(badge.className).toContain(cls);
  });

  it('is never a solid fill, and says its state in words', () => {
    render(<SyncStatusBadge status="failed" />);
    const badge = screen.getByText('Failed');
    expect(badge.className).not.toMatch(/(^| )bg-(destructive|primary|green-[0-9]+|red-[0-9]+)( |$)/);
    expect(badge.textContent).toBe('Failed');
  });

  it('spins only while a sync is running', () => {
    const { container, rerender } = render(<SyncStatusBadge status="running" />);
    expect(container.querySelector('svg.animate-spin')).not.toBeNull();
    rerender(<SyncStatusBadge status="successful" />);
    expect(container.querySelector('svg.animate-spin')).toBeNull();
  });
});
