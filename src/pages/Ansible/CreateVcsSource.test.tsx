// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { beforeAll, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ansibleInventoriesApi, ansiblePlaybooksApi } from '@/api/ansible';
import { organizationsApi, vcsConnectionsApi } from '@/api/client';
import Inventories from './Inventories';
import Playbooks from './Playbooks';

vi.mock('@/api/client', () => ({
  organizationsApi: { get: vi.fn() },
  projectsApi: { getById: vi.fn((id: string) => Promise.resolve({ id })) },
  vcsConnectionsApi: { list: vi.fn(), listAllRepositories: vi.fn(), listBranches: vi.fn(), listInventoryFiles: vi.fn() },
}));
vi.mock('@/api/ansible', () => ({
  ansibleInventoriesApi: { list: vi.fn(), create: vi.fn(), delete: vi.fn() },
  ansiblePlaybooksApi: { listByOrganization: vi.fn(), listVcsFiles: vi.fn(), delete: vi.fn() },
}));
vi.mock('@/contexts/OrganizationContext', () => ({ useOrganization: () => ({ currentOrg: { name: 'acme' } }) }));
const permissions = vi.hoisted(() => vi.fn(() => ({
  canManageAnsible: true, canManageInventories: true, canManagePlaybooks: true,
})));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: permissions }));

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
});

