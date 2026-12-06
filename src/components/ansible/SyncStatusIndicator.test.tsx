// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// The list's sync indicator shows a canceled sync with its reason (#1166, AC-12), also before the
// first successful sync, and offers a retry as for a failure.

import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SyncStatusIndicator } from './SyncStatusIndicator';

const reason = "canceled: the inventory's sync source changed; request a sync again";

describe('SyncStatusIndicator', () => {
  it('labels a canceled sync with its reason, before any sync applied', () => {
    render(<SyncStatusIndicator status="canceled" error={reason} showLabel />);
    expect(screen.getByLabelText(`Sync canceled: ${reason}`)).toBeInTheDocument();
    expect(screen.getByText('Sync canceled')).toBeInTheDocument();
  });

  it('shows the reason and a retry in the tooltip', async () => {
    const onRetry = vi.fn();
    const user = userEvent.setup();
    render(<SyncStatusIndicator status="canceled" error={reason} syncedAt={new Date().toISOString()} onRetry={onRetry} />);
    await user.hover(screen.getByLabelText(`Sync canceled: ${reason}`));
    expect((await screen.findAllByText(reason)).length).toBeGreaterThan(0);
    await user.click((await screen.findAllByRole('button', { name: /retry sync/i }))[0]);
    expect(onRetry).toHaveBeenCalled();
  });

  it('keeps a failure as it was', () => {
    render(<SyncStatusIndicator status="failed" error="boom" />);
    expect(screen.getByLabelText('Sync failed: boom')).toBeInTheDocument();
  });
});
