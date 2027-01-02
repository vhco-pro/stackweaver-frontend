// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Pins what the inventory page offers for adding hosts and groups by hand. A constructed
// inventory is derived-only: its hosts and groups come from its build, which replaces them all on
// every run, and the API refuses a host or group added to one by hand. So the page offers neither
// "Add Host" nor "Add Group" for it, in the toolbar or in the empty states, and says where its
// rows come from instead. A VCS inventory takes its rows from its repository file, and the API
// refuses adding, attaching, moving and renaming them by hand there, so the page offers no add
// control and no host or group action menu for it either. A static inventory offers both.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  ansibleInventoriesApi,
  ansibleHostsApi,
  ansibleGroupsApi,
  ansibleInventorySourcesApi,
  ansibleCredentialsApi,
  ansibleSchedulesApi,
} from '@/api/ansible';
import { vcsConnectionsApi, azureOIDCConfigApi, permissionsApi, type EffectivePermissions } from '@/api/client';
import { toast } from '@/lib/toast';
import InventoryDetail from './InventoryDetail';

vi.mock('@/api/ansible', () => ({
  ansibleInventoriesApi: { get: vi.fn(), list: vi.fn(), update: vi.fn(), delete: vi.fn() },
  ansibleHostsApi: { list: vi.fn() },
  ansibleGroupsApi: { list: vi.fn() },
  ansibleInventorySourcesApi: { list: vi.fn() },
  ansibleCredentialsApi: { list: vi.fn() },
  ansibleSchedulesApi: { list: vi.fn() },
}));

vi.mock('@/api/client', () => ({
  vcsConnectionsApi: { list: vi.fn() },
  azureOIDCConfigApi: { list: vi.fn() },
  permissionsApi: { getEffective: vi.fn() },
}));

// The dialog shows which credentials and project the page handed it.
vi.mock('@/components/ansible/RunCommandDialog', () => ({
  RunCommandDialog: ({ projectId, credentials }: { projectId?: string; credentials: { name: string }[] }) => (
    <div data-testid="run-command">{projectId ?? 'no project'}: {credentials.map((c) => c.name).join(', ')}</div>
  ),
}));

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

type InventoryType = 'static' | 'constructed' | 'vcs' | 'dynamic';

const page = (data: unknown[]) => ({
  data,
  meta: { pagination: { 'total-count': data.length, 'total-pages': 1 } },
});

function inventory(type: InventoryType) {
  return {
    data: {
      id: 'inv-1',
      type: 'ansible-inventories',
      attributes: {
        name: `${type}-inventory`,
        'inventory-type': type,
        ...(type === 'constructed'
          ? {
              'source-vars': "groups:\n  prod: env == 'prod'\n",
              'constructed-limit': 'all',
              'input-inventories': [{ id: 'inv-0', name: 'input' }],
              'last-sync-status': 'successful',
              'last-sync-at': '2026-10-16T08:00:00Z',
            }
          : {}),
        ...(type === 'vcs'
          ? {
              'vcs-repository': 'acme/inventory',
              'vcs-branch': 'main',
              'inventory-path': 'inventory/hosts.yml',
              'last-sync-status': 'successful',
              'last-sync-at': '2026-11-21T08:00:00Z',
            }
          : {}),
      },
    },
  };
}

const host = {
  id: 'host-1',
  type: 'ansible-hosts',
  attributes: { name: 'web1', hostname: '10.0.0.5', port: 22, enabled: true },
  relationships: { groups: { data: [{ id: 'group-1', type: 'ansible-groups' }] } },
};

const group = {
  id: 'group-1',
  type: 'ansible-groups',
  attributes: { name: 'prod' },
  relationships: { hosts: { data: [{ id: 'host-1', type: 'ansible-hosts' }] } },
};

function mockInventory(type: InventoryType, withRows: boolean) {
  vi.mocked(ansibleInventoriesApi.get).mockResolvedValue(inventory(type));
  vi.mocked(ansibleHostsApi.list).mockResolvedValue(page(withRows ? [host] : []) as never);
  vi.mocked(ansibleGroupsApi.list).mockResolvedValue(page(withRows ? [group] : []) as never);
}

function EditorProbe() {
  const { search } = useLocation();
  return <div>schedule editor {search}</div>;
}

