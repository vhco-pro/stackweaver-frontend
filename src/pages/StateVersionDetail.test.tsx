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
  await user.click(await screen.findByRole('button', { name: 'Copy state version ID' }));
  expect(toast.success).not.toHaveBeenCalled();
  expect(toast.error).toHaveBeenCalledWith('Copying state version ID failed');
});
