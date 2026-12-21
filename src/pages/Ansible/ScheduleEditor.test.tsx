// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// The schedule editor (the Schedules spec, AC-15 and AC-18): every type the API lists with its
// target picker, the VCS inventory hint, a read-only type and target on edit, the zone list and its
// default, the S3 preview, a server 400 at the field it names, a PATCH of only what changed, and
// the active window read-only against an API whose PATCH does not write it.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  ansibleSchedulesApi, ansibleJobTemplatesApi, ansiblePlaybooksApi, ansibleWorkflowsApi, ansibleInventoriesApi, ansibleInventorySourcesApi,
} from '@/api/ansible';
import ScheduleEditor from './ScheduleEditor';

vi.mock('@/api/ansible', () => ({
  ansibleSchedulesApi: { get: vi.fn(), list: vi.fn(), create: vi.fn(), update: vi.fn() },
  ansibleJobTemplatesApi: { listByOrganization: vi.fn() },
  ansiblePlaybooksApi: { listByOrganization: vi.fn() },
  ansibleWorkflowsApi: { list: vi.fn() },
  ansibleInventoriesApi: { list: vi.fn() },
  ansibleInventorySourcesApi: { list: vi.fn(), get: vi.fn() },
}));
const get = vi.hoisted(() => vi.fn());
vi.mock('@/api/client', () => ({ apiClient: { get: (url: string) => get(url) as unknown } }));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const ALL_TYPES = ['job_template', 'inventory_source', 'playbook_sync', 'workflow', 'inventory_sync'];
const preview = {
  timezone: 'Europe/Brussels', rule: 'wall-clock', 'clock-changes': [],
  runs: [0, 1, 2, 3, 4].map((i) => ({ at: `2027-05-0${i + 1}T04:00:00Z`, 'utc-offset-seconds': 7200, 'zone-abbreviation': 'CEST', adjustment: null })),
};

function schedule(attrs: Record<string, unknown> = {}) {
  return {
    data: {
      id: 'sched-1', type: 'schedules',
      attributes: { name: 'web-baseline-check', description: 'audit', 'schedule-type': 'job_template', status: 'enabled', 'cron-expression': '0 6-20/2 * * *', timezone: 'US/Eastern', config: { limit: 'web' }, 'run-count': 0, 'created-at': '', 'updated-at': '', ...attrs },
      relationships: { 'job-template': { data: { type: 'ansible-job-templates', id: 'tpl-1' } } },
    },
  };
}

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/app/:orgName/ansible/schedules/new" element={<ScheduleEditor />} />
          <Route path="/app/:orgName/ansible/schedules/:scheduleId/edit" element={<ScheduleEditor />} />
          <Route path="/app/:orgName/ansible/schedules/:scheduleId" element={<div>detail page</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

let meta: Record<string, unknown>;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(Date.parse('2027-04-30T10:00:00Z'));
  meta = { 'schedule-types': ALL_TYPES, 'schedule-patch-attributes': ['name', 'description', 'cron-expression', 'timezone', 'config', 'start-date-time', 'end-date-time'] };
  vi.mocked(ansibleSchedulesApi.list).mockImplementation(() => Promise.resolve({ data: [], meta }));
  vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(schedule());
  vi.mocked(ansibleJobTemplatesApi.listByOrganization).mockResolvedValue({ data: [{ id: 'tpl-1', type: 'ansible-job-templates', attributes: { name: 'baseline-compliance', enabled: true } }] });
  vi.mocked(ansiblePlaybooksApi.listByOrganization).mockResolvedValue({ data: [{ id: 'pb-1', type: 'ansible-playbooks', attributes: { name: 'site' } }] });
  vi.mocked(ansibleWorkflowsApi.list).mockResolvedValue({ data: [{ id: 'wf-1', type: 'ansible-workflows', attributes: { name: 'nightly-flow' } }] });
  vi.mocked(ansibleInventoriesApi.list).mockResolvedValue({ data: [
    { id: 'inv-1', type: 'ansible-inventories', attributes: { name: 'production', 'inventory-type': 'static' } },
    { id: 'inv-vcs', type: 'ansible-inventories', attributes: { name: 'git-hosts', 'inventory-type': 'vcs' } },
  ] });
  vi.mocked(ansibleInventorySourcesApi.list).mockImplementation((id: string) => Promise.resolve({
    data: id === 'inv-1' ? [{ id: 'src-1', type: 'inventory-sources', attributes: { name: 'aws-eu', enabled: true }, relationships: { inventory: { data: { id: 'inv-1', type: 'ansible-inventories' } } } }] : [],
  }));
  get.mockResolvedValue({ meta: { 'upcoming-runs': preview } });
});

