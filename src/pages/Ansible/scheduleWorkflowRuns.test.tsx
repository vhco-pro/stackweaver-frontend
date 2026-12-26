// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// Workflow schedules on both schedule pages: the runs with their status, start and duration, each
// linked to that run; a workflow that failed read as failed and a refused launch as refused; and
// today's page when the API sends no last-workflow-job.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { JsonApiResource } from '@/utils/jsonapi';
import { toast } from '@/lib/toast';
import ScheduleDetail from './ScheduleDetail';
import Schedules from './Schedules';

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('@/api/client', () => ({ apiClient: http }));
vi.mock('@/contexts/OrganizationContext', () => ({ useOrganization: () => ({ currentOrg: { id: 'org-1', name: 'acme' } }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'user-1' } } }) }));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => ({ canManageSchedules: true }) }));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const NOW = Date.parse('2027-03-27T09:46:00Z');
const FAILED = '0f4c1d2e-0000-4000-8000-000000000001';
const BY_HAND = '7ab93c55-0000-4000-8000-000000000002';
const hrefOf = (run: string) => `/app/acme/ansible/workflows?workflow=wf-1&run=${run}`;

const noCounts = { pending: 0, running: 0, successful: 0, failed: 0, canceled: 0 };
const failedRuns = {
  'recent-runs': [
    { kind: 'workflow', id: FAILED, status: 'failed', 'created-at': '2027-03-27T09:00:00Z', 'scheduled-for': '2027-03-27T09:00:00Z', 'finished-at': '2027-03-27T09:00:42Z' },
    { kind: 'workflow', id: BY_HAND, status: 'successful', 'created-at': '2027-03-27T08:00:00Z', 'scheduled-for': null, 'finished-at': '2027-03-27T08:00:07Z' },
  ],
  'recent-run-counts': { ...noCounts, successful: 1, failed: 1 },
  'latest-failure': { kind: 'workflow', id: FAILED, 'created-at': '2027-03-27T09:00:00Z' },
};

/** What the API leaves out of a workflow schedule whose runs the caller may not read. */
const withheld = {
  'run-count': undefined, 'recent-runs': undefined, 'recent-runs-truncated': undefined, 'recent-run-counts': undefined,
  'latest-failure': undefined, 'last-run-followed': false,
};

/** A job template schedule with one run in the last 24 hours, for the list beside the workflow's. */
const jobSchedule: JsonApiResource = {
  id: 'sched-2', type: 'schedules',
  attributes: {
    name: 'hourly', 'schedule-type': 'job_template', status: 'disabled', 'cron-expression': '0 * * * *', timezone: 'Europe/Brussels', 'run-count': 1,
    'last-run-at': '2027-03-27T09:00:00Z', 'last-run-status': 'successful', 'last-run-followed': false, 'recent-runs-truncated': false,
    'recent-runs': [{ kind: 'job', id: 'job-1', status: 'successful', 'created-at': '2027-03-27T09:00:00Z', 'scheduled-for': null, 'finished-at': '2027-03-27T09:00:42Z' }],
    'recent-run-counts': { ...noCounts, successful: 1 }, 'latest-failure': null, 'created-at': '2026-11-02T10:00:00Z', 'updated-at': '2027-03-22T10:00:00Z',
  },
  relationships: { 'job-template': { data: { type: 'ansible-job-templates', id: 'jt-1' } }, 'last-job': { data: { type: 'ansible-jobs', id: 'job-1' } } },
};

