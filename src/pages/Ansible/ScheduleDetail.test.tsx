// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// A schedule's page (the Schedules spec, AC-14 and AC-18): the header, the banners, the identity
// card, the tiles and the section bar; Upcoming from the scheduler with the clock-change row and
// notes; Runs with the scheduled time or Run now and the link to the Jobs list; configured launch
// values against the template; and the fallbacks against an API without the additions.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  ansibleSchedulesApi, ansibleJobsApi, ansibleJobTemplatesApi, ansiblePlaybooksApi, ansibleWorkflowsApi, ansibleInventoriesApi,
} from '@/api/ansible';
import type { JsonApiResource } from '@/utils/jsonapi';
import ScheduleDetail from './ScheduleDetail';

vi.mock('@/api/ansible', () => ({
  ansibleSchedulesApi: { get: vi.fn(), enable: vi.fn(), disable: vi.fn(), runNow: vi.fn(), delete: vi.fn() },
  ansibleJobsApi: { listByOrganization: vi.fn() },
  ansibleJobTemplatesApi: { listByOrganization: vi.fn(), get: vi.fn() },
  ansiblePlaybooksApi: { listByOrganization: vi.fn() },
  ansibleWorkflowsApi: { list: vi.fn() },
  ansibleInventoriesApi: { list: vi.fn() },
  ansibleInventorySourcesApi: { get: vi.fn() },
}));
const get = vi.hoisted(() => vi.fn());
vi.mock('@/api/client', () => ({ apiClient: { get: (url: string) => get(url) as unknown } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'user-1' } } }) }));
const permissions = vi.hoisted(() => vi.fn(() => ({ canManageSchedules: true, canManageAnsible: true })));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: permissions }));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const NOW = Date.parse('2027-03-27T20:10:00Z');

function scheduleDoc(attrs: Record<string, unknown> = {}): { data: JsonApiResource } {
  return {
    data: {
      id: 'sched-web', type: 'schedules',
      attributes: {
        name: 'web-baseline-check', description: 'Read-only baseline audit of the web tier.', 'schedule-type': 'job_template', status: 'enabled',
        'cron-expression': '0 */2 * * *', timezone: 'Europe/Brussels', 'next-run-at': '2027-03-27T21:00:00Z', 'run-count': 412,
        config: { limit: 'web:!web-canary', extra_vars: { audit_level: 'deep', region: 'eu' } },
        'recent-runs': [{ kind: 'job', id: 'job-2', status: 'successful', 'created-at': '2027-03-27T19:00:00Z', 'scheduled-for': '2027-03-27T19:00:00Z', 'finished-at': null }],
        'recent-runs-truncated': false, 'recent-run-counts': { pending: 0, running: 0, successful: 1, failed: 0, canceled: 0 }, 'latest-failure': null,
        'last-run-status': 'successful', 'last-run-at': '2027-03-27T19:00:00Z', 'created-at': '2026-11-02T10:00:00Z', 'updated-at': '2027-03-22T10:00:00Z',
        ...attrs,
      },
      relationships: { 'job-template': { data: { type: 'ansible-job-templates', id: 'tpl-web' } }, 'last-job': { data: { type: 'ansible-jobs', id: 'job-2' } } },
    },
  };
}

const r = (at: string, offset: number, abbr: string, adjustment: string | null = null, slot?: string) =>
  ({ at, 'utc-offset-seconds': offset, 'zone-abbreviation': abbr, adjustment, ...(slot ? { slot } : {}) });
const springS1 = {
  timezone: 'Europe/Brussels', rule: 'wall-clock',
  runs: [r('2027-03-27T21:00:00Z', 3600, 'CET'), r('2027-03-27T23:00:00Z', 3600, 'CET'), r('2027-03-28T01:00:00Z', 7200, 'CEST', 'moved', '02:00'), r('2027-03-28T02:00:00Z', 7200, 'CEST'), r('2027-03-28T04:00:00Z', 7200, 'CEST')],
  'clock-changes': [{ at: '2027-03-28T01:00:00Z', 'offset-before-seconds': 3600, 'offset-after-seconds': 7200, 'abbreviation-before': 'CET', 'abbreviation-after': 'CEST', 'local-from': '02:00', 'local-to': '03:00', kind: 'skipped' }],
};

