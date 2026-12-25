// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// The address and grouping options of an inventory source in the create and edit dialogs. An AWS,
// Azure or GCP source reads them, so its dialog says what each choice does; a VMware source only
// stores them, and its dialog stays as it was.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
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
import InventoryDetail from './InventoryDetail';

vi.mock('@/api/ansible', () => ({
  ansibleInventoriesApi: { get: vi.fn(), list: vi.fn() },
  ansibleHostsApi: { list: vi.fn() },
  ansibleGroupsApi: { list: vi.fn() },
  ansibleInventorySourcesApi: { list: vi.fn(), create: vi.fn(), update: vi.fn() },
  ansibleCredentialsApi: { list: vi.fn() },
  ansibleSchedulesApi: { list: vi.fn() },
}));

vi.mock('@/api/client', () => ({
  vcsConnectionsApi: { list: vi.fn() },
  azureOIDCConfigApi: { list: vi.fn() },
  permissionsApi: { getEffective: vi.fn() },
}));

vi.mock('@/api/runPlacement', async (original) => ({
  ...(await original<object>()),
  effectiveSettingsApi: { get: vi.fn().mockResolvedValue({ settings: {} }) },
}));

vi.mock('@/hooks/useRunPlacement', () => ({
  useRunImages: () => ({ data: [] }),
  useIdentityBindingOptions: () => ({ data: [] }),
}));

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const page = (data: unknown[]) => ({
  data,
  meta: { pagination: { 'total-count': data.length, 'total-pages': 1 } },
});

type User = ReturnType<typeof userEvent.setup>;

function source(type: string, attributes: Record<string, unknown> = {}) {
  return {
    id: 'src-1',
    type: 'inventory-sources',
    attributes: {
      name: 'fleet', 'source-type': type, status: 'successful', 'hosts-count': 3, enabled: true, config: {},
      'hostname-var': 'auto', 'group-by-region': false, 'group-by-availability-zone': false, 'group-by-instance-id': false,
      ...attributes,
    },
    relationships: { inventory: { data: { id: 'inv-1', type: 'ansible-inventories' } } },
  };
}

function mockSources(...sources: unknown[]) {
  vi.mocked(ansibleInventorySourcesApi.list).mockResolvedValue(page(sources) as never);
}

async function openSources(user: User) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/ansible/inventories/inv-1']}>
        <Routes>
          <Route path="/app/:orgName/ansible/inventories/:inventoryId" element={<InventoryDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await user.click(await screen.findByRole('tab', { name: /Sources/ }));
}

async function openCreate(user: User, type?: string) {
  mockSources();
  await openSources(user);
  await user.click((await screen.findAllByRole('button', { name: /Add Source/ }))[0]);
  const dialog = await screen.findByRole('dialog');
  if (type) {
    await user.click(within(dialog).getAllByRole('combobox')[0]);
    await user.click(await screen.findByRole('option', { name: type }));
  }
  return dialog;
}

async function openEdit(user: User) {
  await user.click(await screen.findByRole('button', { name: 'Source actions' }));
  await user.click(await screen.findByRole('menuitem', { name: /Edit/ }));
  return screen.findByRole('dialog');
}

async function choose(user: User, dialog: HTMLElement, label: string, option: string) {
  await user.click(within(dialog).getByRole('combobox', { name: label }));
  await user.click(await screen.findByRole('option', { name: option }));
}

const groupingHint = /Turning an option off keeps the groups of earlier syncs unless Overwrite is on/;