it.each([
  { Page: Playbooks, empty: 'No playbooks found', buttons: ['New Playbook', 'Import from repository'], playbooks: true },
  { Page: Inventories, empty: 'No inventories found', buttons: ['New Inventory'], playbooks: false },
])('requires organization management for creation on $empty', async ({ Page, empty, buttons, playbooks }) => {
  vi.mocked(ansibleInventoriesApi.list).mockResolvedValue({ data: [] });
  vi.mocked(ansiblePlaybooksApi.listByOrganization).mockResolvedValue({ data: [] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // Keep the grant in effect through the rerender when the list loads.
  permissions.mockReturnValue({ canManageAnsible: false, canManagePlaybooks: playbooks, canManageInventories: !playbooks });
  try {
    render(<QueryClientProvider client={client}><MemoryRouter><Page /></MemoryRouter></QueryClientProvider>);
    await screen.findByText(empty);
    for (const name of buttons) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
  } finally {
    permissions.mockReturnValue({ canManageAnsible: true, canManagePlaybooks: true, canManageInventories: true });
  }
});

it.each([
  { Page: Playbooks, resource: 'Playbook', playbooks: true },
  { Page: Inventories, resource: 'Inventory', playbooks: false },
])('explains the $resource deletion conflict with only the resource grant', async ({ Page, resource, playbooks }) => {
  const name = resource.toLowerCase();
  const detail = `${playbooks ? 'Cannot' : 'cannot'} delete ${name}: it is referenced by 1 job template(s). Remove the ${name} from those resources first`;
  const deletion = playbooks ? ansiblePlaybooksApi.delete : ansibleInventoriesApi.delete;
  vi.mocked(ansiblePlaybooksApi.listByOrganization).mockResolvedValue({
    data: playbooks ? [{ id: 'resource-1', type: 'ansible-playbooks', attributes: { name: 'Site' } }] : [],
  });
  vi.mocked(ansibleInventoriesApi.list).mockResolvedValue({
    data: playbooks ? [] : [{ id: 'resource-1', type: 'ansible-inventories', attributes: { name: 'Site', 'inventory-type': 'static' } }],
  });
  vi.mocked(deletion).mockRejectedValueOnce(Object.assign(new Error(detail), { status: 409 }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  permissions.mockReturnValue({ canManageAnsible: false, canManagePlaybooks: playbooks, canManageInventories: !playbooks });
  try {
    render(<QueryClientProvider client={client}><MemoryRouter><Page /></MemoryRouter></QueryClientProvider>);
    await user.click(await screen.findByRole('button', { name: `${resource} actions` }));
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    const dialog = within(await screen.findByRole('dialog', { name: `${resource} Is Still in Use` }));
    expect(deletion).toHaveBeenCalledWith('resource-1', { force: false });
    expect(dialog.getByText(detail)).toBeVisible();
    expect(dialog.queryByRole('button', { name: 'Force Delete Everything' })).not.toBeInTheDocument();
  } finally {
    permissions.mockReturnValue({ canManageAnsible: true, canManagePlaybooks: true, canManageInventories: true });
  }
});

it.each([
  { resource: 'Playbook', Page: Playbooks, button: 'New Playbook' },
  { resource: 'Playbook import', Page: Playbooks, button: 'Import from repository' },
  { resource: 'Inventory', Page: Inventories, button: 'New Inventory' },
])('retries the default project lookup in the $resource dialog', async ({ resource, Page, button }) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.mocked(ansibleInventoriesApi.list).mockResolvedValue({ data: [] });
  vi.mocked(ansiblePlaybooksApi.listByOrganization).mockResolvedValue({ data: [] });
  vi.mocked(organizationsApi.get).mockRejectedValue({ status: 500 });
  vi.mocked(vcsConnectionsApi.list).mockClear().mockResolvedValue([]);
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Page />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await user.click(await screen.findByRole('button', { name: button }));
  const dialog = within(screen.getByRole('dialog'));
  if (resource === 'Inventory') {
    await user.click(dialog.getByRole('combobox', { name: /Type/ }));
    await user.click(await screen.findByRole('option', { name: 'VCS' }));
  }
  expect(await dialog.findByRole('alert')).toHaveTextContent('Could not load the default project.');
  expect(vcsConnectionsApi.list).not.toHaveBeenCalled();

  vi.mocked(organizationsApi.get).mockResolvedValue({
    id: 'acme', name: 'acme', default_project_id: 'proj-default', created_at: '', updated_at: '',
  });
  await user.click(dialog.getByRole('button', { name: 'Retry' }));
  await waitFor(() => { expect(vcsConnectionsApi.list).toHaveBeenCalledWith('acme', 'proj-default'); });
});

function mockVcsSource() {
  vi.mocked(ansibleInventoriesApi.list).mockResolvedValue({ data: [] });
  vi.mocked(ansiblePlaybooksApi.listByOrganization).mockResolvedValue({ data: [] });
  vi.mocked(organizationsApi.get).mockResolvedValue({
    id: 'acme', name: 'acme', default_project_id: 'proj-default', created_at: '', updated_at: '',
  });
  vi.mocked(vcsConnectionsApi.list).mockResolvedValue([{
    id: 'token-1', provider: 'github', account_name: 'acme', account_type: 'user',
    organization_id: 'acme', created_at: '', updated_at: '',
    capabilities: ['repository-listing', 'file-browsing'],
  }]);
  vi.mocked(vcsConnectionsApi.listAllRepositories).mockResolvedValue([{
    id: '1', name: 'infra', full_name: 'acme/infra', private: true, default_branch: 'main',
    description: '', url: '', clone_url: '', ssh_url: '',
  }]);
  vi.mocked(vcsConnectionsApi.listBranches).mockResolvedValue([{ name: 'main', protected: false, commit: { sha: '', url: '' } }]);
}

it('keeps the repository refusal visible in New Playbook', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  const reason = 'GitHub rejected the personal access token. It may have expired or been revoked.';
  mockVcsSource();
  vi.mocked(vcsConnectionsApi.listAllRepositories).mockRejectedValue(Object.assign(new Error(reason), { status: 403 }));
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Playbooks />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await user.click(await screen.findByRole('button', { name: 'New Playbook' }));
  let dialog = within(screen.getByRole('dialog'));
  expect(await dialog.findByRole('alert')).toHaveTextContent(reason);
  expect(dialog.queryByText(/No repositories found/)).not.toBeInTheDocument();

  await user.click(dialog.getByRole('button', { name: 'Cancel' }));
  await user.click(screen.getByRole('button', { name: 'New Playbook' }));
  dialog = within(screen.getByRole('dialog'));
  expect(await dialog.findByRole('alert')).toHaveTextContent(reason);
});

it.each([
  { Page: Playbooks, button: 'New Playbook' },
  { Page: Playbooks, button: 'Import from repository' },
  { Page: Inventories, button: 'New Inventory' },
])('retries a repository refusal in $button', async ({ Page, button }) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const reason = 'GitHub could not list repositories.';
  mockVcsSource();
  vi.mocked(vcsConnectionsApi.listAllRepositories).mockRejectedValueOnce(new Error(reason));
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Page />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await user.click(await screen.findByRole('button', { name: button }));
  const dialog = within(screen.getByRole('dialog'));
  if (Page === Inventories) {
    await user.click(dialog.getByRole('combobox', { name: /Type/ }));
    await user.click(await screen.findByRole('option', { name: 'VCS' }));
  }
  expect(await dialog.findByRole('alert')).toHaveTextContent(reason);
  expect(dialog.queryByText(/No repositories found/)).not.toBeInTheDocument();
  await user.click(dialog.getByRole('button', { name: 'Retry' }));
  await user.click(await dialog.findByRole('combobox', { name: /Repository/ }));
  expect(await screen.findByRole('option', { name: /acme\/infra/ })).toBeVisible();
});

it.each([
  { Page: Playbooks, button: 'New Playbook' },
  { Page: Inventories, button: 'New Inventory' },
])('hides cached repository refusals when the connection disappears in $button', async ({ Page, button }) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mockVcsSource();
  const [selected] = await vcsConnectionsApi.list('acme', 'proj-default');
  const repositories = vi.mocked(vcsConnectionsApi.listAllRepositories).mockClear()
    .mockRejectedValueOnce(new Error('Repository list refused.'));
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter><Page /></MemoryRouter>
    </QueryClientProvider>,
  );
  await user.click(await screen.findByRole('button', { name: button }));
  const dialog = within(screen.getByRole('dialog'));
  if (Page === Inventories) {
    await user.click(dialog.getByRole('combobox', { name: /Type/ }));
    await user.click(await screen.findByRole('option', { name: 'VCS' }));
  }
  expect(await dialog.findByRole('alert')).toHaveTextContent('Repository list refused.');
  const remaining = [{ ...selected, id: 'another-connection' }];
  vi.mocked(vcsConnectionsApi.list).mockResolvedValue(remaining);
  await act(() => client.refetchQueries({ queryKey: ['vcsConnections', 'acme', 'proj-default'], exact: true }));
  await waitFor(() => expect(dialog.queryByText('Repository list refused.')).not.toBeInTheDocument());
  expect(dialog.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  expect(dialog.queryByText(/No repositories found/)).not.toBeInTheDocument();
  expect(repositories).toHaveBeenCalledTimes(1);
});

