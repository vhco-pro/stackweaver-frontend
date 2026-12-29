// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The refresh requirement in an inventory's edit form. The form offers it only when the inventory the
// page loaded carries `require-refresh`, whatever its value, and sends it only when the switch changed.
// The API client is the only thing replaced, so the tests read the body that would go out.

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

function mockInventory(attributes: Record<string, unknown>, type = 'static') {
  const document = {
    data: {
      id: 'inv-1',
      type: 'ansible-inventories',
      attributes: {
        name: 'cloud', 'inventory-type': type, 'vcs-connection-id': 'conn-1', 'vcs-repository': 'acme/inventory',
        'vcs-branch': 'main', 'inventory-path': 'azure_rm.yml', 'last-sync-status': 'successful', ...attributes,
      },
    },
  };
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

/** The attributes of the last PATCH the form sent, as they go over the wire. */
async function savedAttributes(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement) {
  await user.click(within(dialog).getByRole('button', { name: /Save Changes/ }));
  await waitFor(() => { expect(patch).toHaveBeenCalled(); });
  const [path, body] = patch.mock.calls[patch.mock.calls.length - 1];
  expect(path).toBe('/ansible/inventories/inv-1');
  return (JSON.parse(JSON.stringify(body)) as { data: { attributes: Record<string, unknown> } }).data.attributes;
}

const NAME = 'Require a successful refresh for jobs';

describe('InventoryDetail refresh requirement', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it.each(['static', 'dynamic', 'vcs', 'constructed'])('offers the switch for a %s inventory, with what it does', async (type) => {
    mockInventory({ 'require-refresh': false }, type);
    const { dialog } = await openEditForm();
    const toggle = within(dialog).getByRole('switch', { name: NAME });
    expect(toggle).not.toBeChecked();
    expect(toggle).toHaveAccessibleDescription(
      'A job fails instead of running on stored hosts when a refresh before it fails, is canceled or does not finish.');
  });

  it('sends true when it is turned on, and an explicit false when it is turned off again', async () => {
    mockInventory({ 'require-refresh': false });
    const first = await openEditForm();
    await first.user.click(within(first.dialog).getByRole('switch', { name: NAME }));
    // The page reloads the inventory after the save.
    mockInventory({ 'require-refresh': true });
    expect(await savedAttributes(first.user, first.dialog)).toHaveProperty('require-refresh', true);
    await waitFor(() => { expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); });

    patch.mockClear();
    await first.user.click(screen.getByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit Inventory' });
    const toggle = within(dialog).getByRole('switch', { name: NAME });
    expect(toggle).toBeChecked();
    await first.user.click(toggle);
    expect(await savedAttributes(first.user, dialog)).toHaveProperty('require-refresh', false);
  });

  it.each([true, false])('sends no member with an edit of the description while the setting is %s', async (stored) => {
    mockInventory({ 'require-refresh': stored });
    const { user, dialog } = await openEditForm();
    await user.type(within(dialog).getByLabelText('Description'), 'edited');
    const saved = await savedAttributes(user, dialog);
    expect(saved).toHaveProperty('description', 'edited');
    expect(saved).not.toHaveProperty('require-refresh');
  });

  it('sends no member when the switch ends where it was', async () => {
    mockInventory({ 'require-refresh': true });
    const { user, dialog } = await openEditForm();
    const toggle = within(dialog).getByRole('switch', { name: NAME });
    await user.click(toggle);
    await user.click(toggle);
    await user.type(within(dialog).getByLabelText('Description'), 'fleet');
    expect(await savedAttributes(user, dialog)).not.toHaveProperty('require-refresh');
  });

  it('offers and sends nothing for an API without the setting', async () => {
    mockInventory({});
    const { user, dialog } = await openEditForm();
    expect(within(dialog).queryByRole('switch', { name: NAME })).not.toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Description'), 'fleet');
    expect(await savedAttributes(user, dialog)).not.toHaveProperty('require-refresh');
  });

  it.each([[true, 1], [false, 0], [undefined, 0]])('shows the requirement on the page when it is %s: %i', async (stored, shown) => {
    mockInventory(stored === undefined ? {} : { 'require-refresh': stored });
    await openEditForm();
    expect(screen.queryAllByText('Refresh required')).toHaveLength(shown);
  });
});