describe('InventoryDetail source address and grouping options', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(ansibleInventoriesApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleInventoriesApi.get).mockResolvedValue({
      data: { id: 'inv-1', type: 'ansible-inventories', attributes: { name: 'cloud', 'inventory-type': 'dynamic' } },
    });
    vi.mocked(ansibleHostsApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleGroupsApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleSchedulesApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleCredentialsApi.list).mockResolvedValue({ data: [] });
    vi.mocked(vcsConnectionsApi.list).mockResolvedValue([] as never);
    vi.mocked(azureOIDCConfigApi.list).mockResolvedValue({ data: [] });
    vi.mocked(permissionsApi.getEffective).mockResolvedValue({} as EffectivePermissions);
    vi.mocked(ansibleInventorySourcesApi.create).mockResolvedValue({ data: source('aws') });
    vi.mocked(ansibleInventorySourcesApi.update).mockResolvedValue({ data: source('aws') });
  });

  it.each([
    ['AWS EC2', /^Private address, or the public one if there is none\.$/, /private DNS name/, /tag_Environment_production/],
    ['Azure VMs', /^Private address, or the public one if there is none\.$/, /VM name with a short suffix/, /tag_Environment_production/],
    ['Google Cloud Compute', /^Internal address\.$/, /instance name/, /label_environment_production/],
  ])('starts a new %s source on Automatic and explains each choice', async (type, automatic, hostName, tag) => {
    const user = userEvent.setup();
    const dialog = await openCreate(user, type);
    const address = within(dialog).getByRole('combobox', { name: 'Connect to' });
    expect(address).toHaveTextContent('Automatic');
    expect(address).toHaveAccessibleDescription(automatic);
    expect(within(dialog).getByRole('checkbox', { name: 'Group by region' })).toBeChecked();
    expect(within(dialog).getByText(groupingHint)).toBeInTheDocument();
    expect(within(dialog).getByRole('textbox', { name: 'Group by Tag' })).toHaveAccessibleDescription(tag);

    await user.click(address);
    expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual([
      'Automatic', 'Public IP', 'Private IP', 'Instance Name', 'DNS Name',
    ]);
    await user.click(screen.getByRole('option', { name: 'Public IP' }));
    expect(address).toHaveAccessibleDescription(/reached by its inventory name/);
    expect(address).toHaveAccessibleDescription(hostName);
  });

  it('sends the chosen options of a new source', async () => {
    const user = userEvent.setup();
    const dialog = await openCreate(user);
    await user.type(within(dialog).getByRole('textbox', { name: 'Name *' }), 'fleet');
    await choose(user, dialog, 'Connect to', 'DNS Name');
    await user.click(within(dialog).getByRole('checkbox', { name: 'Group by region' }));
    await user.click(within(dialog).getByRole('checkbox', { name: 'Group by availability zone' }));
    await user.type(within(dialog).getByRole('textbox', { name: 'Group by Tag' }), 'Role');
    await user.click(within(dialog).getByRole('button', { name: 'Add Source' }));
    await waitFor(() => expect(ansibleInventorySourcesApi.create).toHaveBeenCalledWith('inv-1', expect.objectContaining({
      type: 'aws', hostname_var: 'dns_name', group_by_region: false, group_by_availability_zone: true, group_by_tag: 'Role',
    })));
  });

  it('shows the stored options of a source, sends an edit and shows it when reopened', async () => {
    const user = userEvent.setup();
    mockSources(source('aws', { 'hostname-var': 'public_ip', 'group-by-instance-id': true, 'group-by-tag': 'Role' }));
    await openSources(user);
    let dialog = await openEdit(user);
    expect(within(dialog).getByRole('combobox', { name: 'Connect to' })).toHaveTextContent('Public IP');
    expect(within(dialog).getByRole('checkbox', { name: 'Group by instance ID' })).toBeChecked();
    expect(within(dialog).getByRole('checkbox', { name: 'Group by region' })).not.toBeChecked();
    expect(within(dialog).getByRole('textbox', { name: 'Group by Tag' })).toHaveValue('Role');

    await choose(user, dialog, 'Connect to', 'Automatic');
    await user.click(within(dialog).getByRole('checkbox', { name: 'Group by region' }));
    mockSources(source('aws', { 'group-by-region': true, 'group-by-instance-id': true, 'group-by-tag': 'Role' }));
    await user.click(within(dialog).getByRole('button', { name: /Save/ }));
    await waitFor(() => expect(ansibleInventorySourcesApi.update).toHaveBeenCalledWith('src-1', expect.objectContaining({
      hostname_var: 'auto', group_by_region: true, group_by_instance_id: true, group_by_tag: 'Role',
    })));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    dialog = await openEdit(user);
    expect(within(dialog).getByRole('combobox', { name: 'Connect to' })).toHaveTextContent('Automatic');
    expect(within(dialog).getByRole('checkbox', { name: 'Group by region' })).toBeChecked();
  });

  it("shows an Azure source's own address expression in place of the choice", async () => {
    const user = userEvent.setup();
    mockSources(source('azure', { config: { auth_method: 'managed_identity', hostname_variable: 'computer_name' } }));
    await openSources(user);
    const dialog = await openEdit(user);
    const expression = within(dialog).getByRole('textbox', { name: 'Connect to' });
    expect(expression).toHaveValue('computer_name');
    expect(expression).toHaveAttribute('readonly');
    expect(expression).toHaveAccessibleDescription('The configuration of this source sets the address.');
    expect(within(dialog).queryByRole('combobox', { name: 'Connect to' })).not.toBeInTheDocument();
  });

  it('says that the configuration of an AWS source sets the inventory names', async () => {
    const user = userEvent.setup();
    mockSources(source('aws', { 'hostname-var': 'public_ip', config: { hostname_variable: 'tag:Name' } }));
    await openSources(user);
    const dialog = await openEdit(user);
    expect(within(dialog).getByRole('combobox', { name: 'Connect to' }))
      .toHaveAccessibleDescription(/its inventory name, which the configuration of this source sets/);
  });

  it('leaves the VMware form as it was', async () => {
    const user = userEvent.setup();
    const dialog = await openCreate(user, 'VMware vSphere');
    expect(within(dialog).queryByText('Connect to')).not.toBeInTheDocument();
    expect(within(dialog).getByText('Hostname Variable')).toBeInTheDocument();
    expect(within(dialog).queryByText(groupingHint)).not.toBeInTheDocument();
    const address = within(dialog).getAllByRole('combobox').find((box) => box.textContent === 'Public IP');
    await user.click(address!);
    expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual([
      'Public IP', 'Private IP', 'Instance Name', 'DNS Name',
    ]);
  });

  it('drops an Automatic choice that the next source type does not offer', async () => {
    const user = userEvent.setup();
    const dialog = await openCreate(user);
    await user.type(within(dialog).getByRole('textbox', { name: 'Name *' }), 'fleet');
    await choose(user, dialog, 'Connect to', 'Public IP');
    await choose(user, dialog, 'Connect to', 'Automatic');
    await user.click(within(dialog).getAllByRole('combobox')[0]);
    await user.click(await screen.findByRole('option', { name: 'VMware vSphere' }));
    await user.click(within(dialog).getByRole('button', { name: 'Add Source' }));
    await waitFor(() => expect(ansibleInventorySourcesApi.create).toHaveBeenCalled());
    expect(vi.mocked(ansibleInventorySourcesApi.create).mock.calls[0][1].hostname_var).not.toBe('auto');
  });
});

