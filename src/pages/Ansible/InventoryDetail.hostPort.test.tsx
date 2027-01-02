// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Pins the optional SSH port of an inventory host on InventoryDetail (#1661):
// - A host without a port displays no ":22" in the host list.
// - A host with port 22 or 2222 displays ":22" or ":2222".
// - Add Host opens with an empty port field and a hint explaining that the credential's port or
//   Ansible's default applies; leaving it empty omits port (never sends 22).
// - Edit Host opens empty when port is null, clearing a set port sends { port: null }, and
//   out-of-range ports are refused inline before sending.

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
} from '@/api/ansible';
import { vcsConnectionsApi, azureOIDCConfigApi, permissionsApi, organizationsApi, type EffectivePermissions } from '@/api/client';
import InventoryDetail from './InventoryDetail';

vi.mock('@/api/ansible', () => ({
  ansibleInventoriesApi: { get: vi.fn(), list: vi.fn() },
  ansibleHostsApi: { list: vi.fn(), get: vi.fn(), create: vi.fn(), update: vi.fn() },
  ansibleGroupsApi: { list: vi.fn(), create: vi.fn() },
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

const makeHost = (id: string, name: string, hostname: string, port: number | null) => ({
  id,
  type: 'ansible-hosts',
  attributes: { name, hostname, port, enabled: true, description: '' },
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

describe('InventoryDetail optional host port', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(ansibleInventoriesApi.get).mockResolvedValue({
      data: { id: 'inv-1', type: 'ansible-inventories', attributes: { name: 'static-inventory', 'inventory-type': 'static' } },
    });
    vi.mocked(ansibleInventoriesApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleHostsApi.list).mockResolvedValue(
      page([
        makeHost('host-none', 'web-none', '10.0.0.1', null),
        makeHost('host-22', 'web-22', '10.0.0.2', 22),
        makeHost('host-2222', 'web-2222', '10.0.0.3', 2222),
      ]) as never,
    );
    vi.mocked(ansibleGroupsApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleInventorySourcesApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleCredentialsApi.list).mockResolvedValue({ data: [] });
    vi.mocked(vcsConnectionsApi.list).mockResolvedValue([] as never);
    vi.mocked(azureOIDCConfigApi.list).mockResolvedValue({ data: [] });
    vi.mocked(permissionsApi.getEffective).mockResolvedValue({} as EffectivePermissions);
    vi.mocked(organizationsApi.get).mockResolvedValue({ id: 'acme', name: 'acme', default_project_id: 'prj-default', created_at: '', updated_at: '' });
  });

  it('shows no port for a host without one, and shows explicit 22 and 2222', async () => {
    renderPage();
    expect(await screen.findByText('10.0.0.1')).toBeInTheDocument();
    expect(screen.queryByText('10.0.0.1:22')).not.toBeInTheDocument();
    expect(screen.getByText('10.0.0.2:22')).toBeInTheDocument();
    expect(screen.getByText('10.0.0.3:2222')).toBeInTheDocument();
  });

  it('opens Add Host with an empty port field and hint, and creates without a port when left empty', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleHostsApi.create).mockResolvedValue({ data: makeHost('host-new', 'web-new', '10.0.0.9', null) });
    renderPage();

    await user.click(await screen.findByRole('button', { name: /Add Host/i }));
    const dialog = await screen.findByRole('dialog');
    const portInput = within(dialog).getByLabelText(/SSH Port/i);
    expect(portInput).toHaveValue('');
    expect(within(dialog).getByText(/credential/i)).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText(/Hostname \/ IP/i), '10.0.0.9');
    await user.click(within(dialog).getByRole('button', { name: /^Add Host$/i }));

    await waitFor(() => {
      expect(ansibleHostsApi.create).toHaveBeenCalledWith(
        'inv-1',
        expect.objectContaining({ name: '10.0.0.9', hostname: '10.0.0.9', port: undefined }),
      );
    });
  });

  it('marks a long name in Add Host without submitting', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: /Add Host/i }));
    const dialog = within(await screen.findByRole('dialog'));
    const name = dialog.getByLabelText('Name', { exact: true });
    fireEvent.change(name, { target: { value: 'a'.repeat(256) } });
    await user.type(dialog.getByLabelText(/Hostname \/ IP/i), '192.0.2.10');
    await user.click(dialog.getByRole('button', { name: 'Add Host' }));

    expect(name).toHaveAccessibleDescription(expect.stringContaining('Name must be at most 255 characters.'));
    expect(ansibleHostsApi.create).not.toHaveBeenCalled();
  });

  it.each(['Add Host', 'Edit Host'])('marks a long hostname in %s without submitting', async (action) => {
    const user = userEvent.setup();
    renderPage();
    if (action === 'Add Host') {
      await user.click(await screen.findByRole('button', { name: /Add Host/i }));
      await user.type(within(await screen.findByRole('dialog')).getByLabelText('Name', { exact: true }), 'web');
    } else {
      await user.click(await screen.findByText('web-none'));
    }
    const dialog = within(await screen.findByRole('dialog'));
    const hostname = dialog.getByLabelText(/Hostname \/ IP/i);
    const submit = dialog.getByRole('button', { name: action === 'Add Host' ? 'Add Host' : 'Save Changes' });

    fireEvent.change(hostname, { target: { value: 'é'.repeat(256) } });

    expect(hostname).toHaveAccessibleDescription('Hostname / IP must be at most 255 characters.');
    expect(submit).toBeDisabled();
    await user.click(submit);
    expect(ansibleHostsApi.create).not.toHaveBeenCalled();
    expect(ansibleHostsApi.update).not.toHaveBeenCalled();

    fireEvent.change(hostname, { target: { value: 'é'.repeat(255) } });
    expect(submit).toBeEnabled();
  });

  it('marks a long group name without submitting', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('tab', { name: /Groups/i }));
    await user.click((await screen.findAllByRole('button', { name: 'Add Group' }))[0]);
    const dialog = within(await screen.findByRole('dialog'));
    const name = dialog.getByLabelText(/Name/);
    const submit = dialog.getByRole('button', { name: 'Add Group' });

    fireEvent.change(name, { target: { value: 'é'.repeat(256) } });

    expect(name).toHaveAccessibleDescription('Name must be at most 255 characters.');
    expect(submit).toBeDisabled();
    await user.click(submit);
    expect(ansibleGroupsApi.create).not.toHaveBeenCalled();

    fireEvent.change(name, { target: { value: 'é'.repeat(255) } });
    expect(submit).toBeEnabled();
  });

  it('refuses an out-of-range port in Add Host without calling the API', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: /Add Host/i }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Hostname \/ IP/i), '10.0.0.9');
    await user.type(within(dialog).getByLabelText(/SSH Port/i), '70000');
    await user.click(within(dialog).getByRole('button', { name: /^Add Host$/i }));

    expect(await within(dialog).findByText('Enter a port from 1 to 65535.')).toBeInTheDocument();
    expect(ansibleHostsApi.create).not.toHaveBeenCalled();
  });

  it('opens Edit Host empty when port is null, and sends null when a stored port is cleared', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleHostsApi.update).mockResolvedValue({ data: makeHost('host-22', 'web-22', '10.0.0.2', null) });
    renderPage();

    // Opening a host without a port shows an empty port input.
    await user.click(await screen.findByText('web-none'));
    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText(/SSH Port/i)).toHaveValue('');
    await user.click(within(dialog).getByRole('button', { name: /Cancel/i }));

    // Clearing port 22 sends { port: null }.
    await user.click(await screen.findByText('web-22'));
    dialog = await screen.findByRole('dialog');
    const portInput = within(dialog).getByLabelText(/SSH Port/i);
    expect(portInput).toHaveValue('22');
    await user.clear(portInput);
    await user.click(within(dialog).getByRole('button', { name: /Save Changes/i }));

    await waitFor(() => {
      expect(ansibleHostsApi.update).toHaveBeenCalledWith('host-22', { port: null });
    });
  });

  it('allows unrelated edits when an untouched legacy port is out of range, and still refuses an edited invalid port', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleHostsApi.list).mockResolvedValue(
      page([makeHost('host-legacy', 'web-legacy', '10.0.0.5', 0)]) as never,
    );
    vi.mocked(ansibleHostsApi.update).mockResolvedValue({ data: makeHost('host-legacy', 'web-legacy', '10.0.0.5', 0) });
    renderPage();

    await user.click(await screen.findByText('web-legacy'));
    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText(/SSH Port/i)).toHaveValue('0');
    await user.type(within(dialog).getByLabelText(/Description/i), 'updated note');
    await user.click(within(dialog).getByRole('button', { name: /Save Changes/i }));

    await waitFor(() => {
      expect(ansibleHostsApi.update).toHaveBeenCalledWith('host-legacy', { description: 'updated note' });
    });

    // Editing the port itself to an invalid value is still refused inline.
    vi.mocked(ansibleHostsApi.update).mockClear();
    await user.click(await screen.findByText('web-legacy'));
    dialog = await screen.findByRole('dialog');
    const portInput = within(dialog).getByLabelText(/SSH Port/i);
    await user.clear(portInput);
    await user.type(portInput, '70000');
    await user.click(within(dialog).getByRole('button', { name: /Save Changes/i }));

    expect(await within(dialog).findByText('Enter a port from 1 to 65535.')).toBeInTheDocument();
    expect(ansibleHostsApi.update).not.toHaveBeenCalled();
  });
});
