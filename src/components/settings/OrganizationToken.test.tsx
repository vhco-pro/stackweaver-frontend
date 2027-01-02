// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Generating a token replaces the live one, so the component may offer it only when it knows
// that there is none. A failed read is not that answer.

import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { organizationsApi } from '@/api/client';
import { toast } from '@/lib/toast';
import { OrganizationToken } from './OrganizationToken';

vi.mock('@/api/client', () => ({
  organizationsApi: { getToken: vi.fn(), createToken: vi.fn(), deleteToken: vi.fn() },
}));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const renderToken = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000, refetchOnWindowFocus: false } } })}>
      <OrganizationToken orgName="acme" />
    </QueryClientProvider>,
  );

beforeEach(() => { vi.clearAllMocks(); });

describe('OrganizationToken', () => {
  it('offers no Generate after a failed read, and recovers on retry', async () => {
    vi.mocked(organizationsApi.getToken).mockRejectedValueOnce(Object.assign(new Error('unavailable'), { status: 500 }));
    const user = userEvent.setup();
    renderToken();

    expect(await screen.findByText('Could not load the organization token')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Generate token' })).not.toBeInTheDocument();
    expect(screen.queryByText('No organization token yet.')).not.toBeInTheDocument();

    vi.mocked(organizationsApi.getToken).mockResolvedValue({ id: 'at-1', created_at: '2026-01-01T00:00:00Z' });
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'Regenerate' })).toBeInTheDocument();
    expect(organizationsApi.createToken).not.toHaveBeenCalled();
  });

  it.each([
    [-60_000, 'Expired'],
    [60_000, 'Active'],
  ])('shows the status of a token expiring in %i ms', async (offset, status) => {
    vi.mocked(organizationsApi.getToken).mockResolvedValue({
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
    vi.mocked(organizationsApi.getToken).mockResolvedValue({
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
    expect(organizationsApi.getToken).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Expired')).toBeVisible();
  });

  it('refreshes last used when the token card window regains focus', async () => {
    const token = { id: 'at-1', created_at: '2026-01-01T00:00:00Z' };
    vi.mocked(organizationsApi.getToken).mockResolvedValue(token);
    renderToken();
    expect(await screen.findByText('Last used: Never')).toBeVisible();

    vi.mocked(organizationsApi.getToken).mockResolvedValue({ ...token, last_used_at: token.created_at });
    act(() => { window.dispatchEvent(new Event('focus')); });
    expect(organizationsApi.getToken).toHaveBeenCalledTimes(2);
    expect(await screen.findByText('Last used: ' + new Date(token.created_at).toLocaleDateString())).toBeVisible();
  });

  it('offers Generate when there is no token', async () => {
    vi.mocked(organizationsApi.getToken).mockResolvedValue(null);
    renderToken();
    expect(await screen.findByRole('button', { name: 'Generate token' })).toBeInTheDocument();
  });

  // The next read has not answered yet, and a second Generate would revoke the token just shown.
  it('asks before it replaces the token it has just generated', async () => {
    vi.mocked(organizationsApi.getToken).mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockReturnValue(new Promise(() => {}));
    vi.mocked(organizationsApi.createToken).mockResolvedValue({ id: 'at-1', token: 'secret-value', created_at: '2026-01-01T00:00:00Z' });
    const user = userEvent.setup();
    renderToken();
    await user.click(await screen.findByRole('button', { name: 'Generate token' }));
    await user.click(await screen.findByRole('button', { name: 'Regenerate' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(organizationsApi.createToken).toHaveBeenCalledTimes(1);
  });

  // Another tab can have made one since "no token" was read, and creating would revoke it.
  it('asks before it replaces a token made elsewhere since the page read none', async () => {
    vi.mocked(organizationsApi.getToken).mockResolvedValueOnce(null).mockResolvedValue({ id: 'at-2', created_at: '2026-01-01T00:00:00Z' });
    const user = userEvent.setup();
    renderToken();
    await user.click(await screen.findByRole('button', { name: 'Generate token' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(organizationsApi.createToken).not.toHaveBeenCalled();
  });

  it('generates nothing when it cannot check for an existing token', async () => {
    vi.mocked(organizationsApi.getToken).mockResolvedValueOnce(null).mockRejectedValue(new Error('unavailable'));
    const user = userEvent.setup();
    renderToken();
    await user.click(await screen.findByRole('button', { name: 'Generate token' }));
    await vi.waitFor(() => { expect(toast.error).toHaveBeenCalled(); });
    expect(organizationsApi.createToken).not.toHaveBeenCalled();
  });

  // The page stays mounted across a switch, and the check of the one it left must not act on the other.
  it('generates nothing after a switch while it checks', async () => {
    let answer: (token: null) => void = () => {};
    const pending = new Promise<null>((resolve) => { answer = resolve; });
    vi.mocked(organizationsApi.getToken).mockResolvedValue(null).mockResolvedValueOnce(null).mockReturnValueOnce(pending);
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const at = (orgName: string) => <QueryClientProvider client={client}><OrganizationToken orgName={orgName} /></QueryClientProvider>;
    const { rerender } = render(at('acme'));
    await user.click(await screen.findByRole('button', { name: 'Generate token' }));
    rerender(at('other'));
    await screen.findByRole('button', { name: 'Generate token' });
    await act(async () => {
      answer(null);
      await pending;
    });
    // The read has settled and what followed it has run: no mutation was started.
    await vi.waitFor(() => { expect(client.isFetching()).toBe(0); });
    expect(client.getMutationCache().getAll()).toHaveLength(0);
    expect(organizationsApi.createToken).not.toHaveBeenCalled();
  });

  it('keeps the one-time secret visible when the follow-up read finds no current token', async () => {
    let finishRead!: (token: null) => void;
    const pending = new Promise<null>(resolve => { finishRead = resolve; });
    vi.mocked(organizationsApi.getToken).mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockReturnValueOnce(pending);
    vi.mocked(organizationsApi.createToken).mockResolvedValue({ id: 'at-1', token: 'secret-value', created_at: '2026-01-01T00:00:00Z' });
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
    vi.mocked(organizationsApi.getToken).mockResolvedValue(null);
    vi.mocked(organizationsApi.createToken).mockResolvedValue({ id: 'at-1', token: 'secret-value', created_at: '2026-01-01T00:00:00Z' });
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const at = (orgName: string) => <QueryClientProvider client={client}><OrganizationToken orgName={orgName} /></QueryClientProvider>;
    const { rerender } = render(at('acme'));
    await user.click(await screen.findByRole('button', { name: 'Generate token' }));
    expect(await screen.findByText('secret-value')).toBeInTheDocument();
    rerender(at('other'));
    expect(screen.queryByText('secret-value')).not.toBeInTheDocument();
  });
});
