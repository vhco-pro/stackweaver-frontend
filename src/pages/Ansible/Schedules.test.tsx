// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The Schedules list (the Schedules spec, AC-13, AC-18 and AC-23): rows read as the lab draws them,
// the tiles, the type chips, the clock-change notice on the day of a change, the dismissible
// latest failure, a truncated lane, the upcoming runs asked 100 schedules at a time, every API
// addition read as absent against an older API, a refused launch, and the delete confirmation.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  ansibleSchedulesApi,
  ansibleJobTemplatesApi,
  ansiblePlaybooksApi,
  ansibleWorkflowsApi,
  ansibleInventoriesApi,
  ansibleInventorySourcesApi,
} from '@/api/ansible';
import type { JsonApiResource } from '@/utils/jsonapi';
import ScheduleEditor from './ScheduleEditor';
import Schedules from './Schedules';

vi.mock('@/api/ansible', () => ({
  ansibleSchedulesApi: { list: vi.fn(), get: vi.fn(), update: vi.fn(), enable: vi.fn(), disable: vi.fn(), runNow: vi.fn(), delete: vi.fn() },
  ansibleJobTemplatesApi: { listByOrganization: vi.fn() },
  ansiblePlaybooksApi: { listByOrganization: vi.fn() },
  ansibleWorkflowsApi: { list: vi.fn() },
  ansibleInventoriesApi: { list: vi.fn() },
  ansibleInventorySourcesApi: { get: vi.fn() },
}));
const get = vi.hoisted(() => vi.fn());
vi.mock('@/api/client', () => ({ apiClient: { get: (url: string) => get(url) as unknown } }));
vi.mock('@/contexts/OrganizationContext', () => ({ useOrganization: () => ({ currentOrg: { id: 'org-1', name: 'acme' } }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'user-1' } } }) }));
const permissions = vi.hoisted(() => vi.fn(() => ({ canManageSchedules: true, canManageAnsible: true })));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: permissions }));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

// 2027-03-27 09:46 UTC: 10:46 CET in Brussels, the day before the clocks go forward.
const NOW = Date.parse('2027-03-27T09:46:00Z');

const counts = (o: Partial<Record<'pending' | 'running' | 'successful' | 'failed' | 'canceled', number>> = {}) => ({
  pending: 0, running: 0, successful: 0, failed: 0, canceled: 0, ...o,
});

function schedule(id: string, attrs: Record<string, unknown>, rels: Record<string, string> = {}): JsonApiResource {
  return {
    id,
    type: 'schedules',
    attributes: {
      name: id, 'schedule-type': 'job_template', status: 'enabled', 'cron-expression': '0 6-20/2 * * *',
      timezone: 'Europe/Brussels', 'run-count': 3, 'next-run-at': '2027-03-27T11:00:00Z',
      'recent-runs': [], 'recent-runs-truncated': false, 'recent-run-counts': counts({ successful: 2 }), 'latest-failure': null,
      ...attrs,
    },
    relationships: Object.fromEntries(Object.entries({ 'job-template': 'tpl-web', ...rels }).map(([k, v]) => [k, { data: { type: k, id: v } }])),
  };
}

const cet = (at: string, adjustment: string | null = null, slot?: string) => ({
  at, 'utc-offset-seconds': at >= '2027-03-28T01:00:00Z' ? 7200 : 3600, 'zone-abbreviation': at >= '2027-03-28T01:00:00Z' ? 'CEST' : 'CET', adjustment, ...(slot ? { slot } : {}),
});
const springChange = {
  at: '2027-03-28T01:00:00Z', 'offset-before-seconds': 3600, 'offset-after-seconds': 7200,
  'abbreviation-before': 'CET', 'abbreviation-after': 'CEST', 'local-from': '02:00', 'local-to': '03:00', kind: 'skipped',
};
function upcomingFor(ids: string[], extra: Record<string, unknown> = {}) {
  return Object.fromEntries(ids.map((id) => [id, {
    timezone: 'Europe/Brussels', rule: 'wall-clock', truncated: false,
    runs: [cet('2027-03-27T11:00:00Z'), cet('2027-03-27T13:00:00Z'), cet('2027-03-28T01:00:00Z', 'moved', '02:00')],
    'clock-changes': [springChange],
    ...extra,
  }]));
}

let schedules: JsonApiResource[];
let upcoming: ((ids: string[]) => Record<string, unknown>) | 'absent';

function Location() {
  const location = useLocation();
  return <output data-testid="location">{location.search}</output>;
}

function renderPage(url = '/app/acme/ansible/schedules', cache: number | QueryClient = 0) {
  const client = cache instanceof QueryClient
    ? cache
    : new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: cache } } });
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/app/:orgName/ansible/schedules" element={<><Schedules /><Location /></>} />
          <Route path="/app/:orgName/ansible/schedules/:scheduleId/edit" element={<ScheduleEditor />} />
          <Route path="/app/:orgName/ansible/schedules/:scheduleId" element={<Link to="/app/acme/ansible/schedules">Back to schedules</Link>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...view, client };
}

