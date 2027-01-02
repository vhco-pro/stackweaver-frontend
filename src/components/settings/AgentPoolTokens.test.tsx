// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Pins the rotate action on the agent token row: it confirms in a dialog, rotates with the default
// grace window, reveals the replacement once, and says when the old token stops working.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AgentPoolTokens poolId="pool-1" />
    </QueryClientProvider>,
  );
}

describe('AgentPoolTokens rotate', () => {
  beforeEach(() => {
    vi.mocked(agentTokensApi.list).mockResolvedValue([
      { id: 'at-1', description: 'prod agents', created_at: '2026-09-01T00:00:00Z' },
    ]);
    vi.mocked(agentTokensApi.rotate).mockResolvedValue({
      token: { id: 'at-2', description: 'prod agents', token: 'tfe-newsecret' },
      rotatedFrom: 'at-1',
      previousExpiresAt: '2026-09-30T12:00:00Z',
    });
  });

  it('marks a long description without creating an agent token', async () => {
    vi.mocked(agentTokensApi.create).mockResolvedValueOnce({ id: 'created', description: 'fixture' });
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