it.each([
  { Page: Playbooks, button: 'New Playbook' },
  { Page: Inventories, button: 'New Inventory' },
])('says the connection is unavailable when it disappears after a repository was chosen in $button', async ({ Page, button }) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mockVcsSource();
  const [selected] = await vcsConnectionsApi.list('acme', 'proj-default');
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter><Page /></MemoryRouter>
    </QueryClientProvider>,
  );
  await user.click(await screen.findByRole('button', { name: button }));
  const dialog = within(screen.getByRole('dialog'));
  if (Page === Inventories) {
    await user.click(dialog.getByRole('combobox', { name: /Type/ }));
    await user.click(await screen.findByRole('option', { name: 'VCS' }));
  }
  await user.click(await dialog.findByRole('combobox', { name: /Repository/ }));
  await user.click(await screen.findByRole('option', { name: /acme\/infra/ }));
  expect(await dialog.findByRole('combobox', { name: /Branch/ })).toBeVisible();

  vi.mocked(vcsConnectionsApi.list).mockResolvedValue([{ ...selected, id: 'another-connection' }]);
  await act(() => client.refetchQueries({ queryKey: ['vcsConnections', 'acme', 'proj-default'], exact: true }));
  expect(await dialog.findByText('The selected VCS connection is unavailable.')).toBeVisible();
  expect(dialog.queryByRole('combobox', { name: /Repository|Branch/ })).not.toBeInTheDocument();
  expect(dialog.queryByLabelText(/Path/)).not.toBeInTheDocument();
});