afterEach(() => { vi.useRealTimers(); });

// The editor's tests drive the form through userEvent: about 1 s each alone, and past vitest's 5 s
// default under the full suite on a loaded host, so each gets 15 s.
describe('Schedule editor', { timeout: 15_000 }, () => {
  it('offers every type the API lists, each with its own target picker', async () => {
    const user = userEvent.setup();
    renderAt('/app/acme/ansible/schedules/new');
    const types = await screen.findByRole('group', { name: 'Schedule type' });
    // The type list follows the API's meta once it loads.
    await within(types).findByRole('button', { name: 'VCS inventory sync' });
    for (const label of ['Job template', 'Inventory sync', 'Playbook sync', 'Workflow', 'VCS inventory sync']) {
      expect(within(types).getByRole('button', { name: label })).toBeInTheDocument();
    }
    const pick = async (type: string, option: string) => {
      await user.click(within(types).getByRole('button', { name: type }));
      await user.click(screen.getByRole('combobox', { name: new RegExp(type) }));
      expect(await screen.findByRole('option', { name: option })).toBeInTheDocument();
      await user.keyboard('{Escape}');
    };
    await pick('Job template', 'baseline-compliance');
    await pick('Inventory sync', 'production / aws-eu');
    await pick('Playbook sync', 'site');
    await pick('Workflow', 'nightly-flow');
    await pick('VCS inventory sync', 'git-hosts');
    expect(screen.getByText(/^Only an inventory whose file has synced successfully once can be synced on a schedule\./)).toBeInTheDocument();
  });

  it('keeps the four older types against an API without the type list', async () => {
    meta = {};
    renderAt('/app/acme/ansible/schedules/new');
    const types = await screen.findByRole('group', { name: 'Schedule type' });
    await waitFor(() => { expect(within(types).getAllByRole('button')).toHaveLength(4); });
    expect(within(types).queryByRole('button', { name: 'VCS inventory sync' })).not.toBeInTheDocument();
  });

  it('creates a schedule from the builder, defaulting to the browser zone, and previews its runs', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleSchedulesApi.create).mockResolvedValue(schedule({ name: 'new-one' }));
    renderAt('/app/acme/ansible/schedules/new?type=job_template&target=tpl-1');
    await user.type(await screen.findByLabelText(/Name/), 'new-one');
    expect(screen.getByRole('combobox', { name: /Time zone/ })).toHaveTextContent(Intl.DateTimeFormat().resolvedOptions().timeZone);
    const panel = within(screen.getByTestId('schedule-preview'));
    expect(panel.getByText(/Every 2 hours, 06:00 to 20:00,/)).toBeInTheDocument();
    expect(await panel.findAllByText(/CEST/)).toHaveLength(5);
    await user.click(screen.getByRole('button', { name: 'Create schedule' }));
    await waitFor(() => { expect(ansibleSchedulesApi.create).toHaveBeenCalled(); });
    expect(vi.mocked(ansibleSchedulesApi.create).mock.calls[0][1]).toMatchObject({ name: 'new-one', type: 'job_template', job_template_id: 'tpl-1', cron: '0 6-20/2 * * *' });
    expect(await screen.findByText('detail page')).toBeInTheDocument();
  });

  it("keeps the Hours builder's last run on a run the schedule fires, so what it shows is what it saves", async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleSchedulesApi.create).mockResolvedValue(schedule({ name: 'quarter-to' }));
    renderAt('/app/acme/ansible/schedules/new?type=job_template&target=tpl-1');
    await user.type(await screen.findByLabelText(/Name/), 'quarter-to');
    const first = screen.getByLabelText('First run');
    const last = screen.getByLabelText('Last run');
    await user.clear(first);
    await user.type(first, '06:45');
    await user.click(screen.getByLabelText(/Name/));
    expect(last).toHaveValue('20:45');
    await user.clear(last);
    await user.type(last, '19:15');
    await user.click(screen.getByLabelText(/Name/));
    // Every 2 hours from 06:45 reaches 18:45, not 19:45: the field shows the last run that fires.
    expect(last).toHaveValue('18:45');
    await user.click(screen.getByRole('button', { name: 'Create schedule' }));
    await waitFor(() => { expect(ansibleSchedulesApi.create).toHaveBeenCalled(); });
    expect(vi.mocked(ansibleSchedulesApi.create).mock.calls[0][1]).toMatchObject({ cron: '45 6-18/2 * * *' });
  });

  it('keeps the last run through a cleared interval, and saves the range the new interval reaches', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleSchedulesApi.update).mockResolvedValue(schedule());
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    const every = await screen.findByLabelText('Hours between runs');
    await user.clear(every);
    await user.type(every, '3');
    expect(screen.getByLabelText('Last run')).toHaveValue('18:00');
    await user.click(screen.getByRole('button', { name: 'Save schedule' }));
    await waitFor(() => { expect(ansibleSchedulesApi.update).toHaveBeenCalled(); });
    expect(vi.mocked(ansibleSchedulesApi.update).mock.calls[0][1]).toMatchObject({ cron: '0 6-18/3 * * *' });
  });

  it('shows the final run of a round-the-clock schedule as its last run', async () => {
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(schedule({ 'cron-expression': '5 */2 * * *' }));
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    expect(await screen.findByLabelText('Last run')).toHaveValue('22:05');
    expect(screen.getByLabelText('First run')).toHaveValue('00:05');
  });

  it('shows the type and target read-only on edit, keeps a stored zone the browser does not list, and sends only what changed', async () => {
    const user = userEvent.setup();
    vi.spyOn(Intl, 'supportedValuesOf').mockReturnValue(['Europe/Brussels']);
    vi.mocked(ansibleSchedulesApi.update).mockResolvedValue(schedule());
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    expect(await screen.findByText('To run something else, create a new schedule.')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Schedule type' })).not.toBeInTheDocument();
    expect(await screen.findByText('baseline-compliance')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /Time zone/ })).toHaveTextContent('US/Eastern');
    const nameField = screen.getByLabelText(/Name/);
    await user.clear(nameField);
    await user.type(nameField, 'renamed');
    await user.click(screen.getByRole('button', { name: 'Save schedule' }));
    await waitFor(() => { expect(ansibleSchedulesApi.update).toHaveBeenCalled(); });
    expect(vi.mocked(ansibleSchedulesApi.update).mock.calls[0]).toEqual(['sched-1', { name: 'renamed' }]);
  });

  it('shows a server 400 at the field it names', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleSchedulesApi.update).mockRejectedValue(Object.assign(new Error('invalid timezone: unknown time zone US/Eastern'), { status: 400 }));
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    await user.type(await screen.findByLabelText(/Description/), ' more');
    await user.click(screen.getByRole('button', { name: 'Save schedule' }));
    const zone = screen.getByRole('combobox', { name: /Time zone/ }).closest('[data-field]') ?? document.body;
    expect(await within(zone as HTMLElement).findByText('invalid timezone: unknown time zone US/Eastern')).toBeInTheDocument();
  });

  it('leaves the active window read-only against an API whose PATCH does not write it', async () => {
    meta = { 'schedule-types': ALL_TYPES };
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    expect(await screen.findByText(/cannot change it here/)).toBeInTheDocument();
    await waitFor(() => { expect(screen.getByLabelText('Starts')).toBeDisabled(); });
    expect(screen.getByLabelText('Ends')).toBeDisabled();
  });

  it('sends no dates for a recurrence and window edit against an API whose PATCH does not write them', async () => {
    const user = userEvent.setup();
    meta = { 'schedule-types': ALL_TYPES };
    vi.mocked(ansibleSchedulesApi.update).mockResolvedValue(schedule());
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    await waitFor(() => { expect(screen.getByLabelText('Starts')).toBeDisabled(); });
    await user.click(screen.getByRole('button', { name: 'Edit as cron' }));
    const cron = screen.getByRole('textbox', { name: /Cron expression/ });
    await user.clear(cron);
    await user.type(cron, '0 4 * * *');
    await user.click(screen.getByRole('button', { name: 'Save schedule' }));
    await waitFor(() => { expect(ansibleSchedulesApi.update).toHaveBeenCalled(); });
    expect(vi.mocked(ansibleSchedulesApi.update).mock.calls[0]).toEqual(['sched-1', { cron: '0 4 * * *' }]);
  });

  it('names a workflow target an older API does not return', async () => {
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue({
      data: { ...schedule({ 'schedule-type': 'workflow' }).data, relationships: {} },
    });
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    expect(await screen.findByText('Not available from this API version')).toBeInTheDocument();
  });

  it('shows the words and the expression without a preview against an API without S3', async () => {
    get.mockRejectedValue(Object.assign(new Error('Not Found'), { status: 404 }));
    renderAt('/app/acme/ansible/schedules/new');
    expect(await screen.findByText(/does not preview runs/)).toBeInTheDocument();
    expect(screen.getByText('0 6-20/2 * * *')).toBeInTheDocument();
  });
});

