// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Pins the rotate action on the agent token row: it confirms in a dialog, rotates with the default
// grace window, reveals the replacement once, and says when the old token stops working.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { agentTokensApi } from '@/api/client';
import { AgentPoolTokens } from './AgentPoolTokens';

vi.mock('@/api/client', () => ({
  agentTokensApi: {
    list: vi.fn(),
    create: vi.fn(),
    delete: vi.fn(),
    rotate: vi.fn(),
  },
}));

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function renderTokens() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000, refetchOnWindowFocus: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AgentPoolTokens poolId="pool-1" />
    </QueryClientProvider>,
  );
}

describe('AgentPoolTokens rotate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(agentTokensApi.list).mockResolvedValue([
      { id: 'at-1', description: 'prod agents', created_at: '2026-09-01T00:00:00Z' },
    ]);
    vi.mocked(agentTokensApi.rotate).mockResolvedValue({
      token: { id: 'at-2', description: 'prod agents', token: 'tfe-newsecret' },
      rotatedFrom: 'at-1',
      previousExpiresAt: '2999-09-30T12:00:00Z',
    });
  });

  it('marks a long description without creating an agent token', async () => {
    const user = userEvent.setup();
    renderTokens();
    const description = screen.getByRole('textbox', { name: 'Agent token description' });
    fireEvent.change(description, { target: { value: 'a'.repeat(256) } });
    await user.click(screen.getByRole('button', { name: 'New token' }));

    expect(description).toHaveAccessibleDescription('Description must be at most 255 characters.');
    expect(agentTokensApi.create).not.toHaveBeenCalled();
  });

  it('reports an unreadable token list and retries it', async () => {
    vi.mocked(agentTokensApi.list).mockRejectedValueOnce(new Error('Unavailable'));
    const user = userEvent.setup();
    renderTokens();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not load agent tokens');
    expect(screen.queryByText('No agent tokens yet.')).not.toBeInTheDocument();
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('prod agents')).toBeVisible();
  });

  it('rotates with the default grace window and reveals the new token once', async () => {
    const user = userEvent.setup();
    renderTokens();

    await user.click(await screen.findByRole('button', { name: /rotate agent token prod agents/i }));
    expect(screen.getByRole('dialog', { name: /rotate agent token/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^rotate token$/i }));

    expect(agentTokensApi.rotate).toHaveBeenCalledWith('at-1', 24);
    expect(await screen.findByText('tfe-newsecret')).toBeInTheDocument();
    expect(screen.getByText('Agent token rotated')).toBeInTheDocument();
    expect(screen.getByText(/previous token keeps working until/i)).toBeInTheDocument();
  });

  it.each([0, 24])('says the previous token is retired with %i hours of requested grace when its expiry has passed', async (hours) => {
    vi.mocked(agentTokensApi.rotate).mockResolvedValueOnce({
      token: { id: 'at-2', description: 'prod agents', token: 'tfe-newsecret' },
      rotatedFrom: 'at-1',
      previousExpiresAt: new Date(Date.now() - 1_000).toISOString(),
    });
    const user = userEvent.setup();
    renderTokens();

    await user.click(await screen.findByRole('button', { name: 'Rotate agent token prod agents' }));
    if (hours === 0) {
      screen.getByRole('combobox', { name: 'Grace period for the current token' }).focus();
      await user.keyboard('{Enter}{Home}{Enter}');
    }
    await user.click(screen.getByRole('button', { name: 'Rotate token' }));

    expect(agentTokensApi.rotate).toHaveBeenLastCalledWith('at-1', hours);
    expect(await screen.findByText('tfe-newsecret')).toBeVisible();
    expect(screen.getByText(/previous token has been retired/i)).toBeVisible();
  });

  it('updates the rotation banner when the previous token is revoked during grace', async () => {
    const previous = { id: 'at-1', description: 'prod agents' };
    const replacement = { id: 'at-2', description: 'replacement' };
    vi.mocked(agentTokensApi.rotate).mockImplementationOnce(() => {
      vi.mocked(agentTokensApi.list).mockResolvedValue([previous, replacement]);
      return Promise.resolve({
        token: { ...replacement, token: 'tfe-newsecret' },
        rotatedFrom: previous.id,
        previousExpiresAt: '2999-09-30T12:00:00Z',
      });
    });
    vi.mocked(agentTokensApi.delete).mockImplementationOnce(() => {
      vi.mocked(agentTokensApi.list).mockResolvedValue([replacement]);
      return Promise.resolve();
    });
    const user = userEvent.setup();
    renderTokens();

    await user.click(await screen.findByRole('button', { name: 'Rotate agent token prod agents' }));
    await user.click(screen.getByRole('button', { name: 'Rotate token' }));
    expect(await screen.findByText(/previous token keeps working until/i)).toBeVisible();

    const previousRow = screen.getByText(previous.description).closest('li');
    if (!previousRow) throw new Error('Missing previous token row');
    await user.click(within(previousRow).getByRole('button', { name: 'Revoke' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Revoke' }));

    await waitFor(() => { expect(previousRow).not.toBeInTheDocument(); });
    expect(agentTokensApi.delete).toHaveBeenLastCalledWith(previous.id);
    expect(screen.getByText('tfe-newsecret')).toBeVisible();
    expect(screen.getByText(/previous token has been retired/i)).toBeVisible();
  });

  it('refreshes last used when the agent token window regains focus', async () => {
    renderTokens();
    expect(await screen.findByText('Last used: Never')).toBeVisible();

    const used = '2026-09-01T00:00:00Z';
    vi.mocked(agentTokensApi.list).mockResolvedValue([{ id: 'at-1', description: 'prod agents', last_used_at: used }]);
    act(() => { window.dispatchEvent(new Event('focus')); });
    expect(agentTokensApi.list).toHaveBeenCalledTimes(2);
    expect(await screen.findByText('Last used: ' + new Date(used).toLocaleDateString())).toBeVisible();
  });

  it('shows when a rotated token expires', async () => {
    vi.mocked(agentTokensApi.list).mockResolvedValue([
      { id: 'at-1', description: 'old agents', expired_at: '2999-01-01T00:00:00Z' },
    ]);
    renderTokens();
    expect(await screen.findByText(/rotated, expires/i)).toBeInTheDocument();
  });
});

// Revoking asks in the in-app dialog, not the browser's native confirm, and the token is deleted
// only when that dialog is confirmed.
describe('AgentPoolTokens revoke', () => {
  beforeEach(() => {
    vi.mocked(agentTokensApi.delete).mockReset();
    vi.mocked(agentTokensApi.delete).mockResolvedValue(undefined);
    vi.mocked(agentTokensApi.list).mockResolvedValue([
      { id: 'at-1', description: 'prod agents', created_at: '2026-09-01T00:00:00Z' },
    ]);
  });

  it('does not revoke when the dialog is cancelled', async () => {
    const user = userEvent.setup();
    renderTokens();

    await user.click(await screen.findByRole('button', { name: /^revoke$/i }));
    const dialog = screen.getByRole('dialog', { name: /revoke agent token\?/i });
    expect(within(dialog).getByText(/revoke agent token "prod agents"\?/i)).toBeInTheDocument();
    expect(agentTokensApi.delete).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: /^cancel$/i }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(agentTokensApi.delete).not.toHaveBeenCalled();
  });

  it('clears the revealed agent token after revoking it', async () => {
    const created = { id: 'at-2', description: 'new agents', token: 'tfe-agent-secret' };
    vi.mocked(agentTokensApi.create).mockImplementation(() => {
      vi.mocked(agentTokensApi.list).mockResolvedValue([{ id: created.id, description: created.description }]);
      return Promise.resolve(created);
    });
    vi.mocked(agentTokensApi.delete).mockImplementation(() => {
      vi.mocked(agentTokensApi.list).mockResolvedValue([]);
      return Promise.resolve();
    });
    const user = userEvent.setup();
    renderTokens();
    await user.type(screen.getByRole('textbox', { name: 'Agent token description' }), created.description);
    await user.click(screen.getByRole('button', { name: 'New token' }));
    expect(await screen.findByText(created.token)).toBeVisible();

    await user.click(await screen.findByRole('button', { name: 'Revoke' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Revoke' }));
    expect(await screen.findByText('No agent tokens yet.')).toBeVisible();
    expect(screen.queryByText(created.token)).not.toBeInTheDocument();
  });

  it('revokes only once the dialog is confirmed', async () => {
    const user = userEvent.setup();
    renderTokens();

    await user.click(await screen.findByRole('button', { name: /^revoke$/i }));
    expect(agentTokensApi.delete).not.toHaveBeenCalled();

    const dialog = screen.getByRole('dialog', { name: /revoke agent token\?/i });
    await user.click(within(dialog).getByRole('button', { name: /^revoke$/i }));

    await waitFor(() => { expect(agentTokensApi.delete).toHaveBeenCalledWith('at-1'); });
    expect(agentTokensApi.delete).toHaveBeenCalledTimes(1);
  });
});
