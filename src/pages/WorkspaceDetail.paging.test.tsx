// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The Runs and States tabs list a page at a time: every run and state version is reachable, and a
// count states the workspace's total or is left out, never the loaded page's (FDC-05).

import { afterEach, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { pagedRoute, requestsTo, stubJsonApiFetch } from '@/test/jsonapi-fetch';
import WorkspaceDetail from './WorkspaceDetail';

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/contexts/OrganizationContext', () => ({ useOrganization: () => ({ currentOrg: null, organizations: [] }) }));

const workspace = { id: 'ws-1', type: 'workspaces', attributes: { name: 'net', 'created-at': '2026-06-01T10:00:00Z', permissions: {} } };
const run = (n: number) => ({
  id: `run-${n}`, type: 'runs',
  attributes: { status: n === 3 ? 'errored' : 'applied', operation: 'plan-and-apply', 'created-at': '2026-06-01T10:00:00Z' },
});
const state = (version: number) => ({ id: `sv-${version}`, type: 'state-versions', attributes: { 'state-version': version, serial: version, 'created-at': '2026-06-01T10:00:00Z' } });
const newestFirst = <T,>(count: number, row: (n: number) => T) => Array.from({ length: count }, (_, i) => row(count - i));

function renderTab(tab: string, runs = 50, more: Parameters<typeof stubJsonApiFetch>[0] = {}) {
  const sent = stubJsonApiFetch({
    'GET /organizations/acme/workspaces/net': { body: { data: workspace } },
    'GET /workspaces/ws-1/runs': pagedRoute(newestFirst(runs, run)),
    'GET /workspaces/ws-1/state-versions': pagedRoute(newestFirst(50, state)),
    ...more,
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`/app/acme/workspaces/net?tab=${tab}`]}>
        <Routes><Route path="/app/:orgName/workspaces/:workspaceName" element={<WorkspaceDetail />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { user: userEvent.setup(), sent };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('reaches the oldest run and states the total', { timeout: 15_000 }, async () => {
  const { user } = renderTab('runs');
  expect(await screen.findByText(/run-50\b/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^All/ })).toHaveTextContent('50');
  // The errored run is on page 3; this page cannot say there is none.
  expect(screen.getByRole('button', { name: /^Errored/ })).not.toHaveTextContent(/\d/);
  expect(screen.getByText('Search and filters cover the runs on this page.')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(await screen.findByText(/run-30\b/)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(await screen.findByText(/run-1\b/)).toBeInTheDocument();
  expect(screen.getByText('Page 3 of 3')).toBeInTheDocument();
});

it('counts every status when one page holds all runs', { timeout: 15_000 }, async () => {
  renderTab('runs', 5);
  await screen.findByText(/run-5\b/);
  expect(screen.getByRole('button', { name: /^Errored/ })).toHaveTextContent('1');
  expect(screen.queryByText('Search and filters cover the runs on this page.')).not.toBeInTheDocument();
});

it('filters Pending runs separately from plans waiting for confirmation', { timeout: 15_000 }, async () => {
  const { user } = renderTab('runs', 2, {
    'GET /workspaces/ws-1/runs': pagedRoute(newestFirst(2, (n) => {
      const row = run(n);
      return { ...row, attributes: { ...row.attributes, status: n === 1 ? 'pending' : 'planned' } };
    })),
  });
  expect(await screen.findByRole('article', { name: 'Run run-2' })).toBeVisible();
  const status = screen.getByRole('combobox');
  status.focus();
  await user.keyboard('{Enter}');
  await user.click(await screen.findByRole('option', { name: 'Pending' }));
  expect(screen.getByRole('article', { name: 'Run run-1' })).toBeVisible();
  expect(screen.queryByRole('article', { name: 'Run run-2' })).not.toBeInTheDocument();
});

it('refreshes an applying run on the displayed older page until it finishes', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let status = 'applying';
  const { sent } = renderTab('runs', 21, {
    'GET /workspaces/ws-1/runs': (body, query) => pagedRoute(newestFirst(21, (n) => {
      const row = run(n);
      return { ...row, attributes: { ...row.attributes, status: n === 1 ? status : 'pending' } };
    }))(body, query),
  });
  await screen.findByText(/run-21\b/);
  act(() => { screen.getByRole('button', { name: 'Next' }).click(); });
  const card = await screen.findByRole('article', { name: 'Run run-1' });
  expect(within(card).getByText('Applying')).toBeVisible();
  status = 'applied';
  await act(() => vi.advanceTimersByTimeAsync(5100));
  expect(within(card).getByText('Applied')).toBeVisible();

  const olderReads = () => requestsTo(sent(), 'GET /workspaces/ws-1/runs')
    .filter(({ query }) => query.get('page[number]') === '2').length;
  const reads = olderReads();
  expect(reads).toBeGreaterThan(1);
  await act(() => vi.advanceTimersByTimeAsync(10_100));
  expect(olderReads()).toBe(reads);
});

it('reaches the oldest state version', { timeout: 15_000 }, async () => {
  const { user } = renderTab('states');
  expect(await screen.findByText('State version #50')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await user.click(await screen.findByRole('button', { name: 'Next' }));
  await waitFor(() => { expect(screen.getByText('State version #1')).toBeInTheDocument(); });
});

it.each([
  ['runs', '/workspaces/ws-1/runs', 'Could not load run history', 'No runs found.'],
  ['states', '/workspaces/ws-1/state-versions', 'Could not load state versions.', 'No state versions found.'],
])('does not call a refused first page of %s empty', { timeout: 15_000 }, async (tab, path, title, empty) => {
  renderTab(tab, 50, { [`GET ${path}`]: { status: 403, body: { errors: [{ status: '403', title: 'Forbidden', detail: 'refused' }] } } });
  expect(await screen.findByRole('alert')).toHaveTextContent(title);
  expect(screen.getByRole('button', { name: /try again|retry state versions/i })).toBeInTheDocument();
  expect(screen.queryByText(empty)).not.toBeInTheDocument();
});
