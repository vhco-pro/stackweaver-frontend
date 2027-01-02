// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The schedule editor (the Schedules spec, AC-15 and AC-18): every type the API lists with its
// target picker, the VCS inventory hint, a read-only type and target on edit, the zone list and its
// default, the S3 preview, a server 400 at the field it names, a PATCH of only what changed, and
// the active window read-only against an API whose PATCH does not write it.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  ansibleSchedulesApi, ansibleJobTemplatesApi, ansiblePlaybooksApi, ansibleWorkflowsApi, ansibleInventoriesApi, ansibleInventorySourcesApi,
} from '@/api/ansible';
import ScheduleEditor from './ScheduleEditor';
import * as ansibleJsonApi from '@/utils/ansible-jsonapi';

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

const permissions = vi.hoisted(() => vi.fn(() => ({ canManageSchedules: true, canManageAnsible: true })));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: permissions }));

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

function renderAt(path: string, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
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
  permissions.mockReturnValue({ canManageSchedules: true, canManageAnsible: true });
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

describe('Schedule editor', () => {
  it('keeps unsaved edits when reopening a cached schedule and its refresh fails', async () => {
    const path = '/app/acme/ansible/schedules/sched-1/edit';
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1, retryDelay: 0 } } });
    const user = userEvent.setup();
    const { unmount } = renderAt(path, client);
    expect(await screen.findByDisplayValue('audit')).toBeVisible();
    unmount();
    vi.setSystemTime(Date.now() + 31_000);

    const error = new Error('Schedule temporarily unavailable');
    let rejectRefresh!: (error: Error) => void;
    const refresh = new Promise<ReturnType<typeof schedule>>((_, reject) => { rejectRefresh = reject; });
    vi.mocked(ansibleSchedulesApi.get).mockReturnValueOnce(refresh).mockRejectedValueOnce(error);
    renderAt(path, client);
    expect(ansibleSchedulesApi.get).toHaveBeenCalledTimes(2);
    await user.type(screen.getByLabelText('Description'), ' draft');
    rejectRefresh(error);
    await waitFor(() => {
      expect(client.getQueryState(['schedule', 'sched-1'])?.error).toBe(error);
    });

    expect(ansibleSchedulesApi.get).toHaveBeenCalledTimes(3);
    expect(screen.getByLabelText('Description')).toHaveValue('audit draft');
  });

  it.each([
    '/app/acme/ansible/schedules/sched-1/edit',
    '/app/acme/ansible/schedules/new?duplicate=sched-1',
  ])('waits for the source before opening the form at %s while offline', async (path) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    onlineManager.setOnline(false);
    try {
      renderAt(path, client);
      expect(client.getQueryState(['schedule', 'sched-1'])?.fetchStatus).toBe('paused');
      expect(ansibleSchedulesApi.get).not.toHaveBeenCalled();
      expect(screen.queryByRole('button', { name: /save schedule|create schedule/i })).not.toBeInTheDocument();
    } finally {
      onlineManager.setOnline(true);
    }
    expect(await screen.findByDisplayValue('audit')).toBeVisible();
  });

  it.each([
    '/app/acme/ansible/schedules/sched-1/edit',
    '/app/acme/ansible/schedules/new?duplicate=sched-1',
  ])('shows a way back when the source schedule is gone at %s', async (path) => {
    vi.mocked(ansibleSchedulesApi.get).mockRejectedValue(Object.assign(new Error('Schedule not found'), { status: 404 }));
    renderAt(path);

    expect(await screen.findByText('Schedule not found')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Back to schedules' })).toHaveAttribute('href', '/app/acme/ansible/schedules');
    expect(screen.queryByRole('button', { name: /save schedule|create schedule/i })).not.toBeInTheDocument();
    expect(ansibleSchedulesApi.create).not.toHaveBeenCalled();
    expect(ansibleSchedulesApi.update).not.toHaveBeenCalled();
  });

  it.each([
    ['Ends', 'Enter the date and time as YYYY-MM-DD HH:MM.'],
    ['Run time', 'Enter the time as HH:MM.'],
  ])('saves nothing while %s holds text it cannot read', async (label, message) => {
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(schedule({ 'cron-expression': '0 6 * * *' }));
    const user = userEvent.setup();
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    const field = await screen.findByLabelText(label);
    await user.clear(field);
    await user.type(field, 'next friday');
    await user.click(screen.getByRole('button', { name: /^Save/ }));
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(ansibleSchedulesApi.update).not.toHaveBeenCalled();
    expect(field).toHaveValue('next friday');
  });

  it.each([
    ['Edit as cron', 'Run time', '0 6 * * *', '0 8 * * *'],
    ['Cron', 'Run time', '0 6 * * *', '0 8 * * *'],
    ['Cron', 'Last run', '0 6-20/2 * * *', '0 6-8/2 * * *'],
  ])('does not convert with %s when %s is empty', async (entry, label, cron, corrected) => {
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(schedule({ 'cron-expression': cron }));
    const user = userEvent.setup();
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    const field = await screen.findByLabelText(label);
    fireEvent.change(field, { target: { value: '' } });
    const switchToCron = () => user.click(screen.getByRole('button', { name: entry }));
    await switchToCron();
    expect(screen.queryByRole('textbox', { name: 'Cron expression' })).not.toBeInTheDocument();
    expect(screen.getByText('Enter a time.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save schedule' }));
    expect(ansibleSchedulesApi.update).not.toHaveBeenCalled();

    fireEvent.change(field, { target: { value: '08:00' } });
    await switchToCron();
    expect(screen.getByRole('textbox', { name: 'Cron expression' })).toHaveValue(corrected);
  });

  it('keeps an unreadable time visible when converting to cron', async () => {
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(schedule({ 'cron-expression': '0 6 * * *' }));
    const user = userEvent.setup();
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    const field = await screen.findByLabelText<HTMLInputElement>('Run time');
    await user.click(field);
    field.select();
    await user.paste('later');
    expect(field).toHaveValue('later');
    await user.click(screen.getByRole('button', { name: 'Edit as cron' }));
    expect(screen.queryByRole('textbox', { name: 'Cron expression' })).not.toBeInTheDocument();
    expect(screen.getByText('Enter the time as HH:MM.')).toBeVisible();
    expect(field).toHaveValue('later');
  });

  it.each([
    ['Run time', '0 6 * * *', '0 8 * * *'],
    ['First run', '0 6-20/2 * * *', '0 8-20/2 * * *'],
    ['Last run', '0 6-20/2 * * *', '0 6-8/2 * * *'],
  ])('requires %s when it is part of the active recurrence', async (label, cron, corrected) => {
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(schedule({ 'cron-expression': cron }));
    const user = userEvent.setup();
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    const field = await screen.findByLabelText(label);
    fireEvent.change(field, { target: { value: '' } });
    await user.click(screen.getByRole('button', { name: /^Save/ }));
    expect(ansibleSchedulesApi.update).not.toHaveBeenCalled();
    expect(screen.getByText('Enter a time.')).toBeInTheDocument();
    expect(field).toHaveValue('');

    fireEvent.change(field, { target: { value: '08:00' } });
    await user.click(screen.getByRole('button', { name: /^Save/ }));
    expect(ansibleSchedulesApi.update).toHaveBeenCalledWith('sched-1', { cron: corrected });
  });

  // The browser's own field reports a half-typed date as badInput, with an empty value.
  it('saves nothing while the browser reports a half-typed date', async () => {
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(schedule({ 'cron-expression': '0 6 * * *' }));
    const user = userEvent.setup();
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    const field = await screen.findByLabelText('Ends');
    Object.defineProperty(field, 'validity', { value: { badInput: true, customError: false } });
    Object.defineProperty(field, 'validationMessage', { value: 'Please enter a valid value.' });
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'web-baseline-check two' } });
    await user.click(screen.getByRole('button', { name: /^Save/ }));
    expect(await screen.findByText('Please enter a valid value.')).toBeInTheDocument();
    expect(ansibleSchedulesApi.update).not.toHaveBeenCalled();
  });

  it('shows and saves the active window in the schedule zone', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(schedule({ 'start-date-time': '2027-05-01T13:00:00Z' }));
    vi.mocked(ansibleSchedulesApi.update).mockResolvedValue(schedule());
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    await waitFor(() => { expect(screen.getByLabelText('Starts')).toBeEnabled(); });
    expect(screen.getByLabelText<HTMLInputElement>('Starts').value.replace('T', ' ')).toBe('2027-05-01 09:00');
    expect(screen.getByText('Times are in US/Eastern.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Ends'), '2027-06-01 18:00');
    await user.tab();
    await user.click(screen.getByRole('button', { name: 'Save schedule' }));
    await waitFor(() => { expect(ansibleSchedulesApi.update).toHaveBeenCalled(); });
    expect(vi.mocked(ansibleSchedulesApi.update).mock.calls[0]).toEqual(['sched-1', { end_date_time: '2027-06-01T22:00:00.000Z' }]);
  });

  // 02:30 comes twice in Brussels on 2027-10-31; the stored bound is the second one.
  it('keeps a stored bound that names the second of two equal times', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(schedule({ timezone: 'Europe/Brussels', 'start-date-time': '2027-10-31T01:30:00Z' }));
    vi.mocked(ansibleSchedulesApi.update).mockResolvedValue(schedule());
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    await waitFor(() => { expect(screen.getByLabelText('Starts')).toBeEnabled(); });
    const previewed = () => get.mock.calls.map(([url]) => decodeURIComponent(String(url))).filter((url) => url.includes('2027-10-31'));
    await waitFor(() => { expect(previewed().length).toBeGreaterThan(0); });
    expect(previewed().every((url) => url.includes('2027-10-31T01:30'))).toBe(true);
    await user.type(screen.getByLabelText(/^Name/), ' two');
    await user.click(screen.getByRole('button', { name: 'Save schedule' }));
    await waitFor(() => { expect(ansibleSchedulesApi.update).toHaveBeenCalled(); });
    expect(vi.mocked(ansibleSchedulesApi.update).mock.calls[0]).toEqual(['sched-1', { name: 'web-baseline-check two' }]);
  });

  it('moves both bounds with a new zone, so the times shown stay', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(schedule({ 'start-date-time': '2027-05-01T13:00:00Z', 'end-date-time': '2027-06-01T22:00:00Z' }));
    vi.mocked(ansibleSchedulesApi.update).mockResolvedValue(schedule());
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    await waitFor(() => { expect(screen.getByLabelText('Starts')).toBeEnabled(); });
    await user.click(screen.getByRole('combobox', { name: /Time zone/ }));
    await user.keyboard('Europe/Brussels');
    await user.click((await screen.findAllByRole('option', { name: /Europe\/Brussels/ }))[0]);
    await user.click(screen.getByRole('button', { name: 'Save schedule' }));
    await waitFor(() => { expect(ansibleSchedulesApi.update).toHaveBeenCalled(); });
    expect(vi.mocked(ansibleSchedulesApi.update).mock.calls[0]).toEqual(['sched-1', {
      timezone: 'Europe/Brussels', start_date_time: '2027-05-01T07:00:00.000Z', end_date_time: '2027-06-01T16:00:00.000Z',
    }]);
  });

  it('refuses a time the clocks skip', async () => {
    const user = userEvent.setup();
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    await waitFor(() => { expect(screen.getByLabelText('Ends')).toBeEnabled(); });
    await user.type(screen.getByLabelText('Ends'), '2028-03-12 02:30');
    await user.tab();
    await user.click(screen.getByRole('button', { name: 'Save schedule' }));
    expect(await screen.findByText('The clocks in US/Eastern skip this time.')).toBeInTheDocument();
    expect(ansibleSchedulesApi.update).not.toHaveBeenCalled();
  });

  it('offers every type the API lists, each with its own target picker', async () => {
    vi.mocked(ansibleWorkflowsApi.list).mockImplementation((_org, params) => Promise.resolve(
      params?.page === 2
        ? { data: [{ id: 'wf-2', type: 'ansible-workflows', attributes: { name: 'nightly-flow' } }] }
        : { data: [], meta: { pagination: {
          'current-page': 1, 'page-size': 100, 'prev-page': null, 'next-page': 2, 'total-pages': 2, 'total-count': 101,
        } } },
    ));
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
    const notice = screen.getByText(/^Only an inventory whose file has synced successfully once can be synced on a schedule\./);
    expect(notice).toBeInTheDocument();
    expect(notice).toHaveTextContent('A successful hand edit is saved completely before or after a sync applies. An edit refused because a sync is applying can be repeated once the sync has ended.');
    expect(notice).not.toHaveTextContent('An edit during a sync can be refused');
    expect(notice).not.toHaveTextContent('can be lost');
  });

  it('keeps the four older types against an API without the type list', async () => {
    meta = {};
    renderAt('/app/acme/ansible/schedules/new');
    const types = await screen.findByRole('group', { name: 'Schedule type' });
    await waitFor(() => { expect(within(types).getAllByRole('button')).toHaveLength(4); });
    expect(within(types).queryByRole('button', { name: 'VCS inventory sync' })).not.toBeInTheDocument();
  });

  it.each([
    { secondPageFails: false, scenario: 'on the first attempt' },
    { secondPageFails: true, scenario: 'after retrying a failed second page' },
  ])('can schedule an inventory source on the second page $scenario', async ({ secondPageFails }) => {
    let failPageTwo = secondPageFails;
    const source = (number: number) => ({
      id: `src-${number}`, type: 'inventory-sources', attributes: { name: `source-${number}`, enabled: true },
      relationships: { inventory: { data: { id: 'inv-1', type: 'ansible-inventories' } } },
    });
    vi.mocked(ansibleInventorySourcesApi.list).mockImplementation((id, options) => {
      if (id !== 'inv-1') return Promise.resolve({ data: [] });
      const page = options?.page ?? 1;
      if (page === 2 && failPageTwo) return Promise.reject(new Error('Service unavailable'));
      return Promise.resolve({
        data: page === 1 ? Array.from({ length: 100 }, (_, i) => source(i + 1)) : [source(101)],
        meta: { pagination: {
          'current-page': page, 'page-size': 100, 'prev-page': page === 1 ? null : 1,
          'next-page': page === 1 ? 2 : null, 'total-pages': 2, 'total-count': 101,
        } },
      });
    });
    vi.mocked(ansibleSchedulesApi.create).mockResolvedValue(schedule({ name: 'late-source-sync' }));
    const user = userEvent.setup();
    renderAt('/app/acme/ansible/schedules/new?type=inventory_source');
    fireEvent.change(await screen.findByLabelText(/Name/), { target: { value: 'late-source-sync' } });
    if (secondPageFails) {
      await waitFor(() => {
        expect(ansibleInventorySourcesApi.list).toHaveBeenCalledWith('inv-1', { page: 2, pageSize: 100 });
      });
      expect(await screen.findByRole('alert')).toHaveTextContent('Some inventory sources could not be loaded.');
      failPageTwo = false;
      await user.click(screen.getByRole('button', { name: 'Retry loading inventory sources' }));
      await waitFor(() => { expect(screen.queryByRole('alert')).not.toBeInTheDocument(); });
    }
    await user.click(screen.getByRole('combobox', { name: /Inventory sync/ }));
    expect(await screen.findByRole('option', { name: 'production / source-1' })).toBeInTheDocument();
    await user.click(await screen.findByText('production / source-101'));
    await user.click(screen.getByRole('button', { name: 'Create schedule' }));

    await screen.findByText('detail page');
    expect(ansibleSchedulesApi.create).toHaveBeenCalledWith('acme', expect.objectContaining({
      type: 'inventory_source', inventory_source_id: 'src-101',
    }));
  });

  it('marks a long cron expression at the field and keeps it from saving', async () => {
    const user = userEvent.setup();
    renderAt('/app/acme/ansible/schedules/new?type=job_template&target=tpl-1');
    await user.type(await screen.findByLabelText(/Name/), 'new-one');
    await user.click(screen.getByRole('button', { name: 'Edit as cron' }));
    const cron = screen.getByLabelText('Cron expression');
    fireEvent.change(cron, { target: {
      value: '0 6,8,10,12,14,16,18,20,22 1,3,5,7,9,11,13,15,17,19,21,23,25,27,29,31 1,2,3,4,5,6,7,8,9,10,11,12 1,2,3,4,5',
    } });
    await user.click(screen.getByRole('button', { name: 'Create schedule' }));

    expect(cron).toHaveAccessibleDescription(expect.stringContaining('Cron expression must be at most 100 characters.'));
    expect(ansibleSchedulesApi.create).not.toHaveBeenCalled();
  });

  it.each([
    ['Minutes', 'Minutes between runs', '0'],
    ['Minutes', 'Minutes between runs', '90'],
    ['Hours', 'Hours between runs', '0'],
    ['Months', 'Day of the month', '32'],
  ])('refuses in %s a value of %s out of range: %s', async (mode, label, value) => {
    const user = userEvent.setup();
    renderAt('/app/acme/ansible/schedules/new?type=job_template&target=tpl-1');
    await user.type(await screen.findByLabelText(/Name/), 'new-one');
    await user.click(within(screen.getByRole('group', { name: 'Repeat' })).getByText(mode));
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
    await user.click(screen.getByRole('button', { name: 'Create schedule' }));
    expect(ansibleSchedulesApi.create).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(label), { target: { value: '1' } });
    await user.click(screen.getByRole('button', { name: 'Create schedule' }));
    await waitFor(() => { expect(ansibleSchedulesApi.create).toHaveBeenCalled(); });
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
    const name = await screen.findByLabelText(/Name/);
    fireEvent.change(name, { target: { value: 'quarter-to' } });
    const first = screen.getByLabelText('First run');
    const last = screen.getByLabelText('Last run');
    await user.click(first);
    fireEvent.change(first, { target: { value: '06:45' } });
    await user.click(name);
    expect(last).toHaveValue('20:45');
    await user.click(last);
    fireEvent.change(last, { target: { value: '19:15' } });
    await user.click(name);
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
    fireEvent.change(every, { target: { value: '' } });
    expect(screen.getByLabelText('Last run')).toHaveValue('20:00');
    fireEvent.change(every, { target: { value: '3' } });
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


  it('invalidates the warm inventory next sync after saving a schedule', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
    const key = ['inventorySourceNextSyncs', 'acme', ['src-1']];
    client.setQueryData(key, []);
    vi.mocked(ansibleSchedulesApi.update).mockResolvedValue(schedule());
    renderAt('/app/acme/ansible/schedules/sched-1/edit', client);
    const user = userEvent.setup();
    const name = await screen.findByLabelText(/Name/);
    await user.clear(name);
    await user.type(name, 'Renamed');
    await user.click(screen.getByRole('button', { name: 'Save schedule' }));
    await screen.findByText('detail page');
    expect(client.getQueryState(key)?.isInvalidated).toBe(true);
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
describe('Schedule editor create status and schedulable inventories', () => {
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

// #1118, AC-22: the launch values follow the prompts of the chosen template. The config is sent
// only when a launch value changed, and a stored empty value, which clears the template's own, is
// not the same as no value.
describe('Schedule editor launch values and prompts', () => {
  const prompts = (on: string[]) => Object.fromEntries(
    ['variables', 'limit', 'tags', 'skip-tags'].map((field) => [`ask-${field}-on-launch`, on.includes(field)]),
  );
  const serveTemplate = (attributes: Record<string, unknown>) => {
    vi.mocked(ansibleJobTemplatesApi.listByOrganization).mockResolvedValue({
      data: [{ id: 'tpl-1', type: 'ansible-job-templates', attributes: { name: 'baseline-compliance', enabled: true, ...attributes } }],
    });
  };
  const FIELDS = ['Limit', 'Tags', 'Skip tags', 'Extra vars (YAML)'];
  const disabled = () => FIELDS.map((label) => screen.getByLabelText<HTMLInputElement>(label).disabled);
  const save = async (user: ReturnType<typeof userEvent.setup>) => {
    vi.mocked(ansibleSchedulesApi.update).mockResolvedValue(schedule());
    await user.click(screen.getByRole('button', { name: 'Save schedule' }));
    await waitFor(() => { expect(ansibleSchedulesApi.update).toHaveBeenCalledTimes(1); });
    return vi.mocked(ansibleSchedulesApi.update).mock.calls[0][1];
  };
  const rename = async (user: ReturnType<typeof userEvent.setup>) => {
    const name = await screen.findByLabelText(/^Name/);
    await user.clear(name);
    await user.type(name, 'renamed');
  };

  it('disables what the template does not prompt for, and says so', async () => {
    serveTemplate(prompts(['tags']));
    renderAt('/app/acme/ansible/schedules/new?type=job_template&target=tpl-1');
    await waitFor(() => { expect(disabled()).toEqual([true, false, true, true]); });
    expect(screen.getAllByText('The template does not prompt for it on launch.')).toHaveLength(3);
  });

  it('leaves every value open for a template without the prompts', async () => {
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    expect(await screen.findByText('baseline-compliance')).toBeInTheDocument();
    expect(disabled()).toEqual([false, false, false, false]);
    expect(screen.queryByText('The template does not prompt for it on launch.')).toBeNull();
  });

  it('keeps a stored value visible that the template stopped prompting for, and removes it', async () => {
    const user = userEvent.setup();
    serveTemplate(prompts([]));
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(schedule({ config: { limit: 'web', extra_vars: { color: 'red' } } }));
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    await waitFor(() => { expect(disabled()).toEqual([true, true, true, true]); });
    expect(screen.getByLabelText('Limit')).toHaveValue('web');
    expect(screen.getByLabelText('Extra vars (YAML)')).toHaveValue('color: red');

    await user.click(screen.getByRole('button', { name: 'Remove limit' }));
    expect(screen.getByLabelText('Limit')).toHaveValue('');
    expect(screen.queryByRole('button', { name: 'Remove limit' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Remove extra vars' }));
    expect(await save(user)).toEqual({ config: {} });
  });

  it('keeps a stored empty limit when only the name changes', async () => {
    const user = userEvent.setup();
    serveTemplate(prompts([]));
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(schedule({ config: { limit: '' } }));
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    await rename(user);
    expect(await save(user)).toEqual({ name: 'renamed' });
  });

  it('shows a stored empty limit apart from none, and removes it', async () => {
    const user = userEvent.setup();
    serveTemplate(prompts(['limit', 'tags']));
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(schedule({ config: { limit: '' } }));
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    // One hint: the limit is stored empty, and the tags are not stored.
    expect(await screen.findAllByText(/^Stored empty/)).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Remove limit' }));
    expect(screen.queryByText(/^Stored empty/)).toBeNull();
    expect(await save(user)).toEqual({ config: {} });
  });

  it('keeps a stored empty limit when another launch value changes', async () => {
    const user = userEvent.setup();
    serveTemplate(prompts(['limit', 'tags']));
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(schedule({ config: { limit: '' } }));
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    await user.type(await screen.findByLabelText('Tags'), 'patch');
    expect(await save(user)).toEqual({ config: { limit: '', tags: 'patch' } });
  });

  it('refuses to rewrite stored numbers when the browser cannot preserve them', async () => {
    const parse = vi.spyOn(ansibleJsonApi, 'parseExactNumbers')
      .mockImplementation((text): unknown => JSON.parse(text));
    try {
      const user = userEvent.setup();
      serveTemplate(prompts(['limit', 'variables']));
      const stored = ansibleJsonApi.parseExactNumbers('{"nested":[9007199254740993,1.50]}');
      vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(schedule({ config: { limit: 'web', extra_vars: stored } }));
      vi.mocked(ansibleSchedulesApi.update).mockResolvedValue(schedule());
      renderAt('/app/acme/ansible/schedules/sched-1/edit');
      const limit = await screen.findByLabelText('Limit');
      await user.type(limit, ':db');
      await user.click(screen.getByRole('button', { name: 'Save schedule' }));
      expect(ansibleSchedulesApi.update).not.toHaveBeenCalled();
      expect(screen.getByText('Use a browser that preserves exact numbers to save these overrides.')).toBeInTheDocument();

      await user.clear(limit);
      await user.type(limit, 'web');
      await rename(user);
      expect(await save(user)).toEqual({ name: 'renamed' });
    } finally {
      parse.mockRestore();
    }
  });

  it('sends exact YAML numbers when the schedule overrides change', async () => {
    const user = userEvent.setup();
    serveTemplate(prompts(['variables']));
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    const variables = await screen.findByLabelText('Extra vars (YAML)');
    await user.click(variables);
    await user.paste('nested:\n  values: [9007199254740993, 1.0, 0.1234567890123456789, 1.230e-5, "9007199254740993", null, true]');
    const patch = await save(user);
    expect(JSON.stringify(patch.config?.extra_vars)).toBe('{"nested":{"values":[9007199254740993,1.0,0.1234567890123456789,1.230e-5,"9007199254740993",null,true]}}');
  });

  it.each([
    ['a numeric key used as a value', '? &id 9007199254740993\n: selected\nvalue: *id', '{"9007199254740993":"selected","value":9007199254740993}'],
    ['a numeric value used as a key', 'value: &ratio 1.0\n? *ratio\n: selected', '{"1":"selected","value":1.0}'],
  ])('keeps exact YAML numbers when an alias refers to %s', async (_label, yaml, expected) => {
    const user = userEvent.setup();
    serveTemplate(prompts(['variables']));
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    await user.click(await screen.findByLabelText('Extra vars (YAML)'));
    await user.paste(yaml);
    const patch = await save(user);
    expect(JSON.stringify(patch.config?.extra_vars)).toBe(expected);
  });

  it('reopens exact schedule values and sends an edit between adjacent integers', async () => {
    const user = userEvent.setup();
    serveTemplate(prompts(['variables']));
    const stored = '{"nested":[9007199254740993,1.0],"text":"9007199254740993"}';
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(schedule({ config: { extra_vars: ansibleJsonApi.parseExactNumbers(stored) } }));
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    const variables = await screen.findByLabelText<HTMLTextAreaElement>('Extra vars (YAML)');
    expect(variables.value).toMatch(/- 9007199254740993\n\s*- 1\.0(?:\n|$)/);
    const edited = variables.value.replace('- 9007199254740993', '- 9007199254740992');
    await user.clear(variables);
    await user.paste(edited);
    expect(JSON.stringify((await save(user)).config?.extra_vars)).toBe(stored.replace('[9007199254740993', '[9007199254740992'));
  });

  it.each([
    ['with pointers', true],
    ['from an API without pointers', false],
  ])('shows each refused launch value at its own field, %s', async (_name, pointers) => {
    const user = userEvent.setup();
    const cases: [label: string, key: string, detail: string][] = [
      ['Limit', 'limit', 'limit needs ask-limit-on-launch on the job template'],
      ['Tags', 'tags', 'tags needs ask-tags-on-launch on the job template'],
      ['Skip tags', 'skip_tags', 'skip-tags needs ask-skip-tags-on-launch on the job template'],
      ['Extra vars (YAML)', 'extra_vars', 'extra-vars ("limit") needs ask-variables-on-launch on the job template'],
    ];
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    await user.type(await screen.findByLabelText('Tags'), 'patch');
    for (const [label, key, detail] of cases) {
      const refusals = [{ pointer: `/data/attributes/config/${key}`, detail }];
      vi.mocked(ansibleSchedulesApi.update).mockRejectedValue(Object.assign(new Error(detail), { status: 400, ...(pointers ? { refusals } : {}) }));
      await user.click(screen.getByRole('button', { name: 'Save schedule' }));
      await waitFor(() => { expect(screen.getByLabelText(label)).toHaveAccessibleDescription(detail); });
      expect(FIELDS.filter((field) => screen.getByLabelText(field).getAttribute('aria-invalid') === 'true')).toEqual([label]);
      expect(screen.getAllByText(detail)).toHaveLength(1);
    }
  });

  it('shows two refused launch values at both fields', async () => {
    const user = userEvent.setup();
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    await user.type(await screen.findByLabelText('Tags'), 'patch');
    vi.mocked(ansibleSchedulesApi.update).mockRejectedValue(Object.assign(new Error('no limit'), {
      status: 400,
      refusals: [
        { pointer: '/data/attributes/config/limit', detail: 'no limit' },
        { pointer: '/data/attributes/config/tags', detail: 'no tags' },
      ],
    }));
    await user.click(screen.getByRole('button', { name: 'Save schedule' }));
    await waitFor(() => { expect(screen.getByLabelText('Limit')).toHaveAccessibleDescription('no limit'); });
    expect(screen.getByLabelText('Tags')).toHaveAccessibleDescription('no tags');
  });

  it('ties the hint of a value the template does not prompt for to its field', async () => {
    serveTemplate(prompts(['tags']));
    renderAt('/app/acme/ansible/schedules/new?type=job_template&target=tpl-1');
    await waitFor(() => { expect(disabled()).toEqual([true, false, true, true]); });
    expect(screen.getByLabelText('Limit')).toHaveAccessibleDescription('The template does not prompt for it on launch.');
  });

  it('shows a refused launch value at the launch values', async () => {
    const user = userEvent.setup();
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    const refusal = 'extra-vars ("timezone") needs ask-variables-on-launch on the job template';
    await user.type(await screen.findByLabelText('Extra vars (YAML)'), 'timezone: UTC');
    vi.mocked(ansibleSchedulesApi.update).mockRejectedValue(Object.assign(new Error(refusal), { status: 400 }));
    await user.click(screen.getByRole('button', { name: 'Save schedule' }));
    expect(await within(screen.getByRole('region', { name: /Launch values/ })).findByText(refusal)).toBeInTheDocument();
  });
});

// How late an occurrence may still be launched (schedule-late-and-overlapping-occurrences.md, AC-15).
describe('Schedule editor: the limit on a late occurrence', () => {
  const LIMIT = 'Skip an occurrence that is more than';
  const limitField = () => screen.findByRole('combobox', { name: LIMIT });
  const pick = async (user: ReturnType<typeof userEvent.setup>, option: string) => {
    await user.click(await limitField());
    await user.click(await screen.findByRole('option', { name: option }));
  };
  const saved = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('button', { name: 'Save schedule' }));
    await waitFor(() => { expect(ansibleSchedulesApi.update).toHaveBeenCalled(); });
    return vi.mocked(ansibleSchedulesApi.update).mock.calls[0][1];
  };

  beforeEach(() => {
    meta = {
      'schedule-types': ALL_TYPES,
      'schedule-create-attributes': ['status', 'misfire-grace'],
      'schedule-patch-attributes': ['name', 'misfire-grace'],
    };
    vi.mocked(ansibleSchedulesApi.create).mockResolvedValue(schedule({ name: 'new-one' }));
    vi.mocked(ansibleSchedulesApi.update).mockResolvedValue(schedule());
  });

  it('starts a new schedule at one hour and creates it with the limit picked', async () => {
    const user = userEvent.setup();
    renderAt('/app/acme/ansible/schedules/new?type=job_template&target=tpl-1');
    expect(await limitField()).toHaveTextContent('1 hour');
    expect(screen.getByText('Used when the scheduler reaches an occurrence late, for example after an outage. A job that was launched in time can still start later.')).toBeInTheDocument();
    await user.click(await limitField());
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual([
      '5 minutes', '15 minutes', '1 hour', '6 hours', '24 hours', 'Never skip a late occurrence',
    ]);
    await user.click(screen.getByRole('option', { name: 'Never skip a late occurrence' }));
    fireEvent.change(screen.getByLabelText(/Name/), { target: { value: 'new-one' } });
    await user.click(screen.getByRole('button', { name: 'Create schedule' }));
    await waitFor(() => { expect(ansibleSchedulesApi.create).toHaveBeenCalled(); });
    expect(vi.mocked(ansibleSchedulesApi.create).mock.calls[0][1]).toMatchObject({ misfire_grace: 0 });
  });

  it('changes the limit of an existing schedule and sends nothing else', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(schedule({ 'misfire-grace': 0 }));
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    expect(await limitField()).toHaveTextContent('Never skip a late occurrence');
    await pick(user, '6 hours');
    expect(await saved(user)).toEqual({ misfire_grace: 21600 });
  });

  it.each([[90, '90 seconds'], [5400, '90 minutes'], [172800, '48 hours']])('shows a limit of %i seconds as its own choice and keeps it through an edit of the name', async (seconds, label) => {
    const user = userEvent.setup();
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(schedule({ 'misfire-grace': seconds }));
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    expect(await limitField()).toHaveTextContent(label);
    await user.type(screen.getByLabelText(/Name/), '-2');
    expect(await saved(user)).toEqual({ name: 'web-baseline-check-2' });
  });

  it('copies the limit to a duplicate', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(schedule({ 'misfire-grace': 90 }));
    renderAt('/app/acme/ansible/schedules/new?duplicate=sched-1');
    expect(await limitField()).toHaveTextContent('90 seconds');
    await user.click(screen.getByRole('button', { name: 'Create schedule' }));
    await waitFor(() => { expect(ansibleSchedulesApi.create).toHaveBeenCalled(); });
    expect(vi.mocked(ansibleSchedulesApi.create).mock.calls[0][1]).toMatchObject({ misfire_grace: 90 });
  });

  it('shows a refused limit at its field', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleSchedulesApi.get).mockResolvedValue(schedule({ 'misfire-grace': 3600 }));
    const detail = 'misfire-grace must be 0 or between 60 and 604800 seconds';
    vi.mocked(ansibleSchedulesApi.update).mockRejectedValue(Object.assign(new Error(detail), {
      status: 422, refusals: [{ pointer: '/data/attributes/misfire-grace', detail }],
    }));
    renderAt('/app/acme/ansible/schedules/sched-1/edit');
    await pick(user, '5 minutes');
    await saved(user);
    await waitFor(async () => { expect(await limitField()).toHaveAccessibleDescription(expect.stringContaining(detail)); });
  });

  it.each([
    ['a new schedule', '/app/acme/ansible/schedules/new?type=job_template&target=tpl-1', { 'schedule-patch-attributes': ['misfire-grace'] }],
    ['an existing schedule', '/app/acme/ansible/schedules/sched-1/edit', { 'schedule-create-attributes': ['misfire-grace'] }],
  ])('has no field for %s when the API does not take the limit there, and sends none', async (_, path, attrs) => {
    const user = userEvent.setup();
    meta = { 'schedule-types': ALL_TYPES, ...attrs };
    renderAt(path);
    await user.type(await screen.findByLabelText(/Name/), 'x');
    await waitFor(() => { expect(ansibleSchedulesApi.list).toHaveBeenCalled(); });
    await user.click(screen.getByRole('button', { name: /(Save|Create) schedule/ }));
    const call = path.includes('edit') ? vi.mocked(ansibleSchedulesApi.update) : vi.mocked(ansibleSchedulesApi.create);
    await waitFor(() => { expect(call).toHaveBeenCalled(); });
    expect(screen.queryByText(LIMIT)).not.toBeInTheDocument();
    expect((call.mock.calls[0][1] as { misfire_grace?: number }).misfire_grace).toBeUndefined();
  });
});

it.each([
  ['Save schedule', '/app/acme/ansible/schedules/sched-1/edit'],
  ['Create schedule', '/app/acme/ansible/schedules/new'],
])('explains why %s is disabled with only the schedule grant', async (action, path) => {
  permissions.mockReturnValue({ canManageSchedules: true, canManageAnsible: false });
  renderAt(path);
  const button = await screen.findByRole('button', { name: action });
  expect(button).toBeDisabled();
  expect(button).toHaveAccessibleDescription('Saving a schedule requires Manage Ansible.');
});