beforeEach(() => {
  permissions.mockReturnValue({ canManageSchedules: true, canManageAnsible: true });
  vi.clearAllMocks();
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  schedules = [schedule('web-baseline-check', { description: 'web tier' })];
  upcoming = (ids) => upcomingFor(ids);
  vi.mocked(ansibleSchedulesApi.list).mockImplementation(() => Promise.resolve({
    data: schedules, meta: { 'schedule-types': ['job_template', 'inventory_source', 'playbook_sync', 'workflow', 'inventory_sync'] },
  }));
  vi.mocked(ansibleJobTemplatesApi.listByOrganization).mockResolvedValue({
    data: [{ id: 'tpl-web', type: 'ansible-job-templates', attributes: { name: 'baseline-audit-web', enabled: true } }],
  });
  vi.mocked(ansiblePlaybooksApi.listByOrganization).mockResolvedValue({
    data: [{ id: 'pb-1', type: 'ansible-playbooks', attributes: { name: 'linux-checks' } }],
  });
  vi.mocked(ansibleWorkflowsApi.list).mockResolvedValue({ data: [] });
  vi.mocked(ansibleInventoriesApi.list).mockResolvedValue({
    data: [{ id: 'inv-1', type: 'ansible-inventories', attributes: { name: 'prod-linux', 'inventory-type': 'static' } }],
  });
  vi.mocked(ansibleInventorySourcesApi.get).mockResolvedValue({
    data: { id: 'src-1', type: 'inventory-sources', attributes: { name: 'vmware-eu', enabled: true }, relationships: { inventory: { data: { id: 'inv-1', type: 'ansible-inventories' } } } },
  });
  get.mockImplementation((url: string) => {
    if (url.includes('/preview?')) return Promise.resolve({ meta: { 'upcoming-runs': { timezone: 'Europe/Brussels', rule: 'wall-clock', runs: [] } } });
    if (upcoming === 'absent') return Promise.reject(Object.assign(new Error('Not Found'), { status: 404 }));
    const ids = decodeURIComponent(url.split('filter[schedule-id]=')[1].split('&')[0]).split(',');
    return Promise.resolve({ meta: { 'upcoming-runs': upcoming(ids) } });
  });
});

afterEach(() => { vi.useRealTimers(); });