// #1324: a schedule can be created disabled, offered when the API lists status in the schedule
// list's schedule-create-attributes. #1333: the VCS inventory picker offers only inventories whose
// read says sync-schedulable, and every VCS inventory against an API without that attribute.
describe('Schedule editor create status and schedulable inventories', { timeout: 15_000 }, () => {
  async function createTemplateSchedule(user: ReturnType<typeof userEvent.setup>) {
    vi.mocked(ansibleSchedulesApi.create).mockResolvedValue(schedule({ name: 'staged' }));
    await user.click(screen.getByRole('button', { name: 'Create schedule' }));
    await waitFor(() => { expect(ansibleSchedulesApi.create).toHaveBeenCalledTimes(1); });
    return vi.mocked(ansibleSchedulesApi.create).mock.calls[0][1];
  }
  const openNew = async () => {
    renderAt('/app/acme/ansible/schedules/new?type=job_template&target=tpl-1');
    await userEvent.setup().type(await screen.findByLabelText(/Name/), 'staged');
  };

  it('offers Start enabled, on by default, and sends no status while it stays on', async () => {
    meta = { ...meta, 'schedule-create-attributes': ['status'] };
    const user = userEvent.setup();
    await openNew();
    const toggle = await screen.findByRole('switch', { name: 'Start enabled' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect((await createTemplateSchedule(user)).status).toBeUndefined();
  });

  it('creates the schedule disabled when Start enabled is off', async () => {
    meta = { ...meta, 'schedule-create-attributes': ['status'] };
    const user = userEvent.setup();
    await openNew();
    await user.click(await screen.findByRole('switch', { name: 'Start enabled' }));
    expect((await createTemplateSchedule(user)).status).toBe('disabled');
  });

  it('leaves Start enabled out against an API that does not list status', async () => {
    const user = userEvent.setup();
    await openNew();
    await screen.findByRole('group', { name: 'Schedule type' });
    expect(screen.queryByRole('switch', { name: 'Start enabled' })).not.toBeInTheDocument();
    expect((await createTemplateSchedule(user)).status).toBeUndefined();
  });

  it('does not offer Start enabled on edit', async () => {
    meta = { ...meta, 'schedule-create-attributes': ['status'] };
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    await screen.findByDisplayValue('web-baseline-check');
    expect(screen.queryByRole('switch', { name: 'Start enabled' })).not.toBeInTheDocument();
  });

  const chooseVcsSync = async (user: ReturnType<typeof userEvent.setup>) => {
    renderAt('/app/acme/ansible/schedules/new');
    const types = await screen.findByRole('group', { name: 'Schedule type' });
    await user.click(await within(types).findByRole('button', { name: 'VCS inventory sync' }));
  };

  it('offers only schedulable inventories', async () => {
    vi.mocked(ansibleInventoriesApi.list).mockResolvedValue({ data: [
      { id: 'inv-ready', type: 'ansible-inventories', attributes: { name: 'synced', 'inventory-type': 'vcs', 'sync-schedulable': true } },
      { id: 'inv-new', type: 'ansible-inventories', attributes: { name: 'never-synced', 'inventory-type': 'vcs', 'sync-schedulable': false } },
    ] });
    const user = userEvent.setup();
    await chooseVcsSync(user);
    await user.click(screen.getByRole('combobox', { name: /VCS inventory sync/ }));
    expect(await screen.findByRole('option', { name: 'synced' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'never-synced' })).not.toBeInTheDocument();
  });

  it('says why when no inventory is schedulable', async () => {
    vi.mocked(ansibleInventoriesApi.list).mockResolvedValue({ data: [
      { id: 'inv-new', type: 'ansible-inventories', attributes: { name: 'never-synced', 'inventory-type': 'vcs', 'sync-schedulable': false } },
    ] });
    const user = userEvent.setup();
    await chooseVcsSync(user);
    expect(await screen.findByText(/^No inventory has synced successfully yet; sync one first\./)).toBeInTheDocument();
  });

  it('lists every VCS inventory against an API without sync-schedulable', async () => {
    const user = userEvent.setup();
    await chooseVcsSync(user);
    await user.click(screen.getByRole('combobox', { name: /VCS inventory sync/ }));
    expect(await screen.findByRole('option', { name: 'git-hosts' })).toBeInTheDocument();
  });
});
