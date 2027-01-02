// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The Runs and States tabs list a page at a time: every run and state version is reachable, and a
// count states the workspace's total or is left out, never the loaded page's (FDC-05).

import { afterEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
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
/** The run list as the API answers it: filtered by status and searched before it is cut into pages. */
const runsRoute = (rows: ReturnType<typeof run>[]) => (body: unknown, query: URLSearchParams) => {
  const statuses = query.get('filter[status]')?.split(',');
  const text = query.get('search[basic]');
  return pagedRoute(rows.filter(({ id, attributes }) =>
    (!statuses || statuses.includes(attributes.status)) && (!text || id === text)))(body, query);
};
/** A search by message that the oldest 30 runs match. */
const searchMatchesOldest30 = (body: unknown, query: URLSearchParams) => {
  const searched = query.has('search[basic]');
  const rest = new URLSearchParams([...query].filter(([key]) => key !== 'search[basic]'));
  return runsRoute(newestFirst(searched ? 30 : 50, run))(body, rest);
};
const newestFirst = <T,>(count: number, row: (n: number) => T) => Array.from({ length: count }, (_, i) => row(count - i));

const searchLabel = 'Search runs by message, committer, commit or run ID';

/** The run page's two ways back: the browser's, and its own link to the list it was opened from. */
function RunPage() {
  const navigate = useNavigate();
  const { runList } = useLocation().state as { runList: string };
  return <>
    <button onClick={() => { void navigate(-1); }}>Browser back</button>
    <Link to={`/app/acme/workspaces/net${runList}`}>Back to workspace</Link>
  </>;
}
function Address() {
  return <output aria-label="Address">{useLocation().search}</output>;
}
const address = () => Object.fromEntries(new URLSearchParams(screen.getByLabelText('Address').textContent));

function renderTab(tab: string, runs = 50, more: Parameters<typeof stubJsonApiFetch>[0] = {}) {
  const sent = stubJsonApiFetch({
    'GET /organizations/acme/workspaces/net': { body: { data: workspace } },
    'GET /workspaces/ws-1/runs': runsRoute(newestFirst(runs, run)),
    'GET /workspaces/ws-1/state-versions': pagedRoute(newestFirst(50, state)),
    ...more,
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`/app/acme/workspaces/net?tab=${tab}`]}>
        <Routes><Route path="/app/:orgName/workspaces/:workspaceName" element={<WorkspaceDetail />} />
          <Route path="/app/:orgName/workspaces/:workspaceName/runs/:runId" element={<RunPage />} /></Routes>
        <Address />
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
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(await screen.findByText(/run-30\b/)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(await screen.findByText(/run-1\b/)).toBeInTheDocument();
  expect(screen.getByText('Page 3 of 3')).toBeInTheDocument();
});

it('filters the whole run history, not the loaded page', { timeout: 15_000 }, async () => {
  const { user } = renderTab('runs');
  await screen.findByText(/run-50\b/);
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await screen.findByText(/run-30\b/);
  await user.click(screen.getByRole('button', { name: /^Errored/ }));
  // The only errored run is the 48th of 50.
  expect(await screen.findByRole('article', { name: 'Run run-3' })).toBeVisible();
  expect(screen.getAllByRole('article')).toHaveLength(1);
  expect(screen.getByRole('button', { name: /^Errored/ })).toHaveTextContent('1');
  expect(screen.getByRole('button', { name: /^All/ })).toHaveTextContent('50');
  expect(screen.queryByText(/^Page /)).not.toBeInTheDocument();
});

it('pages through a filtered history from its first page', { timeout: 15_000 }, async () => {
  const { user } = renderTab('runs');
  await screen.findByText(/run-50\b/);
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await screen.findByText(/run-30\b/);
  await user.click(screen.getByRole('button', { name: /^Success/ }));
  expect(await screen.findByText(/run-50\b/)).toBeInTheDocument();
  expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^Success/ })).toHaveTextContent('49');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await user.click(await screen.findByRole('button', { name: 'Next' }));
  expect(await screen.findByText(/run-1\b/)).toBeInTheDocument();
  expect(screen.queryByText(/run-3\b/)).not.toBeInTheDocument();
});

