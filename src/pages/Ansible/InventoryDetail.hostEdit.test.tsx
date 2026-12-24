// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// Pins what the host edit dialog sends and how it recovers (#1165, D5): only the fields the person
// changed, nothing for an unchanged form, and after a save without a response it reopens from what
// is stored, closes when the host is gone, or closes with an error when it cannot read it back.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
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
import { vcsConnectionsApi, azureOIDCConfigApi, permissionsApi, projectsApi, type EffectivePermissions } from '@/api/client';
import { toast } from '@/lib/toast';
import InventoryDetail from './InventoryDetail';

vi.mock('@/api/ansible', () => ({
  ansibleInventoriesApi: { get: vi.fn(), list: vi.fn() },
  ansibleHostsApi: { list: vi.fn(), get: vi.fn(), update: vi.fn() },
  ansibleGroupsApi: { list: vi.fn() },
  ansibleInventorySourcesApi: { list: vi.fn() },
  ansibleCredentialsApi: { list: vi.fn() },
}));

vi.mock('@/api/client', () => ({
  vcsConnectionsApi: { list: vi.fn() },
  azureOIDCConfigApi: { list: vi.fn() },
  permissionsApi: { getEffective: vi.fn() },
  projectsApi: { get: vi.fn() },
}));

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const page = (data: unknown[]) => ({ data, meta: { pagination: { 'total-count': data.length, 'total-pages': 1 } } });

const hostResource = (hostname: string) => ({
  id: 'host-1',
  type: 'ansible-hosts',
  attributes: { name: 'web1', hostname, port: 22, enabled: true, description: '' },
  relationships: { groups: { data: [] } },
});

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/ansible/inventories/inv-1']}>
        <Routes>
          <Route path="/app/:orgName/ansible/inventories/:inventoryId" element={<InventoryDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function openEditor(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByText('web1'));
  expect(await screen.findByText('Edit Host')).toBeInTheDocument();
}

