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
  ansibleInventoriesApi: { get: vi.fn(), list: vi.fn() },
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

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/ansible/inventories/inv-1']}>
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

  describe('a constructed inventory', () => {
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

  it('opens the editor for the source from its row menu', async () => {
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