/** A workflow schedule whose last run failed; lastJob undefined leaves last-workflow-job out. */
function serve(lastJob: string | null | undefined, attributes: Record<string, unknown> = {}, others: JsonApiResource[] = [], workflow: string | null = 'wf-1') {
  const resource: JsonApiResource = {
    id: 'sched-1', type: 'schedules',
    attributes: {
      name: 'nightly', 'schedule-type': 'workflow', status: 'enabled', 'cron-expression': '0 10 * * *', timezone: 'Europe/Brussels',
      'run-count': 2, 'next-run-at': '2027-03-28T08:00:00Z', 'last-run-at': '2027-03-27T09:00:00Z', 'last-run-status': 'failed',
      'recent-runs': [], 'recent-runs-truncated': false, 'recent-run-counts': noCounts, 'latest-failure': null,
      'created-at': '2026-11-02T10:00:00Z', 'updated-at': '2027-03-22T10:00:00Z', ...attributes,
    },
    relationships: {
      ...(workflow ? { workflow: { data: { type: 'ansible-workflows', id: workflow } } } : {}),
      ...(lastJob === undefined ? {} : { 'last-workflow-job': { data: (lastJob && { type: 'ansible-workflow-jobs', id: lastJob }) as never } }),
    },
  };
  http.get.mockImplementation((url: string) => {
    if (url.includes('upcoming-runs')) return Promise.reject(Object.assign(new Error('Not Found'), { status: 404 }));
    if (url === '/ansible/schedules/sched-1') return Promise.resolve({ data: resource });
    if (url.startsWith('/organizations/acme/ansible/schedules')) return Promise.resolve({ data: [resource, ...others], meta: {} });
    if (url.startsWith('/organizations/acme/ansible/workflows')) return Promise.resolve({ data: [{ id: 'wf-1', type: 'ansible-workflows', attributes: { name: 'patch-and-verify' } }] });
    return Promise.resolve({ data: [] });
  });
}

function renderAt(url: string) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/app/:orgName/ansible/schedules" element={<Schedules />} />
          <Route path="/app/:orgName/ansible/schedules/:scheduleId" element={<ScheduleDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function openRuns() {
  const user = userEvent.setup();
  renderAt('/app/acme/ansible/schedules/sched-1');
  await user.click(await screen.findByRole('tab', { name: /Runs/ }));
  return within(await screen.findByTestId('schedule-runs'));
}

const listRow = async () => within((await screen.findAllByRole('link', { name: 'nightly' })).map((l) => l.closest('tr')).find(Boolean)!);

/** Lets a page opened on a finished run stand for a minute, in which the cron started another. */
async function waitForTheNextRun() {
  serve(BY_HAND, { 'last-run-status': 'running', 'recent-run-counts': { ...noCounts, running: 1 } });
  await act(() => vi.advanceTimersByTimeAsync(60_000));
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => { vi.useRealTimers(); });

describe("a workflow schedule's page", () => {
  it('lists its runs with status, start and duration, each linked to that run', async () => {
    serve(FAILED, failedRuns);
    const runs = await openRuns();
    const ticked = within(runs.getByRole('link', { name: FAILED.slice(0, 16) }).closest('tr')!);
    expect(ticked.getByRole('link')).toHaveAttribute('href', hrefOf(FAILED));
    expect(ticked.getByText('scheduled 10:00 CET')).toBeInTheDocument();
    expect(ticked.getByText('Failed')).toBeInTheDocument();
    expect(ticked.getByText('46 min ago')).toBeInTheDocument();
    expect(ticked.getByText('42 s')).toBeInTheDocument();
    const byHand = within(runs.getByRole('link', { name: BY_HAND.slice(0, 16) }).closest('tr')!);
    expect(byHand.getByRole('link')).toHaveAttribute('href', hrefOf(BY_HAND));
    expect(byHand.getByText('Run now')).toBeInTheDocument();
    expect(byHand.getByText('Successful')).toBeInTheDocument();
  });

  it('shows a workflow that failed as failed, linked from the tile and the notice', async () => {
    serve(FAILED, failedRuns);
    renderAt('/app/acme/ansible/schedules/sched-1');
    const tiles = within(await screen.findByTestId('schedule-tiles'));
    expect(tiles.getByText('Failed')).toBeInTheDocument();
    expect(tiles.getByRole('link', { name: FAILED.slice(0, 12) })).toHaveAttribute('href', hrefOf(FAILED));
    const notice = within(screen.getByTestId('schedule-latest-failure'));
    expect(notice.getByRole('link', { name: FAILED.slice(0, 12) })).toHaveAttribute('href', hrefOf(FAILED));
    expect(notice.getByRole('link', { name: `Open workflow run ${FAILED}` })).toHaveAttribute('href', hrefOf(FAILED));
    expect(screen.queryByText('Launch refused')).toBeNull();
  });

  it('shows a refused launch as refused, with no run', async () => {
    serve(null);
    const runs = await openRuns();
    expect(within(screen.getByTestId('schedule-tiles')).getByText('Launch refused')).toBeInTheDocument();
    expect(runs.getByText('No runs in the last 24 hours.')).toBeInTheDocument();
    expect(screen.queryByTestId('schedule-latest-failure')).toBeNull();
  });

  it('shows the last run only without the key', async () => {
    serve(undefined, { 'last-run-status': 'successful' });
    const runs = await openRuns();
    expect(runs.getByText('Last run', { exact: false })).toBeInTheDocument();
    expect(runs.getByText('Successful')).toBeInTheDocument();
    expect(runs.queryByRole('table')).toBeNull();
    expect(screen.getByRole('tab', { name: /2\s*Runs/ })).toBeInTheDocument();
  });

  it('says that the runs need access to the workflow when they are withheld, with the failure and no count', async () => {
    serve(undefined, withheld);
    await openRuns();
    const tiles = within(screen.getByTestId('schedule-tiles'));
    expect(tiles.getByText('Needs read access to the workflow')).toBeInTheDocument();
    expect(tiles.getByText('Failed')).toBeInTheDocument();
    expect(screen.queryByText('Launch refused')).toBeNull();
    expect(screen.getByRole('tab', { name: /Runs/ })).not.toHaveTextContent(/\d/);
  });

  it('says that a deleted workflow took its runs with it', async () => {
    serve(undefined, withheld, [], null);
    renderAt('/app/acme/ansible/schedules/sched-1');
    expect(await screen.findByText('The workflow was deleted')).toBeInTheDocument();
    expect(screen.queryByText('Needs read access to the workflow')).toBeNull();
  });

  it('offers no link to a last run that was deleted', async () => {
    serve(FAILED);
    renderAt('/app/acme/ansible/schedules/sched-1');
    const tiles = within(await screen.findByTestId('schedule-tiles'));
    expect(tiles.getByText('Failed')).toBeInTheDocument();
    expect(tiles.queryByRole('link')).toBeNull();
  });

  it('shows a run the cron starts while the page stands open', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW });
    serve(FAILED, failedRuns);
    renderAt('/app/acme/ansible/schedules/sched-1');
    const tiles = within(await screen.findByTestId('schedule-tiles'));
    expect(tiles.getByText('Failed')).toBeInTheDocument();
    await waitForTheNextRun();
    expect(tiles.getByText('Running')).toBeInTheDocument();
  });

  it('reads the schedule again when Run now is refused', async () => {
    serve(FAILED, { ...failedRuns, 'last-run-status': 'successful' });
    http.post.mockImplementation(() => {
      serve(null, { 'last-run-at': '2027-03-27T09:46:00Z' });
      return Promise.reject(Object.assign(new Error('workflow already has a run in progress'), { status: 409 }));
    });
    const user = userEvent.setup();
    renderAt('/app/acme/ansible/schedules/sched-1');
    await user.click(await screen.findByRole('button', { name: 'Run now' }));
    expect(await within(screen.getByTestId('schedule-tiles')).findByText('Launch refused')).toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledWith('workflow already has a run in progress');
  });
});