const job = (id: string, scheduledFor: string | null, schedule = 'sched-web') => ({
  id, type: 'ansible-jobs',
  attributes: { status: 'successful', 'created-at': '2027-03-27T19:00:00Z', 'started-at': '2027-03-27T19:00:00Z', 'finished-at': '2027-03-27T19:03:00Z', 'scheduled-for': scheduledFor, 'hosts-ok': 12 },
  relationships: { schedule: { data: { type: 'schedules', id: schedule } } },
});

let s1: unknown;

function renderPage(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/ansible/schedules/sched-web']}>
        <Routes>
          <Route path="/app/:orgName/ansible/schedules/:scheduleId" element={<ScheduleDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  permissions.mockReturnValue({ canManageSchedules: true, canManageAnsible: true });
  vi.clearAllMocks();
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  s1 = springS1;
  vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(scheduleDoc());
  vi.mocked(ansibleJobsApi.listByOrganization).mockResolvedValue({ data: [job('job-2', '2027-03-27T19:00:00Z'), job('job-1', null)] });
  vi.mocked(ansibleJobTemplatesApi.get).mockResolvedValue({ data: { id: 'tpl-web', type: 'ansible-job-templates', attributes: { name: 'baseline-audit-web', limit: 'web', 'extra-vars': { audit_level: 'light' } } } });
  vi.mocked(ansibleJobTemplatesApi.listByOrganization).mockResolvedValue({ data: [{ id: 'tpl-web', type: 'ansible-job-templates', attributes: { name: 'baseline-audit-web', enabled: true } }] });
  vi.mocked(ansiblePlaybooksApi.listByOrganization).mockResolvedValue({ data: [] });
  vi.mocked(ansibleWorkflowsApi.list).mockResolvedValue({ data: [] });
  vi.mocked(ansibleInventoriesApi.list).mockResolvedValue({ data: [] });
  get.mockImplementation(() => (s1 === 'absent'
    ? Promise.reject(Object.assign(new Error('Not Found'), { status: 404 }))
    : Promise.resolve({ meta: { 'upcoming-runs': s1 } })));
});

afterEach(() => { vi.useRealTimers(); });

