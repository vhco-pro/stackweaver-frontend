// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// Pins the delete confirmation: choosing Delete in a schedule's actions menu opens the
// in-app dialog and deletes nothing, cancelling deletes nothing, and the schedule is deleted
// only once the dialog's confirm button is clicked. Also pins the create dialog's time zone list
// (every zone the browser knows, Europe/Brussels among them) and how the last run reads when a
// launch was refused before any job or sync existed.

import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ansibleSchedulesApi, ansibleJobTemplatesApi, ansibleWorkflowsApi, ansibleInventoriesApi } from '@/api/ansible';
import { toast } from '@/lib/toast';
import type { JsonApiRelationship, JsonApiResource } from '@/utils/jsonapi';
import Schedules from './Schedules';

vi.mock('@/api/ansible', () => ({
  ansibleSchedulesApi: {
    list: vi.fn(),
    create: vi.fn(),
    enable: vi.fn(),
    disable: vi.fn(),
    runNow: vi.fn(),
    delete: vi.fn(),
  },
  ansibleJobTemplatesApi: { listByOrganization: vi.fn() },
  ansibleWorkflowsApi: { list: vi.fn() },
  ansibleInventoriesApi: { list: vi.fn() },
}));

vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ currentOrg: { id: 'org-1', name: 'acme' } }),
}));

vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({ canManageSchedules: true }),
}));

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const schedule = {
  id: 'sched-1',
  type: 'schedules',
  attributes: {
    name: 'nightly-backup',
    'schedule-type': 'job_template',
    status: 'enabled',
    'cron-expression': '0 2 * * *',
    timezone: 'UTC',
    'run-count': 3,
  },
};

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/ansible/schedules']}>
        <Routes>
          <Route path="/app/:orgName/ansible/schedules" element={<Schedules />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function chooseDelete(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Schedule actions' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Delete' }));
}

describe('Schedules delete confirmation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(ansibleSchedulesApi.list).mockResolvedValue({ data: [schedule] });
    vi.mocked(ansibleJobTemplatesApi.listByOrganization).mockResolvedValue({ data: [] });
    vi.mocked(ansibleWorkflowsApi.list).mockResolvedValue({ data: [] });
    vi.mocked(ansibleSchedulesApi.delete).mockResolvedValue(undefined);
    vi.mocked(ansibleInventoriesApi.list).mockResolvedValue({ data: [] });
  });

  it('asks before deleting, deletes nothing on cancel, and deletes once on confirm', async () => {
    const user = userEvent.setup();
    renderPage();

    await chooseDelete(user);

    // The menu entry opens the in-app dialog and deletes nothing yet.
    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Delete schedule "nightly-backup"?')).toBeInTheDocument();
    expect(
      within(dialog).getByText('"nightly-backup" will be removed and will no longer run. This action cannot be undone.')
    ).toBeInTheDocument();
    expect(ansibleSchedulesApi.delete).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(ansibleSchedulesApi.delete).not.toHaveBeenCalled();

    await chooseDelete(user);
    dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Delete schedule' }));

    await waitFor(() => {
      expect(ansibleSchedulesApi.delete).toHaveBeenCalledWith('sched-1');
    });
    expect(ansibleSchedulesApi.delete).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });
});

// #1112: the Inventory sync schedule type, offered when the API lists it in the schedule list's meta.
const allTypes = ['job_template', 'inventory_source', 'playbook_sync', 'workflow', 'inventory_sync'];
const withTypes = (data: JsonApiResource[]) => ({ data, meta: { 'schedule-types': allTypes } });

const inventories = [
  { id: 'inv-vcs', type: 'inventories', attributes: { name: 'azure-prod', 'inventory-type': 'vcs' } },
  { id: 'inv-static', type: 'inventories', attributes: { name: 'lab', 'inventory-type': 'static' } },
];
const template = { id: 'tmpl-1', type: 'ansible-job-templates', attributes: { name: 'deploy' } };

async function openCreate(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: /New Schedule/ }));
  return screen.findByRole('dialog');
}