describe('Schedules list', () => {
  it('keeps each schedule busy until its own Run now request finishes', async () => {
    schedules = [schedule('schedule-a', {}), schedule('schedule-b', {})];
    let finishFirst!: (result: { data: JsonApiResource }) => void;
    let finishSecond!: (result: { data: JsonApiResource }) => void;
    const first = new Promise<{ data: JsonApiResource }>((resolve) => { finishFirst = resolve; });
    const second = new Promise<{ data: JsonApiResource }>((resolve) => { finishSecond = resolve; });
    const runNow = vi.mocked(ansibleSchedulesApi.runNow);
    runNow.mockImplementationOnce(() => first).mockImplementationOnce(() => second).mockReturnValueOnce(first);
    const user = userEvent.setup();
    renderPage();
    const openActions = async (id: string) => {
      await user.click(await screen.findByRole('button', { name: `Actions for ${id}` }));
      return screen.getByRole('menuitem', { name: 'Run now' });
    };

    await user.click(await openActions('schedule-a'));
    await user.click(await openActions('schedule-b'));
    try {
      const firstAction = await openActions('schedule-a');
      await user.click(firstAction);
      expect(runNow.mock.calls).toEqual([['schedule-a'], ['schedule-b']]);
      expect(firstAction).toHaveAttribute('aria-disabled', 'true');
      await user.keyboard('{Escape}');
      expect(screen.getByRole('switch', { name: 'Disable schedule-a' })).toBeDisabled();

      await act(() => {
        finishSecond({ data: schedules[1] });
        return second;
      });
      expect(await openActions('schedule-b')).not.toHaveAttribute('aria-disabled');
      await user.keyboard('{Escape}');
      expect(await openActions('schedule-a')).toHaveAttribute('aria-disabled', 'true');
    } finally {
      await act(() => {
        finishFirst({ data: schedules[0] });
        finishSecond({ data: schedules[1] });
        return Promise.all([first, second]);
      });
    }
    expect(screen.getByRole('menuitem', { name: 'Run now' })).not.toHaveAttribute('aria-disabled');
  });

  it.each([
    { refreshInFlight: false, scenario: 'with a cached forecast' },
    { refreshInFlight: true, scenario: 'with old list and forecast responses arriving after save' },
  ])('refreshes the recurrence and forecast when returning after a timing edit $scenario', async ({ refreshInFlight }) => {
    const user = userEvent.setup();
    const id = 'web-baseline-check';
    schedules = [schedule(id, { 'cron-expression': '0 12 * * *', config: {} })];
    upcoming = (ids) => upcomingFor(ids, { runs: [cet('2027-03-27T11:00:00Z')] });
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue({ data: schedules[0] });
    vi.mocked(ansibleSchedulesApi.update).mockImplementation((_id, input) => {
      expect(input.cron).toBe('0 16 * * *');
      schedules = [schedule(id, { 'cron-expression': '0 16 * * *', 'next-run-at': '2027-03-27T15:00:00Z' })];
      upcoming = (ids) => upcomingFor(ids, { runs: [cet('2027-03-27T15:00:00Z')] });
      return Promise.resolve({ data: schedules[0] });
    });

    const { client } = renderPage('/app/acme/ansible/schedules', 30_000);
    expect(await screen.findByRole('cell', { name: /Every day at 12:00/ })).toBeInTheDocument();
    expect(await screen.findByRole('cell', { name: /^12:00 CET/ })).toBeInTheDocument();
    expect(await screen.findByTitle('12:00 CET, next')).toBeInTheDocument();
    let finishOldList: (() => void) | undefined;
    let finishOldRefresh: (() => void) | undefined;
    let refreshes: Promise<void[]> | undefined;
    if (refreshInFlight) {
      const oldList = { data: schedules };
      const oldResponse = { meta: { 'upcoming-runs': upcoming([id]) } };
      vi.mocked(ansibleSchedulesApi.list).mockImplementationOnce(() => new Promise((resolve) => {
        finishOldList = () => { resolve(oldList); };
      }));
      get.mockImplementationOnce(() => new Promise((resolve) => {
        finishOldRefresh = () => { resolve(oldResponse); };
      }));
      act(() => {
        refreshes = Promise.all([
          client.refetchQueries({ queryKey: ['schedules', 'acme'] }),
          client.refetchQueries({ queryKey: ['schedules-upcoming', 'acme', [id]] }),
        ]);
      });
      expect(finishOldList).toBeDefined();
      expect(finishOldRefresh).toBeDefined();
    }
    await user.click(screen.getByRole('button', { name: `Actions for ${id}` }));
    await user.click(screen.getByRole('menuitem', { name: 'Edit' }));
    await user.click(await screen.findByRole('button', { name: 'Cron' }));
    const expression = screen.getByLabelText('Cron expression');
    fireEvent.change(expression, { target: { value: '0 16 * * *' } });
    await user.click(screen.getByRole('button', { name: 'Save schedule' }));
    const back = await screen.findByRole('link', { name: 'Back to schedules' });
    await act(async () => {
      finishOldList?.();
      finishOldRefresh?.();
      await refreshes;
    });
    await user.click(back);

    expect(await screen.findByTitle('16:00 CET, next')).toBeInTheDocument();
    expect(await screen.findByRole('cell', { name: /^16:00 CET/ })).toBeInTheDocument();
    expect(await screen.findByRole('cell', { name: /Every day at 16:00/ })).toBeInTheDocument();
    expect(screen.queryByRole('cell', { name: /Every day at 12:00/ })).not.toBeInTheDocument();
    expect(screen.queryByTitle('12:00 CET, next')).not.toBeInTheDocument();
  });

  it("stands a skipped occurrence at its due time on today's lane, apart from the runs", async () => {
    upcoming = 'absent';
    schedules = [schedule('nightly', {
      'recent-runs': [{ kind: 'skipped', id: 'skip-1', status: 'skipped', 'created-at': '2027-03-27T09:30:00Z', 'scheduled-for': '2027-03-27T05:00:00Z', 'finished-at': null, reason: 'late' }],
      'recent-runs-truncated': false, 'recent-run-counts': { pending: 0, running: 0, successful: 0, failed: 0, canceled: 0, skipped: 1 }, 'latest-failure': null,
    })];
    renderPage();
    const lane = await screen.findByRole('img', { name: "Today's runs of nightly: 0, 1 skipped" });
    expect([...lane.querySelectorAll('[data-tick]')].map((t) => [t.getAttribute('title'), t.getAttribute('data-tick')])).toEqual([['06:00 skipped', 'idle']]);
  });

  it('reads each row as the lab draws it, with the three tiles and the type chips', async () => {
    renderPage();
    const row = (await screen.findByRole('link', { name: 'web-baseline-check' })).closest('tr')!;
    const r = within(row);
    expect(r.getByRole('link', { name: 'baseline-audit-web' })).toHaveAttribute('href', '/app/acme/ansible/job-templates/tpl-web');
    expect(r.getByText('Every 2 hours, 06:00 to 20:00')).toBeInTheDocument();
    expect(r.getByText('Europe/Brussels')).toBeInTheDocument();
    const lane = await r.findByRole('img', { name: /Today's runs of web-baseline-check: 2/ });
    // Today's upcoming runs after the now line: the next hollow, the rest grey.
    expect([...lane.querySelectorAll('[data-tick]')].map((t) => [t.getAttribute('title'), t.getAttribute('data-tick')])).toEqual([
      ['12:00 CET, next', 'next'],
      ['14:00 CET', 'idle'],
    ]);
    expect(r.getByText('12:00')).toBeInTheDocument();
    expect(r.getByText('in 1 h 14 min')).toBeInTheDocument();
    expect(r.getByText('No runs yet')).toBeInTheDocument();
    expect(r.getByRole('switch', { name: 'Disable web-baseline-check' })).toBeChecked();
    expect(r.getByRole('button', { name: 'Actions for web-baseline-check' })).toBeInTheDocument();

    const tiles = within(screen.getByTestId('schedule-tiles'));
    expect(tiles.getByText('Next run')).toBeInTheDocument();
    expect(tiles.getByText('Last 24 hours')).toBeInTheDocument();
    expect(tiles.getByText('2 of 2 runs successful')).toBeInTheDocument();
    expect(tiles.getByText('Clock change')).toBeInTheDocument();
    expect(tiles.getByText('Sun 28 Mar, 02:00 to 03:00')).toBeInTheDocument();
    expect(tiles.getByText(/CET to CEST · 1 schedule with a run it moves/)).toBeInTheDocument();

    expect(screen.getByRole('button', { name: /All\s*1/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /Job templates\s*1/ })).toBeInTheDocument();
    expect(screen.getByText(/1 schedule · all in Europe\/Brussels/)).toBeInTheDocument();
  });

  it('filters by type chip and search, in the browser', async () => {
    const user = userEvent.setup();
    schedules = [
      schedule('web-baseline-check', {}),
      schedule('linux-checks sync', { 'schedule-type': 'playbook_sync' }, { playbook: 'pb-1' }),
      schedule('prod-linux inventory sync', { 'schedule-type': 'inventory_source' }, { 'inventory-source': 'src-1' }),
    ];
    renderPage();
    await screen.findByRole('link', { name: 'web-baseline-check' });
    expect(screen.getByRole('button', { name: /Inventory syncs\s*1/ })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'prod-linux / vmware-eu' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Playbook syncs\s*1/ }));
    expect(screen.queryByRole('link', { name: 'web-baseline-check' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'linux-checks sync' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /All\s*3/ }));
    await user.type(screen.getByLabelText('Search schedules'), 'vmware');
    expect(screen.getByRole('link', { name: 'prod-linux inventory sync' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'web-baseline-check' })).not.toBeInTheDocument();
  });

  it('shows the clock-change notice on the local day of a change, before and after it, and not the day after', async () => {
    vi.setSystemTime(Date.parse('2027-03-27T23:30:00Z')); // 00:30 CET on the 28th, before the change
    const first = renderPage();
    expect(await screen.findByText(/Clocks go forward tonight in Europe\/Brussels/)).toBeInTheDocument();
    expect(screen.getByText(/02:00 to 03:00 does not exist, CET to CEST/)).toBeInTheDocument();
    first.unmount();

    vi.setSystemTime(Date.parse('2027-03-28T08:00:00Z')); // 10:00 CEST, after it
    const second = renderPage();
    expect(await screen.findByText(/Clocks go forward today in Europe\/Brussels/)).toBeInTheDocument();
    second.unmount();

    vi.setSystemTime(Date.parse('2027-03-29T08:00:00Z')); // the day after
    upcoming = (ids) => upcomingFor(ids, { 'clock-changes': [springChange] });
    renderPage();
    await screen.findByRole('link', { name: 'web-baseline-check' });
    expect(screen.queryByText(/Clocks go forward/)).not.toBeInTheDocument();
  });

  it('raises the newest failure, dismissible until a newer one', async () => {
    const user = userEvent.setup();
    schedules = [schedule('db-check', {
      'last-run-status': 'failed', 'last-run-at': '2027-03-27T08:00:00Z',
      'recent-run-counts': counts({ failed: 1 }),
      'latest-failure': { kind: 'job', id: 'job-4803-failed', 'created-at': '2027-03-27T08:00:00Z' },
    }, { 'last-job': 'job-4803-failed' })];
    renderPage();
    const notice = await screen.findByTestId('schedule-latest-failure');
    expect(within(notice).getByRole('link', { name: 'db-check' })).toBeInTheDocument();
    expect(within(notice).getByRole('link', { name: 'job-4803-fai' })).toHaveAttribute('href', '/app/acme/ansible/jobs/job-4803-failed');
    await user.click(within(notice).getByRole('button', { name: 'Dismiss the failure notice' }));
    expect(screen.queryByTestId('schedule-latest-failure')).not.toBeInTheDocument();
    expect(localStorage.getItem('playbook-failure-dismissed:user-1:schedules:acme')).toBe('job-4803-failed');
  });

  it("dims a disabled schedule's whole row, as the lab does", async () => {
    schedules = [schedule('backup-status-report', { status: 'disabled' })];
    renderPage();
    const row = (await screen.findByRole('link', { name: 'backup-status-report' })).closest('tr')!;
    expect(row).toHaveAttribute('data-disabled', 'true');
    expect(row.className).toContain('[&>td]:opacity-55');
    expect(within(row).getAllByText('Disabled')).toHaveLength(2);
  });

  it('marks a lane cut short by the limit', async () => {
    schedules = [schedule('every-minute', { 'recent-runs-truncated': true })];
    renderPage();
    expect(await screen.findByRole('img', { name: /Lane shows the newest 100 runs/ })).toBeInTheDocument();
  });

  it('asks the upcoming runs of 150 enabled schedules in two requests', async () => {
    schedules = Array.from({ length: 150 }, (_, i) => schedule(`s-${String(i).padStart(3, '0')}`, { 'next-run-at': null }));
    upcoming = () => ({});
    renderPage();
    await waitFor(() => { expect(get).toHaveBeenCalledTimes(2); });
    const asked = get.mock.calls.map(([url]) => decodeURIComponent(String(url).split('filter[schedule-id]=')[1].split('&')[0]).split(',').length);
    expect(asked.sort()).toEqual([100, 50]);
  });

  it('disables Duplicate for a workflow schedule an older API returns without its workflow', async () => {
    const user = userEvent.setup();
    schedules = [{
      id: 'wf-old', type: 'schedules',
      attributes: { name: 'wf-old', 'schedule-type': 'workflow', status: 'enabled', 'cron-expression': '0 2 * * *', timezone: 'UTC', 'run-count': 0 },
      relationships: {},
    }];
    renderPage();
    await screen.findByRole('link', { name: 'wf-old' });
    await user.click(screen.getByRole('button', { name: 'Actions for wf-old' }));
    expect(await screen.findByRole('menuitem', { name: 'Duplicate' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('shows only enabled schedules with Enabled only, combined with the type chips and search, in the URL', async () => {
    const user = userEvent.setup();
    schedules = [
      schedule('web-on', {}),
      schedule('web-off', { status: 'disabled' }),
      schedule('db-on', {}),
      schedule('sync-off', { 'schedule-type': 'playbook_sync', status: 'disabled' }, { playbook: 'pb-1' }),
    ];
    renderPage();
    await screen.findByRole('link', { name: 'web-off' });
    const status = screen.getByRole('group', { name: 'Status' });
    await user.click(within(status).getByRole('button', { name: /Enabled only/ }));
    expect(screen.getByTestId('location').textContent).toBe('?enabled=true');
    expect(screen.queryByRole('link', { name: 'web-off' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'web-on' })).toBeInTheDocument();
    // The type counts follow it: no enabled playbook sync is left.
    const types = screen.getByRole('group', { name: 'Schedule type' });
    expect(within(types).getByRole('button', { name: /All/ })).toHaveTextContent('2');
    expect(within(types).getByRole('button', { name: /Playbook syncs/ })).toHaveTextContent('0');
    await user.type(screen.getByLabelText('Search schedules'), 'db');
    expect(screen.queryByRole('link', { name: 'web-on' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'db-on' })).toBeInTheDocument();
    await user.click(within(status).getByRole('button', { name: /Enabled only/ }));
    expect(screen.getByTestId('location').textContent).toBe('?q=db');
  });

  it('keeps search, type and Enabled only in the address, so a copied link shows the same rows', async () => {
    const user = userEvent.setup();
    schedules = [
      schedule('web-patch', {}),
      schedule('db-patch', {}),
      schedule('web-playbooks', { 'schedule-type': 'playbook_sync' }, { playbook: 'pb-1' }),
    ];
    const first = renderPage();
    await screen.findByRole('link', { name: 'web-patch' });
    await user.click(screen.getByRole('button', { name: /Enabled only/ }));
    await user.click(screen.getByRole('button', { name: /Job templates/ }));
    await user.type(screen.getByLabelText('Search schedules'), 'web-p');
    const address = screen.getByTestId('location').textContent ?? '';
    first.unmount();

    renderPage(`/app/acme/ansible/schedules${address}`);
    expect(await screen.findByRole('link', { name: 'web-patch' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'db-patch' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'web-playbooks' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Search schedules')).toHaveValue('web-p');
  });

  it('follows the search of a link opened on the same page', async () => {
    const user = userEvent.setup();
    schedules = [schedule('web-patch', {}), schedule('db-patch', {})];
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/app/acme/ansible/schedules?q=web']}>
          <Link to="/app/acme/ansible/schedules?q=db">Database schedules</Link>
          <Routes><Route path="/app/:orgName/ansible/schedules" element={<Schedules />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('link', { name: 'web-patch' })).toBeInTheDocument();
    // A space at the end stays while typing, although the address leaves it out.
    await user.type(screen.getByLabelText('Search schedules'), ' ');
    expect(screen.getByLabelText('Search schedules')).toHaveValue('web ');
    await user.click(screen.getByRole('link', { name: 'Database schedules' }));
    expect(screen.getByLabelText('Search schedules')).toHaveValue('db');
    expect(screen.getByRole('link', { name: 'db-patch' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'web-patch' })).not.toBeInTheDocument();
  });

  it('clears all three filters and the address together', async () => {
    const user = userEvent.setup();
    renderPage('/app/acme/ansible/schedules?enabled=true&type=playbook_sync&q=nothing');
    await user.click(await screen.findByRole('button', { name: /clear/i }));
    expect(await screen.findByRole('link', { name: 'web-baseline-check' })).toBeInTheDocument();
    expect(screen.getByTestId('location').textContent).toBe('');
  });

  it('says a run is in progress rather than all successful while one is pending', async () => {
    schedules = [schedule('nightly', { 'recent-run-counts': counts({ pending: 1 }) })];
    renderPage();
    const tiles = within(await screen.findByTestId('schedule-tiles'));
    expect(await tiles.findByText('1 in progress')).toBeInTheDocument();
    expect(tiles.getByText('Pending')).toBeInTheDocument();
    expect(tiles.queryByText('All successful')).not.toBeInTheDocument();
    expect(tiles.getByText('0 of 1 run successful')).toBeInTheDocument();
  });

  it('asks again while a run is pending and stops once every run has settled', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'], shouldAdvanceTime: true });
    vi.setSystemTime(NOW);
    schedules = [schedule('nightly', { 'last-run-status': 'pending', 'last-run-at': '2027-03-27T09:45:00Z' })];
    renderPage();
    await screen.findByRole('link', { name: 'nightly' });
    expect(ansibleSchedulesApi.list).toHaveBeenCalledTimes(1);

    schedules = [schedule('nightly', { 'last-run-status': 'successful', 'last-run-at': '2027-03-27T09:45:00Z' })];
    await act(() => vi.advanceTimersByTimeAsync(6_000));
    expect(ansibleSchedulesApi.list).toHaveBeenCalledTimes(2);
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(ansibleSchedulesApi.list).toHaveBeenCalledTimes(2);
  });

  it('counts the time zones of the schedules shown', async () => {
    const user = userEvent.setup();
    schedules = [schedule('brussels-on', {}), schedule('ny-off', { status: 'disabled', timezone: 'America/New_York' })];
    renderPage();
    await screen.findByRole('link', { name: 'ny-off' });
    expect(screen.getByText(/2 schedules · 2 time zones/)).toBeInTheDocument();
    await user.click(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: /Enabled only/ }));
    expect(screen.getByText(/1 schedule · all in Europe\/Brussels/)).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Today, Europe/Brussels' })).toBeInTheDocument();
  });

  it('opens with Enabled only on from ?enabled=true', async () => {
    schedules = [schedule('web-on', {}), schedule('web-off', { status: 'disabled' })];
    renderPage('/app/acme/ansible/schedules?enabled=true');
    expect(await screen.findByRole('link', { name: 'web-on' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'web-off' })).not.toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: /Enabled only/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps working against an API without the additions', async () => {
    upcoming = 'absent';
    schedules = [{
      id: 'old', type: 'schedules',
      attributes: { name: 'old', 'schedule-type': 'job_template', status: 'enabled', 'cron-expression': '0 2 * * *', timezone: 'UTC', 'next-run-at': '2027-03-28T02:00:00Z', 'run-count': 0 },
      relationships: { 'job-template': { data: { type: 'ansible-job-templates', id: 'tpl-web' } } },
    }];
    const errors = vi.spyOn(console, 'error');
    renderPage();
    const row = (await screen.findByRole('link', { name: 'old' })).closest('tr')!;
    expect(within(row).getByText('Every day at 02:00')).toBeInTheDocument();
    expect(await within(row).findByText('Tomorrow 02:00')).toBeInTheDocument();
    expect(within(row).getByRole('img', { name: /Today's runs of old: 0/ })).toBeInTheDocument();
    const tiles = within(screen.getByTestId('schedule-tiles'));
    expect(tiles.getByText('Next run')).toBeInTheDocument();
    expect(tiles.queryByText('Last 24 hours')).not.toBeInTheDocument();
    expect(tiles.queryByText('Clock change')).not.toBeInTheDocument();
    expect(errors).not.toHaveBeenCalled();
  });

  it('raises a failed sync from last-run-status against an API without the recent runs', async () => {
    upcoming = 'absent';
    schedules = [{
      id: 'old-sync', type: 'schedules',
      attributes: {
        name: 'old-sync', 'schedule-type': 'playbook_sync', status: 'enabled', 'cron-expression': '0 2 * * *', timezone: 'UTC',
        'next-run-at': '2027-03-28T02:00:00Z', 'run-count': 4, 'last-run-status': 'failed', 'last-run-at': '2027-03-27T08:00:00Z',
      },
      relationships: { playbook: { data: { type: 'ansible-playbooks', id: 'pb-1' } }, 'last-work-item': { data: { type: 'work-items', id: 'wi-1' } } },
    }];
    renderPage();
    const notice = await screen.findByTestId('schedule-latest-failure');
    expect(notice).toHaveTextContent('Latest failure old-sync');
  });

  it('labels a followed last run in Last status from last-run-followed, however old the run is', async () => {
    schedules = [schedule('followed', { 'schedule-type': 'playbook_sync', 'last-run-status': 'successful', 'last-run-at': '2027-03-24T08:00:00Z', 'last-run-followed': true }, { playbook: 'pb-1', 'last-work-item': 'wi-other' })];
    renderPage();
    const row = (await screen.findAllByRole('link', { name: 'followed' })).map((l) => l.closest('tr')).find(Boolean)!;
    expect(within(row).getByText(/Followed a sync already running/)).toBeInTheDocument();
  });

  it('reads a launch refused before any job existed as "Launch refused"', async () => {
    schedules = [schedule('refused', { 'last-run-status': 'failed', 'last-run-at': '2027-03-27T08:00:00Z', 'last-run-error': 'job template is disabled' })];
    renderPage();
    const row = (await screen.findAllByRole('link', { name: 'refused' })).map((l) => l.closest('tr')).find(Boolean)!;
    expect(within(row).getByText('Launch refused')).toBeInTheDocument();
    expect(await screen.findByTestId('schedule-latest-failure')).toHaveTextContent('Launch refused refused');
  });


  it('invalidates the warm schedule, template and next sync after disabling from the list', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
    const keys = [
      ['schedule', 'web-baseline-check'], ['schedule-upcoming', 'web-baseline-check'],
      ['templateSchedules', 'acme', 'tpl-web'], ['inventorySourceNextSyncs', 'acme', ['src-1']],
    ];
    for (const key of [...keys, ['templateSchedules', 'other', 'tpl-other']]) client.setQueryData(key, []);
    vi.mocked(ansibleSchedulesApi.disable).mockResolvedValue({ data: schedule('web-baseline-check', { status: 'disabled' }) });
    renderPage('/app/acme/ansible/schedules', client);
    await userEvent.setup().click(await screen.findByRole('switch', { name: 'Disable web-baseline-check' }));
    expect(ansibleSchedulesApi.disable).toHaveBeenCalledWith('web-baseline-check');
    expect(keys.map(key => client.getQueryState(key)?.isInvalidated)).toEqual(keys.map(() => true));
    expect(client.getQueryState(['templateSchedules', 'other', 'tpl-other'])?.isInvalidated).toBe(false);
  });

  it('asks before deleting, deletes nothing on cancel, and deletes once on confirm', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleSchedulesApi.delete).mockResolvedValue(undefined);
    renderPage();
    const open = async () => {
      await user.click(await screen.findByRole('button', { name: 'Actions for web-baseline-check' }));
      await user.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    };
    await open();
    const dialog = await screen.findByRole('dialog');
    expect(ansibleSchedulesApi.delete).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(ansibleSchedulesApi.delete).not.toHaveBeenCalled();
    await open();
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete schedule' }));
    expect(ansibleSchedulesApi.delete).toHaveBeenCalledTimes(1);
    expect(ansibleSchedulesApi.delete).toHaveBeenCalledWith('web-baseline-check');
  });

  it('suppresses an expired past cursor on the list while keeping a valid future run beyond the 24-hour horizon', async () => {
    schedules = [
      schedule('expired-final', { 'next-run-at': '2027-03-27T07:00:00Z', 'end-date-time': '2027-03-27T07:00:00Z' }),
      schedule('weekly-later', { 'cron-expression': '0 2 * * 2', timezone: 'UTC', 'next-run-at': '2027-03-30T02:00:00Z' }),
    ];
    upcoming = (ids) => Object.fromEntries(ids.map((id) => [id, {
      timezone: id === 'weekly-later' ? 'UTC' : 'Europe/Brussels', rule: 'wall-clock', truncated: false, runs: [], 'clock-changes': [],
    }]));
    renderPage();
    const expiredRow = (await screen.findByRole('link', { name: 'expired-final' })).closest('tr')!;
    expect(await within(expiredRow).findByText('No run left')).toBeInTheDocument();
    expect(within(expiredRow).queryByText('08:00')).not.toBeInTheDocument();

    const laterRow = (await screen.findByRole('link', { name: 'weekly-later' })).closest('tr')!;
    expect(await within(laterRow).findByText('Tue 30 Mar 02:00')).toBeInTheDocument();

    const tiles = within(screen.getByTestId('schedule-tiles'));
    expect(tiles.getByText('Tue 30 Mar 02:00')).toBeInTheDocument();
    expect(tiles.getByText(/weekly-later/)).toBeInTheDocument();
    expect(tiles.queryByText(/expired-final/)).not.toBeInTheDocument();
  });

  it('shows Nothing scheduled when the only enabled schedule has an expired past cursor', async () => {
    schedules = [
      schedule('expired-only', { 'next-run-at': '2027-03-27T07:00:00Z', 'end-date-time': '2027-03-27T07:00:00Z' }),
    ];
    upcoming = (ids) => Object.fromEntries(ids.map((id) => [id, {
      timezone: 'Europe/Brussels', rule: 'wall-clock', truncated: false, runs: [], 'clock-changes': [],
    }]));
    renderPage();
    const row = (await screen.findByRole('link', { name: 'expired-only' })).closest('tr')!;
    expect(await within(row).findByText('No run left')).toBeInTheDocument();
    expect(within(screen.getByTestId('schedule-tiles')).getByText('Nothing scheduled')).toBeInTheDocument();
  });

  // A stored next run in the past says nothing by itself: what the page says follows the scheduler's
  // answer for the schedule.
  describe('an enabled schedule whose stored next run is in the past', () => {
    const answer = (runs: unknown[]) => (ids: string[]) => upcomingFor(ids, { runs, 'clock-changes': [] });
    const cells = async () => ({
      row: within((await screen.findByRole('link', { name: 'overdue' })).closest('tr')!),
      tiles: within(screen.getByTestId('schedule-tiles')),
    });
    beforeEach(() => { schedules = [schedule('overdue', { 'next-run-at': '2027-03-27T07:00:00Z' })]; });

    it.each([
      ['is loading', () => { get.mockImplementation(() => new Promise(() => undefined)); }, 'Loading runs…'],
      ['has failed', () => { get.mockImplementation(() => Promise.reject(Object.assign(new Error('Unavailable'), { status: 503 }))); }, 'Runs could not be loaded'],
      ['has no such route', () => { upcoming = 'absent'; }, 'Not available from this API version'],
      ['leaves the schedule out', () => { upcoming = () => ({}); }, 'Runs could not be loaded'],
    ])('does not say that no run is left while the request %s', async (_, arrange, text) => {
      arrange();
      renderPage();
      const { row, tiles } = await cells();
      expect(await row.findByText(text)).toBeInTheDocument();
      expect(tiles.getByText(text)).toBeInTheDocument();
      expect(row.queryByText('No run left')).not.toBeInTheDocument();
      expect(tiles.queryByText('Nothing scheduled')).not.toBeInTheDocument();
    });

    // The list asks for 24 hours, so an empty answer alone does not say that the schedule has ended.
    it('says only what the horizon proves once the answer is empty', async () => {
      upcoming = answer([]);
      renderPage();
      const { row, tiles } = await cells();
      expect(await row.findByText('No run in the next 24 hours')).toBeInTheDocument();
      expect(tiles.getByText('No run in the next 24 hours')).toBeInTheDocument();
      expect(row.queryByText('No run left')).not.toBeInTheDocument();
      expect(tiles.queryByText('Nothing scheduled')).not.toBeInTheDocument();
    });

    it.each([
      ['its end date has passed', { 'next-run-at': '2027-03-27T07:00:00Z', 'end-date-time': '2027-03-27T08:00:00Z' }, 'No run left', 'Nothing scheduled'],
      ['the scheduler stored no next run', { 'next-run-at': undefined }, 'No run left', 'Nothing scheduled'],
      ['its end date is still to come', { 'next-run-at': '2027-03-27T07:00:00Z', 'end-date-time': '2027-04-27T08:00:00Z' }, 'No run in the next 24 hours', 'No run in the next 24 hours'],
    ])('tells an ended schedule from a quiet one: %s', async (_, attrs, rowText, tileText) => {
      schedules = [schedule('overdue', attrs)];
      upcoming = answer([]);
      renderPage();
      const { row, tiles } = await cells();
      expect(await row.findByText(rowText)).toBeInTheDocument();
      expect(tiles.getByText(tileText)).toBeInTheDocument();
    });

    it('does not say that nothing is scheduled while one of the schedules has not ended', async () => {
      schedules = [schedule('ended', { 'next-run-at': undefined }), schedule('overdue', { 'next-run-at': '2027-03-27T07:00:00Z' })];
      upcoming = answer([]);
      renderPage();
      const { row, tiles } = await cells();
      expect(await row.findByText('No run in the next 24 hours')).toBeInTheDocument();
      expect(tiles.getByText('No run in the next 24 hours')).toBeInTheDocument();
    });

    it('shows the run of the answer', async () => {
      upcoming = answer([cet('2027-03-27T11:00:00Z')]);
      renderPage();
      const { row, tiles } = await cells();
      expect(await row.findByText('12:00')).toBeInTheDocument();
      expect(tiles.getByText('12:00')).toBeInTheDocument();
    });
  });
});

it('withholds schedule writes from a member with only the schedule grant', async () => {
  permissions.mockReturnValue({ canManageSchedules: true, canManageAnsible: false });
  renderPage();
  const user = userEvent.setup();
  expect(await screen.findByRole('switch', { name: 'Disable web-baseline-check' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'New schedule' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Actions for web-baseline-check' }));
  for (const name of ['Run now', 'Edit', 'Duplicate', 'Delete']) {
    expect(screen.getByRole('menuitem', { name })).toHaveAttribute('aria-disabled', 'true');
  }
});
