// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The variables a sync set on a group and on the whole inventory are listed under "From sync",
// apart from the ones a person set (#1478, AC-08). An API that does not send them shows no such list.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  ansibleInventoriesApi,
  ansibleHostsApi,
  ansibleGroupsApi,
  ansibleInventorySourcesApi,
  ansibleCredentialsApi,
} from '@/api/ansible';
import { vcsConnectionsApi, azureOIDCConfigApi, permissionsApi, organizationsApi, type EffectivePermissions } from '@/api/client';
import InventoryDetail from './InventoryDetail';

vi.mock('@/api/ansible', () => ({
  ansibleInventoriesApi: { get: vi.fn(), list: vi.fn() },
  ansibleHostsApi: { list: vi.fn() },
  ansibleGroupsApi: { list: vi.fn() },
  ansibleInventorySourcesApi: { list: vi.fn() },
  ansibleCredentialsApi: { list: vi.fn() },
}));

vi.mock('@/api/client', () => ({
  vcsConnectionsApi: { list: vi.fn() },
  azureOIDCConfigApi: { list: vi.fn() },
  permissionsApi: { getEffective: vi.fn() },
  organizationsApi: { get: vi.fn() },
}));

const page = (data: unknown[]) => ({ data, meta: { pagination: { 'total-count': data.length, 'total-pages': 1 } } });

function mockInventory(inventory: Record<string, unknown>, group: Record<string, unknown>) {
  vi.mocked(ansibleInventoriesApi.get).mockResolvedValue({
    data: { id: 'inv-1', type: 'ansible-inventories', attributes: { name: 'cloud', 'inventory-type': 'dynamic', ...inventory } },
  });
  vi.mocked(ansibleGroupsApi.list).mockResolvedValue(page([
    { id: 'group-1', type: 'ansible-groups', attributes: { name: 'web', description: '', ...group }, relationships: { hosts: { data: [] } } },
  ]) as never);
}

async function openGroups() {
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
  await userEvent.setup().click(await screen.findByRole('tab', { name: /Groups/ }));
  await screen.findByText('web');
}

describe('InventoryDetail synced variables', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(ansibleInventoriesApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleHostsApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleInventorySourcesApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleCredentialsApi.list).mockResolvedValue({ data: [] });
    vi.mocked(vcsConnectionsApi.list).mockResolvedValue([] as never);
    vi.mocked(azureOIDCConfigApi.list).mockResolvedValue({ data: [] });
    vi.mocked(permissionsApi.getEffective).mockResolvedValue({} as EffectivePermissions);
    vi.mocked(organizationsApi.get).mockResolvedValue({ id: 'acme', name: 'acme', default_project_id: 'prj-default', created_at: '', updated_at: '' });
  });

  it('hides a vault-encrypted value at any depth', async () => {
    const vault = { __ansible_vault: '$ANSIBLE_VAULT;1.1;AES256\n6162' };
    mockInventory({}, {
      variables: { mine: [vault] },
      'synced-variables': {
        db: { user: 'app', password: vault, hosts: [{ token: vault }, { __ansible_unsafe: '{{ raw }}' }] },
      },
    });
    await openGroups();

    expect(screen.getByText('{"user":"app","password":"Vault-encrypted","hosts":[{"token":"Vault-encrypted"},"{{ raw }}"]}')).toBeInTheDocument();
    expect(screen.getByText('["Vault-encrypted"]')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/ANSIBLE_VAULT|6162|__ansible/i);
  });

  it('lists them beside the variables set by hand, for a group and for the inventory', async () => {
    mockInventory(
      { variables: { owner: 'ops' }, 'synced-variables': { region: 'eu-west-1' } },
      {
        variables: { mine: 'hand' },
        'synced-variables': {
          port: 8080, tag: { __ansible_unsafe: '{{ raw }}' }, secret: { __ansible_vault: '$ANSIBLE_VAULT;1.1;AES256\n61' }, list: ['a', 'b'],
        },
      },
    );
    await openGroups();

    const synced = within(screen.getByRole('region', { name: 'web: variables from sync' }));
    expect(synced.getByText('From sync')).toBeInTheDocument();
    expect(synced.getByText('port')).toBeInTheDocument();
    expect(synced.getByText('8080')).toBeInTheDocument();
    // The engine's markers are not values: an untrusted text shows its text, a vaulted one no ciphertext.
    expect(synced.getByText('{{ raw }}')).toBeInTheDocument();
    expect(synced.getByText('Vault-encrypted')).toBeInTheDocument();
    expect(synced.queryByText(/ANSIBLE_VAULT/)).not.toBeInTheDocument();
    expect(synced.getByText('["a","b"]')).toBeInTheDocument();
    expect(synced.queryByText('mine')).not.toBeInTheDocument();
    expect(synced.queryByRole('textbox')).not.toBeInTheDocument();
    expect(synced.queryByRole('button')).not.toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'web: variables' })).getByText('hand')).toBeInTheDocument();

    expect(within(screen.getByRole('region', { name: 'All hosts: variables from sync' })).getByText('eu-west-1')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'All hosts: variables' })).getByText('ops')).toBeInTheDocument();
  });

  it('shows no such list for a level the sync sets nothing on', async () => {
    mockInventory({ variables: {}, 'synced-variables': {} }, { variables: {}, 'synced-variables': {} });
    await openGroups();
    expect(screen.queryByText('From sync')).not.toBeInTheDocument();
    expect(screen.queryByText('All hosts')).not.toBeInTheDocument();
  });

  it('works with an API that does not send them', async () => {
    mockInventory({ variables: { owner: 'ops' } }, { variables: { mine: 'hand' } });
    await openGroups();
    expect(screen.queryByText('From sync')).not.toBeInTheDocument();
    expect(screen.getByText('hand')).toBeInTheDocument();
    expect(screen.getByText('ops')).toBeInTheDocument();
  });

  it('shows the text the API gives for each variable, with every digit of a number', async () => {
    const attributes = {
      variables: { account: 1 },
      'variables-display': { account: '9007199254740993' },
      'synced-variables': { rack: 2 },
      'synced-variables-display': { rack: '9007199254740995' },
    };
    mockInventory(attributes, attributes);
    await openGroups();
    for (const level of ['All hosts', 'web']) {
      expect(within(screen.getByRole('region', { name: `${level}: variables` })).getByText('9007199254740993')).toBeInTheDocument();
      expect(within(screen.getByRole('region', { name: `${level}: variables from sync` })).getByText('9007199254740995')).toBeInTheDocument();
    }
  });
});
