// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { afterEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { toast } from '@/lib/toast';
import { pagedRoute, requestsTo, stubJsonApiFetch, type Routes as FetchRoutes } from '@/test/jsonapi-fetch';
import StateVersionDetail from './StateVersionDetail';

vi.mock('@/lib/toast', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

afterEach(() => { vi.unstubAllGlobals(); });

const stateVersion = (id: string, version: number) => ({
  id, type: 'state-versions',
  attributes: { 'state-version': version, 'created-at': '2026-12-01T00:00:00Z' },
  relationships: { workspace: { data: { id: 'ws-1', type: 'workspaces' } } },
});
const listRoute = 'GET /workspaces/ws-1/state-versions';
const metadataRoute = 'GET /state-versions/sv-1';
const downloadRoute = 'GET /state-versions/sv-1/download';
const previousDownload = 'GET /state-versions/sv-0/download';
const detail = "The state cannot be opened with this installation's encryption key. " +
  'Ask your administrator to check ENCRYPTION_KEY before re-entering any values or uploading state.';
const unreadable = { status: 409, body: { errors: [{ status: '409', title: 'Conflict', detail }] } };

function serveState(current = stateVersion('sv-1', 1), routes: FetchRoutes = {}) {
  return stubJsonApiFetch({
    [metadataRoute]: { body: { data: current } },
    [downloadRoute]: { body: { serial: current.attributes['state-version'] } },
    [listRoute]: pagedRoute([current]),
    ...routes,
  });
}

it('reports a refused state version ID copy', async () => {
  serveState();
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
  serveState(undefined, { [request === 'metadata' ? metadataRoute : downloadRoute]: unreadable });
  renderStateVersion();
  expect(await screen.findByText(detail)).toBeVisible();
  if (request === 'download') {
    expect(screen.getByRole('button', { name: 'Download' })).toBeDisabled();
  }
});

it('shows why the changes are missing when the previous version is unreadable', async () => {
  const state = stateVersion('sv-1', 2);
  const sent = serveState(state, {
    [listRoute]: pagedRoute([state, stateVersion('sv-0', 1)]),
    [previousDownload]: unreadable,
  });
  renderStateVersion();
  expect(await screen.findByRole('alert')).toHaveTextContent(detail);
  expect(requestsTo(sent(), previousDownload)).toHaveLength(1);
  expect(screen.getByRole('heading', { name: 'Changes in this version' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Download' })).toBeEnabled();
});

it('uses the previous stored version when the current state is at a page boundary', async () => {
  const state = stateVersion('sv-1', 41);
  const newer = Array.from({ length: 99 }, (_, index) => stateVersion(`sv-newer-${index}`, 140 - index));
  const sent = serveState(state, {
    [listRoute]: pagedRoute([...newer, state, stateVersion('sv-0', 39)]),
    [previousDownload]: { body: { serial: 39 } },
  });
  renderStateVersion();
  await waitFor(() => {
    expect(requestsTo(sent(), listRoute).map(({ query }) => query.get('page[number]') ?? '1')).toEqual(['1', '2']);
  });
  expect(await screen.findByRole('heading', { name: 'Changes in this version' })).toBeVisible();
  expect(requestsTo(sent(), previousDownload)).toHaveLength(1);
  expect(screen.queryByText(/no earlier stored state version/)).not.toBeInTheDocument();
});
