// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { workspaceDiagramApi } from '@/api/workspaceDiagram';
import WorkspaceDetail from './WorkspaceDetail';

vi.mock('@/contexts/AuthContext', async importOriginal => ({
  ...await importOriginal<typeof import('@/contexts/AuthContext')>(),
  useAuth: () => ({ session: { id: 'session-one' }, user: undefined, isAuthenticated: true }),
}));
vi.mock('@/components/workspace-diagram/WorkspaceDiagram', () => ({ default: () => <p>the graph</p> }));

afterEach(() => { vi.restoreAllMocks(); });

// One failed background check must not throw the reader off the tab: the graph has its own
// deadline for showing anything without a fresh check.
it('keeps the Diagram tab through a failed access check', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.resolve(Response.json({ data: [] })));
  const available = vi.spyOn(workspaceDiagramApi, 'available')
    .mockResolvedValueOnce({ available: true, confirmedAt: Date.now() })
    .mockRejectedValue(new Error('timed out'));
  const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0, staleTime: Infinity } } });
  client.setQueryData(['workspace-detail', 'acme', 'sample'], {
    workspace: { id: 'ws-one', name: 'sample', locked: false, permissions: {} },
    runs: [], variables: [], variableSets: [], stateVersions: [], platformVariableKeys: [],
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/workspaces/sample?tab=diagram']}>
        <Routes>
          <Route path="/app/:orgName/workspaces/:workspaceName" element={<WorkspaceDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByText('the graph')).toBeVisible();

  await act(async () => {
    await client.refetchQueries({ queryKey: ['workspace-diagram-access'] });
    await new Promise(resolve => setTimeout(resolve, 50));
  });
  expect(available.mock.calls.length).toBeGreaterThan(1);
  expect(screen.getByText('the graph')).toBeVisible();
  expect(screen.getByRole('tab', { name: 'Diagram' })).toBeInTheDocument();
});
