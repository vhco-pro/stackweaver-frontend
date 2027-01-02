// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Generating a token replaces the live one, so the component may offer it only when it knows
// that there is none. A failed read is not that answer.

import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { teamsApi } from '@/api/client';
import { toast } from '@/lib/toast';
import { TeamToken } from './TeamToken';

vi.mock('@/api/client', () => ({
  teamsApi: { getToken: vi.fn(), createToken: vi.fn(), deleteToken: vi.fn() },
}));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const renderToken = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000, refetchOnWindowFocus: false } } })}>
      <TeamToken teamId="team-1" />
    </QueryClientProvider>,
  );

beforeEach(() => { vi.clearAllMocks(); });

describe('TeamToken', () => {
  it('offers no Generate after a failed read, and recovers on retry', async () => {
    vi.mocked(teamsApi.getToken).mockRejectedValueOnce(Object.assign(new Error('unavailable'), { status: 500 }));
    const user = userEvent.setup();
    renderToken();

    expect(await screen.findByText('Could not load the team token')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Generate token' })).not.toBeInTheDocument();
    expect(screen.queryByText('No team token yet.')).not.toBeInTheDocument();

    vi.mocked(teamsApi.getToken).mockResolvedValue({ id: 'at-1', created_at: '2026-01-01T00:00:00Z' });
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'Regenerate' })).toBeInTheDocument();
    expect(teamsApi.createToken).not.toHaveBeenCalled();
  });

  it.each([
    [-60_000, 'Expired'],
    [60_000, 'Active'],
  ])('shows the status of a token expiring in %i ms', async (offset, status) => {
    vi.mocked(teamsApi.getToken).mockResolvedValue({
      id: 'at-1',
      created_at: '2026-01-01T00:00:00Z',
      expired_at: new Date(Date.now() + offset).toISOString(),
    });
    renderToken();

    expect(await screen.findByText(status)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Revoke' })).toBeEnabled();
  });

  it('shows Expired on the next render after the deadline without fetching again', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    onTestFinished(() => { vi.useRealTimers(); });
    vi.setSystemTime(new Date('2026-09-01T11:50:00Z'));
    vi.mocked(teamsApi.getToken).mockResolvedValue({
      id: 'at-1',
      created_at: '2026-09-01T11:00:00Z',
      expired_at: '2026-09-01T12:00:00Z',
    });
    const user = userEvent.setup();
    renderToken();
    expect(await screen.findByText('Active')).toBeVisible();

    vi.setSystemTime(new Date('2026-09-01T12:05:00Z'));
    await user.click(screen.getByRole('button', { name: 'Revoke' }));
    expect(screen.getByRole('dialog')).toBeVisible();
    expect(teamsApi.getToken).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Expired')).toBeVisible();
  });

  it('refreshes last used when the token card window regains focus', async () => {
    const token = { id: 'at-1', created_at: '2026-01-01T00:00:00Z' };
    vi.mocked(teamsApi.getToken).mockResolvedValue(token);
    renderToken();
    expect(await screen.findByText('Last used: Never')).toBeVisible();

    vi.mocked(teamsApi.getToken).mockResolvedValue({ ...token, last_used_at: token.created_at });
    act(() => { window.dispatchEvent(new Event('focus')); });
    expect(teamsApi.getToken).toHaveBeenCalledTimes(2);
    expect(await screen.findByText('Last used: ' + new Date(token.created_at).toLocaleDateString())).toBeVisible();
  });

  it('offers Generate when there is no token', async () => {
    vi.mocked(teamsApi.getToken).mockResolvedValue(null);
    renderToken();
    expect(await screen.findByRole('button', { name: 'Generate token' })).toBeInTheDocument();
  });

  // The next read has not answered yet, and a second Generate would revoke the token just shown.
  it('asks before it replaces the token it has just generated', async () => {
    vi.mocked(teamsApi.getToken).mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockReturnValue(new Promise(() => {}));
    vi.mocked(teamsApi.createToken).mockResolvedValue({ id: 'at-1', token: 'secret-value', created_at: '2026-01-01T00:00:00Z' });
    const user = userEvent.setup();
    renderToken();
    await user.click(await screen.findByRole('button', { name: 'Generate token' }));
    await user.click(await screen.findByRole('button', { name: 'Regenerate' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(teamsApi.createToken).toHaveBeenCalledTimes(1);
  });

  // Another tab can have made one since "no token" was read, and creating would revoke it.
  it('asks before it replaces a token made elsewhere since the page read none', async () => {
    vi.mocked(teamsApi.getToken).mockResolvedValueOnce(null).mockResolvedValue({ id: 'at-2', created_at: '2026-01-01T00:00:00Z' });
    const user = userEvent.setup();
    renderToken();
    await user.click(await screen.findByRole('button', { name: 'Generate token' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(teamsApi.createToken).not.toHaveBeenCalled();
  });

  it('generates nothing when it cannot check for an existing token', async () => {
    vi.mocked(teamsApi.getToken).mockResolvedValueOnce(null).mockRejectedValue(new Error('unavailable'));
    const user = userEvent.setup();
    renderToken();
    await user.click(await screen.findByRole('button', { name: 'Generate token' }));
    await vi.waitFor(() => { expect(toast.error).toHaveBeenCalled(); });
    expect(teamsApi.createToken).not.toHaveBeenCalled();
  });

  // The page stays mounted across a switch, and the check of the one it left must not act on the other.
  it('generates nothing after a switch while it checks', async () => {
    let answer: (token: null) => void = () => {};
    const pending = new Promise<null>((resolve) => { answer = resolve; });
    vi.mocked(teamsApi.getToken).mockResolvedValue(null).mockResolvedValueOnce(null).mockReturnValueOnce(pending);
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const at = (teamId: string) => <QueryClientProvider client={client}><TeamToken teamId={teamId} /></QueryClientProvider>;
    const { rerender } = render(at('team-1'));
    await user.click(await screen.findByRole('button', { name: 'Generate token' }));
    rerender(at('team-2'));
    await screen.findByRole('button', { name: 'Generate token' });
    await act(async () => {
      answer(null);
      await pending;
    });
    // The read has settled and what followed it has run: no mutation was started.
    await vi.waitFor(() => { expect(client.isFetching()).toBe(0); });
    expect(client.getMutationCache().getAll()).toHaveLength(0);
    expect(teamsApi.createToken).not.toHaveBeenCalled();
  });

  it('keeps the one-time secret visible when the follow-up read finds no current token', async () => {
    let finishRead!: (token: null) => void;
    const pending = new Promise<null>(resolve => { finishRead = resolve; });
    vi.mocked(teamsApi.getToken).mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockReturnValueOnce(pending);
    vi.mocked(teamsApi.createToken).mockResolvedValue({ id: 'at-1', token: 'secret-value', created_at: '2026-01-01T00:00:00Z' });
    const user = userEvent.setup();
    renderToken();
    await user.click(await screen.findByRole('button', { name: 'Generate token' }));
    expect(await screen.findByText('secret-value')).toBeVisible();

    await act(async () => { finishRead(null); await pending; });
    expect(await screen.findByRole('button', { name: 'Generate token' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Regenerate' })).not.toBeInTheDocument();
    expect(screen.getByText('secret-value')).toBeVisible();
  });

  it('does not show the generated secret after a switch', async () => {
    vi.mocked(teamsApi.getToken).mockResolvedValue(null);
    vi.mocked(teamsApi.createToken).mockResolvedValue({ id: 'at-1', token: 'secret-value', created_at: '2026-01-01T00:00:00Z' });
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const at = (teamId: string) => <QueryClientProvider client={client}><TeamToken teamId={teamId} /></QueryClientProvider>;
    const { rerender } = render(at('team-1'));
    await user.click(await screen.findByRole('button', { name: 'Generate token' }));
    expect(await screen.findByText('secret-value')).toBeInTheDocument();
    rerender(at('team-2'));
    expect(screen.queryByText('secret-value')).not.toBeInTheDocument();
  });
});