async function chooseType(user: ReturnType<typeof userEvent.setup>, label: string) {
  await user.click(screen.getByRole('combobox', { name: 'Schedule Type' }));
  await user.click(await screen.findByRole('option', { name: label }));
}

describe('Schedules inventory sync', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(ansibleJobTemplatesApi.listByOrganization).mockResolvedValue({ data: [template] });
    vi.mocked(ansibleWorkflowsApi.list).mockResolvedValue({ data: [] });
    vi.mocked(ansibleInventoriesApi.list).mockResolvedValue({ data: inventories });
    vi.mocked(ansibleSchedulesApi.create).mockResolvedValue({ data: { id: 'new', type: 'schedules', attributes: {} } });
  });

  it('offers Inventory sync only when the API lists it', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleSchedulesApi.list).mockResolvedValue({ data: [] });
    renderPage();
    await openCreate(user);
    await user.click(screen.getByRole('combobox', { name: 'Schedule Type' }));
    expect(await screen.findByRole('option', { name: 'Inventory source sync' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Inventory sync' })).not.toBeInTheDocument();
  });

  it('leaves Inventory sync out of the type filter when the API does not list it', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleSchedulesApi.list).mockResolvedValue({ data: [schedule] });
    renderPage();
    await user.click(await screen.findByRole('combobox', { name: 'Filter by type' }));
    expect(await screen.findByRole('option', { name: 'Inventory source sync' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Inventory sync' })).not.toBeInTheDocument();
  });

  it('creates an Inventory sync schedule from an empty list, after switching from a selected template', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleSchedulesApi.list).mockResolvedValue(withTypes([]));
    renderPage();
    const dialog = await openCreate(user);
    await user.type(within(dialog).getByLabelText('Name *'), 'refresh-azure');
    await user.click(screen.getByRole('combobox', { name: 'Job Template' }));
    await user.click(await screen.findByRole('option', { name: 'deploy' }));

    await chooseType(user, 'Inventory sync');
    expect(within(dialog).getByText(/Only an inventory whose file has synced successfully once can be synced on a schedule\./)).toBeInTheDocument();
    expect(within(dialog).getByText(/hosts and groups it no longer lists are removed with their hand-set values/)).toBeInTheDocument();
    expect(within(dialog).getByText(/hand-made hosts and variables from before this release are replaced/)).toBeInTheDocument();
    expect(within(dialog).getByText(/a hand edit saved while a sync applies can be lost/)).toBeInTheDocument();

    await user.click(screen.getByRole('combobox', { name: 'Inventory' }));
    expect(await screen.findByRole('option', { name: 'azure-prod' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'lab' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: 'azure-prod' }));
    await user.click(within(dialog).getByRole('button', { name: 'Create Schedule' }));

    await waitFor(() => {
      expect(ansibleSchedulesApi.create).toHaveBeenCalledTimes(1);
    });
    const [, input] = vi.mocked(ansibleSchedulesApi.create).mock.calls[0];
    expect(input.type).toBe('inventory_sync');
    expect(input.inventory_id).toBe('inv-vcs');
    expect(input.job_template_id).toBeUndefined();
  });

  it('labels the two inventory types apart, and shows the last run error', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleSchedulesApi.list).mockResolvedValue(withTypes([
      { id: 's-src', type: 'schedules', attributes: { name: 'src', 'schedule-type': 'inventory_source', status: 'enabled', 'cron-expression': '0 2 * * *', timezone: 'UTC', 'run-count': 0 } },
      { id: 's-inv', type: 'schedules', attributes: {
        name: 'inv', 'schedule-type': 'inventory_sync', status: 'enabled', 'cron-expression': '0 * * * *', timezone: 'UTC', 'run-count': 1,
        'last-run-at': new Date().toISOString(), 'last-run-status': 'failed', 'last-run-error': 'the inventory has no repository to sync from',
      } },
    ]));
    renderPage();
    expect(await screen.findByText('Inventory source sync')).toBeInTheDocument();
    expect(screen.getByText('Inventory sync')).toBeInTheDocument();
    expect(screen.getByText('the inventory has no repository to sync from')).toBeInTheDocument();

    await user.click(screen.getByRole('combobox', { name: 'Filter by type' }));
    expect(await screen.findByRole('option', { name: 'Inventory source sync' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Inventory sync' })).toBeInTheDocument();
  });

  it('shows a failed Run now with its reason', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleSchedulesApi.list).mockResolvedValue(withTypes([
      { id: 's-inv', type: 'schedules', attributes: { name: 'inv', 'schedule-type': 'inventory_sync', status: 'enabled', 'cron-expression': '0 * * * *', timezone: 'UTC', 'run-count': 0 } },
    ]));
    vi.mocked(ansibleSchedulesApi.runNow).mockResolvedValue({ data: { id: 's-inv', type: 'schedules', attributes: {
      'last-run-status': 'failed', 'last-run-error': "the sync was refused by the inventory's placement rules; run Sync from VCS on the inventory to see why",
    } } });
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Schedule actions' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Run Now' }));
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("the sync was refused by the inventory's placement rules; run Sync from VCS on the inventory to see why");
    });
    expect(toast.success).not.toHaveBeenCalled();
  });
});

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
});

