// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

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
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => ({ canManageSchedules: true }) }));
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

const job = (id: string, scheduledFor: string | null) => ({
  id, type: 'ansible-jobs',
  attributes: { status: 'successful', 'created-at': '2027-03-27T19:00:00Z', 'started-at': '2027-03-27T19:00:00Z', 'finished-at': '2027-03-27T19:03:00Z', 'scheduled-for': scheduledFor, 'hosts-ok': 12 },
  relationships: { schedule: { data: { type: 'schedules', id: 'sched-web' } } },
});

let s1: unknown;

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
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
    ['previous_occurrence_queued', 'Skipped 10 min ago: the previous occurrence was still queued'],
    ['queue_full', "Skipped 10 min ago: the workflow's queue was full"],
    ['a_later_reason', 'Skipped 10 min ago'],
  ])('shows the last skipped occurrence beside the last run: %s', async (reason, text) => {
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(scheduleDoc({ 'schedule-type': 'workflow', 'last-skipped-at': '2027-03-27T20:00:00Z', 'last-skip-reason': reason }));
    renderPage();
    const lastRun = within(within(await screen.findByTestId('schedule-tiles')).getByRole('button', { name: /Last run/ }));
    expect(lastRun.getByText(text)).toBeInTheDocument();
    expect(lastRun.getByText('Successful')).toBeInTheDocument();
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
});
