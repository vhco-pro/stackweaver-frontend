// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { pagedRoute, stubJsonApiFetch } from '@/test/jsonapi-fetch';
import ChangeRequests from './ChangeRequests';

afterEach(() => { vi.unstubAllGlobals(); });

function renderPage(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/settings/change-requests']}>
        <Routes>
          <Route path="/app/:orgName/settings/change-requests" element={<ChangeRequests />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it('shows the empty backlog after archiving the last request', async () => {
  const request = {
    id: 'cr-1', type: 'workspace_change_requests',
    attributes: { subject: 'Upgrade the module', 'workspace-name': 'production' },
  };
  let open = true;
  stubJsonApiFetch({
    'GET /organizations/acme/change-requests': (body, query) => pagedRoute(open ? [request] : [])(body, query),
    'PATCH /workspaces/change-requests/cr-1': () => {
      open = false;
      return { body: { data: request } };
    },
  });
  renderPage();

  await userEvent.setup().click(await screen.findByRole('button', { name: 'Archive change request: Upgrade the module' }));
  expect(await screen.findByText('No open change requests')).toBeVisible();
});

it('shows a read error and recovers the open requests on retry', async () => {
  const fetchRequests = vi.fn()
    .mockResolvedValueOnce(Response.json({
      errors: [{ status: '500', title: 'Internal Server Error' }],
    }, { status: 500 }))
    .mockResolvedValueOnce(Response.json({
      data: [{
        type: 'workspace_change_requests',
        id: 'change-1',
        attributes: {
          subject: 'Rotate the database credentials',
          'created-at': '2026-12-29T10:00:00Z',
          'workspace-name': 'production',
        },
        relationships: { workspace: { data: { type: 'workspaces', id: 'ws-1' } } },
      }],
    }));
  vi.stubGlobal('fetch', fetchRequests);
  renderPage();

  const error = await screen.findByRole('alert');
  expect(error).toHaveTextContent('Could not load change requests');
  expect(screen.queryByText('No open change requests')).not.toBeInTheDocument();
  await userEvent.setup().click(within(error).getByRole('button', { name: 'Try again' }));

  expect(await screen.findByText('Rotate the database credentials')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(fetchRequests).toHaveBeenCalledTimes(2);
});

it('waits for a connection before showing an empty backlog on the first read', async () => {
  onlineManager.setOnline(false);
  const fetchRequests = vi.fn().mockResolvedValue(Response.json({ data: [] }));
  vi.stubGlobal('fetch', fetchRequests);
  const { unmount } = renderPage();

  try {
    expect(fetchRequests).not.toHaveBeenCalled();
    expect(screen.queryByText('No open change requests')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Waiting for a connection to load change requests');

    act(() => { onlineManager.setOnline(true); });
    expect(await screen.findByText('No open change requests')).toBeInTheDocument();
    expect(fetchRequests).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  } finally {
    unmount();
    onlineManager.setOnline(true);
  }
});
