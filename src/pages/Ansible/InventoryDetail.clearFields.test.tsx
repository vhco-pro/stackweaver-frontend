// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ansibleCredentialsApi, ansibleGroupsApi, ansibleHostsApi, ansibleInventoriesApi, ansibleInventorySourcesApi } from '@/api/ansible';
import { azureOIDCConfigApi, permissionsApi, vcsConnectionsApi, type EffectivePermissions } from '@/api/client';
import { toast } from '@/lib/toast';
import InventoryDetail from './InventoryDetail';

vi.mock('@/api/ansible', () => ({
  ansibleInventoriesApi: { get: vi.fn(), list: vi.fn(), update: vi.fn() },
  ansibleHostsApi: { list: vi.fn() },
  ansibleGroupsApi: { list: vi.fn() },
  ansibleInventorySourcesApi: { list: vi.fn(), update: vi.fn() },
  ansibleCredentialsApi: { list: vi.fn() },
}));
vi.mock('@/api/client', () => ({
  vcsConnectionsApi: { list: vi.fn() },
  azureOIDCConfigApi: { list: vi.fn() },
  permissionsApi: { getEffective: vi.fn() },
}));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const page = (data: unknown[]) => ({ data, meta: { pagination: { 'total-count': data.length, 'total-pages': 1 } } }) as never;
const inventory = { id: 'inv-1', type: 'ansible-inventories', attributes: { name: 'cloud', description: 'old text', 'inventory-type': 'dynamic' } };
const source = (type: string, config: Record<string, unknown> = {}) => ({
  id: 'src-1',
  type: 'inventory-sources',
  attributes: { name: 'hosts', description: '', 'source-type': type, enabled: true, config, 'credential-id': 'cred-1' },
  relationships: { credential: { data: { id: 'cred-1', type: 'credentials' } } },
});

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/app/acme/ansible/inventories/inv-1']}>
        <Routes><Route path="/app/:orgName/ansible/inventories/:inventoryId" element={<InventoryDetail />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

async function openSourceEdit() {
  const user = renderPage();
  await user.click(await screen.findByRole('tab', { name: /Sources/ }));
  const card = (await screen.findByText('hosts')).closest('.group') as HTMLElement;
  await user.click(within(card).getAllByRole('button').at(-1)!);
  await user.click(await screen.findByRole('menuitem', { name: 'Edit' }));
  return { user, dialog: within(await screen.findByRole('dialog')) };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(ansibleInventoriesApi.get).mockResolvedValue({ data: inventory });
  vi.mocked(ansibleInventoriesApi.update).mockResolvedValue({ data: inventory });
  vi.mocked(ansibleInventoriesApi.list).mockResolvedValue(page([]));
  vi.mocked(ansibleHostsApi.list).mockResolvedValue(page([]));
  vi.mocked(ansibleGroupsApi.list).mockResolvedValue(page([]));
  vi.mocked(vcsConnectionsApi.list).mockResolvedValue([] as never);
  vi.mocked(azureOIDCConfigApi.list).mockResolvedValue({ data: [] });
  vi.mocked(permissionsApi.getEffective).mockResolvedValue({} as EffectivePermissions);
});

