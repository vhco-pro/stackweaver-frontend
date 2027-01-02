// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { afterEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { toast } from '@/lib/toast';
import { pagedRoute, requestsTo, stubJsonApiFetch, type Routes as FetchRoutes } from '@/test/jsonapi-fetch';
import StateVersionDetail from './StateVersionDetail';

vi.mock('@/lib/toast', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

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


function renderStateVersion(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/workspaces/prod/state/sv-1']}>
        <Routes>
          <Route path="/app/:orgName/workspaces/:workspaceName/state/:stateVersionId" element={<StateVersionDetail />} />
          <Route path="/app/:orgName/workspaces/:workspaceName" element={<h1>Workspace</h1>} />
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

it('reports when state history could not be read', async () => {
  serveState(stateVersion('sv-1', 5), {
    [listRoute]: { status: 503, body: { errors: [{ detail: 'History unavailable' }] } },
  });
  renderStateVersion();
  expect(await screen.findByRole('alert')).toHaveTextContent('History unavailable');
  expect(screen.queryByText(/This is the first state version/)).not.toBeInTheDocument();
});

it('links back to the workspace States tab from a removed version', async () => {
  serveState(undefined, { [metadataRoute]: { status: 404 } });
  renderStateVersion();
  expect(await screen.findByRole('link', { name: /back to states/i })).toHaveAttribute('href', '/app/acme/workspaces/prod?tab=states');
});

it('shows raw state without an inactive filter control', async () => {
  serveState();
  renderStateVersion();
  expect(await screen.findByRole('button', { name: 'Download' })).toBeVisible();
  expect(screen.queryByRole('textbox', { name: 'Filter state JSON' })).not.toBeInTheDocument();
});

it('invalidates cached history after deleting a state version', async () => {
  const state = stateVersion('sv-1', 1);
  serveState(state, { 'DELETE /state-versions/sv-1': { status: 204 } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  const workspaceKey = ['workspace-detail', 'acme', 'prod'];
  const versionsKey = ['workspace-state-versions', 'ws-1', 2];
  client.setQueryData(workspaceKey, { stateVersions: [state] });
  client.setQueryData(versionsKey, [state]);
  renderStateVersion(client);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Delete State' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Delete State Version' }));
  expect(await dialog.findByText('The workspace will have no current state.')).toBeVisible();
  await user.click(dialog.getByRole('button', { name: 'Delete State Version' }));
  expect(client.getQueryState(workspaceKey)?.isInvalidated).toBe(true);
  expect(client.getQueryState(versionsKey)?.isInvalidated).toBe(true);
  expect(await screen.findByRole('heading', { name: 'Workspace' })).toBeVisible();
});

it('downloads the stored state without rounding integer values', async () => {
  serveState();
  const raw = '{"serial":1,"outputs":{"id":{"type":"number","value":9007199254740993}}}\n';
  const fixtureFetch = globalThis.fetch;
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
    typeof input === 'string' && input.endsWith('/state-versions/sv-1/download')
      ? Promise.resolve(new Response(raw, { headers: { 'Content-Type': 'application/json' } }))
      : fixtureFetch(input, init),
  );
  const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:state');
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  renderStateVersion();
  const download = await screen.findByRole('button', { name: 'Download' });
  await waitFor(() => { expect(download).toBeEnabled(); });
  await userEvent.click(download);
  const contents = createObjectURL.mock.calls[0]?.[0];
  if (!(contents instanceof Blob)) throw new Error('Expected the download to save a Blob');
  const saved = await contents.text();
  expect(saved).toContain('9007199254740993');
  expect(saved).toBe(raw);
});

it.each([
  { newer: [], warning: 'State version #1 will become current.' },
  { newer: [stateVersion('sv-2', 3)], warning: 'The current state version will stay the same.' },
])('describes the resulting current state before deletion ($warning)', async ({ newer, warning }) => {
  const state = stateVersion('sv-1', 2);
  serveState(state, {
    [listRoute]: pagedRoute([...newer, state, stateVersion('sv-0', 1)]),
    [previousDownload]: { body: { serial: 1 } },
  });
  const user = userEvent.setup();
  renderStateVersion();
  await user.click(await screen.findByRole('button', { name: 'Delete State' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Delete State Version' }));
  expect(await dialog.findByText(warning)).toBeVisible();
});