describe('Schedules create dialog time zones', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(ansibleSchedulesApi.list).mockResolvedValue({ data: [schedule] });
    vi.mocked(ansibleJobTemplatesApi.listByOrganization).mockResolvedValue({ data: [] });
    vi.mocked(ansibleWorkflowsApi.list).mockResolvedValue({ data: [] });
  });

  it('offers Europe/Brussels and every other zone the browser knows', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: /New Schedule/ }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('combobox', { name: 'Timezone' }));

    // Text and attribute queries, not role queries: the list holds every zone the browser knows,
    // a few hundred options, and a role query over each of them is slow in jsdom.
    const listbox = await screen.findByRole('listbox');
    expect(within(listbox).getByText('Europe/Brussels')).toBeInTheDocument();
    expect(listbox.querySelectorAll('[role="option"]')).toHaveLength(new Set(['UTC', ...Intl.supportedValuesOf('timeZone')]).size);
  }, 20_000);
});

describe('Schedules last run status', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(ansibleJobTemplatesApi.listByOrganization).mockResolvedValue({ data: [] });
    vi.mocked(ansibleWorkflowsApi.list).mockResolvedValue({ data: [] });
  });

  const ran = (status: string, relationships?: Record<string, JsonApiRelationship>) => ({
    ...schedule,
    attributes: { ...schedule.attributes, 'last-run-at': new Date().toISOString(), 'last-run-status': status },
    relationships,
  });

  it('reads "Launch refused" for a failed run that started no job or sync', async () => {
    vi.mocked(ansibleSchedulesApi.list).mockResolvedValue({ data: [ran('failed')] });
    renderPage();
    expect(await screen.findByText('Launch refused')).toBeInTheDocument();
    expect(screen.queryByText('Failed')).not.toBeInTheDocument();
  });

  it('reads "Failed" for a run whose job failed', async () => {
    vi.mocked(ansibleSchedulesApi.list).mockResolvedValue({
      data: [ran('failed', { 'last-job': { data: { id: 'job-1', type: 'ansible-jobs' } } })],
    });
    renderPage();
    expect(await screen.findByText('Failed')).toBeInTheDocument();
    expect(screen.queryByText('Launch refused')).not.toBeInTheDocument();
  });

  it('reads "Failed" for a run whose sync failed', async () => {
    vi.mocked(ansibleSchedulesApi.list).mockResolvedValue({
      data: [ran('failed', { 'last-work-item': { data: { id: 'wi-1', type: 'work-items' } } })],
    });
    renderPage();
    expect(await screen.findByText('Failed')).toBeInTheDocument();
    expect(screen.queryByText('Launch refused')).not.toBeInTheDocument();
  });
});

