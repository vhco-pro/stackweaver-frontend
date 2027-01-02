// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { runsApi } from '@/api/client';
import { endingApplyFromAttributes, endingApplyFromPlacement } from '@/lib/endingApply';
import { placementFromAttributes } from '@/lib/placement';
import { EndingApplyNotice } from './EndingApplyNotice';

vi.mock('@/api/client', () => ({ runsApi: { forceCancel: vi.fn() } }));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const silent = '2026-12-30T10:00:00Z';
const until = '2026-12-30T11:05:00Z';
const show = (node: React.ReactNode) => render(<MemoryRouter>{node}</MemoryRouter>);

describe('EndingApplyNotice', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('reads the ended run from a placement and from a workspace', () => {
    const expected = { run_id: 'run-1', launcher_silent_since: silent, blocked_until: until };
    expect(endingApplyFromAttributes({ 'run-id': 'run-1', 'launcher-silent-since': silent, 'blocked-until': until })).toEqual(expected);
    expect(endingApplyFromAttributes(undefined)).toBeUndefined();
    const wire = { 'blocked-by-run': 'run-1', 'launcher-silent-since': silent, 'blocked-until': until };
    expect(endingApplyFromPlacement(placementFromAttributes({ ...wire, 'queue-reason': 'workspace_apply_ending' }))).toEqual(expected);
    expect(endingApplyFromPlacement(placementFromAttributes({ ...wire, 'queue-reason': 'workspace_queue' }))).toBeUndefined();
  });

  it('is one row that says which run and until when, and opens to since when and who can end it', async () => {
    show(<EndingApplyNotice apply={{ run_id: 'run-1', launcher_silent_since: silent, blocked_until: until }} runPath="/runs/run-1" />);
    const notice = screen.getByRole('status');
    expect(screen.getByRole('link', { name: 'run-1' })).toHaveAttribute('href', '/runs/run-1');
    expect(notice).toHaveTextContent(`Run run-1 may still be applying. This workspace is busy until ${new Date(until).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })} at the latest.`);
    expect(notice).not.toHaveTextContent(/silent|force-cancel/);
    await userEvent.click(screen.getByRole('button', { name: 'Why this workspace is busy', expanded: false }));
    expect(notice).toHaveTextContent(`its launcher has been silent since ${new Date(silent).toLocaleString()}`);
    expect(notice).toHaveTextContent('A workspace admin can force-cancel that run sooner');
    expect(screen.queryByRole('button', { name: 'Force-cancel' })).not.toBeInTheDocument();
  });

  it('leaves out the date of a time today', () => {
    const soon = new Date();
    show(<EndingApplyNotice apply={{ run_id: 'run-1', blocked_until: soon.toISOString() }} />);
    const time = soon.toLocaleTimeString(undefined, { timeStyle: 'short' });
    expect(screen.getByRole('status')).toHaveTextContent(`This run may still be applying. Its workspace is busy until ${time} at the latest.`);
  });

  it('claims no time it does not know', async () => {
    show(<EndingApplyNotice apply={{ run_id: 'run-1' }} />);
    await userEvent.click(screen.getByRole('button', { name: 'Why this workspace is busy' }));
    expect(screen.getByRole('status')).not.toHaveTextContent(/silent|at the latest/);
  });

  it('asks for the recovery of a protected apply, without a time or a force-cancel', async () => {
    const wire = { 'run-id': 'run-1', 'launcher-silent-since': silent, 'recovery-required': true };
    const apply = endingApplyFromAttributes(wire);
    const waiting = placementFromAttributes({ ...wire, 'blocked-by-run': 'run-1', 'queue-reason': 'workspace_apply_ending' });
    expect(endingApplyFromPlacement(waiting)).toEqual(apply);
    if (!apply) throw new Error('no ending apply');
    show(<EndingApplyNotice apply={apply} onForced={vi.fn()} />);
    const notice = screen.getByRole('status');
    expect(notice).toHaveTextContent('This run ended without settling its state. Its workspace is busy until that state is recovered.');
    await userEvent.click(screen.getByRole('button', { name: 'Why this workspace is busy' }));
    expect(notice).toHaveTextContent('Ask the operator of this installation to recover the state.');
    expect(notice).not.toHaveTextContent(/at the latest|A workspace admin can|as soon as/);
    expect(screen.queryByRole('button', { name: 'Force-cancel' })).not.toBeInTheDocument();
  });

  it('forces the cancel only after the person says that the apply has stopped', async () => {
    vi.mocked(runsApi.forceCancel).mockRejectedValueOnce(new Error('Run cannot be force-cancelled')).mockResolvedValueOnce(undefined);
    const onForced = vi.fn();
    show(<EndingApplyNotice apply={{ run_id: 'run-1' }} onForced={onForced} />);
    await userEvent.click(screen.getByRole('button', { name: 'Force-cancel' }));
    expect(runsApi.forceCancel).not.toHaveBeenCalled();
    const confirm = screen.getByRole('button', { name: 'It has stopped, force-cancel' });
    await userEvent.click(confirm);
    expect(await screen.findByText('Run cannot be force-cancelled')).toBeInTheDocument();
    expect(onForced).not.toHaveBeenCalled();
    await userEvent.click(confirm);
    expect(runsApi.forceCancel).toHaveBeenCalledWith('run-1');
    expect(onForced).toHaveBeenCalledOnce();
  });
});
