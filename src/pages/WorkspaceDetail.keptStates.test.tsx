// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The States tab lists the kept states apart from the state versions. None of them is a version or the
// current state, and the list is not there without the route or without access.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { apiClient } from '@/api/client';
import WorkspaceDetail from './WorkspaceDetail';

const LIST = '/workspaces/ws-one/kept-states';

function kept(id: string, sequence: number | null, final: boolean) {
  return {
    id, type: 'kept-states',
    attributes: {
      reason: 'state-held', size: 1536, 'run-id': 'run-one', attempt: 2, 'workspace-id': 'ws-one', sequence, final, 'kept-at': '2026-12-27T10:00:00Z',
    },
  };
}

function renderWorkspace(answer: () => Promise<unknown>) {
  const get = vi.spyOn(apiClient, 'get').mockImplementation(path => (
    path === LIST ? answer() : Promise.reject(Object.assign(new Error('No state'), { status: 404 }))
  ));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(['workspace-detail', 'acme', 'sample'], {
    workspace: { id: 'ws-one', name: 'sample', permissions: {} },
    runs: [], variables: [], variableSets: [], platformVariableKeys: [],
    stateVersions: [{ id: 'sv-one', version: 7, workspace_id: 'ws-one', created_at: '2026-12-27T08:00:00Z' }],
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/acme/sample']}>
        <Routes><Route path="/:orgName/:workspaceName" element={<WorkspaceDetail />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return get;
}

afterEach(() => { vi.restoreAllMocks(); });

it('lists kept states apart from the versions and marks none as current', async () => {
  renderWorkspace(() => Promise.resolve({ data: [kept('kept-two', 5, true), kept('kept-one', null, false)] }));
  await userEvent.click(await screen.findByRole('tab', { name: 'States' }));
  const section = await screen.findByRole('region', { name: 'Kept states' });
  const rows = within(section).getAllByRole('listitem');
  expect(rows).toHaveLength(2);
  expect(rows[0]).toHaveTextContent('Somebody else held the workspace');
  expect(rows[0]).toHaveTextContent('Attempt 2');
  expect(rows[0]).toHaveTextContent('Snapshot 5');
  expect(rows[0]).toHaveTextContent('Final state');
  expect(rows[0]).toHaveTextContent('1.5 KiB');
  expect(rows[1]).not.toHaveTextContent('Snapshot');
  expect(rows[1]).not.toHaveTextContent('Final state');
  expect(within(rows[0]).getByRole('link', { name: 'run-one' })).toHaveAttribute('href', '/app/acme/workspaces/sample/runs/run-one');
  expect(within(section).queryByText(/^current$/i)).not.toBeInTheDocument();
  expect(within(section).queryByText(/State version #/)).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: /State version #7/ })).toBeInTheDocument();
});

it.each([
  ['there are none', () => Promise.resolve({ data: [] })],
  ['the API has no such route', () => Promise.reject(Object.assign(new Error('Not found'), { status: 404 }))],
  ['the caller has no access', () => Promise.reject(Object.assign(new Error('Forbidden'), { status: 403, errorDocument: true }))],
])('hides the list when %s', async (_, answer) => {
  const get = renderWorkspace(answer);
  await userEvent.click(await screen.findByRole('tab', { name: 'States' }));
  await waitFor(() => { expect(get).toHaveBeenCalledWith(LIST); });
  expect(screen.getByRole('link', { name: /State version #7/ })).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Kept states' })).not.toBeInTheDocument();
});
