// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// How a connection's provider calls, webhooks and polls go, on VCS Connections (#1382, AC-13): a
// badge per connection and a dialog with the detail. An API without the feature sends no
// `health-status`, and then the page shows neither.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import VCSConnections from './VCSConnections';

const HEALTH = '/vcs-connections/c1/health';
const POLL_STATES = '/vcs-connections/c1/poll-states';

const health = {
  status: 'degraded',
  'rate-limit': 5000,
  'rate-remaining': 400,
  'rate-reset-at': '2026-12-22T11:00:00Z',
  'rate-observed-at': '2026-12-22T10:00:00Z',
  'last-success-at': '2026-12-22T10:00:00Z',
  'last-error-class': 'server',
  'last-error-status': 502,
  'last-error-at': '2026-12-22T09:00:00Z',
  'last-webhook-at': null,
  'last-poll-at': '2026-12-22T10:00:00Z',
  'polling-enabled': true,
  'poll-target-count': 2,
};

const pollState = (id: string, attributes: Record<string, unknown> = {}) => ({
  id,
  type: 'vcs-poll-states',
  attributes: {
    repository: 'acme/infra',
    branch: 'main',
    commit: '1234567890abcdef1234567890abcdef12345678',
    'observed-at': '2026-12-22T10:00:00Z',
    'advanced-by': 'poll',
    'next-poll-at': '2026-12-22T10:01:00Z',
    'last-error-class': null,
    'consecutive-failures': 0,
    ...attributes,
  },
});

const page = (total: number, current = 1) => ({
  pagination: { 'current-page': current, 'page-size': 10, 'total-count': total, 'total-pages': Math.ceil(total / 10) || 1, 'next-page': null, 'prev-page': null },
});

interface Answer { status?: number; body: unknown }
type Answers = Record<string, Answer | ((url: URL) => Answer)>;

let requests: string[] = [];

