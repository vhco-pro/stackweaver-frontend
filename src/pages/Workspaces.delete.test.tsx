// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { config } from '@/config';
import { toast } from '@/lib/toast';
import Workspaces from './Workspaces';

vi.mock('@/contexts/OrganizationContext', () => ({ useOrganization: () => ({ currentOrg: null }) }));

afterEach(() => { vi.restoreAllMocks(); });

const activeInfrastructure = 'Cannot delete workspace with active infrastructure. Please run a destroy operation first.';

const names: Record<string, string> = { 'ws-one': 'sample', 'ws-two': 'other' };

function fleetPage(gone: string[]) {
  const rows = Object.entries(names).filter(([id]) => !gone.includes(id));
  return Response.json({
    data: rows.map(([id, name]) => ({ id, type: 'workspaces', attributes: { name } })),
    meta: {
      'fleet-search': true,
      pagination: { 'current-page': 1, 'page-size': 20, 'prev-page': null, 'next-page': null, 'total-pages': 1, 'total-count': rows.length },
    },
  });
}

async function openDeleteDialog(conflictDetail?: string | Promise<string>, refreshList?: () => Promise<Response>) {
  const requests: { method: string; path: string }[] = [];
  const gone: string[] = [];
  let listed = false;
  vi.spyOn(globalThis, 'fetch').mockImplementation((url, options) => {
    const address = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
    const path = address.slice(config.apiUrl.length);
    const method = options?.method ?? 'GET';
    if (method === 'GET') {
      if (path.startsWith('/organizations/acme/workspaces?')) {
        if (listed && refreshList) return refreshList();
        listed = true;
        return Promise.resolve(fleetPage(gone));
      }
      return Promise.resolve(Response.json({ data: [] }));
    }
    requests.push({ method, path });
    if (conflictDetail && requests.length === 1) {
      return Promise.resolve(conflictDetail).then(detail => Response.json({
        errors: [{ detail }],
      }, { status: 409 }));
    }
    gone.push(path.split('/')[2]);
    return Promise.resolve(new Response(null, { status: 204 }));
  });

  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(['effective-permissions', 'acme'], { 'org:manage-workspaces': true });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/workspaces']}>
        <Routes><Route path="/app/:orgName/workspaces" element={<Workspaces />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

  const user = userEvent.setup();
  const openFor = async (name: string) => {
    const row = await screen.findByRole('row', { name: new RegExp(name) });
    await user.click(within(row).getByRole('button', { name: `Workspace actions for ${name}` }));
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }));
  };
  await openFor('sample');
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
  return { requests, user, openFor };
}

it('sends safe delete by ID from the workspace list', async () => {
  const { requests } = await openDeleteDialog();

  expect(requests).toEqual([{ method: 'POST', path: '/workspaces/ws-one/actions/safe-delete' }]);
  await waitFor(() => { expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); });
});

it('allows dismissing the next delete dialog while the workspace list refreshes', async () => {
  let finishRefresh!: (response: Response) => void;
  const listRefresh = new Promise<Response>(resolve => { finishRefresh = resolve; });
  const refreshList = vi.fn(() => listRefresh);
  const { requests, user, openFor } = await openDeleteDialog(undefined, refreshList);

  try {
    await waitFor(() => { expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); });
    expect(refreshList).toHaveBeenCalledOnce();
    expect(screen.queryByRole('row', { name: /sample/ })).not.toBeInTheDocument();

    await openFor('other');
    const dialog = screen.getByRole('dialog', { name: 'Delete Workspace' });
    expect(dialog).toHaveTextContent(/"other"\? \S/);
    expect(within(dialog).getByRole('button', { name: 'Delete' })).toBeEnabled();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeEnabled();
    await user.keyboard('{Escape}');
    expect(dialog).not.toBeInTheDocument();
    expect(requests).toEqual([{ method: 'POST', path: '/workspaces/ws-one/actions/safe-delete' }]);
  } finally {
    finishRefresh(fleetPage(['ws-one']));
  }
});

it.each([
  activeInfrastructure,
  'Workspace is not safe to delete because it is managing resources',
  'Workspace is not safe to delete because its state could not be read, so it may be managing resources',
  'Workspace is not safe to delete because an apply stored no state, so it may be managing resources',
])('requires the typed name before force deleting after a 409: %s', async (detail) => {
  const { requests, user } = await openDeleteDialog(detail);

  const dialog = await screen.findByRole('dialog', { name: 'Force Delete Workspace' });
  const confirm = within(dialog).getByRole('button', { name: 'Force Delete' });
  expect(confirm).toBeDisabled();
  expect(requests).toHaveLength(1);
  await user.type(within(dialog).getByRole('textbox'), 'sample');
  await user.click(confirm);

  expect(requests).toEqual([
    { method: 'POST', path: '/workspaces/ws-one/actions/safe-delete' },
    { method: 'DELETE', path: '/workspaces/ws-one' },
  ]);
  await waitFor(() => { expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); });
});

it('keeps a pending safe-delete refusal with its original workspace after Escape', async () => {
  let refuseDelete!: (detail: string) => void;
  const pendingRefusal = new Promise<string>(resolve => { refuseDelete = resolve; });
  const { requests, user, openFor } = await openDeleteDialog(pendingRefusal);

  await user.keyboard('{Escape}');
  expect(screen.getByRole('dialog', { name: 'Delete Workspace' })).toHaveTextContent('"sample"');
  refuseDelete(activeInfrastructure);
  const forceDialog = await screen.findByRole('dialog', { name: 'Force Delete Workspace' });
  await user.click(within(forceDialog).getByRole('button', { name: 'Cancel' }));

  await openFor('other');
  const nextDialog = screen.getByRole('dialog', { name: 'Delete Workspace' });
  await user.click(within(nextDialog).getByRole('button', { name: 'Delete' }));
  expect(requests).toEqual([
    { method: 'POST', path: '/workspaces/ws-one/actions/safe-delete' },
    { method: 'POST', path: '/workspaces/ws-two/actions/safe-delete' },
  ]);
  await waitFor(() => { expect(nextDialog).not.toBeInTheDocument(); });
});

it('shows a state-lock conflict without offering force delete', async () => {
  const detail = 'Workspace is currently locked. Workspace must be unlocked before it can be safely deleted';
  const showError = vi.spyOn(toast, 'error');
  const { requests } = await openDeleteDialog(detail);

  expect(requests).toEqual([{ method: 'POST', path: '/workspaces/ws-one/actions/safe-delete' }]);
  expect(showError).toHaveBeenCalledWith(detail);
  expect(screen.getByRole('dialog', { name: 'Delete Workspace' })).toBeInTheDocument();
});
