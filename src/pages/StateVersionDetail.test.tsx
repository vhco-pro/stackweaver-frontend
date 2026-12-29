// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { stateVersionsApi } from '@/api/client';
import { toast } from '@/lib/toast';
import StateVersionDetail from './StateVersionDetail';

vi.mock('@/api/client', () => ({ stateVersionsApi: { get: vi.fn(), getRawState: vi.fn(), list: vi.fn() } }));
vi.mock('@/lib/toast', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

it('reports a refused state version ID copy', async () => {
  const state = { id: 'sv-1', workspace_id: 'ws-1', version: 1, created_at: '2026-12-01T00:00:00Z' };
  vi.mocked(stateVersionsApi.get).mockResolvedValue(state);
  vi.mocked(stateVersionsApi.getRawState).mockResolvedValue({});
  vi.mocked(stateVersionsApi.list).mockResolvedValue([state]);
  const user = userEvent.setup();
  vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'));
  renderStateVersion();
  await user.click(await screen.findByRole('button', { name: 'Copy state version ID' }));
  expect(toast.success).not.toHaveBeenCalled();
  expect(toast.error).toHaveBeenCalledWith('Copying state version ID failed');
});


function renderStateVersion() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/workspaces/prod/state/sv-1']}>
        <Routes>
          <Route path="/app/:orgName/workspaces/:workspaceName/state/:stateVersionId" element={<StateVersionDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it.each(['metadata', 'download'])('shows key guidance when the state %s is unreadable', async (request) => {
  const state = { id: 'sv-1', workspace_id: 'ws-1', version: 1, created_at: '2026-12-01T00:00:00Z' };
  const detail = 'The state cannot be opened. Ask your administrator to check ENCRYPTION_KEY.';
  vi.mocked(stateVersionsApi.get).mockResolvedValue(state);
  vi.mocked(stateVersionsApi.getRawState).mockResolvedValue({});
  vi.mocked(stateVersionsApi.list).mockResolvedValue([state]);
  if (request === 'metadata') {
    vi.mocked(stateVersionsApi.get).mockRejectedValueOnce(new Error(detail));
  } else {
    vi.mocked(stateVersionsApi.getRawState).mockRejectedValueOnce(new Error(detail));
  }
  renderStateVersion();
  expect(await screen.findByText(detail)).toBeVisible();
  if (request === 'download') {
    expect(screen.getByRole('button', { name: 'Download' })).toBeDisabled();
  }
});

it('shows why the changes are missing when the previous version is unreadable', async () => {
  const state = { id: 'sv-1', workspace_id: 'ws-1', version: 2, created_at: '2026-12-02T00:00:00Z' };
  const previous = { id: 'sv-0', workspace_id: 'ws-1', version: 1, created_at: '2026-12-01T00:00:00Z' };
  const detail = 'The state cannot be opened. Ask your administrator to check ENCRYPTION_KEY.';
  vi.mocked(stateVersionsApi.get).mockResolvedValue(state);
  vi.mocked(stateVersionsApi.list).mockResolvedValue([state, previous]);
  vi.mocked(stateVersionsApi.getRawState).mockImplementation(id =>
    id === previous.id ? Promise.reject(new Error(detail)) : Promise.resolve({ serial: 2 }));
  renderStateVersion();
  expect(await screen.findByRole('alert')).toHaveTextContent(detail);
  expect(screen.getByRole('heading', { name: 'Changes in this version' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Download' })).toBeEnabled();
});