// An Azure source stored without an authentication method lets a sync try the organization's OIDC
// configuration first and its credential second. The edit dialog shows a method for it, and stores
// one only when the user picks it.
describe('InventoryDetail Azure source authentication on edit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(ansibleInventoriesApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleInventoriesApi.get).mockResolvedValue({
      data: { id: 'inv-1', type: 'ansible-inventories', attributes: { name: 'cloud', 'inventory-type': 'dynamic' } },
    });
    vi.mocked(ansibleHostsApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleGroupsApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleSchedulesApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleCredentialsApi.list).mockResolvedValue({
      data: [{ id: 'cred-1', type: 'ansible-credentials', attributes: { name: 'azure-sp', 'credential-type': 'azure' } }],
    });
    vi.mocked(vcsConnectionsApi.list).mockResolvedValue([] as never);
    vi.mocked(azureOIDCConfigApi.list).mockResolvedValue({ data: [] });
    vi.mocked(permissionsApi.getEffective).mockResolvedValue({} as EffectivePermissions);
    vi.mocked(ansibleInventorySourcesApi.update).mockResolvedValue({ data: source('azure') });
  });

  // An Azure source that holds a credential.
  function azureSource(config: Record<string, unknown>) {
    const base = source('azure', { config });
    return { ...base, relationships: { ...base.relationships, credential: { data: { id: 'cred-1', type: 'ansible-credentials' } } } };
  }
  const sent = () => vi.mocked(ansibleInventorySourcesApi.update).mock.calls[0][1];

  async function renameAndSave(user: User, dialog: HTMLElement) {
    const name = within(dialog).getByRole('textbox', { name: 'Name *' });
    await user.clear(name);
    await user.type(name, 'renamed');
    await user.click(within(dialog).getByRole('button', { name: /Save/ }));
    await waitFor(() => expect(ansibleInventorySourcesApi.update).toHaveBeenCalled());
  }

  it('stores no method for a source that has none when only its name changes', async () => {
    const user = userEvent.setup();
    mockSources(azureSource({ include_vm_resource_groups: ['rg-a'] }));
    await openSources(user);
    const dialog = await openEdit(user);
    expect(within(dialog).getByRole('combobox', { name: 'Authentication Method' })).toHaveTextContent('Cloud Credential');
    await renameAndSave(user, dialog);
    expect(sent().name).toBe('renamed');
    expect(sent().config).toEqual({ include_vm_resource_groups: ['rg-a'] });
    expect(sent().credential_id).toBe('cred-1');
  });

  it('stores the method the user picks', async () => {
    const user = userEvent.setup();
    mockSources(azureSource({ include_vm_resource_groups: ['rg-a'] }));
    await openSources(user);
    const dialog = await openEdit(user);
    await choose(user, dialog, 'Authentication Method', 'Managed Identity');
    await renameAndSave(user, dialog);
    expect(sent().config).toEqual({ include_vm_resource_groups: ['rg-a'], auth_method: 'managed_identity' });
    expect(sent().credential_id).toBe('');
  });

  it('keeps sending the method of a source that has one', async () => {
    const user = userEvent.setup();
    mockSources(azureSource({ auth_method: 'credential' }));
    await openSources(user);
    const dialog = await openEdit(user);
    await renameAndSave(user, dialog);
    expect(sent().config).toEqual({ auth_method: 'credential' });
    expect(sent().credential_id).toBe('cred-1');
  });
});