describe('Schedule detail', () => {
  // The workflow run control spec, AC-11 and AC-16: a workflow schedule says which occurrence it skipped last.
  it.each([
    ['previous_occurrence_queued', 'Skipped 10 min ago: an earlier occurrence had not started'],
    ['queue_full', "Skipped 10 min ago: the workflow's queue was full"],
    ['late', 'Skipped 10 min ago: reached too late'],
    ['a_later_reason', 'Skipped 10 min ago'],
  ])('shows the last skipped occurrence beside the last run: %s', async (reason, text) => {
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(scheduleDoc({ 'schedule-type': 'workflow', 'last-skipped-at': '2027-03-27T20:00:00Z', 'last-skip-reason': reason }));
    renderPage();
    const lastRun = within(await screen.findByTestId('schedule-tiles'));
    expect(lastRun.getByText(text)).toBeInTheDocument();
    expect(lastRun.getByText('Successful')).toBeInTheDocument();
  });

  it('keeps the link to the last job outside the button that opens the runs', async () => {
    renderPage();
    const tiles = within(await screen.findByTestId('schedule-tiles'));
    const link = tiles.getByRole('link', { name: 'job-2' });
    expect(link).toHaveAttribute('href', expect.stringMatching(/\/ansible\/jobs\/job-2$/));
    expect(link.closest('button')).toBeNull();
    await userEvent.setup().click(tiles.getByRole('button', { name: 'Last run' }));
    expect(screen.getByRole('tab', { name: /Runs/ })).toHaveAttribute('aria-selected', 'true');
  });

  // The late and overlapping occurrences spec, AC-15.
  const skip = (id: string, reason: string, due: string, reached: string) =>
    ({ kind: 'skipped', id, status: 'skipped', 'created-at': reached, 'scheduled-for': due, 'finished-at': null, reason });
  const ran = { kind: 'job', id: 'job-2', status: 'successful', 'created-at': '2027-03-27T19:00:00Z', 'scheduled-for': '2027-03-27T19:00:00Z', 'finished-at': null };
  const openRuns = async () => { await userEvent.setup().click(await screen.findByRole('tab', { name: /Runs/ })); };

  it('lists the skipped occurrences of a job template schedule among its jobs, with due time, delay and reason', async () => {
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(scheduleDoc({
      'recent-runs': [
        skip('skip-new', 'late', '2027-03-27T17:00:00Z', '2027-03-27T20:00:00Z'),
        ran,
        skip('skip-old', 'previous_occurrence_queued', '2027-03-24T08:00:00Z', '2027-03-27T08:00:00Z'),
      ],
      'recent-run-counts': { pending: 0, running: 0, successful: 1, failed: 0, canceled: 0, skipped: 2 },
      'last-skipped-at': '2027-03-27T20:00:00Z', 'last-skip-reason': 'late',
    }));
    renderPage();
    await openRuns();
    const table = within(screen.getByTestId('schedule-runs'));
    const late = within(await table.findByTestId('skipped-skip-new'));
    expect(late.getByText('Skipped')).toBeInTheDocument();
    expect(late.getByText('due 18:00 CET')).toBeInTheDocument();
    expect(late.getByText('reached 3 h later')).toBeInTheDocument();
    expect(late.getByText('Reached too late')).toBeInTheDocument();
    expect(late.getByText('10 min ago')).toBeInTheDocument();
    const overlap = within(table.getByTestId('skipped-skip-old'));
    expect(overlap.getByText('due Wed 24 Mar 09:00 CET')).toBeInTheDocument();
    expect(overlap.getByText('An earlier occurrence had not started')).toBeInTheDocument();
    // Newest first, whatever kind an entry has.
    await table.findByTestId('recent-job-job-2');
    expect(table.getAllByRole('row').slice(1).map((row) => row.dataset.testid)).toEqual(['skipped-skip-new', 'recent-job-job-2', 'recent-job-job-1', 'skipped-skip-old']);
    // A skip is no run: the runs of the last 24 hours leave it out.
    expect(within(screen.getByTestId('schedule-tiles')).getByText(/1 of 1 successful/)).toBeInTheDocument();
  });

  it('lists the skips of a schedule that has run nothing yet', async () => {
    vi.mocked(ansibleJobsApi.listByOrganization).mockResolvedValue({ data: [] });
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(scheduleDoc({
      'recent-runs': [skip('skip-1', 'late', '2027-03-27T17:00:00Z', '2027-03-27T20:00:00Z')],
      'recent-run-counts': { pending: 0, running: 0, successful: 0, failed: 0, canceled: 0, skipped: 1 },
    }));
    renderPage();
    await openRuns();
    expect(await screen.findByTestId('skipped-skip-1')).toBeInTheDocument();
    expect(screen.queryByText('No runs yet.')).toBeNull();
    expect(within(screen.getByTestId('schedule-tiles')).getByText('No runs in 24 hours')).toBeInTheDocument();
  });

  // A schedule that skips every minute: the entries are its newest 100, and the run is behind them.
  const busy = {
    'recent-runs': Array.from({ length: 100 }, (_, i) => skip(`skip-${i}`, 'previous_occurrence_queued', '2027-03-27T17:00:00Z', '2027-03-27T20:00:00Z')),
    'recent-runs-truncated': true,
    'recent-run-counts': { pending: 0, running: 0, successful: 1, failed: 0, canceled: 0, skipped: 120 },
  };

  it.each([
    ['job_template', 'Lists the newest 100 of 120 skipped occurrences in the last 24 hours.'],
    ['playbook_sync', 'Lists the newest 100 of 121 runs and skipped occurrences in the last 24 hours.'],
  ])('counts a run behind a hundred skips and says that the list is cut: %s', async (type, note) => {
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(scheduleDoc({ 'schedule-type': type, ...busy }));
    renderPage();
    const tiles = within(await screen.findByTestId('schedule-tiles'));
    expect(tiles.getByText(/1 of 1 successful/)).toBeInTheDocument();
    expect(tiles.queryByText('No runs in 24 hours')).toBeNull();
    await openRuns();
    expect(within(screen.getByTestId('schedule-runs')).getByText(note)).toBeVisible();
  });

  // The page reads ten jobs; the API's count says how many there are.
  it.each([
    ['one more job than it lists', 11, 'sched-web', 'Lists the newest 10 of 11 jobs from this schedule.'],
    ['every job listed', 10, 'sched-web', null],
    ['an API without the filter, whose count is that of other jobs', 40, 'another', null],
  ])('says when it leaves out jobs of a job template schedule: %s', async (_name, total, last, note) => {
    const jobs = Array.from({ length: 10 }, (_, i) => job(`job-${i}`, null, i === 9 ? last : 'sched-web'));
    vi.mocked(ansibleJobsApi.listByOrganization).mockResolvedValue({ data: jobs, meta: { pagination: { 'current-page': 1, 'page-size': 10, 'prev-page': null, 'next-page': null, 'total-pages': 1, 'total-count': total } } });
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(scheduleDoc({}));
    renderPage();
    await openRuns();
    expect(await screen.findByTestId('recent-job-job-0')).toBeInTheDocument();
    if (note) expect(within(screen.getByTestId('schedule-runs')).getByText(note)).toBeVisible();
    else expect(screen.queryByText(/Lists the newest/)).toBeNull();
  });

  it('does not call a complete list cut', async () => {
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(scheduleDoc({ ...busy, 'recent-runs': busy['recent-runs'].slice(0, 20), 'recent-runs-truncated': false }));
    renderPage();
    await openRuns();
    expect(await screen.findByTestId('skipped-skip-1')).toBeInTheDocument();
    expect(screen.queryByText(/Lists the newest/)).toBeNull();
  });

  it('lists the skipped occurrences of a sync schedule among its syncs', async () => {
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(scheduleDoc({
      'schedule-type': 'playbook_sync',
      'recent-runs': [skip('skip-1', 'late', '2027-03-27T20:05:00Z', '2027-03-27T20:05:20Z'), { ...ran, kind: 'playbook-sync', id: 'sync-1' }, skip('skip-2', 'a_later_reason', '2027-03-27T17:00:00Z', '2027-03-27T18:30:00Z')],
    }));
    renderPage();
    await openRuns();
    const table = within(screen.getByTestId('schedule-runs'));
    expect(within(await table.findByTestId('skipped-skip-1')).getByText('reached within a minute')).toBeInTheDocument();
    // A reason this page does not know is left out, and the entry still reads as a skip.
    const unknown = within(table.getByTestId('skipped-skip-2'));
    expect(unknown.getByText('Skipped')).toBeInTheDocument();
    expect(unknown.getByText('reached 1 h 30 min later')).toBeInTheDocument();
    expect(unknown.queryByText(/a_later_reason/)).toBeNull();
    expect(table.getAllByText('Successful')).toHaveLength(1);
  });

  it.each([
    { name: 'counts from the start of a sync that waited in the queue', started: '2027-03-27T19:58:55Z', at: '11 min ago', took: '5 s' },
    { name: 'says that a sync is still queued', started: null, at: 'Queued', took: '…' },
    { name: 'counts from the creation on an API without a start', started: undefined, at: '1 h 10 min ago', took: '3540 s' },
  ])('$name', async ({ started, at, took }) => {
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(scheduleDoc({
      'schedule-type': 'playbook_sync',
      'recent-runs': [{
        ...ran, kind: 'playbook-sync', id: 'sync-1', status: started === null ? 'pending' : 'successful',
        'finished-at': started === null ? null : '2027-03-27T19:59:00Z', ...(started === undefined ? {} : { 'started-at': started }),
      }],
    }));
    renderPage();
    await openRuns();
    const row = within((await within(screen.getByTestId('schedule-runs')).findByText('sync-1')).closest('tr')!);
    expect(row.getByText(at)).toBeInTheDocument();
    expect(row.getByText(took)).toBeInTheDocument();
  });

  it('shows no skipped occurrence without last-skipped-at', async () => {
    renderPage();
    expect(await screen.findByTestId('schedule-tiles')).toBeInTheDocument();
    expect(screen.queryByText(/Skipped/)).toBeNull();
  });

  it('shows the header, the identity card, the tiles and the section bar', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: /web-baseline-check/ })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Disable this schedule' })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Delete schedule' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Run now/ })).toBeEnabled();

    const id = within(screen.getByTestId('schedule-identity'));
    expect(id.getByText('Every 2 hours, round the clock')).toBeInTheDocument();
    expect(id.getByText('0 */2 * * *')).toBeInTheDocument();
    expect(id.getByText('Europe/Brussels')).toBeInTheDocument();
    expect(await id.findByRole('link', { name: 'baseline-audit-web' })).toHaveAttribute('href', '/app/acme/ansible/job-templates/tpl-web');
    expect(id.getByText('Always')).toBeInTheDocument();
    expect(id.getByText('web:!web-canary')).toBeInTheDocument();

    const tiles = within(screen.getByTestId('schedule-tiles'));
    expect(await tiles.findByText('in 50 min · 21:00 UTC')).toBeInTheDocument();
    expect(tiles.getByText(/1 of 1 successful/)).toBeInTheDocument();
    expect(tiles.getByRole('link', { name: 'job-2' })).toHaveAttribute('href', '/app/acme/ansible/jobs/job-2');
    expect(screen.getByRole('tab', { name: /5\s*Upcoming/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: /412\s*Runs/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /3\s*Launch values/ })).toBeInTheDocument();
    expect(screen.getByText(/Created 2 Nov 2026/)).toBeInTheDocument();
  });

  it('shows the offset in force now beside the zone, not the one the next run has', async () => {
    // Winter in Brussels, and the first run is in summer.
    s1 = { timezone: 'Europe/Brussels', rule: 'wall-clock', runs: [r('2027-10-30T10:00:00Z', 7200, 'CEST')], 'clock-changes': [] };
    renderPage();
    const id = within(await screen.findByTestId('schedule-identity'));
    expect(await id.findByText(/, UTC\+1 now · 21:10 there$/)).toBeInTheDocument();
    expect(id.queryByText(/UTC\+2 now/)).not.toBeInTheDocument();
  });


  it('invalidates the warm inventory next sync after disabling from detail', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
    const key = ['inventorySourceNextSyncs', 'acme', ['src-1']];
    client.setQueryData(key, []);
    vi.mocked(ansibleSchedulesApi.disable).mockResolvedValue(scheduleDoc({ status: 'disabled' }));
    renderPage(client);
    await userEvent.setup().click(await screen.findByRole('switch', { name: 'Disable this schedule' }));
    expect(ansibleSchedulesApi.disable).toHaveBeenCalledWith('sched-web');
    expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  });

  it('follows a started run to its outcome without a reload, then stops asking', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'], shouldAdvanceTime: true });
    vi.setSystemTime(NOW);
    const running = job('job-2', null);
    running.attributes.status = 'running';
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(scheduleDoc({ 'last-run-status': 'pending' }));
    vi.mocked(ansibleJobsApi.listByOrganization).mockResolvedValue({ data: [running] });
    renderPage();
    await screen.findByTestId('schedule-tiles');
    await vi.waitFor(() => { expect(ansibleJobsApi.listByOrganization).toHaveBeenCalledTimes(1); });

    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(scheduleDoc({ 'last-run-status': 'failed' }));
    vi.mocked(ansibleJobsApi.listByOrganization).mockResolvedValue({ data: [job('job-2', null)] });
    await act(() => vi.advanceTimersByTimeAsync(6_000));
    expect(ansibleSchedulesApi.get).toHaveBeenCalledTimes(2);
    expect(ansibleJobsApi.listByOrganization).toHaveBeenCalledTimes(2);
    expect(within(screen.getByTestId('schedule-tiles')).getByText('Failed')).toBeInTheDocument();

    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(ansibleSchedulesApi.get).toHaveBeenCalledTimes(2);
    expect(ansibleJobsApi.listByOrganization).toHaveBeenCalledTimes(2);
  });

  it('reads the runs again when the schedule has run', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'], shouldAdvanceTime: true });
    vi.setSystemTime(NOW);
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(scheduleDoc({ 'last-run-status': 'pending', 'last-run-at': undefined }));
    vi.mocked(ansibleJobsApi.listByOrganization).mockResolvedValue({ data: [] });
    renderPage();
    await screen.findByTestId('schedule-tiles');
    await vi.waitFor(() => { expect(ansibleJobsApi.listByOrganization).toHaveBeenCalledTimes(1); });

    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(scheduleDoc({ 'last-run-status': 'successful', 'last-run-at': '2027-03-01T10:00:00Z' }));
    vi.mocked(ansibleJobsApi.listByOrganization).mockResolvedValue({ data: [job('job-2', null)] });
    await act(() => vi.advanceTimersByTimeAsync(6_000));
    expect(ansibleJobsApi.listByOrganization).toHaveBeenCalledTimes(2);
  });

  it('lists five upcoming runs with the clock-change row, the moved note and the footnote', async () => {
    renderPage();
    const up = within(await screen.findByTestId('schedule-upcoming'));
    expect(await up.findByText('Clocks go forward at 02:00: 02:00 to 03:00 does not exist, CET to CEST. Runs keep their local times, so from here each run is 1 h earlier in UTC.')).toBeInTheDocument();
    expect(up.getByText('02:00 does not exist on Sun 28 Mar. This run starts at 03:00, the end of the gap.')).toBeInTheDocument();
    expect(up.getAllByText(/UTC$/).filter((e) => /^\d\d:\d\d UTC$/.test(e.textContent ?? ''))).toHaveLength(5);
    expect(up.getByText(/Next clock change: clocks go forward at 02:00 on Sun 28 Mar 2027/)).toBeInTheDocument();
    expect(up.getByText('How clock changes affect a schedule')).toBeInTheDocument();
  });

  it('lists runs with their scheduled time or Run now, and links to the Jobs list', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('tab', { name: /Runs/ }));
    const runs = within(await screen.findByTestId('schedule-runs'));
    expect(await runs.findByText('scheduled 20:00 CET')).toBeInTheDocument();
    expect(runs.getByText('Run now')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /All jobs from this schedule/ })).toHaveAttribute('href', '/app/acme/ansible/jobs?schedule=sched-web');
    expect(ansibleJobsApi.listByOrganization).toHaveBeenCalledWith('acme', { page: 1, pageSize: 10 }, { scheduleId: 'sched-web' });
  });

  it('names what each launch value does against the template, and the priority sets', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('tab', { name: /Launch values/ }));
    const lv = within(await screen.findByTestId('schedule-launch-values'));
    const row = (key: string) => within(lv.getByText(key).closest('tr')!);
    expect(row('limit').getByText(/replaces the limit of/)).toBeInTheDocument();
    expect(await row('extra_vars.audit_level').findByText("replaces the template's value")).toBeInTheDocument();
    expect(row('extra_vars.region').getByText('adds a variable')).toBeInTheDocument();
    expect(lv.getByText(/A priority variable set on the template, its project or the organization still wins/)).toBeInTheDocument();
  });

  it('says when the schedule or its target starts nothing', async () => {
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(scheduleDoc({ status: 'disabled' }));
    const first = renderPage();
    expect(await screen.findByText('This schedule is disabled')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Run now/ })).toBeDisabled();
    first.unmount();

    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(scheduleDoc());
    vi.mocked(ansibleJobTemplatesApi.listByOrganization).mockResolvedValue({ data: [{ id: 'tpl-web', type: 'ansible-job-templates', attributes: { name: 'baseline-audit-web', enabled: false } }] });
    renderPage();
    expect(await screen.findByText('Its job template is disabled')).toBeInTheDocument();
  });

  it('labels a last run that followed a sync already running on the Last run tile', async () => {
    const doc = scheduleDoc({
      'schedule-type': 'playbook_sync', 'recent-runs': [], 'recent-run-counts': { pending: 0, running: 0, successful: 0, failed: 0, canceled: 0 },
      'last-run-status': 'successful', 'last-run-at': '2027-03-27T19:00:00Z', config: {},
    });
    doc.data.relationships = { playbook: { data: { type: 'ansible-playbooks', id: 'pb-1' } }, 'last-work-item': { data: { type: 'work-items', id: 'wi-other' } } };
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(doc);
    renderPage();
    const tiles = within(await screen.findByTestId('schedule-tiles'));
    expect(await tiles.findByText(/Followed a sync already running/)).toBeInTheDocument();
  });

  it('raises a failed sync from last-run-status against an API without the recent runs', async () => {
    const doc = scheduleDoc({ 'schedule-type': 'playbook_sync', config: {}, 'last-run-status': 'failed', 'last-run-at': '2027-03-27T19:00:00Z' });
    for (const key of ['recent-runs', 'recent-runs-truncated', 'recent-run-counts', 'latest-failure']) delete doc.data.attributes[key];
    doc.data.relationships = { playbook: { data: { type: 'ansible-playbooks', id: 'pb-1' } }, 'last-work-item': { data: { type: 'work-items', id: 'wi-failed' } } };
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(doc);
    renderPage();
    expect(await screen.findByTestId('schedule-latest-failure')).toHaveTextContent('Latest failure wi-failed');
  });

  it('labels a followed last run from last-run-followed, however old the run is', async () => {
    const doc = scheduleDoc({
      'schedule-type': 'playbook_sync', 'recent-runs': [], 'recent-run-counts': { pending: 0, running: 0, successful: 0, failed: 0, canceled: 0 },
      'last-run-status': 'successful', 'last-run-at': '2027-03-24T19:00:00Z', 'last-run-followed': true, config: {},
    });
    doc.data.relationships = { playbook: { data: { type: 'ansible-playbooks', id: 'pb-1' } }, 'last-work-item': { data: { type: 'work-items', id: 'wi-other' } } };
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(doc);
    renderPage();
    const tiles = within(await screen.findByTestId('schedule-tiles'));
    expect(await tiles.findByText(/Followed a sync already running/)).toBeInTheDocument();
  });

  it('does not label an own last run when last-run-followed is false, even with no recent runs', async () => {
    const doc = scheduleDoc({
      'schedule-type': 'playbook_sync', 'recent-runs': [], 'recent-run-counts': { pending: 0, running: 0, successful: 0, failed: 0, canceled: 0 },
      'last-run-status': 'successful', 'last-run-at': '2027-03-27T19:00:00Z', 'last-run-followed': false, config: {},
    });
    doc.data.relationships = { playbook: { data: { type: 'ansible-playbooks', id: 'pb-1' } }, 'last-work-item': { data: { type: 'work-items', id: 'wi-own' } } };
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(doc);
    renderPage();
    const tiles = within(await screen.findByTestId('schedule-tiles'));
    expect(await tiles.findByText('Last run')).toBeInTheDocument();
    expect(tiles.queryByText(/Followed a sync already running/)).not.toBeInTheDocument();
  });

  it('keeps working against an API without the additions', async () => {
    s1 = 'absent';
    const errors = vi.spyOn(console, 'error');
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue({
      data: { id: 'sched-web', type: 'schedules', attributes: { name: 'old', 'schedule-type': 'job_template', status: 'enabled', 'cron-expression': '0 2 * * *', timezone: 'UTC', 'next-run-at': '2027-03-28T02:00:00Z', 'run-count': 1, 'created-at': '2026-11-02T10:00:00Z', 'updated-at': '2026-11-02T10:00:00Z' }, relationships: { 'job-template': { data: { type: 'ansible-job-templates', id: 'tpl-web' } } } },
    });
    // An older API ignores filter[schedule-id] and answers other jobs, which carry no schedule.
    vi.mocked(ansibleJobsApi.listByOrganization).mockResolvedValue({ data: [{ id: 'other', type: 'ansible-jobs', attributes: { status: 'failed' } }] });
    const user = userEvent.setup();
    renderPage();
    const up = within(await screen.findByTestId('schedule-upcoming'));
    expect(await up.findByText(/Next run 02:00 UTC, UTC/)).toBeInTheDocument();
    expect(screen.getByText('Runs are recorded from this version on')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Runs/ }));
    expect(await screen.findByText('Runs are recorded from this version on.')).toBeInTheDocument();
    expect(errors).not.toHaveBeenCalled();
  });

  it('shows no next run on the tile when upcoming runs returns empty for an expired final occurrence', async () => {
    s1 = { timezone: 'Europe/Brussels', rule: 'wall-clock', runs: [], 'clock-changes': [] };
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(scheduleDoc({
      'next-run-at': '2027-03-27T18:00:00Z',
      'end-date-time': '2027-03-27T18:00:00Z',
    }));
    renderPage();
    const nextTile = within(within(await screen.findByTestId('schedule-tiles')).getByRole('button', { name: /Next run/ }));
    expect(await nextTile.findByText('Not running')).toBeInTheDocument();
    expect(nextTile.getByText('No run left in its window')).toBeInTheDocument();
    expect(nextTile.queryByText(/19:00/)).not.toBeInTheDocument();
    const up = within(screen.getByTestId('schedule-upcoming'));
    expect(up.getByText('No run left in its window.')).toBeInTheDocument();
  });

  // Only the scheduler's answer says that no run is left; a missing stored next run does not.
  it.each([
    ['is loading', () => { get.mockImplementation(() => new Promise(() => undefined)); }, 'Loading runs…', null],
    ['has failed', () => { get.mockImplementation(() => Promise.reject(Object.assign(new Error('Unavailable'), { status: 503 }))); }, 'Runs could not be loaded', 'The upcoming runs could not be loaded.'],
    ['has no such route', () => { s1 = 'absent'; }, 'Not available from this API version', 'Not available from this API version'],
  ])('does not say that no run is left while the upcoming request %s', async (_, arrange, tileText, panelText) => {
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(scheduleDoc({ 'next-run-at': undefined }));
    arrange();
    renderPage();
    const nextTile = within(within(await screen.findByTestId('schedule-tiles')).getByRole('button', { name: /Next run/ }));
    expect(await nextTile.findByText(tileText)).toBeInTheDocument();
    const up = within(screen.getByTestId('schedule-upcoming'));
    if (panelText) expect(up.getByText(panelText)).toBeInTheDocument();
    expect(screen.queryByText(/No run left/)).not.toBeInTheDocument();
    expect(nextTile.queryByText('Not running')).not.toBeInTheDocument();
  });
});

it('disables schedule writes for a member with only the schedule grant', async () => {
  permissions.mockReturnValue({ canManageSchedules: true, canManageAnsible: false });
  renderPage();
  expect(await screen.findByRole('button', { name: 'Run now' })).toBeDisabled();
  expect(screen.getByRole('switch', { name: 'Disable this schedule' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Edit' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Delete schedule' })).toBeDisabled();
});