function renderPage(client = new QueryClient({ defaultOptions: { queries: { retry: false } } }), search = '') {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/app/acme/ansible/inventories/inv-1${search}`]}>
        <Routes>
          <Route path="/app/:orgName/ansible/inventories/:inventoryId" element={<InventoryDetail />} />
          <Route path="/app/:orgName/ansible/schedules/new" element={<EditorProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function openGroupsTab(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('tab', { name: /Groups/ }));
}

describe('InventoryDetail add controls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(ansibleInventoriesApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleInventorySourcesApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleCredentialsApi.list).mockResolvedValue({ data: [] });
    vi.mocked(vcsConnectionsApi.list).mockResolvedValue([] as never);
    vi.mocked(azureOIDCConfigApi.list).mockResolvedValue({ data: [] });
    vi.mocked(permissionsApi.getEffective).mockResolvedValue({} as EffectivePermissions);
  });

  it('explains the inventory deletion conflict with only the inventory grant', async () => {
    const detail = 'cannot delete inventory: it is referenced by 1 job template(s). Remove the inventory from those resources first';
    mockInventory('static', false);
    vi.mocked(permissionsApi.getEffective).mockResolvedValue({ 'ansible:inventory:write': true } as EffectivePermissions);
    vi.mocked(ansibleInventoriesApi.delete).mockRejectedValueOnce(Object.assign(new Error(detail), { status: 409 }));
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: /^Delete$/ }));
    const confirm = within(screen.getByRole('dialog', { name: 'Delete Inventory' }));
    await user.type(confirm.getByRole('textbox', { name: 'Inventory Name' }), 'static-inventory');
    await user.click(confirm.getByRole('button', { name: 'Delete Inventory' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Inventory Is Still in Use' }));
    expect(ansibleInventoriesApi.delete).toHaveBeenCalledWith('inv-1', { force: false });
    expect(dialog.getByText(detail)).toBeVisible();
    expect(dialog.queryByRole('button', { name: 'Force Delete Everything' })).not.toBeInTheDocument();
  });

  it('opens the sync history of a static inventory from a link, and keeps its tab', async () => {
    mockInventory('static', true);
    const user = userEvent.setup();
    renderPage(undefined, '?tab=syncs');

    expect(await screen.findByRole('tab', { name: /Syncs/ })).toHaveAttribute('aria-selected', 'true');
    await openGroupsTab(user);
    expect(screen.getByRole('tab', { name: /Syncs/ })).toBeVisible();
  });

  it('clears only the description of a constructed inventory', async () => {
    const response = inventory('constructed');
    const stored = { data: { ...response.data, attributes: { ...response.data.attributes, description: 'Stored description' } } };
    mockInventory('constructed', false);
    vi.mocked(ansibleInventoriesApi.get).mockResolvedValue(stored);
    vi.mocked(ansibleInventoriesApi.update).mockResolvedValue(stored);
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: /^Edit$/ }));
    const dialog = within(screen.getByRole('dialog', { name: 'Edit Inventory' }));
    await user.clear(dialog.getByLabelText('Description'));
    await user.click(dialog.getByRole('button', { name: 'Save Changes' }));
    expect(ansibleInventoriesApi.update).toHaveBeenCalledWith('inv-1', { description: '' });
  });

  it('offers to retry an inventory read that was unavailable', async () => {
    mockInventory('static', false);
    vi.mocked(ansibleInventoriesApi.get).mockRejectedValueOnce(Object.assign(new Error('Unavailable'), { status: 503 }));
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the inventory');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: /^Edit$/ })).toBeVisible();
  });

  describe('a constructed inventory', () => {
    it.each([
      { change: 'updates', rules: 'groups:\n  web: is_web\n', limit: 'web' },
      { change: 'clears', rules: '', limit: '' },
    ])('$change rules and limit and replaces an unlisted input even if refresh fails', async ({ rules, limit }) => {
      const user = userEvent.setup();
      mockInventory('constructed', false);
      vi.mocked(ansibleInventoriesApi.list).mockResolvedValue(page([{
        ...inventory('static').data,
        id: 'inv-2',
      }]) as never);
      vi.mocked(ansibleInventoriesApi.update).mockResolvedValue({
        data: {
          ...inventory('constructed').data,
          attributes: {
            name: 'renamed-inventory',
            description: 'Saved description',
            'inventory-type': 'constructed',
            'source-vars': rules,
            'constructed-limit': limit,
          },
        },
      });
      renderPage();

      await user.click(await screen.findByRole('button', { name: 'Edit' }));
      const dialog = within(await screen.findByRole('dialog', { name: 'Edit Inventory' }));
      const savedInput = await dialog.findByRole('checkbox', { name: /^input\b/ });
      expect(savedInput).toBeChecked();
      expect(dialog.getByText(/Anyone who can edit one input can affect the hosts of all of them/)).toBeInTheDocument();
      await user.click(await dialog.findByRole('checkbox', { name: 'static-inventory' }));
      await user.click(savedInput);
      const rulesField = dialog.getByRole('textbox', { name: 'Constructed rules (YAML)' });
      const limitField = dialog.getByRole('textbox', { name: 'Limit' });
      await user.clear(rulesField);
      await user.clear(limitField);
      if (rules) await user.type(rulesField, rules);
      if (limit) await user.type(limitField, limit);
      const nameField = dialog.getByRole('textbox', { name: 'Name' });
      await user.clear(nameField);
      await user.type(nameField, 'renamed-inventory');
      await user.type(dialog.getByRole('textbox', { name: 'Description' }), 'Saved description');
      vi.mocked(ansibleInventoriesApi.get).mockRejectedValue(new Error('Inventory refresh unavailable'));
      await user.click(dialog.getByRole('button', { name: /Save Changes/ }));

      expect(ansibleInventoriesApi.update).toHaveBeenCalledWith('inv-1', expect.objectContaining({
        source_vars: rules,
        constructed_limit: limit,
        input_inventory_ids: ['inv-2'],
      }));
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Inventory updated successfully'));
      expect(ansibleInventoriesApi.get).toHaveBeenCalledTimes(2);

      await user.click(screen.getByRole('button', { name: 'Edit' }));
      const reopened = within(await screen.findByRole('dialog', { name: 'Edit Inventory' }));
      expect(reopened.getByRole('checkbox', { name: /static-inventory/ })).toBeChecked();
      expect(reopened.queryByRole('checkbox', { name: /^input\b/ })).not.toBeInTheDocument();
      expect(reopened.getByRole('textbox', { name: 'Constructed rules (YAML)' })).toHaveValue(rules);
      expect(reopened.getByRole('textbox', { name: 'Limit' })).toHaveValue(limit);
      const reopenedName = reopened.getByRole('textbox', { name: 'Name' });
      expect(reopenedName).toHaveValue('renamed-inventory');
      await user.clear(reopenedName);
      await user.type(reopenedName, 'final-name');
      await user.click(reopened.getByRole('button', { name: /Save Changes/ }));

      expect(ansibleInventoriesApi.update).toHaveBeenNthCalledWith(2, 'inv-1', { name: 'final-name' });
      await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(2));
    });

    // A dialog left open in a second tab must not write back what the first tab replaced (INV-08),
    // also after the page under it has refetched the first tab's save.
    it('sends only what the user changed since the dialog opened', async () => {
      const user = userEvent.setup();
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      mockInventory('constructed', false);
      vi.mocked(ansibleInventoriesApi.update).mockResolvedValue(inventory('constructed'));
      renderPage(client);

      await user.click(await screen.findByRole('button', { name: 'Edit' }));
      const dialog = within(await screen.findByRole('dialog', { name: 'Edit Inventory' }));
      const saved = inventory('constructed');
      Object.assign(saved.data.attributes, {
        'source-vars': 'groups:\n  web: is_web\n',
        'constructed-limit': 'web',
        'input-inventories': [{ id: 'inv-2', name: 'other' }],
      });
      vi.mocked(ansibleInventoriesApi.get).mockResolvedValue(saved);
      await client.refetchQueries({ queryKey: ['inventoryDetail'] });
      await user.type(dialog.getByRole('textbox', { name: 'Name' }), '-renamed');
      await user.click(dialog.getByRole('button', { name: /Save Changes/ }));

      expect(ansibleInventoriesApi.update).toHaveBeenCalledWith('inv-1', { name: 'constructed-inventory-renamed' });
    });

    it('offers no Add Host or Add Group control beside its rows', async () => {
      const user = userEvent.setup();
      mockInventory('constructed', true);
      renderPage();

      expect(await screen.findByText('web1')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Add Host/ })).not.toBeInTheDocument();

      await openGroupsTab(user);
      expect(await screen.findByText('prod')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Add Group/ })).not.toBeInTheDocument();
    });

    it('says the rows come from the build where the empty states would offer to add them', async () => {
      const user = userEvent.setup();
      mockInventory('constructed', false);
      renderPage();

      expect(await screen.findByText('Hosts will appear here after the inventory is built from its inputs and rules.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Add Host/ })).not.toBeInTheDocument();

      await openGroupsTab(user);
      expect(await screen.findByText('Groups will appear here after the inventory is built from its inputs and rules.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Add Group/ })).not.toBeInTheDocument();
    });
  });

  describe('a VCS inventory', () => {
    it('offers no add control and no row action menu beside its rows', async () => {
      const user = userEvent.setup();
      mockInventory('vcs', true);
      renderPage();

      expect(await screen.findByText('web1')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Add Host/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Host actions' })).not.toBeInTheDocument();

      await openGroupsTab(user);
      expect(await screen.findByText('prod')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Add Group/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Group actions' })).not.toBeInTheDocument();
    });

    it('says the rows come from the repository file where the empty states would offer to add them', async () => {
      const user = userEvent.setup();
      mockInventory('vcs', false);
      renderPage();

      expect(await screen.findByText('Hosts will appear here after the inventory file is synced from the repository.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Add Host/ })).not.toBeInTheDocument();

      await openGroupsTab(user);
      expect(await screen.findByText('Groups will appear here after the inventory file is synced from the repository.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Add Group/ })).not.toBeInTheDocument();
    });
  });

  describe('a static inventory', () => {
    it('offers Add Host and Add Group beside its rows', async () => {
      const user = userEvent.setup();
      mockInventory('static', true);
      renderPage();

      expect(await screen.findByText('web1')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Add Host/ })).toBeInTheDocument();

      await openGroupsTab(user);
      expect(await screen.findByText('prod')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Add Group/ })).toBeInTheDocument();
    });

    it('offers Add Host and Add Group in the empty states', async () => {
      const user = userEvent.setup();
      mockInventory('static', false);
      renderPage();

      expect(await screen.findByText('Add hosts to this inventory to manage them with Ansible.')).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: /Add Host/ }).length).toBeGreaterThan(0);

      await openGroupsTab(user);
      expect(await screen.findByText('Create groups to organize hosts for targeted playbook runs.')).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: /Add Group/ }).length).toBeGreaterThan(0);
    });
  });
});

// The organization's OIDC configurations are readable only with the permission to manage VCS
// settings (GET /organizations/:name/oidc-configurations answers 403 otherwise). An inventory
// editor without it must not be sent to read them: the page asks only once the caller's effective
// permissions grant it, so the browser logs no 403.
describe('InventoryDetail organization OIDC configuration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(ansibleInventoriesApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleInventorySourcesApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleCredentialsApi.list).mockResolvedValue({ data: [] });
    vi.mocked(vcsConnectionsApi.list).mockResolvedValue([] as never);
    vi.mocked(azureOIDCConfigApi.list).mockResolvedValue({ data: [] });
    mockInventory('static', true);
  });

  it('is not requested for a caller who may not manage VCS settings', async () => {
    vi.mocked(permissionsApi.getEffective).mockResolvedValue({
      'org:manage-ansible': true,
      'ansible:inventory:write': true,
    } as unknown as EffectivePermissions);
    renderPage();

    expect(await screen.findByText('web1')).toBeInTheDocument();
    await waitFor(() => { expect(permissionsApi.getEffective).toHaveBeenCalledWith('acme'); });
    // Give any dependent query the chance to fire before asserting it did not.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(azureOIDCConfigApi.list).not.toHaveBeenCalled();
  });

  it('is requested for a caller who may manage VCS settings', async () => {
    vi.mocked(permissionsApi.getEffective).mockResolvedValue({
      'org:manage-ansible': true,
      'org:manage-vcs-settings': true,
    } as unknown as EffectivePermissions);
    renderPage();

    expect(await screen.findByText('web1')).toBeInTheDocument();
    await waitFor(() => { expect(azureOIDCConfigApi.list).toHaveBeenCalledWith('acme'); });
  });
});

// A constructed inventory whose rebuild an edit canceled shows canceled with its reason in the panel
// (#1166, AC-12).
describe('InventoryDetail canceled sync', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(ansibleInventoriesApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleInventorySourcesApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleCredentialsApi.list).mockResolvedValue({ data: [] });
    vi.mocked(vcsConnectionsApi.list).mockResolvedValue([] as never);
    vi.mocked(azureOIDCConfigApi.list).mockResolvedValue({ data: [] });
    vi.mocked(ansibleHostsApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleGroupsApi.list).mockResolvedValue(page([]) as never);
  });

  it('shows the reason of a canceled rebuild', async () => {
    const reason = "canceled: the constructed inventory's rules or inputs changed; request a sync again";
    const canceled = inventory('constructed');
    Object.assign(canceled.data.attributes, { 'last-sync-status': 'canceled', 'last-sync-error': reason });
    vi.mocked(ansibleInventoriesApi.get).mockResolvedValue(canceled);
    renderPage();
    expect(await screen.findByLabelText(`Sync canceled: ${reason}`)).toBeInTheDocument();
  });
});

// The inventory source's own sync schedule is gone (the Schedules spec, AC-11 and AC-18): each
// source row shows its next sync from the inventory_source schedules that name it, checking the
// relationship itself so an API that ignores the filter shows no other source's sync, and the row's
// menu opens the schedule editor for it.
describe('InventoryDetail source schedules', () => {
  const source = (id: string, name: string) => ({
    id, type: 'inventory-sources',
    attributes: { name, 'source-type': 'aws', status: 'successful', 'hosts-count': 3, enabled: true },
    relationships: { inventory: { data: { id: 'inv-1', type: 'ansible-inventories' } } },
  });
  const schedule = (id: string, sourceId: string, next: string, status = 'enabled') => ({
    id, type: 'schedules',
    attributes: { name: id, 'schedule-type': 'inventory_source', status, 'cron-expression': '0 * * * *', timezone: 'UTC', 'next-run-at': next },
    relationships: { 'inventory-source': { data: { id: sourceId, type: 'inventory-sources' } } },
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(ansibleInventoriesApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleInventorySourcesApi.list).mockResolvedValue(page([source('src-1', 'aws-eu'), source('src-2', 'aws-us')]) as never);
    vi.mocked(ansibleCredentialsApi.list).mockResolvedValue({ data: [] });
    vi.mocked(vcsConnectionsApi.list).mockResolvedValue([] as never);
    vi.mocked(azureOIDCConfigApi.list).mockResolvedValue({ data: [] });
    vi.mocked(permissionsApi.getEffective).mockResolvedValue({} as EffectivePermissions);
    mockInventory('dynamic', true);
    // An API that ignores the filter answers every source with every schedule: src-2's own list
    // carries src-1's earlier schedule, which the page must not show on src-2's row.
    vi.mocked(ansibleSchedulesApi.list).mockResolvedValue(page([
      schedule('hourly', 'src-1', '2027-05-01T06:00:00Z'),
      schedule('paused', 'src-1', '2027-05-01T05:00:00Z', 'disabled'),
      schedule('nightly', 'src-1', '2027-05-02T01:00:00Z'),
    ]) as never);
  });

  async function openSources(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole('tab', { name: /Sources/ }));
  }

  it('reports refused copies of a sync error and sync log without claiming success', async () => {
    const failed = source('src-1', 'aws-eu');
    const successful = source('src-2', 'aws-us');
    vi.mocked(ansibleInventorySourcesApi.list).mockResolvedValue(page([
      { ...failed, attributes: { ...failed.attributes, status: 'failed', 'last-sync-error': 'Inventory unavailable' } },
      { ...successful, attributes: { ...successful.attributes, 'last-sync-log': 'Sync completed' } },
    ]) as never);
    const user = userEvent.setup();
    const denied = new DOMException('Denied', 'NotAllowedError');
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(denied).mockRejectedValueOnce(denied);
    renderPage();
    await openSources(user);
    for (const [name, content] of [['error', 'Inventory unavailable'], ['log', 'Sync completed']]) {
      await user.click(await screen.findByRole('button', { name: `Copy ${name} to clipboard` }));
      expect(write).toHaveBeenLastCalledWith(content);
    }
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledTimes(2);
  });

  it("shows each source's next scheduled sync from the schedules that name it, or Not scheduled", async () => {
    const user = userEvent.setup();
    renderPage();
    await openSources(user);
    const first = (await screen.findByText('aws-eu')).closest('[data-source-row]') as HTMLElement;
    const second = screen.getByText('aws-us').closest('[data-source-row]') as HTMLElement;
    const next = await within(first).findByRole('link', { name: /Next sync/ });
    expect(next).toHaveAttribute('href', '/app/acme/ansible/schedules/hourly');
    expect(within(second).getByText('Not scheduled')).toBeInTheDocument();
    expect(within(first).queryByText('Scheduled')).not.toBeInTheDocument();
    expect(ansibleSchedulesApi.list).toHaveBeenCalledWith('acme', expect.anything(), { inventorySourceId: 'src-1' });
  });

  it('offers no Sync Schedule field when adding a source', async () => {
    const user = userEvent.setup();
    renderPage();
    await openSources(user);
    await user.click(await screen.findByRole('button', { name: /Add Source/ }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByText('Sync Schedule')).not.toBeInTheDocument();
  });

  it('hides the schedule shortcut with only inventory management', async () => {
    vi.mocked(permissionsApi.getEffective).mockResolvedValue({
      'ansible:inventory:write': true,
    } as unknown as EffectivePermissions);
    const user = userEvent.setup();
    renderPage();
    await openSources(user);
    const first = (await screen.findByText('aws-eu')).closest('[data-source-row]') as HTMLElement;
    await user.click(within(first).getByRole('button', { name: 'Source actions' }));
    expect(screen.queryByRole('menuitem', { name: 'Schedule syncs' })).not.toBeInTheDocument();
  });

  it('opens the editor for the source from its row menu', async () => {
    vi.mocked(permissionsApi.getEffective).mockResolvedValue({
      'org:manage-ansible': true,
    } as unknown as EffectivePermissions);
    const user = userEvent.setup();
    renderPage();
    await openSources(user);
    const first = (await screen.findByText('aws-eu')).closest('[data-source-row]') as HTMLElement;
    await user.click(within(first).getByRole('button', { name: 'Source actions' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Schedule syncs' }));
    expect(await screen.findByText('schedule editor ?type=inventory_source&target=src-1')).toBeInTheDocument();
  });
});

describe('InventoryDetail ad hoc command credentials', () => {
  const credential = (name: string, projectId?: string) => ({
    id: name, type: 'ansible-credentials', attributes: { name, 'credential-type': 'ssh' },
    relationships: projectId ? { project: { data: { id: projectId, type: 'projects' } } } : {},
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockInventory('static', true);
    vi.mocked(ansibleInventoriesApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleInventorySourcesApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleCredentialsApi.list).mockResolvedValue({
      data: [credential('shared'), credential('web-key', 'prj-1'), credential('default-key', 'prj-default')],
    } as never);
    vi.mocked(vcsConnectionsApi.list).mockResolvedValue([] as never);
    vi.mocked(azureOIDCConfigApi.list).mockResolvedValue({ data: [] });
    vi.mocked(permissionsApi.getEffective).mockResolvedValue({} as EffectivePermissions);
  });

  // The dialog narrows them to the project the command runs in.
  it("are all of the organization's, with no project for an organization-wide inventory", async () => {
    renderPage();
    expect(await screen.findByTestId('run-command')).toHaveTextContent('no project: shared, web-key, default-key');
  });
});

// A first visit that cannot read the inventory says so and offers a retry, and keeps "Inventory not
// found" for a 404 (INV-09).
describe('InventoryDetail load failure', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(ansibleInventoriesApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleInventorySourcesApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleCredentialsApi.list).mockResolvedValue({ data: [] });
    vi.mocked(vcsConnectionsApi.list).mockResolvedValue([] as never);
    vi.mocked(permissionsApi.getEffective).mockResolvedValue({} as EffectivePermissions);
    mockInventory('static', true);
  });

  it('shows the read error and loads on retry', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleInventoriesApi.get).mockRejectedValueOnce(Object.assign(new Error('Failed'), { status: 500 }));
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the inventory');
    expect(screen.queryByText('Inventory not found')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('web1')).toBeInTheDocument();
  });

  it('says an inventory that does not exist is not found', async () => {
    vi.mocked(ansibleInventoriesApi.get).mockRejectedValue(Object.assign(new Error('Not found'), { status: 404 }));
    renderPage();

    expect(await screen.findByText('Inventory not found')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
