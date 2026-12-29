// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// A run whose apply was lost with its launcher ends with the launcher-lost reason and is never
// re-run on its own (#933, decision 16): the run page offers the person the re-queue, which
// applies the saved plan as a new attempt. Nothing else is offered it.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { runsApi } from '@/api/client';
import { toast } from '@/lib/toast';
import { LostApplyRequeue } from './LostApplyRequeue';
import { isLostApply } from '@/lib/lostApply';

vi.mock('@/api/client', () => ({ runsApi: { apply: vi.fn() } }));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const tail = ': the apply was not retried, because running it twice could change infrastructure twice; re-queue the apply to apply the saved plan as a new attempt';
const lost = 'launcher lost during apply' + tail;
// Runs that lost their launcher before the standard names stored the older reason, and keep it.
const lostBeforeRename = 'runner lost during apply' + tail;

describe('LostApplyRequeue', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('recognises only an errored run with the launcher-lost reason, old or new', () => {
    expect(isLostApply({ status: 'errored', error_message: lost })).toBe(true);
    expect(isLostApply({ status: 'errored', error_message: lostBeforeRename })).toBe(true);
    expect(isLostApply({ status: 'errored', error_message: 'Error: apply failed' })).toBe(false);
    expect(isLostApply({ status: 'applying', error_message: lost })).toBe(false);
  });

  it('re-queues the apply and reports it', async () => {
    vi.mocked(runsApi.apply).mockResolvedValue({ data: {} } as never);
    const onRequeued = vi.fn();
    render(<LostApplyRequeue runId="run-1" onRequeued={onRequeued} />);
    await userEvent.click(screen.getByRole('button', { name: 'Re-queue apply' }));
    expect(runsApi.apply).toHaveBeenCalledWith('run-1');
    expect(onRequeued).toHaveBeenCalled();
  });

  it('asks for a new plan when the state changed since the plan was made', async () => {
    const refusal = 'The workspace state changed after planning. Start a new plan before applying.';
    vi.mocked(runsApi.apply).mockRejectedValue(Object.assign(new Error(refusal), { status: 409, code: 'saved_plan_stale' }));
    render(<LostApplyRequeue runId="run-1" onRequeued={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Re-queue apply' }));
    expect(await screen.findByText(/start a new plan/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Re-queue apply' })).not.toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('keeps the re-queue after any other refusal', async () => {
    vi.mocked(runsApi.apply).mockRejectedValue(Object.assign(new Error('Workspace is locked.'), { status: 409 }));
    render(<LostApplyRequeue runId="run-1" onRequeued={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Re-queue apply' }));
    expect(toast.error).toHaveBeenCalledWith('Workspace is locked.');
    expect(screen.getByRole('button', { name: 'Re-queue apply' })).toBeEnabled();
  });
});