describe('InventoryDetail host editor', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(ansibleInventoriesApi.get).mockResolvedValue({
      data: { id: 'inv-1', type: 'ansible-inventories', attributes: { name: 'static-inventory', 'inventory-type': 'static' } },
    });
    vi.mocked(ansibleInventoriesApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleHostsApi.list).mockResolvedValue(page([hostResource('10.0.0.5')]) as never);
    vi.mocked(ansibleGroupsApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleInventorySourcesApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleCredentialsApi.list).mockResolvedValue({ data: [] });
    vi.mocked(vcsConnectionsApi.list).mockResolvedValue([] as never);
    vi.mocked(azureOIDCConfigApi.list).mockResolvedValue({ data: [] });
    vi.mocked(permissionsApi.getEffective).mockResolvedValue({} as EffectivePermissions);
    vi.mocked(projectsApi.get).mockResolvedValue({ id: 'prj-default', name: 'default' } as Awaited<ReturnType<typeof projectsApi.get>>);
  });

  it('sends only the description when only the description changed', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleHostsApi.update).mockResolvedValue({ data: hostResource('10.0.0.5') });
    renderPage();
    await openEditor(user);
    await user.type(screen.getByLabelText(/Description/), 'edited');
    await user.click(screen.getByRole('button', { name: /Save Changes/ }));
    await waitFor(() => { expect(ansibleHostsApi.update).toHaveBeenCalledWith('host-1', { description: 'edited' }); });
  });

  it('sends nothing for an unchanged form', async () => {
    const user = userEvent.setup();
    renderPage();
    await openEditor(user);
    await user.click(screen.getByRole('button', { name: /Save Changes/ }));
    await waitFor(() => { expect(screen.queryByText('Edit Host')).not.toBeInTheDocument(); });
    expect(ansibleHostsApi.update).not.toHaveBeenCalled();
  });

  it('reopens from the stored host after a save without a response', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleHostsApi.update).mockRejectedValue(new Error('Failed to fetch'));
    vi.mocked(ansibleHostsApi.get).mockResolvedValue({ data: hostResource('10.0.0.9') });
    renderPage();
    await openEditor(user);
    await user.type(screen.getByLabelText(/Description/), 'edited');
    await user.click(screen.getByRole('button', { name: /Save Changes/ }));
    await waitFor(() => { expect(toast.warning).toHaveBeenCalled(); });
    expect(screen.getByDisplayValue('10.0.0.9')).toBeInTheDocument();
  });

  it('closes and says the host is gone when reading it back answers 404', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleHostsApi.update).mockRejectedValue(new Error('Failed to fetch'));
    vi.mocked(ansibleHostsApi.get).mockRejectedValue(Object.assign(new Error('Host not found'), { status: 404 }));
    renderPage();
    await openEditor(user);
    await user.type(screen.getByLabelText(/Description/), 'edited');
    await user.click(screen.getByRole('button', { name: /Save Changes/ }));
    await waitFor(() => { expect(toast.error).toHaveBeenCalledWith('This host no longer exists'); });
    expect(screen.queryByText('Edit Host')).not.toBeInTheDocument();
  });

  it('closes with an error when the host cannot be read back', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleHostsApi.update).mockRejectedValue(new Error('Failed to fetch'));
    vi.mocked(ansibleHostsApi.get).mockRejectedValue(new Error('Failed to fetch'));
    renderPage();
    await openEditor(user);
    await user.type(screen.getByLabelText(/Description/), 'edited');
    await user.click(screen.getByRole('button', { name: /Save Changes/ }));
    await waitFor(() => { expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('could not be read back')); });
    expect(screen.queryByText('Edit Host')).not.toBeInTheDocument();
  });

  // A 5xx answer may come after the write committed, so it takes the same recovery as a lost
  // response, and the list is refetched explicitly: an idle inventory does not poll (#1165, D5,
  // R-5 F-03).
  describe('after a 500 answer', () => {
    const answered500 = () => Object.assign(new Error('Failed to update host'), { status: 500 });

    it('reopens from the stored host and refetches the list', async () => {
      const user = userEvent.setup();
      vi.mocked(ansibleHostsApi.update).mockRejectedValue(answered500());
      vi.mocked(ansibleHostsApi.get).mockResolvedValue({ data: hostResource('10.0.0.9') });
      renderPage();
      await openEditor(user);
      const listCalls = vi.mocked(ansibleHostsApi.list).mock.calls.length;
      await user.type(screen.getByLabelText(/Description/), 'edited');
      await user.click(screen.getByRole('button', { name: /Save Changes/ }));
      await waitFor(() => { expect(toast.warning).toHaveBeenCalled(); });
      expect(screen.getByDisplayValue('10.0.0.9')).toBeInTheDocument();
      await waitFor(() => { expect(vi.mocked(ansibleHostsApi.list).mock.calls.length).toBeGreaterThan(listCalls); });
    });

    it('closes and says the host is gone when reading it back answers 404', async () => {
      const user = userEvent.setup();
      vi.mocked(ansibleHostsApi.update).mockRejectedValue(answered500());
      vi.mocked(ansibleHostsApi.get).mockRejectedValue(Object.assign(new Error('Host not found'), { status: 404 }));
      renderPage();
      await openEditor(user);
      await user.type(screen.getByLabelText(/Description/), 'edited');
      await user.click(screen.getByRole('button', { name: /Save Changes/ }));
      await waitFor(() => { expect(toast.error).toHaveBeenCalledWith('This host no longer exists'); });
      expect(screen.queryByText('Edit Host')).not.toBeInTheDocument();
    });

    it('closes with an error and refetches the list when the host cannot be read back', async () => {
      const user = userEvent.setup();
      vi.mocked(ansibleHostsApi.update).mockRejectedValue(answered500());
      vi.mocked(ansibleHostsApi.get).mockRejectedValue(new Error('Failed to fetch'));
      renderPage();
      await openEditor(user);
      const listCalls = vi.mocked(ansibleHostsApi.list).mock.calls.length;
      await user.type(screen.getByLabelText(/Description/), 'edited');
      await user.click(screen.getByRole('button', { name: /Save Changes/ }));
      await waitFor(() => { expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('could not be read back')); });
      expect(screen.queryByText('Edit Host')).not.toBeInTheDocument();
      await waitFor(() => { expect(vi.mocked(ansibleHostsApi.list).mock.calls.length).toBeGreaterThan(listCalls); });
    });
  });

  // A save or its recovery that finishes after the person dismissed the editor and opened another
  // host acts on neither dialog; the list is still refetched (#1165, D5, R-6 F-01).
  it('leaves a newer dialog alone when an earlier save resolves late', async () => {
    const user = userEvent.setup();
    let failSave: (err: unknown) => void = () => undefined;
    vi.mocked(ansibleHostsApi.update).mockImplementation(() => new Promise((_, reject) => { failSave = reject; }));
    vi.mocked(ansibleHostsApi.get).mockResolvedValue({ data: hostResource('10.0.0.9') });
    vi.mocked(ansibleHostsApi.list).mockResolvedValue(page([hostResource('10.0.0.5'), { ...hostResource('10.0.0.6'), id: 'host-2', attributes: { name: 'web2', hostname: '10.0.0.6', port: 22, enabled: true, description: '' } }]) as never);
    renderPage();
    await openEditor(user);
    await user.type(screen.getByLabelText(/Description/), 'edited');
    await user.click(screen.getByRole('button', { name: /Save Changes/ }));
    await user.keyboard('{Escape}');
    await waitFor(() => { expect(screen.queryByText('Edit Host')).not.toBeInTheDocument(); });
    await user.click(await screen.findByText('web2'));
    expect(await screen.findByDisplayValue('10.0.0.6')).toBeInTheDocument();
    const listCalls = vi.mocked(ansibleHostsApi.list).mock.calls.length;
    failSave(new Error('Failed to fetch'));
    await waitFor(() => { expect(vi.mocked(ansibleHostsApi.list).mock.calls.length).toBeGreaterThan(listCalls); });
    expect(screen.getByDisplayValue('10.0.0.6')).toBeInTheDocument();
    expect(screen.queryByDisplayValue('10.0.0.9')).not.toBeInTheDocument();
    expect(toast.warning).not.toHaveBeenCalled();
  });
});
