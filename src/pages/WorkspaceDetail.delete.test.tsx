// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { config } from '@/config';
import WorkspaceDetail from './WorkspaceDetail';

afterEach(() => { vi.restoreAllMocks(); });

async function openDeleteDialog(refuseSafeDelete: boolean | Promise<void> = false) {
  const requests: { method: string; path: string }[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation((url, options) => {
    const address = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
    const path = address.slice(config.apiUrl.length);
    const method = options?.method ?? 'GET';
    if (method === 'GET') return Promise.resolve(Response.json({ data: [] }));
    requests.push({ method, path });
    if (refuseSafeDelete && requests.length === 1) {
      return Promise.resolve(refuseSafeDelete).then(() => Response.json({
        errors: [{ detail: 'Cannot delete workspace with active infrastructure. Please run a destroy operation first.' }],
      }, { status: 409 }));
    }
    return Promise.resolve(new Response(null, { status: 204 }));
  });

  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const seedWorkspace = (id: string) => {
    client.setQueryData(['workspace-detail', 'acme', 'sample'], {
      workspace: { id, name: 'sample', permissions: {} },
      runs: [], variables: [], variableSets: [], stateVersions: [], platformVariableKeys: [],
    });
  };
  seedWorkspace('ws-one');
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/workspaces/sample']}>
        <Routes>
          <Route path="/app/:orgName/workspaces/:workspaceName" element={<WorkspaceDetail />} />
          <Route path="/app/:orgName/workspaces" element={<h1>Workspaces</h1>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Delete' }));
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
  return { requests, user, seedWorkspace };
}

it('sends safe delete by ID from the workspace page', async () => {
  const { requests } = await openDeleteDialog();

  expect(requests).toEqual([{ method: 'POST', path: '/workspaces/ws-one/actions/safe-delete' }]);
  expect(await screen.findByRole('heading', { name: 'Workspaces' })).toBeInTheDocument();
});

it('keeps a pending safe-delete refusal in the dialog and starts fresh after Cancel', async () => {
  let refuseDelete!: () => void;
  const pendingRefusal = new Promise<void>(resolve => { refuseDelete = resolve; });
  const { requests, user } = await openDeleteDialog(pendingRefusal);

  await user.keyboard('{Escape}');
  expect(screen.getByRole('dialog', { name: 'Delete Workspace' })).toBeInTheDocument();
  refuseDelete();
  const forceDialog = await screen.findByRole('dialog', { name: 'Force Delete Workspace' });
  await user.click(within(forceDialog).getByRole('button', { name: 'Cancel' }));

  await user.click(screen.getByRole('button', { name: 'Delete' }));
  const dialog = screen.getByRole('dialog', { name: 'Delete Workspace' });
  await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
  expect(requests).toEqual([
    { method: 'POST', path: '/workspaces/ws-one/actions/safe-delete' },
    { method: 'POST', path: '/workspaces/ws-one/actions/safe-delete' },
  ]);
  expect(await screen.findByRole('heading', { name: 'Workspaces' })).toBeInTheDocument();
});

it('sends force delete for the original ID after a same-name replacement', async () => {
  const { requests, user, seedWorkspace } = await openDeleteDialog(true);

  const dialog = await screen.findByRole('dialog', { name: 'Force Delete Workspace' });
  const confirm = within(dialog).getByRole('button', { name: 'Force Delete' });
  expect(confirm).toBeDisabled();
  expect(requests).toHaveLength(1);
  act(() => { seedWorkspace('ws-replacement'); });
  expect(await screen.findByText('ID: ws-replacement')).toBeInTheDocument();
  await user.type(within(dialog).getByRole('textbox'), 'sample');
  await user.click(confirm);

  expect(requests).toEqual([
    { method: 'POST', path: '/workspaces/ws-one/actions/safe-delete' },
    { method: 'DELETE', path: '/workspaces/ws-one' },
  ]);
  expect(await screen.findByRole('heading', { name: 'Workspaces' })).toBeInTheDocument();
});