it('searches the whole run history and says when nothing matches', { timeout: 15_000 }, async () => {
  const { user, sent } = renderTab('runs');
  await screen.findByText(/run-50\b/);
  // Pasted, so the delay between keys on a busy machine cannot split the text into two searches.
  await user.click(screen.getByLabelText(searchLabel));
  await user.paste('run-2');
  expect(await screen.findByRole('article', { name: 'Run run-2' })).toBeVisible();
  expect(screen.getAllByRole('article')).toHaveLength(1);
  expect(requestsTo(sent(), 'GET /workspaces/ws-1/runs').map(({ query }) => query.get('search[basic]')).filter(Boolean))
    .toEqual(['run-2']);
  await user.type(screen.getByLabelText(searchLabel), 'x');
  expect(await screen.findByText('No runs match. The search covers the message, committer, start of the commit hash and full run ID.')).toBeInTheDocument();
  await user.clear(screen.getByLabelText(searchLabel));
  await user.click(screen.getByRole('button', { name: /^Running/ }));
  expect(await screen.findByText('No runs match.')).toBeInTheDocument();
});

it('shows the last page when a filtered history shrinks under the reader', { timeout: 15_000 }, async () => {
  let rows = newestFirst(50, run);
  const { user } = renderTab('runs', 50, {
    'GET /workspaces/ws-1/runs': (body, query) => runsRoute(rows)(body, query),
  });
  await screen.findByText(/run-50\b/);
  await user.click(screen.getByRole('button', { name: /^Success/ }));
  await screen.findByText('Page 1 of 3');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await screen.findByText(/run-30\b/);
  rows = rows.slice(0, 25);
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(await screen.findByText('Page 2 of 2')).toBeInTheDocument();
  expect(screen.getByText(/run-26\b/)).toBeInTheDocument();
});

it('moves a finished run into the filter it now matches', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let applying = true;
  // The filtered read answers as before until the whole history has shown the run at rest, so only
  // that history's own poll can tell this list to read again.
  let settledInHistory = false;
  renderTab('runs', 21, {
    'GET /workspaces/ws-1/runs': (body, query) => {
      const filtered = query.has('filter[status]');
      if (!filtered && !applying) settledInHistory = true;
      const status = (filtered ? settledInHistory : !applying) ? 'errored' : 'applying';
      return runsRoute(newestFirst(21, (n) => {
        const row = run(n);
        return { ...row, attributes: { ...row.attributes, status: n === 21 ? status : 'canceled' } };
      }))(body, query);
    },
  });
  await screen.findByText(/run-21\b/);
  act(() => { screen.getByRole('button', { name: /^Errored/ }).click(); });
  await screen.findByText(/^No runs match\./);
  applying = false;
  await act(() => vi.advanceTimersByTimeAsync(5100));
  expect(await screen.findByRole('article', { name: 'Run run-21' })).toBeVisible();
});

it('keeps the Running icon moving while another filter is shown', { timeout: 15_000 }, async () => {
  const { user } = renderTab('runs', 2, {
    'GET /workspaces/ws-1/runs': runsRoute(newestFirst(2, (n) => {
      const row = run(n);
      return { ...row, attributes: { ...row.attributes, status: n === 1 ? 'applying' : 'errored' } };
    })),
  });
  await screen.findByRole('article', { name: 'Run run-1' });
  await user.click(screen.getByRole('button', { name: /^Errored/ }));
  await waitFor(() => { expect(screen.getAllByRole('article')).toHaveLength(1); });
  expect(screen.getByRole('button', { name: /^Running/ }).querySelector('svg')).toHaveClass('animate-spin');
});

it('keeps the pager when a filtered page cannot be read', { timeout: 15_000 }, async () => {
  const { user } = renderTab('runs', 50, {
    'GET /workspaces/ws-1/runs': (body, query) => query.has('filter[status]') && query.get('page[number]') === '2'
      ? { status: 500, body: { errors: [{ status: '500', title: 'Internal Server Error' }] } }
      : runsRoute(newestFirst(50, run))(body, query),
  });
  await screen.findByText(/run-50\b/);
  await user.click(screen.getByRole('button', { name: /^Success/ }));
  await screen.findByText('Page 1 of 3');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(await screen.findByText('Could not load these runs', undefined, { timeout: 10_000 })).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Previous' }));
  expect(await screen.findByText(/run-50\b/)).toBeInTheDocument();
});