it.each([
  { Page: Playbooks, button: 'New Playbook', placeholder: 'site.yml or playbooks/main.yml', path: 'deploy.yml' },
  { Page: Playbooks, button: 'Import from repository', placeholder: 'playbooks/site.yml', path: 'deploy.yml' },
  { Page: Inventories, button: 'New Inventory', placeholder: 'inventory.ini or inventories/production.yml', path: 'hosts.ini' },
])('offers a manual path in $button when the connection cannot list files', async ({ Page, button, placeholder, path }) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const reason = 'This VCS connection does not support browsing repository files.';
  mockVcsSource();
  vi.mocked(ansiblePlaybooksApi.listVcsFiles).mockRejectedValue(Object.assign(new Error(reason), { status: 422 }));
  vi.mocked(vcsConnectionsApi.listInventoryFiles).mockRejectedValue(Object.assign(new Error(reason), { status: 422 }));
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Page />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await user.click(await screen.findByRole('button', { name: button }));
  const dialog = within(screen.getByRole('dialog'));
  if (Page === Inventories) {
    await user.click(dialog.getByRole('combobox', { name: /Type/ }));
    await user.click(await screen.findByRole('option', { name: 'VCS' }));
  }
  await user.click(await dialog.findByRole('combobox', { name: /Repository/ }));
  await user.click(await screen.findByRole('option', { name: /acme\/infra/ }));
  if (Page === Inventories) {
    await user.click(await dialog.findByRole('combobox', { name: /Branch/ }));
    await user.click(await screen.findByRole('option', { name: 'main' }));
  }
  expect(await dialog.findByRole('alert')).toHaveTextContent(reason);
  const input = dialog.getByPlaceholderText(placeholder);
  await user.clear(input);
  await user.type(input, path);
  expect(input).toHaveValue(path);
});

it('names the playbook file selector and lists the files of the connection', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mockVcsSource();
  vi.mocked(ansiblePlaybooksApi.listVcsFiles).mockResolvedValue({ data: [{ id: 'deploy.yml' }] } as Awaited<ReturnType<typeof ansiblePlaybooksApi.listVcsFiles>>);
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Playbooks />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await user.click(await screen.findByRole('button', { name: 'New Playbook' }));
  const dialog = within(screen.getByRole('dialog'));
  await user.click(await dialog.findByRole('combobox', { name: /Repository/ }));
  await user.click(await screen.findByRole('option', { name: /acme\/infra/ }));
  await user.click(await dialog.findByRole('combobox', { name: 'Playbook Path' }));
  expect(await screen.findByRole('option', { name: 'deploy.yml' })).toBeInTheDocument();
});

it('creates a constructed inventory with its cache timeout', async () => {
  const input = { id: 'inv-1', type: 'ansible-inventories', attributes: { name: 'cloud', 'inventory-type': 'static' } };
  vi.mocked(ansibleInventoriesApi.list).mockResolvedValue({ data: [input] });
  vi.mocked(ansibleInventoriesApi.create).mockResolvedValue({ data: { ...input, id: 'inv-2' } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  render(<QueryClientProvider client={client}><MemoryRouter><Inventories /></MemoryRouter></QueryClientProvider>);
  await user.click(await screen.findByRole('button', { name: 'New Inventory' }));
  const dialog = within(await screen.findByRole('dialog'));
  await user.type(dialog.getByLabelText(/^Name/), 'web');
  await user.click(dialog.getByRole('combobox'));
  await user.click(await screen.findByRole('option', { name: /Constructed/ }));
  await user.click(dialog.getByRole('checkbox', { name: /cloud/ }));
  const timeout = dialog.getByLabelText('Cache timeout (seconds)');
  expect(timeout).toHaveValue(0);
  await user.type(timeout, '300');
  await user.click(dialog.getByRole('button', { name: /^Create/ }));
  await waitFor(() => { expect(ansibleInventoriesApi.create).toHaveBeenCalledTimes(1); });
  expect(vi.mocked(ansibleInventoriesApi.create).mock.calls[0][1]).toMatchObject({
    type: 'constructed', input_inventory_ids: ['inv-1'], constructed_cache_timeout: 300,
  });
});