/** Answers by the end of a request's path; the connection list has one connection. */
function serve(healthStatus: string | undefined, answers: Answers = {}) {
  requests = [];
  const all: Answers = {
    '/organizations/acme/vcs-connections': {
      body: {
        data: [{
          id: 'c1',
          type: 'vcs-connections',
          attributes: {
            provider: 'github', account_name: 'acme', account_type: 'organization', installation_id: '7',
            ...(healthStatus === undefined ? {} : { 'health-status': healthStatus }),
          },
        }],
      },
    },
    [HEALTH]: { body: { data: { id: 'c1', type: 'vcs-connection-health', attributes: health } } },
    [POLL_STATES]: { body: { data: [pollState('p1')], meta: page(1) } },
    ...answers,
  };
  vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : input.toString(), 'http://localhost');
    requests.push(url.pathname);
    const key = Object.keys(all).find((path) => url.pathname.endsWith(path));
    const found = key ? all[key] : { body: { data: { id: 'acme', type: 'organizations', attributes: {} } } };
    const { status = 200, body } = typeof found === 'function' ? found(url) : found;
    return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
  }));
}

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/app/acme/settings/vcs-connections']}>
        <Routes>
          <Route path="/app/:orgName/settings/vcs-connections" element={<VCSConnections />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function openHealth() {
  const user = userEvent.setup();
  renderPage();
  await user.click(await screen.findByRole('button', { name: 'Health of acme' }));
  return { user, dialog: await screen.findByRole('dialog', { name: 'Connection health' }) };
}

describe('the health of a VCS connection', () => {
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => undefined); });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([
    ['healthy', 'Healthy'],
    ['degraded', 'Degraded'],
    ['failing', 'Failing'],
    ['exhausted', 'Rate limited'],
    ['unknown', 'Not checked yet'],
    ['a-status-of-a-later-api', 'Not checked yet'],
  ])('shows a %s connection as %s', async (status, label) => {
    serve(status);
    renderPage();
    const row = (await screen.findByText('acme')).closest('tr')!;
    expect(within(row).getByText(label)).toBeInTheDocument();
  });

  it('shows no badge and no Health entry when the API has no health-status', async () => {
    serve(undefined);
    renderPage();
    const row = (await screen.findByText('acme')).closest('tr')!;
    expect(within(row).getByText('Connected')).toBeInTheDocument();
    expect(within(row).queryByTestId('connection-health')).not.toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: /Health/ })).not.toBeInTheDocument();
    expect(requests.some((path) => path.endsWith('/health'))).toBe(false);
  });

  it('explains the status, the budget, the last error and the followed branches', async () => {
    serve('degraded');
    const { dialog } = await openHealth();

    const meter = await within(dialog).findByRole('meter', { name: 'Provider requests left' });
    expect(meter).toHaveAttribute('aria-valuenow', '400');
    expect(meter).toHaveAttribute('aria-valuemax', '5000');
    expect(within(dialog).getByText('Degraded')).toBeInTheDocument();
    expect(within(dialog).getByText('Last webhook').nextSibling).toHaveTextContent('None yet');
    expect(within(dialog).getByText('Last poll').nextSibling).toHaveTextContent(new Date(health['last-poll-at']).toLocaleString());
    expect(within(dialog).getByText('Repositories polled').nextSibling).toHaveTextContent('2');
    expect(within(dialog).getByText(/The provider answered with a server error \(HTTP 502\)/)).toBeInTheDocument();

    const row = (await within(dialog).findByText('acme/infra')).closest('tr')!;
    expect(within(row).getByText('main')).toBeInTheDocument();
    expect(within(row).getByText('1234567')).toBeInTheDocument();
    expect(within(row).getByText('Poll')).toBeInTheDocument();
    expect(within(dialog).queryByRole('columnheader', { name: 'Last comparison' })).toBeNull();
  });


  it('explains an untrusted SSH host key in the summary and the followed branch', async () => {
    serve('degraded', {
      [HEALTH]: { body: { data: { id: 'c1', type: 'vcs-connection-health', attributes: {
        ...health, 'last-error-class': 'host_key', 'last-error-status': null,
      } } } },
      [POLL_STATES]: { body: { data: [pollState('p1', { 'last-error-class': 'host_key', 'consecutive-failures': 1 })], meta: page(1) } },
    });
    const { dialog } = await openHealth();
    const explanation = /the server did not present a trusted SSH host key/i;
    expect(within(dialog).getByText('Last error').nextSibling).toHaveTextContent(explanation);
    const row = (await within(dialog).findByText('main')).closest('tr')!;
    expect(within(row).getByText(explanation)).toBeVisible();
  });

  it('shows the last comparison and its missing-event notice', async () => {
    serve('healthy', {
      [POLL_STATES]: { body: { data: [pollState('p1', {
        'comparison-status': 'dispatched', 'comparison-result': 'not_needed',
        'comparison-base': '111111111', 'comparison-head': '222222222',
        'comparison-owed': 0, 'comparison-finish-error': 'The push was recorded without a webhook event.',
      })], meta: page(1) } },
    });
    const { dialog } = await openHealth();
    expect(await within(dialog).findByRole('columnheader', { name: 'Last comparison' })).toBeVisible();
    expect(within(dialog).getByText('Not needed')).toBeVisible();
    expect(within(dialog).getByText('1111111')).toBeVisible();
    expect(within(dialog).getByText('2222222')).toBeVisible();
    expect(within(dialog).getByText('The push was recorded without a webhook event.')).toBeVisible();
  });

  it('says when polling is off, no limit was reported and no branch is followed', async () => {
    serve('unknown', {
      [HEALTH]: { body: { data: { id: 'c1', type: 'vcs-connection-health', attributes: {
        ...Object.fromEntries(Object.keys(health).map((name) => [name, null])),
        status: 'unknown', 'polling-enabled': false, 'poll-target-count': 0,
      } } } },
      [POLL_STATES]: { body: { data: [], meta: page(0) } },
    });
    const { dialog } = await openHealth();
    expect(await within(dialog).findByText(/Polling is turned off/)).toBeInTheDocument();
    expect(within(dialog).queryByRole('meter')).not.toBeInTheDocument();
    expect(within(dialog).getByText(/has not reported a request limit/)).toBeInTheDocument();
    expect(within(dialog).queryByText('Last error')).not.toBeInTheDocument();
    expect(await within(dialog).findByText(/No branch is followed/)).toBeInTheDocument();
  });

  it('shows why a repository cannot be polled, and that a branch was not seen yet', async () => {
    serve('healthy', {
      [POLL_STATES]: { body: { data: [
        pollState('p1', { commit: null, 'observed-at': null, 'advanced-by': null, 'last-error-class': 'not_found', 'consecutive-failures': 3 }),
        pollState('p2', { branch: 'prod', 'last-error-class': 'server' }),
        pollState('p3', { branch: 'release', 'last-error-class': 'server', 'consecutive-failures': 1 }),
      ], meta: page(3) } },
    });
    const { dialog } = await openHealth();
    const missing = (await within(dialog).findByText('main')).closest('tr')!;
    expect(within(missing).getByText(/repository or branch was not found/)).toBeInTheDocument();
    expect(within(missing).getByText('Not seen yet')).toBeInTheDocument();
    // An error a later poll got past is no longer the repository's state.
    const recovered = within(dialog).getByText('prod').closest('tr')!;
    expect(within(recovered).queryByText(/next try/i)).not.toBeInTheDocument();
    const failed = within(dialog).getByText('release').closest('tr')!;
    expect(within(failed).getByText(/the poll could not finish\. next try/i)).toBeInTheDocument();
  });

  it('pages through the followed branches', async () => {
    serve('healthy', {
      [POLL_STATES]: (url) => {
        const current = Number(url.searchParams.get('page[number]'));
        return { body: { data: [pollState(`p${current}`, { branch: `branch-${current}` })], meta: page(11, current) } };
      },
    });
    const { user, dialog } = await openHealth();
    expect(await within(dialog).findByText('branch-1')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Next' }));
    expect(await within(dialog).findByText('branch-2')).toBeInTheDocument();
  });

  it('offers a retry when the health cannot be read', async () => {
    let broken = true;
    serve('healthy', {
      [HEALTH]: () => broken
        ? { status: 403, body: { errors: [{ status: '403', title: 'Forbidden', detail: 'no' }] } }
        : { body: { data: { id: 'c1', type: 'vcs-connection-health', attributes: health } } },
    });
    const { user, dialog } = await openHealth();
    expect(await within(dialog).findByText(/Could not load the connection's health/)).toBeInTheDocument();
    broken = false;
    await user.click(within(dialog).getByRole('button', { name: 'Retry' }));
    await waitFor(() => { expect(within(dialog).getByRole('meter')).toBeInTheDocument(); });
  });
});