it.each(['Browser back', 'Back to workspace'])('keeps the filter, search and page of the list after %s', { timeout: 15_000 }, async (back) => {
  const { user } = renderTab('runs', 50, { 'GET /workspaces/ws-1/runs': searchMatchesOldest30 });
  await screen.findByText(/run-50\b/);
  await user.click(screen.getByRole('button', { name: /^Success/ }));
  await user.click(screen.getByLabelText(searchLabel));
  await user.paste('fix dns');
  await screen.findByText('Page 1 of 2');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await user.click(await screen.findByRole('link', { name: /run-10\b/ }));
  await user.click(await screen.findByText(back));
  expect(await screen.findByText('Page 2 of 2')).toBeInTheDocument();
  expect(await screen.findByText(/run-10\b/)).toBeInTheDocument();
  expect(screen.getByLabelText(searchLabel)).toHaveValue('fix dns');
  expect(screen.getByRole('button', { name: /^Success/ })).toHaveAttribute('aria-pressed', 'true');
  expect(address()).toEqual({ tab: 'runs', status: 'success', q: 'fix dns', page: '2' });
});

it('names the first page when Next is selected before a new search is asked', { timeout: 15_000 }, async () => {
  renderTab('runs', 50, { 'GET /workspaces/ws-1/runs': searchMatchesOldest30 });
  await screen.findByText(/run-50\b/);
  const next = screen.getByRole('button', { name: 'Next' });
  // Without a pause between them, so a busy machine cannot ask the search first.
  fireEvent.change(screen.getByLabelText(searchLabel), { target: { value: 'fix dns' } });
  fireEvent.click(next);
  expect(await screen.findByText('Page 1 of 2')).toBeInTheDocument();
  expect(address()).toEqual({ tab: 'runs', q: 'fix dns' });
});

it('opens the list an address names with one request for it', { timeout: 15_000 }, async () => {
  const { sent } = renderTab('runs&status=errored&q=run-3');
  expect(await screen.findByRole('article', { name: 'Run run-3' })).toBeVisible();
  expect(screen.getByLabelText(searchLabel)).toHaveValue('run-3');
  expect(requestsTo(sent(), 'GET /workspaces/ws-1/runs').map(({ query }) => query.get('search[basic]')).filter(Boolean))
    .toEqual(['run-3']);
});

it('opens the page of the whole history an address names', { timeout: 15_000 }, async () => {
  renderTab('runs&page=3');
  expect(await screen.findByText('Page 3 of 3')).toBeInTheDocument();
  expect(await screen.findByText(/run-1\b/)).toBeInTheDocument();
});

it('shows every run for an address with an unknown status and page', { timeout: 15_000 }, async () => {
  renderTab('runs&status=toString&page=-4');
  expect(await screen.findByText(/run-50\b/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^All/ })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();
});

it('starts a new filter at its first page and clears what is switched off', { timeout: 15_000 }, async () => {
  const { user } = renderTab('runs&page=2&q=x');
  await user.click(await screen.findByRole('button', { name: /^Errored/ }));
  await waitFor(() => { expect(address()).toEqual({ tab: 'runs', status: 'errored', q: 'x' }); });
  await user.clear(screen.getByLabelText(searchLabel));
  await user.click(screen.getByRole('button', { name: /^All/ }));
  await waitFor(() => { expect(address()).toEqual({ tab: 'runs' }); });
});

it('counts every status when one page holds all runs', { timeout: 15_000 }, async () => {
  renderTab('runs', 5);
  await screen.findByText(/run-5\b/);
  expect(screen.getByRole('button', { name: /^Errored/ })).toHaveTextContent('1');
});

it('filters Pending runs separately from plans waiting for confirmation', { timeout: 15_000 }, async () => {
  const { user } = renderTab('runs', 2, {
    'GET /workspaces/ws-1/runs': runsRoute(newestFirst(2, (n) => {
      const row = run(n);
      return { ...row, attributes: { ...row.attributes, status: n === 1 ? 'pending' : 'planned' } };
    })),
  });
  expect(await screen.findByRole('article', { name: 'Run run-2' })).toBeVisible();
  const status = screen.getByRole('combobox');
  status.focus();
  await user.keyboard('{Enter}');
  await user.click(await screen.findByRole('option', { name: 'Pending' }));
  expect(await screen.findByRole('article', { name: 'Run run-1' })).toBeVisible();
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
