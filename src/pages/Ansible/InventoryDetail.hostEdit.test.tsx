// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Pins what the host edit dialog sends and how it recovers (#1165, D5): only the fields the person
// changed, nothing for an unchanged form, and after a save without a response it reopens from what
// is stored, closes when the host is gone, or closes with an error when it cannot read it back.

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
} from '@/api/ansible';
import { vcsConnectionsApi, azureOIDCConfigApi, permissionsApi, organizationsApi, type EffectivePermissions } from '@/api/client';
import { toast } from '@/lib/toast';
import InventoryDetail from './InventoryDetail';

vi.mock('@/api/ansible', () => ({
  ansibleInventoriesApi: { get: vi.fn(), list: vi.fn() },
  ansibleHostsApi: { list: vi.fn(), get: vi.fn(), create: vi.fn(), update: vi.fn(), addToGroup: vi.fn(), removeFromGroup: vi.fn() },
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

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const page = (data: unknown[]) => ({ data, meta: { pagination: { 'total-count': data.length, 'total-pages': 1 } } });

const hostResource = (hostname: string, groupIds: string[] = []) => ({
  id: 'host-1',
  type: 'ansible-hosts',
  attributes: { name: 'web1', hostname, port: 22, enabled: true, description: '' },
  relationships: { groups: { data: groupIds.map((id) => ({ id, type: 'ansible-groups' })) } },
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
    vi.mocked(organizationsApi.get).mockResolvedValue({ id: 'acme', name: 'acme', default_project_id: 'prj-default', created_at: '', updated_at: '' });
  });

  it('shows cloud host variables as literal text from the display attribute', async () => {
    const literal = '<b data-cloud-tag="true">{{ item }}</b>';
    const vault = { __ansible_vault: '$ANSIBLE_VAULT;1.1;AES256\n6162' };
    const host = hostResource('10.0.0.5');
    vi.mocked(ansibleInventoriesApi.get).mockResolvedValue({
      data: { id: 'inv-1', type: 'ansible-inventories', attributes: { name: 'cloud-inventory', 'inventory-type': 'dynamic' } },
    });
    vi.mocked(ansibleHostsApi.list).mockResolvedValue(page([{
      ...host,
      attributes: {
        ...host.attributes,
        variables: { tag: { __ansible_unsafe: literal }, vault, raw_only: 'hidden legacy value' },
        'variables-display': { tag: literal, nested: '[{"secret":"Vault-encrypted","id":9007199254740993}]' },
      },
    }]) as never);

    renderPage();
    await userEvent.setup().click(await screen.findByRole('tab', { name: /Hosts/ }));
    const variables = within(await screen.findByRole('region', { name: 'web1: variables' }));
    expect(variables.getByText(literal)).toBeInTheDocument();
    expect(variables.queryByText('{{ item }}', { exact: true })).not.toBeInTheDocument();
    expect(variables.getByText('[{"secret":"Vault-encrypted","id":9007199254740993}]')).toBeInTheDocument();
    expect(screen.queryByText(/ANSIBLE_VAULT|hidden legacy value/)).not.toBeInTheDocument();
  });

  it('shows no variable panel when the display attribute is absent', async () => {
    const host = hostResource('10.0.0.5');
    vi.mocked(ansibleHostsApi.list).mockResolvedValue(page([{
      ...host,
      attributes: { ...host.attributes, variables: { private: 'legacy value' } },
    }]) as never);

    renderPage();
    await screen.findByText('web1');
    expect(screen.queryByRole('region', { name: 'web1: variables' })).not.toBeInTheDocument();
    expect(screen.queryByText('legacy value')).not.toBeInTheDocument();
  });

  it('lets a reader click a host variable without opening the editor', async () => {
    const user = userEvent.setup();
    const host = hostResource('10.0.0.5');
    vi.mocked(ansibleHostsApi.list).mockResolvedValue(page([{
      ...host,
      attributes: { ...host.attributes, 'variables-display': { id: '9007199254740993' } },
    }]) as never);

    renderPage();
    await user.click(await screen.findByText('9007199254740993'));
    expect(screen.queryByRole('dialog', { name: 'Edit Host' })).not.toBeInTheDocument();
    await openEditor(user);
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

  // Membership is not a host attribute (#346): the dialog shows the inventory's groups as toggle
  // chips and a save sends one membership request per group joined or left, never group_ids.
  describe('groups', () => {
    const groupResource = (id: string, name: string, hostIds: string[]) => ({
      id,
      type: 'ansible-groups',
      attributes: { name },
      relationships: { hosts: { data: hostIds.map((h) => ({ id: h, type: 'ansible-hosts' })) } },
    });

    beforeEach(() => {
      vi.mocked(ansibleGroupsApi.list).mockResolvedValue(page([
        groupResource('group-web', 'webservers', ['host-1']),
        groupResource('group-db', 'databases', []),
      ]) as never);
      vi.mocked(ansibleHostsApi.addToGroup).mockResolvedValue(undefined);
      vi.mocked(ansibleHostsApi.removeFromGroup).mockResolvedValue(undefined);
    });

    const chip = (name: string) => within(screen.getByRole('group', { name: 'Host groups' })).getByRole('button', { name });

    it('opens with the host\'s groups selected', async () => {
      const user = userEvent.setup();
      renderPage();
      await openEditor(user);
      expect(chip('webservers')).toHaveAttribute('aria-pressed', 'true');
      expect(chip('databases')).toHaveAttribute('aria-pressed', 'false');
    });

    it('joins and leaves groups through the membership routes and sends no host update', async () => {
      const user = userEvent.setup();
      renderPage();
      await openEditor(user);
      await user.click(chip('databases'));
      await user.click(chip('webservers'));
      await user.click(screen.getByRole('button', { name: /Save Changes/ }));
      await waitFor(() => { expect(screen.queryByText('Edit Host')).not.toBeInTheDocument(); });
      expect(ansibleHostsApi.addToGroup).toHaveBeenCalledWith('host-1', 'group-db');
      expect(ansibleHostsApi.removeFromGroup).toHaveBeenCalledWith('host-1', 'group-web');
      expect(ansibleHostsApi.update).not.toHaveBeenCalled();
    });

    const busy = () => Object.assign(new Error('The inventory is busy.'), { status: 409 });
    const hostGroups = () => screen.getByRole('alert');

    it('reopens from the stored host when a membership change fails after the fields were saved', async () => {
      const user = userEvent.setup();
      vi.mocked(ansibleHostsApi.update).mockResolvedValue({ data: hostResource('10.0.0.5') });
      vi.mocked(ansibleHostsApi.addToGroup).mockRejectedValue(busy());
      vi.mocked(ansibleHostsApi.get).mockResolvedValue({ data: hostResource('10.0.0.5') });
      renderPage();
      await openEditor(user);
      await user.type(screen.getByLabelText(/Description/), 'edited');
      await user.click(chip('databases'));
      await user.click(screen.getByRole('button', { name: /Save Changes/ }));
      await waitFor(() => { expect(toast.warning).toHaveBeenCalled(); });
      expect(ansibleHostsApi.get).toHaveBeenCalledWith('host-1');
      // The stored host is in no group, which is what the reopened dialog shows.
      expect(chip('databases')).toHaveAttribute('aria-pressed', 'false');
      expect(chip('webservers')).toHaveAttribute('aria-pressed', 'false');
      expect(hostGroups()).toHaveTextContent('Could not add the host to databases: The inventory is busy.');
    });

    it('names the removal that failed after an add, shows both groups and lets it be tried again', async () => {
      const user = userEvent.setup();
      vi.mocked(ansibleHostsApi.removeFromGroup).mockRejectedValueOnce(busy());
      vi.mocked(ansibleHostsApi.get).mockResolvedValue({ data: hostResource('10.0.0.5', ['group-web', 'group-db']) });
      renderPage();
      await openEditor(user);
      await user.click(chip('databases'));
      await user.click(chip('webservers'));
      await user.click(screen.getByRole('button', { name: /Save Changes/ }));
      await waitFor(() => { expect(hostGroups()).toHaveTextContent('Could not remove the host from webservers: The inventory is busy.'); });
      expect(hostGroups()).not.toHaveTextContent('Also not changed');
      expect(chip('databases')).toHaveAttribute('aria-pressed', 'true');
      expect(chip('webservers')).toHaveAttribute('aria-pressed', 'true');

      await user.click(chip('webservers'));
      expect(screen.queryByRole('alert')).toBeNull();
      await user.click(screen.getByRole('button', { name: /Save Changes/ }));
      await waitFor(() => { expect(screen.queryByText('Edit Host')).not.toBeInTheDocument(); });
      expect(ansibleHostsApi.addToGroup).toHaveBeenCalledTimes(1);
      expect(ansibleHostsApi.removeFromGroup).toHaveBeenCalledTimes(2);
    });

    it('keeps the choice when the first membership change is refused, and names what was not tried', async () => {
      const user = userEvent.setup();
      vi.mocked(ansibleHostsApi.addToGroup).mockRejectedValue(busy());
      renderPage();
      await openEditor(user);
      await user.click(chip('databases'));
      await user.click(chip('webservers'));
      await user.click(screen.getByRole('button', { name: /Save Changes/ }));
      await waitFor(() => {
        expect(hostGroups()).toHaveTextContent('Could not add the host to databases: The inventory is busy. Also not changed: webservers.');
      });
      expect(chip('databases')).toHaveAttribute('aria-pressed', 'true');
      expect(chip('webservers')).toHaveAttribute('aria-pressed', 'false');
      expect(ansibleHostsApi.get).not.toHaveBeenCalled();
    });

    it('reports no failed group when the lost answer was to a change that is stored', async () => {
      const user = userEvent.setup();
      vi.mocked(ansibleHostsApi.addToGroup).mockRejectedValue(new Error('Failed to fetch'));
      vi.mocked(ansibleHostsApi.get).mockResolvedValue({ data: hostResource('10.0.0.5', ['group-web', 'group-db']) });
      renderPage();
      await openEditor(user);
      await user.click(chip('databases'));
      await user.click(screen.getByRole('button', { name: /Save Changes/ }));
      await waitFor(() => { expect(toast.warning).toHaveBeenCalled(); });
      expect(chip('databases')).toHaveAttribute('aria-pressed', 'true');
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('names the group a new host could not join and the one it did', async () => {
      const user = userEvent.setup();
      vi.mocked(ansibleHostsApi.create).mockResolvedValue({
        data: { ...hostResource('10.0.0.7'), id: 'host-9', attributes: { name: 'db01', hostname: '10.0.0.7' } },
      });
      vi.mocked(ansibleHostsApi.addToGroup).mockResolvedValueOnce(undefined).mockRejectedValueOnce(busy());
      renderPage();
      await screen.findByText('web1');
      await user.click(screen.getByRole('button', { name: 'Add Host' }));
      const dialog = within(await screen.findByRole('dialog'));
      await user.type(dialog.getByLabelText(/Hostname/), '10.0.0.7');
      await user.click(chip('webservers'));
      await user.click(chip('databases'));
      await user.click(dialog.getByRole('button', { name: 'Add Host' }));
      await waitFor(() => { expect(toast.warning).toHaveBeenCalledTimes(1); });
      expect(toast.warning).toHaveBeenCalledWith(
        'Host db01 was added to webservers. Could not add the host to databases: The inventory is busy. Edit the host to check its groups and try again.',
      );
      expect(ansibleHostsApi.create).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });
});