// #1324: a schedule can be created disabled, offered when the API lists status in the schedule
// list's schedule-create-attributes. #1333: the inventory picker offers only inventories whose read
// says sync-schedulable, and every VCS inventory against an API without that attribute.
describe('Schedules create status and schedulable inventories', () => {
  const withCreateStatus = (data: JsonApiResource[]) => ({
    data, meta: { 'schedule-types': allTypes, 'schedule-create-attributes': ['status'] },
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(ansibleJobTemplatesApi.listByOrganization).mockResolvedValue({ data: [template] });
    vi.mocked(ansibleWorkflowsApi.list).mockResolvedValue({ data: [] });
    vi.mocked(ansibleInventoriesApi.list).mockResolvedValue({ data: inventories });
    vi.mocked(ansibleSchedulesApi.create).mockResolvedValue({ data: { id: 'new', type: 'schedules', attributes: {} } });
  });

  async function createTemplateSchedule(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement) {
    await user.type(within(dialog).getByLabelText('Name *'), 'staged');
    await user.click(screen.getByRole('combobox', { name: 'Job Template' }));
    await user.click(await screen.findByRole('option', { name: 'deploy' }));
    await user.click(within(dialog).getByRole('button', { name: 'Create Schedule' }));
    await waitFor(() => {
      expect(ansibleSchedulesApi.create).toHaveBeenCalledTimes(1);
    });
    return vi.mocked(ansibleSchedulesApi.create).mock.calls[0][1];
  }

  it('offers Start enabled, on by default, and sends no status while it stays on', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleSchedulesApi.list).mockResolvedValue(withCreateStatus([]));
    renderPage();
    const dialog = await openCreate(user);
    const toggle = within(dialog).getByRole('switch', { name: 'Start enabled' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    const input = await createTemplateSchedule(user, dialog);
    expect(input.status).toBeUndefined();
  });

  it('creates the schedule disabled when Start enabled is off', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleSchedulesApi.list).mockResolvedValue(withCreateStatus([]));
    renderPage();
    const dialog = await openCreate(user);
    await user.click(within(dialog).getByRole('switch', { name: 'Start enabled' }));
    const input = await createTemplateSchedule(user, dialog);
    expect(input.status).toBe('disabled');
  });

  it('leaves Start enabled out against an API that does not list status', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleSchedulesApi.list).mockResolvedValue(withTypes([]));
    renderPage();
    const dialog = await openCreate(user);
    expect(within(dialog).queryByRole('switch', { name: 'Start enabled' })).not.toBeInTheDocument();
    const input = await createTemplateSchedule(user, dialog);
    expect(input.status).toBeUndefined();
  });

  it('offers only schedulable inventories', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleSchedulesApi.list).mockResolvedValue(withCreateStatus([]));
    vi.mocked(ansibleInventoriesApi.list).mockResolvedValue({ data: [
      { id: 'inv-ready', type: 'inventories', attributes: { name: 'synced', 'inventory-type': 'vcs', 'sync-schedulable': true } },
      { id: 'inv-new', type: 'inventories', attributes: { name: 'never-synced', 'inventory-type': 'vcs', 'sync-schedulable': false } },
    ] });
    renderPage();
    await openCreate(user);
    await chooseType(user, 'Inventory sync');
    await user.click(screen.getByRole('combobox', { name: 'Inventory' }));
    expect(await screen.findByRole('option', { name: 'synced' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'never-synced' })).not.toBeInTheDocument();
  });

  it('says why when no inventory is schedulable', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleSchedulesApi.list).mockResolvedValue(withCreateStatus([]));
    vi.mocked(ansibleInventoriesApi.list).mockResolvedValue({ data: [
      { id: 'inv-new', type: 'inventories', attributes: { name: 'never-synced', 'inventory-type': 'vcs', 'sync-schedulable': false } },
    ] });
    renderPage();
    const dialog = await openCreate(user);
    await chooseType(user, 'Inventory sync');
    expect(within(dialog).getByText(/^No inventory has synced successfully yet; sync one first\./)).toBeInTheDocument();
  });

  it('lists every VCS inventory against an API without sync-schedulable', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleSchedulesApi.list).mockResolvedValue(withTypes([]));
    renderPage();
    await openCreate(user);
    await chooseType(user, 'Inventory sync');
    await user.click(screen.getByRole('combobox', { name: 'Inventory' }));
    expect(await screen.findByRole('option', { name: 'azure-prod' })).toBeInTheDocument();
  });
});
