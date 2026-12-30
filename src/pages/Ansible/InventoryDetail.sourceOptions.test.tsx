// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The address and grouping options of an inventory source in the create and edit dialogs. An AWS,
// Azure or GCP source reads them, so its dialog says what each choice does; a VMware source only
// stores them, and its dialog stays as it was.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
import { vcsConnectionsApi, azureOIDCConfigApi, organizationsApi, permissionsApi, projectsApi, type EffectivePermissions, type Project } from '@/api/client';
import { toast } from '@/lib/toast';
import { identityBindingOptions } from '@/test/identityBindings';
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
  projectsApi: { getById: vi.fn() },
  organizationsApi: { get: vi.fn() },
}));

vi.mock('@/api/runPlacement', async (original) => ({
  ...(await original<object>()),
  effectiveSettingsApi: { get: vi.fn().mockResolvedValue({ settings: {} }) },
}));

vi.mock('@/hooks/useRunPlacement', () => ({
  useRunImages: () => ({ data: [] }),
  useIdentityBindingOptions: () => ({ data: identityBindingOptions }),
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

// The list of an API that names the enabled variable in its meta, with or without a source.
function mockSupporting(...sources: unknown[]) {
  const answer = page(sources);
  vi.mocked(ansibleInventorySourcesApi.list).mockResolvedValue({ ...answer, meta: { ...answer.meta, supports: ['enabled-variable'] } } as never);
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
    vi.mocked(organizationsApi.get).mockResolvedValue({ id: 'acme', name: 'acme', created_at: '', updated_at: '' });
  });

  it.each([
    { projectId: 'proj-1', expected: 'deploy (build-pool)' },
    { projectId: undefined, expected: 'hosted (hosted capacity)' },
  ])('offers $expected for a source in project $projectId', async ({ projectId, expected }) => {
    vi.mocked(ansibleInventoriesApi.get).mockResolvedValue({
      data: {
        id: 'inv-1', type: 'ansible-inventories', attributes: { name: 'cloud', 'inventory-type': 'dynamic' },
        relationships: projectId ? { project: { data: { id: projectId, type: 'projects' } } } : undefined,
      },
    });
    vi.mocked(projectsApi.getById).mockResolvedValue({
      id: 'proj-1', default_execution_mode: 'agent', settings_overwritten: true, default_agent_pool_id: 'pool-deploy',
    } as Project);
    mockSources(source('aws'));
    const user = userEvent.setup();
    await openSources(user);
    const edit = within(await openEdit(user));
    await user.click(edit.getByRole('combobox', { name: 'Identity binding' }));
    await screen.findByRole('option', { name: expected });
    expect(screen.getAllByRole('option').map(option => option.textContent)).toEqual(['Inherit', expected]);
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

  it.each(['create', 'edit'])('offers a retry when a credential page fails in the %s source form', async (form) => {
    const credential = { id: 'cred-1', type: 'ansible-credentials', attributes: { name: 'Cloud account', 'credential-type': 'aws' } };
    let unavailable = true;
    vi.mocked(ansibleCredentialsApi.list).mockImplementation((_org, _project, pagination) => {
      if (pagination?.page === 2) {
        return unavailable ? Promise.reject(new Error('Unavailable')) : Promise.resolve(page([credential]) as never);
      }
      return Promise.resolve({
        data: [{ ...credential, id: 'cred-first', attributes: { ...credential.attributes, name: 'First account' } }],
        meta: { pagination: { 'next-page': 2, 'total-pages': 2, 'total-count': 2 } },
      } as never);
    });
    const user = userEvent.setup();
    let dialog: HTMLElement;
    if (form === 'create') {
      dialog = await openCreate(user);
      await user.type(within(dialog).getByLabelText(/name/i), 'new source');
    } else {
      mockSources(source('aws'));
      await openSources(user);
      dialog = await openEdit(user);
    }
    const fields = within(dialog);
    const picker = fields.getByRole('combobox', { name: 'Cloud Credential' });
    const save = fields.getByRole('button', { name: form === 'create' ? 'Add Source' : 'Save Changes' });
    expect(picker).toBeDisabled();
    expect(picker).toHaveTextContent('Credentials unavailable');
    if (form === 'create') {
      expect(save).toBeDisabled();
    } else {
      expect(save).toBeEnabled();
    }
    expect(fields.queryByText(/leave empty to use environment variables/i)).not.toBeInTheDocument();
    expect(fields.getByText('Cloud credentials could not be loaded')).toBeVisible();

    unavailable = false;
    await user.click(fields.getByRole('button', { name: 'Try again' }));
    await waitFor(() => { expect(picker).toBeEnabled(); });
    await user.click(picker);
    expect(await screen.findByRole('option', { name: 'Cloud account' })).toBeVisible();
  });

  it('can create a keyless Azure source while cloud credentials cannot be read', async () => {
    vi.mocked(ansibleCredentialsApi.list).mockRejectedValue(new Error('Unavailable'));
    const user = userEvent.setup();
    const dialog = await openCreate(user, 'Azure VMs');
    const fields = within(dialog);
    await user.type(fields.getByRole('textbox', { name: 'Name *' }), 'fleet');
    const save = fields.getByRole('button', { name: 'Add Source' });
    expect(save).toBeDisabled();
    await choose(user, dialog, 'Authentication Method', 'Managed Identity');
    expect(save).toBeEnabled();
    await user.click(save);
    expect(ansibleInventorySourcesApi.create).toHaveBeenCalledWith('inv-1', expect.objectContaining({
      name: 'fleet', config: expect.objectContaining({ auth_method: 'managed_identity' }),
    }));
  });

  it('requires GCP project IDs and sends them in the source config', async () => {
    const user = userEvent.setup();
    const dialog = within(await openCreate(user, 'Google Cloud Compute'));
    fireEvent.change(dialog.getByRole('textbox', { name: 'Name *' }), { target: { value: 'fleet' } });
    const save = dialog.getByRole('button', { name: 'Add Source' });
    expect(save).toBeDisabled();
    const projects = dialog.getByRole('textbox', { name: /GCP Project IDs/i });
    fireEvent.change(projects, { target: { value: '  ' } });
    expect(save).toBeDisabled();
    fireEvent.change(projects, { target: { value: '  example-prod  \n\n example-dev' } });
    await user.click(save);
    await waitFor(() => expect(ansibleInventorySourcesApi.create).toHaveBeenCalledWith('inv-1', expect.objectContaining({
      type: 'gcp', config: { projects: ['example-prod', 'example-dev'] },
    })));
  });

  it('omits config from a name-only edit when a stored GCP project ID contains spaces', async () => {
    const user = userEvent.setup();
    mockSources(source('gcp', { config: { projects: [' example-prod '], zones: ['europe-west1-b'] } }));
    await openSources(user);
    const dialog = within(await openEdit(user));
    const name = dialog.getByRole('textbox', { name: 'Name *' });
    await user.clear(name);
    await user.type(name, 'renamed');
    await user.click(dialog.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => {
      expect(ansibleInventorySourcesApi.update).toHaveBeenCalledWith('src-1', { name: 'renamed' });
    });
  });

  it('offers cloud credentials from later pages when adding a source', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleCredentialsApi.list).mockImplementation((_org, _type, params) => Promise.resolve(
      params?.page === 2
        ? { data: [{ id: 'cred-later', type: 'ansible-credentials', attributes: { name: 'cloud-later', 'credential-type': 'aws' } }] }
        : { data: [], meta: { pagination: {
          'current-page': 1, 'page-size': 100, 'prev-page': null, 'next-page': 2, 'total-pages': 2, 'total-count': 101,
        } } },
    ));
    const dialog = within(await openCreate(user));
    const credential = dialog.getByRole('combobox', { name: 'Cloud Credential' });
    await user.click(credential);
    await user.click(await screen.findByRole('option', { name: 'cloud-later' }));
    expect(credential).toHaveTextContent('cloud-later');
  });

  it('edits the GCP project IDs and preserves other config keys', async () => {
    const user = userEvent.setup();
    mockSources(source('gcp', { config: { projects: ['example-prod', 'example-dev'], zones: ['europe-west1-b'] } }));
    await openSources(user);
    const dialog = within(await openEdit(user));
    const projects = dialog.getByRole('textbox', { name: /GCP Project IDs/i });
    expect(projects).toHaveValue('example-prod\nexample-dev');
    const save = dialog.getByRole('button', { name: /Save/ });
    await user.clear(projects);
    expect(save).toBeDisabled();
    await user.type(projects, 'example-new');
    await user.click(save);
    await waitFor(() => expect(ansibleInventorySourcesApi.update).toHaveBeenCalledWith('src-1', expect.objectContaining({
      config: { projects: ['example-new'], zones: ['europe-west1-b'] },
    })));
  });

  it('requires an Azure credential on create or lets the user choose a keyless mode', async () => {
    const user = userEvent.setup();
    const dialog = await openCreate(user, 'Azure VMs');
    await user.type(within(dialog).getByRole('textbox', { name: 'Name *' }), 'fleet');
    const add = within(dialog).getByRole('button', { name: 'Add Source' });
    await user.click(add);
    expect(ansibleInventorySourcesApi.create).not.toHaveBeenCalled();

    await choose(user, dialog, 'Authentication Method', 'Managed Identity');
    await user.click(add);
    expect(ansibleInventorySourcesApi.create).toHaveBeenCalledWith('inv-1', expect.objectContaining({
      type: 'azure', config: { auth_method: 'managed_identity' }, credential_id: undefined,
    }));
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
    await waitFor(() => expect(ansibleInventorySourcesApi.update).toHaveBeenCalledWith('src-1', { hostname_var: 'auto', group_by_region: true }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    dialog = await openEdit(user);
    expect(within(dialog).getByRole('combobox', { name: 'Connect to' })).toHaveTextContent('Automatic');
    expect(within(dialog).getByRole('checkbox', { name: 'Group by region' })).toBeChecked();
  });

  it('sends the sync timeout only when it was changed', async () => {
    const user = userEvent.setup();
    mockSources(source('aws', { 'sync-timeout': 172800 }));
    await openSources(user);
    let dialog = await openEdit(user);
    await user.click(within(dialog).getByRole('checkbox', { name: 'Group by region' }));
    await user.click(within(dialog).getByRole('button', { name: /Save/ }));
    await waitFor(() => { expect(ansibleInventorySourcesApi.update).toHaveBeenCalledTimes(1); });
    expect(vi.mocked(ansibleInventorySourcesApi.update).mock.calls[0][1]).not.toHaveProperty('sync_timeout');
    await waitFor(() => { expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); });

    dialog = await openEdit(user);
    fireEvent.change(within(dialog).getByLabelText('Sync timeout (seconds)'), { target: { value: '3600' } });
    await user.click(within(dialog).getByRole('button', { name: /Save/ }));
    await waitFor(() => { expect(ansibleInventorySourcesApi.update).toHaveBeenCalledTimes(2); });
    expect(vi.mocked(ansibleInventorySourcesApi.update).mock.calls[1][1]).toMatchObject({ sync_timeout: 3600 });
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

// The enabled variable and value of a source (#1627, D4). An API without them sends neither
// attribute, and the form then shows no such fields and sends nothing about them.
describe('InventoryDetail source enabled state', () => {
  const hint = 'Each sync enables a host whose variable has this value and disables one whose variable has another. A host without the variable is left as it is. Without a value, a variable enables the host unless it is false, zero, empty or null. Disabled hosts are left out of jobs.';
  const variableOf = (dialog: HTMLElement) => within(dialog).getByRole('textbox', { name: 'Enabled variable' });
  const valueOf = (dialog: HTMLElement) => within(dialog).getByRole('textbox', { name: 'Enabled value' });
  const save = (user: User, dialog: HTMLElement) => user.click(within(dialog).getByRole('button', { name: /Save/ }));
  const sent = () => vi.mocked(ansibleInventorySourcesApi.update).mock.calls[0][1];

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

  it('opens an existing source with empty fields, saves both and shows them when reopened', async () => {
    const user = userEvent.setup();
    mockSources(source('aws', { 'enabled-var': '', 'enabled-value': '' }));
    await openSources(user);
    let dialog = await openEdit(user);
    const group = within(dialog).getByRole('group', { name: 'Enabled state' });
    expect(within(group).getByText(hint)).toBeInTheDocument();
    expect(variableOf(dialog)).toHaveValue('');
    expect(valueOf(dialog)).toBeDisabled();

    await user.type(variableOf(dialog), 'state.name');
    expect(valueOf(dialog)).toBeEnabled();
    await user.type(valueOf(dialog), 'running');
    mockSources(source('aws', { 'enabled-var': 'state.name', 'enabled-value': 'running' }));
    await save(user, dialog);
    await waitFor(() => expect(ansibleInventorySourcesApi.update).toHaveBeenCalledWith('src-1', expect.objectContaining({
      enabled_var: 'state.name', enabled_value: 'running',
    })));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    dialog = await openEdit(user);
    expect(variableOf(dialog)).toHaveValue('state.name');
    expect(valueOf(dialog)).toHaveValue('running');
  });

  it('clears the value with the variable', async () => {
    const user = userEvent.setup();
    mockSources(source('aws', { 'enabled-var': 'state.name', 'enabled-value': 'running' }));
    await openSources(user);
    const dialog = await openEdit(user);
    await user.clear(variableOf(dialog));
    expect(valueOf(dialog)).toBeDisabled();
    expect(valueOf(dialog)).toHaveValue('');
    await save(user, dialog);
    await waitFor(() => expect(ansibleInventorySourcesApi.update).toHaveBeenCalled());
    expect(sent()).toMatchObject({ enabled_var: '', enabled_value: '' });
  });

  const openAdd = async (user: User, type?: string) => {
    await user.click((await screen.findAllByRole('button', { name: /Add Source/ }))[0]);
    const dialog = await screen.findByRole('dialog');
    if (type) await chooseType(user, dialog, type);
    return dialog;
  };
  const chooseType = async (user: User, dialog: HTMLElement, type: string) => {
    await user.click(within(dialog).getAllByRole('combobox')[0]);
    await user.click(await screen.findByRole('option', { name: type }));
  };
  const add = (user: User, dialog: HTMLElement) => user.click(within(dialog).getByRole('button', { name: 'Add Source' }));
  const refusal = (attribute: string, message: string) =>
    Object.assign(new Error(message), { status: 422, pointer: `/data/attributes/${attribute}` });

  it("sends both for an inventory's first source", async () => {
    const user = userEvent.setup();
    mockSupporting();
    await openSources(user);
    const dialog = await openAdd(user);
    await user.type(within(dialog).getByRole('textbox', { name: 'Name *' }), 'first');
    await user.type(variableOf(dialog), 'state.name');
    await user.type(valueOf(dialog), 'running');
    await add(user, dialog);
    await waitFor(() => expect(ansibleInventorySourcesApi.create).toHaveBeenCalledWith('inv-1', expect.objectContaining({
      name: 'first', enabled_var: 'state.name', enabled_value: 'running',
    })));
  });

  it('has no fields for a custom source and sends none of what was typed', async () => {
    const user = userEvent.setup();
    mockSupporting(source('custom', { 'enabled-var': '', 'enabled-value': '' }));
    await openSources(user);
    let dialog = await openEdit(user);
    expect(within(dialog).queryByText('Enabled state')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    dialog = await openAdd(user);
    await user.type(within(dialog).getByRole('textbox', { name: 'Name *' }), 'script');
    await user.type(variableOf(dialog), 'state.name');
    await user.type(valueOf(dialog), 'running');
    await chooseType(user, dialog, 'Custom Script');
    expect(within(dialog).queryByText('Enabled state')).not.toBeInTheDocument();
    await add(user, dialog);
    await waitFor(() => expect(ansibleInventorySourcesApi.create).toHaveBeenCalled());
    const body = vi.mocked(ansibleInventorySourcesApi.create).mock.calls[0][1];
    expect([body.enabled_var, body.enabled_value]).toEqual([undefined, undefined]);
  });

  it('shows a refusal at its field in both dialogs until the field changes', async () => {
    const user = userEvent.setup();
    mockSupporting(source('aws', { 'enabled-var': 'state.name', 'enabled-value': '' }));
    vi.mocked(ansibleInventorySourcesApi.update).mockRejectedValueOnce(refusal('enabled-value', 'enabled-value must not contain control characters'));
    vi.mocked(ansibleInventorySourcesApi.create).mockRejectedValueOnce(refusal('enabled-var', 'enabled-var must not contain white space or control characters'));
    await openSources(user);
    let dialog = await openEdit(user);
    await user.type(valueOf(dialog), 'running');
    await save(user, dialog);
    await waitFor(() => expect(valueOf(dialog)).toHaveAccessibleDescription('enabled-value must not contain control characters'));
    expect(valueOf(dialog)).toBeInvalid();
    // The dialog scrolls, so the refused field takes the focus to be in sight.
    expect(valueOf(dialog)).toHaveFocus();
    expect(variableOf(dialog)).toBeValid();
    await user.type(valueOf(dialog), 'x');
    expect(valueOf(dialog)).toBeValid();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    dialog = await openAdd(user);
    await user.type(within(dialog).getByRole('textbox', { name: 'Name *' }), 'second');
    await user.type(variableOf(dialog), 'state name');
    await add(user, dialog);
    await waitFor(() => expect(variableOf(dialog)).toHaveAccessibleDescription(/must not contain white space/));
    expect(variableOf(dialog)).toHaveFocus();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('counts characters as the API does and says which field is too long', async () => {
    const user = userEvent.setup();
    mockSupporting(source('aws', { 'enabled-var': '', 'enabled-value': '' }));
    await openSources(user);
    const dialog = await openEdit(user);
    // Each of these is two UTF-16 units and one character.
    fireEvent.change(variableOf(dialog), { target: { value: '\u{1F600}'.repeat(256) } });
    await save(user, dialog);
    expect(variableOf(dialog)).toHaveAccessibleDescription('enabled-var must be at most 255 characters');
    expect(ansibleInventorySourcesApi.update).not.toHaveBeenCalled();

    fireEvent.change(variableOf(dialog), { target: { value: '\u{1F600}'.repeat(255) } });
    fireEvent.change(valueOf(dialog), { target: { value: 'v'.repeat(256) } });
    await save(user, dialog);
    expect(valueOf(dialog)).toHaveAccessibleDescription('enabled-value must be at most 255 characters');
    expect(valueOf(dialog)).toHaveFocus();
    expect(ansibleInventorySourcesApi.update).not.toHaveBeenCalled();

    fireEvent.change(valueOf(dialog), { target: { value: 'v'.repeat(255) } });
    await save(user, dialog);
    await waitFor(() => expect(ansibleInventorySourcesApi.update).toHaveBeenCalled());
    expect(sent().enabled_var).toBe('\u{1F600}'.repeat(255));
  });

  it('reaches the sources of a VCS inventory that has some', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleInventoriesApi.get).mockResolvedValue({
      data: { id: 'inv-1', type: 'ansible-inventories', attributes: { name: 'repo', 'inventory-type': 'vcs' } },
    });
    mockSupporting(source('aws', { 'enabled-var': 'state.name', 'enabled-value': 'running' }));
    await openSources(user);
    expect(variableOf(await openEdit(user))).toHaveValue('state.name');
  });

  it('shows nothing against an API without the attributes', async () => {
    const user = userEvent.setup();
    mockSources(source('aws'));
    await openSources(user);
    const dialog = await openEdit(user);
    expect(within(dialog).queryByText('Enabled state')).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Enabled variable')).not.toBeInTheDocument();
    await user.type(within(dialog).getByRole('textbox', { name: 'Name *' }), ' edited');
    await save(user, dialog);
    await waitFor(() => expect(ansibleInventorySourcesApi.update).toHaveBeenCalled());
    expect(sent().enabled_var).toBeUndefined();
    expect(sent().enabled_value).toBeUndefined();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await user.click(screen.getAllByRole('button', { name: /Add Source/ })[0]);
    expect(within(await screen.findByRole('dialog')).queryByText('Enabled state')).not.toBeInTheDocument();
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
    expect(sent()).toEqual({ name: 'renamed' });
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

  it('preserves the method when only the name changes', async () => {
    const user = userEvent.setup();
    mockSources(azureSource({ auth_method: 'credential' }));
    await openSources(user);
    const dialog = await openEdit(user);
    await renameAndSave(user, dialog);
    expect(sent()).toEqual({ name: 'renamed' });
  });

  it('counts one discovered host in the singular', async () => {
    mockSources(source('aws', { 'hosts-count': 1 }));
    await openSources(userEvent.setup());
    expect(await screen.findByText('1 host discovered')).toBeInTheDocument();
  });
});
