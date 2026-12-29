// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { toast } from '@/lib/toast';
import { afterEach, expect, it, vi } from 'vitest';
import { config } from '@/config';
import WorkspaceDetail from './WorkspaceDetail';

afterEach(() => { vi.restoreAllMocks(); });

const HELD_BY_ANOTHER = 'Workspace is locked by a different user or token. The workspace is locked by User and only the user or token that locked it can unlock it; removing the lock is force-unlock, which needs admin access on the workspace.';

/** Opens a locked workspace whose unlock is refused with detail, and clicks Unlock. */
async function clickUnlock(detail: string) {
  const requests: string[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation((url, options) => {
    const address = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
    if ((options?.method ?? 'GET') === 'GET') return Promise.resolve(Response.json({ data: [] }));
    const path = address.slice(config.apiUrl.length);
    requests.push(path);
    if (path.endsWith('/actions/unlock')) {
      return Promise.resolve(Response.json({ errors: [{ status: '409', title: 'Conflict', detail }] }, { status: 409 }));
    }
    return Promise.resolve(Response.json({ data: { id: 'ws-one', type: 'workspaces', attributes: { name: 'sample', locked: false } } }));
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(['workspace-detail', 'acme', 'sample'], {
    workspace: { id: 'ws-one', name: 'sample', locked: true, permissions: {} },
    runs: [], variables: [], variableSets: [], stateVersions: [], platformVariableKeys: [],
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/workspaces/sample']}>
        <Routes>
          <Route path="/app/:orgName/workspaces/:workspaceName" element={<WorkspaceDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Unlock' }));
  return { requests, user };
}

it('offers to force unlock a workspace that another user or token locked', async () => {
  const { requests, user } = await clickUnlock(HELD_BY_ANOTHER);

  const dialog = await screen.findByRole('dialog', { name: 'Force unlock workspace?' });
  expect(requests).toEqual(['/workspaces/ws-one/actions/unlock']);
  await user.click(within(dialog).getByRole('button', { name: 'Force unlock' }));
  expect(requests).toEqual(['/workspaces/ws-one/actions/unlock', '/workspaces/ws-one/actions/force-unlock']);
});

it('shows the reason of any other unlock refusal without offering to force it', async () => {
  const error = vi.spyOn(toast, 'error');
  await clickUnlock('Workspace is not locked by you; it was unlocked or locked again meanwhile');

  await vi.waitFor(() => { expect(error).toHaveBeenCalledWith('Workspace is not locked by you; it was unlocked or locked again meanwhile'); });
  expect(screen.queryByText('Force unlock workspace?')).not.toBeInTheDocument();
});
