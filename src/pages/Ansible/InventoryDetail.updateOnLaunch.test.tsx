// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// Update on launch in the edit form of a VCS inventory. The form offers it only when the inventory
// the page loaded carries `update-on-launch`, whatever its value: an API without the setting returns
// no such member, and the form then looks and saves as if the setting did not exist. The API client
// is the only thing replaced, so the tests read the body that would go out.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import InventoryDetail from './InventoryDetail';

const { get, patch } = vi.hoisted(() => ({
  get: vi.fn<(path: string) => Promise<unknown>>(),
  patch: vi.fn<(path: string, body: unknown) => Promise<unknown>>(),
}));

vi.mock('@/api/client', () => ({
  apiClient: { get, patch },
  vcsConnectionsApi: { list: vi.fn().mockResolvedValue([]) },
  azureOIDCConfigApi: { list: vi.fn().mockResolvedValue({ data: [] }) },
  permissionsApi: { getEffective: vi.fn().mockResolvedValue({}) },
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

function inventoryDocument(attributes: Record<string, unknown>, type = 'vcs') {
  return {
    data: {
      id: 'inv-1',
      type: 'ansible-inventories',
      attributes: {
        name: 'cloud', 'inventory-type': type, 'vcs-connection-id': 'conn-1', 'vcs-repository': 'acme/inventory',
        'vcs-branch': 'main', 'inventory-path': 'azure_rm.yml', 'last-sync-status': 'successful', ...attributes,
      },
    },
  };
}

function mockInventory(attributes: Record<string, unknown>, type = 'vcs') {
  const document = inventoryDocument(attributes, type);
  get.mockImplementation((path) =>
    Promise.resolve(path === '/ansible/inventories/inv-1' ? document : { data: [], meta: { pagination: { 'total-count': 0, 'total-pages': 1 } } }));
  patch.mockResolvedValue(document);
}

async function openEditForm() {
  const user = userEvent.setup();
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
  await user.click(await screen.findByRole('button', { name: 'Edit' }));
  const dialog = await screen.findByRole('dialog', { name: 'Edit Inventory' });
  return { user, dialog };
}

/** The attributes of the one PATCH the form sent, as they go over the wire. */
async function savedAttributes(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement) {
  await user.click(within(dialog).getByRole('button', { name: /Save Changes/ }));
  await waitFor(() => { expect(patch).toHaveBeenCalledTimes(1); });
  const [path, body] = patch.mock.calls[0];
  expect(path).toBe('/ansible/inventories/inv-1');
  return (JSON.parse(JSON.stringify(body)) as { data: { attributes: Record<string, unknown> } }).data.attributes;
}

describe('InventoryDetail update on launch', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('shows the switch and a disabled timeout when the API reports the setting as off', async () => {
    mockInventory({ 'update-on-launch': false, 'update-cache-timeout': 0 });
    const { dialog } = await openEditForm();
    expect(within(dialog).getByRole('switch', { name: 'Update on launch (sync before each job run)' })).not.toBeChecked();
    const timeout = within(dialog).getByRole('spinbutton', { name: 'Cache timeout (seconds)' });
    expect(timeout).toBeDisabled();
    expect(timeout).toHaveAccessibleDescription(
      '0 reuses no finished sync. A higher value lets jobs reuse a successful sync that is at most this old. A sync that is already running is always shared.');
  });

  it('saves the switch and the timeout', async () => {
    mockInventory({ 'update-on-launch': false, 'update-cache-timeout': 0 });
    const { user, dialog } = await openEditForm();
    await user.click(within(dialog).getByRole('switch', { name: /Update on launch/ }));
    const timeout = within(dialog).getByRole('spinbutton', { name: 'Cache timeout (seconds)' });
    expect(timeout).toBeEnabled();
    await user.clear(timeout);
    await user.type(timeout, '300');
    expect(await savedAttributes(user, dialog)).toMatchObject({ 'update-on-launch': true, 'update-cache-timeout': 300 });
  });

  it('shows the stored values and saves turning the setting off', async () => {
    mockInventory({ 'update-on-launch': true, 'update-cache-timeout': 600 });
    const { user, dialog } = await openEditForm();
    const toggle = within(dialog).getByRole('switch', { name: /Update on launch/ });
    expect(toggle).toBeChecked();
    expect(within(dialog).getByRole('spinbutton', { name: 'Cache timeout (seconds)' })).toHaveValue(600);
    await user.click(toggle);
    const saved = await savedAttributes(user, dialog);
    expect(saved).toHaveProperty('update-on-launch', false);
    expect(saved).not.toHaveProperty('update-cache-timeout');
  });

  it('sends neither setting when the user edited something else', async () => {
    mockInventory({ 'update-on-launch': true, 'update-cache-timeout': 600 });
    const { user, dialog } = await openEditForm();
    await user.type(within(dialog).getByLabelText('Name'), '-eu');
    const saved = await savedAttributes(user, dialog);
    expect(saved).toHaveProperty('name', 'cloud-eu');
    expect(saved).not.toHaveProperty('update-on-launch');
    expect(saved).not.toHaveProperty('update-cache-timeout');
  });

  it('shows the saved values again when the refetch after the save fails', async () => {
    mockInventory({ 'update-on-launch': false, 'update-cache-timeout': 0 });
    const { user, dialog } = await openEditForm();
    await user.click(within(dialog).getByRole('switch', { name: /Update on launch/ }));
    const timeout = within(dialog).getByRole('spinbutton', { name: 'Cache timeout (seconds)' });
    await user.clear(timeout);
    await user.type(timeout, '300');
    patch.mockResolvedValue(inventoryDocument({ 'update-on-launch': true, 'update-cache-timeout': 300 }));
    get.mockRejectedValue(new Error('the network is down'));
    await savedAttributes(user, dialog);
    await waitFor(() => { expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); });

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const reopened = await screen.findByRole('dialog', { name: 'Edit Inventory' });
    expect(within(reopened).getByRole('switch', { name: /Update on launch/ })).toBeChecked();
    expect(within(reopened).getByRole('spinbutton', { name: 'Cache timeout (seconds)' })).toHaveValue(300);
  });

  it.each([
    ['an API without the setting', {}, 'vcs'],
    ['an inventory of another type', { 'update-on-launch': false, 'update-cache-timeout': 0 }, 'static'],
  ])('offers and sends nothing for %s', async (_, attributes, type) => {
    mockInventory(attributes, type);
    const { user, dialog } = await openEditForm();
    expect(within(dialog).queryByRole('switch')).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/Cache timeout/)).not.toBeInTheDocument();
    const saved = await savedAttributes(user, dialog);
    expect(saved).toHaveProperty('name', 'cloud');
    expect(saved).not.toHaveProperty('update-on-launch');
    expect(saved).not.toHaveProperty('update-cache-timeout');
  });
});