describe('InventoryDetail: cleared fields', { timeout: 15_000 }, () => {
  it('detaches the credential of an AWS source set to None', async () => {
    vi.mocked(ansibleInventorySourcesApi.list).mockResolvedValue(page([source('aws')]));
    vi.mocked(ansibleInventorySourcesApi.update).mockResolvedValue({ data: source('aws') });
    vi.mocked(ansibleCredentialsApi.list).mockResolvedValue({
      data: [{ id: 'cred-1', type: 'credentials', attributes: { name: 'cloud-login', 'credential-type': 'aws' } }],
    });
    const { user, dialog } = await openSourceEdit();
    await user.click(dialog.getByRole('combobox', { name: 'Cloud Credential' }));
    await user.click(await screen.findByRole('option', { name: /^None/ }));
    await user.click(dialog.getByRole('button', { name: /Save/ }));
    await waitFor(() => { expect(ansibleInventorySourcesApi.update).toHaveBeenCalledWith('src-1', { credential_id: '' }); });
  });

  it('requires a credential in Azure credential mode', async () => {
    const stored = source('azure', { auth_method: 'credential' });
    vi.mocked(ansibleInventorySourcesApi.list).mockResolvedValue(page([{
      ...stored, attributes: { ...stored.attributes, 'credential-id': '' }, relationships: {},
    }]));
    vi.mocked(ansibleInventorySourcesApi.update).mockResolvedValue({ data: stored });
    vi.mocked(ansibleCredentialsApi.list).mockResolvedValue({ data: [] });
    const { user, dialog } = await openSourceEdit();
    await user.type(dialog.getByRole('textbox', { name: 'Name *' }), '-renamed');
    await user.click(dialog.getByRole('button', { name: /Save/ }));
    expect(ansibleInventorySourcesApi.update).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('Choose an Azure credential');
  });

  it('offers no None option in Azure credential mode and detaches on switching to Managed Identity', async () => {
    const stored = source('azure', { auth_method: 'credential' });
    vi.mocked(ansibleInventorySourcesApi.list).mockResolvedValue(page([stored]));
    vi.mocked(ansibleInventorySourcesApi.update).mockResolvedValue({ data: stored });
    vi.mocked(ansibleCredentialsApi.list).mockResolvedValue({
      data: [{ id: 'cred-1', type: 'credentials', attributes: { name: 'cloud-login', 'credential-type': 'azure' } }],
    });
    const { user, dialog } = await openSourceEdit();
    await user.click(dialog.getByRole('combobox', { name: 'Cloud Credential' }));
    expect(await screen.findByRole('option', { name: 'cloud-login' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /^None/ })).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    await user.click(dialog.getByRole('combobox', { name: 'Authentication Method' }));
    await user.click(await screen.findByRole('option', { name: 'Managed Identity' }));
    await user.click(dialog.getByRole('button', { name: /Save/ }));
    await waitFor(() => {
      expect(ansibleInventorySourcesApi.update).toHaveBeenCalledWith('src-1', {
        config: { auth_method: 'managed_identity' }, credential_id: '',
      });
    });
  });

  it('does not offer None as the only credential when the credentials did not load', async () => {
    vi.mocked(ansibleInventorySourcesApi.list).mockResolvedValue(page([source('aws', {})]));
    vi.mocked(ansibleInventorySourcesApi.update).mockResolvedValue({ data: source('aws') });
    vi.mocked(ansibleCredentialsApi.list).mockRejectedValue(new Error('refused'));
    const user = renderPage();
    await user.click(await screen.findByRole('tab', { name: /Sources/ }));
    const card = (await screen.findByText('hosts')).closest('.group') as HTMLElement;
    await user.click(within(card).getAllByRole('button').at(-1)!);
    await user.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByRole('combobox', { name: 'Cloud Credential' })).toBeDisabled();
    expect(dialog.getByText(/credentials could not be loaded/i)).toBeInTheDocument();
  });

  it('sends the cleared description alone from the header', async () => {
    vi.mocked(ansibleInventorySourcesApi.list).mockResolvedValue(page([]));
    vi.mocked(ansibleCredentialsApi.list).mockResolvedValue({ data: [] });
    const user = renderPage();
    await user.click(await screen.findByText('old text'));
    await user.clear(screen.getByPlaceholderText('Add description'));
    await user.click(screen.getByRole('button', { name: 'Save description' }));
    await waitFor(() => { expect(ansibleInventoriesApi.update).toHaveBeenCalledWith('inv-1', { description: '' }); });
  });

  it('sends the cleared description alone from the edit dialog', async () => {
    vi.mocked(ansibleInventorySourcesApi.list).mockResolvedValue(page([]));
    vi.mocked(ansibleCredentialsApi.list).mockResolvedValue({ data: [] });
    const user = renderPage();
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.clear(dialog.getByLabelText('Description'));
    await user.click(dialog.getByRole('button', { name: /Save|Update/ }));
    await waitFor(() => { expect(ansibleInventoriesApi.update).toHaveBeenCalledWith('inv-1', { description: '' }); });
  });
});