describe('the schedules list', () => {
  it('shows a workflow that failed as failed, and links the notice to its run', async () => {
    serve(FAILED, failedRuns);
    renderAt('/app/acme/ansible/schedules');
    expect((await listRow()).getByText('Failed')).toBeInTheDocument();
    const notice = within(await screen.findByTestId('schedule-latest-failure'));
    expect(notice.getByText(/Latest failure/)).toBeInTheDocument();
    expect(notice.getByRole('link', { name: FAILED.slice(0, 12) })).toHaveAttribute('href', hrefOf(FAILED));
    expect(screen.queryByText('Launch refused')).toBeNull();
  });

  it('shows a refused launch as refused', async () => {
    serve(null);
    renderAt('/app/acme/ansible/schedules');
    expect((await listRow()).getByText('Launch refused')).toBeInTheDocument();
    expect(await screen.findByTestId('schedule-latest-failure')).toHaveTextContent('Launch refused nightly');
  });

  // The late and overlapping occurrences spec, AC-15: the mark is for the most recent occurrence.
  it.each([
    ['late', 'Reached too late'],
    ['previous_occurrence_queued', 'An earlier occurrence had not started'],
    ['queue_full', "The workflow's queue was full"],
  ])('marks a schedule whose most recent occurrence was skipped, with the reason in view: %s', async (reason, words) => {
    serve(FAILED, { ...failedRuns, 'last-occurrence-skipped': true, 'last-skipped-at': new Date(NOW - 60_000).toISOString(), 'last-skip-reason': reason });
    renderAt('/app/acme/ansible/schedules');
    const row = await listRow();
    expect(row.getByText('Failed')).toBeInTheDocument();
    expect(row.getByText('Skipped')).toHaveAttribute('title', words);
    expect(row.getByText(words)).toBeVisible();
  });

  it('keeps the mark after a Run now, which is no occurrence', async () => {
    serve(BY_HAND, {
      ...failedRuns, 'last-run-at': new Date(NOW - 60_000).toISOString(), 'last-run-status': 'successful',
      'last-occurrence-skipped': true, 'last-skipped-at': new Date(NOW - 7200_000).toISOString(), 'last-skip-reason': 'late',
    });
    renderAt('/app/acme/ansible/schedules');
    const row = await listRow();
    expect(row.getByText('Successful')).toBeInTheDocument();
    expect(row.getByText('Skipped')).toBeInTheDocument();
  });

  const skippedBefore = { ...failedRuns, 'last-run-at': new Date(NOW - 60_000).toISOString(), 'last-skipped-at': new Date(NOW - 7200_000).toISOString(), 'last-skip-reason': 'queue_full' };

  it('marks nothing once the schedule has launched an occurrence again', async () => {
    serve(FAILED, { ...skippedBefore, 'last-occurrence-skipped': false });
    renderAt('/app/acme/ansible/schedules');
    const row = await listRow();
    expect(row.getByText('Failed')).toBeInTheDocument();
    expect(row.queryByText(/Skipped/)).toBeNull();
  });

  it('keeps the last skip in words against an API that does not say whether it was the last occurrence', async () => {
    serve(FAILED, skippedBefore);
    renderAt('/app/acme/ansible/schedules');
    const row = await listRow();
    expect(row.getByText('Failed')).toBeInTheDocument();
    expect(row.getByText("Skipped 2 h ago: the workflow's queue was full")).toBeVisible();
  });

  it('shows the last status without the key', async () => {
    serve(undefined, { 'last-run-status': 'successful' });
    renderAt('/app/acme/ansible/schedules');
    expect((await listRow()).getByText('Successful')).toBeInTheDocument();
  });

  it('shows a failure when the runs are withheld', async () => {
    serve(undefined, withheld);
    renderAt('/app/acme/ansible/schedules');
    expect((await listRow()).getByText('Failed')).toBeInTheDocument();
    expect(screen.queryByText('Launch refused')).toBeNull();
    expect(screen.queryByText('Last 24 hours')).toBeNull();
  });

  it('sums up the last 24 hours without a schedule whose runs are withheld, and says so', async () => {
    serve(undefined, withheld, [jobSchedule]);
    renderAt('/app/acme/ansible/schedules');
    const card = (await screen.findByText('Last 24 hours')).parentElement!;
    expect(card).toHaveTextContent('1 of 1 runs successful');
    expect(card).toHaveTextContent('Partial: 1 schedule not included');
  });

  it('calls the last 24 hours partial only when a schedule is left out', async () => {
    serve(FAILED, failedRuns, [jobSchedule]);
    renderAt('/app/acme/ansible/schedules');
    const card = (await screen.findByText('Last 24 hours')).parentElement!;
    expect(card).toHaveTextContent('2 of 3 runs successful');
    expect(card).not.toHaveTextContent('Partial');
  });

  it('shows a run the cron starts while the page stands open', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW });
    serve(FAILED, failedRuns);
    renderAt('/app/acme/ansible/schedules');
    expect((await listRow()).getByText('Failed')).toBeInTheDocument();
    await waitForTheNextRun();
    expect((await listRow()).getByText('Running')).toBeInTheDocument();
  });

  it('reads the list again when Run now is refused', async () => {
    serve(FAILED, { ...failedRuns, 'last-run-status': 'successful' });
    http.post.mockImplementation(() => {
      serve(null, { 'last-run-at': '2027-03-27T09:46:00Z' });
      return Promise.reject(Object.assign(new Error('workflow already has a run in progress'), { status: 409 }));
    });
    const user = userEvent.setup();
    renderAt('/app/acme/ansible/schedules');
    await user.click(await screen.findByRole('button', { name: 'Actions for nightly' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Run now' }));
    expect(await (await listRow()).findByText('Launch refused')).toBeInTheDocument();
  });
});
