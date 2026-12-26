// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// The enabled switch of a dynamic inventory's host (#1627, D4): it names the source that decided the
// host, and asks before it changes what the next sync may decide again. An API without the
// enabled-by-source relationship leaves the row as it was.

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
  ansibleHostsApi: { list: vi.fn(), update: vi.fn() },
  ansibleGroupsApi: { list: vi.fn() },
  ansibleInventorySourcesApi: { list: vi.fn() },
  ansibleCredentialsApi: { list: vi.fn() },
  ansibleSchedulesApi: { list: vi.fn() },
}));

vi.mock('@/api/client', () => ({
  vcsConnectionsApi: { list: vi.fn() },
  azureOIDCConfigApi: { list: vi.fn() },
  permissionsApi: { getEffective: vi.fn() },
}));

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const page = (data: unknown[]) => ({ data, meta: { pagination: { 'total-count': data.length, 'total-pages': 1 } } });

const host = (enabled: boolean, relationships: Record<string, unknown>) => ({
  id: 'host-1',
  type: 'ansible-hosts',
  attributes: { name: 'web1', hostname: '10.0.0.5', port: 22, enabled },
  relationships: { groups: { data: [] }, ...relationships },
});
const bySource = { 'enabled-by-source': { data: { id: 'src-1', type: 'inventory-sources' } } };
const byNone = { 'enabled-by-source': { data: null } };

const source = (variable: string) => ({
  id: 'src-1',
  type: 'inventory-sources',
  attributes: {
    name: 'fleet', 'source-type': 'aws', status: 'successful', 'hosts-count': 1, enabled: true, config: {},
    'enabled-var': variable, 'enabled-value': '',
  },
  relationships: { inventory: { data: { id: 'inv-1', type: 'ansible-inventories' } } },
});

async function renderPage(row: unknown, type = 'dynamic', sources: unknown[] = [source('state.name')]) {
  vi.mocked(ansibleInventoriesApi.get).mockResolvedValue({
    data: { id: 'inv-1', type: 'ansible-inventories', attributes: { name: 'cloud', 'inventory-type': type } },
  });
  vi.mocked(ansibleHostsApi.list).mockResolvedValue(page([row]) as never);
  vi.mocked(ansibleInventorySourcesApi.list).mockResolvedValue(page(sources) as never);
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
  await userEvent.click(await screen.findByRole('tab', { name: /Hosts/ }));
}

describe('InventoryDetail host enabled switch', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(ansibleInventoriesApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleGroupsApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleSchedulesApi.list).mockResolvedValue(page([]) as never);
    vi.mocked(ansibleCredentialsApi.list).mockResolvedValue({ data: [] });
    vi.mocked(vcsConnectionsApi.list).mockResolvedValue([] as never);
    vi.mocked(azureOIDCConfigApi.list).mockResolvedValue({ data: [] });
    vi.mocked(permissionsApi.getEffective).mockResolvedValue({} as EffectivePermissions);
    vi.mocked(ansibleHostsApi.update).mockResolvedValue({ data: host(true, bySource) });
  });

  it('names the source that decided the host and changes it only once confirmed', async () => {
    const user = userEvent.setup();
    await renderPage(host(false, bySource));
    const toggle = await screen.findByRole('switch', { name: 'web1 enabled' });
    expect(toggle).not.toBeChecked();
    expect(screen.getByText('Set by source fleet')).toBeInTheDocument();

    await user.click(toggle);
    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(
      'Source fleet sets this by state.name. Your change holds until a sync of the source decides this host again.',
    )).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(ansibleHostsApi.update).not.toHaveBeenCalled();

    await user.click(screen.getByRole('switch', { name: 'web1 enabled' }));
    dialog = await screen.findByRole('dialog');
    vi.mocked(ansibleHostsApi.list).mockResolvedValue(page([host(true, bySource)]) as never);
    await user.click(within(dialog).getByRole('button', { name: 'Enable host' }));
    await waitFor(() => expect(ansibleHostsApi.update).toHaveBeenCalledWith('host-1', { enabled: true }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('switch', { name: 'web1 enabled' })).toBeChecked();
  });

  it("names the source's current variable", async () => {
    const user = userEvent.setup();
    await renderPage(host(true, bySource), 'dynamic', [source('tags.active')]);
    await user.click(await screen.findByRole('switch', { name: 'web1 enabled' }));
    expect(await screen.findByText(/sets this by tags\.active\./)).toBeInTheDocument();
  });

  it('asks without naming a source when none decided the host', async () => {
    const user = userEvent.setup();
    await renderPage(host(true, byNone));
    await user.click(await screen.findByRole('switch', { name: 'web1 enabled' }));
    expect(screen.queryByText(/Set by source/)).not.toBeInTheDocument();
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByText(/sets this/)).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Disable host' }));
    await waitFor(() => expect(ansibleHostsApi.update).toHaveBeenCalledWith('host-1', { enabled: false }));
  });

  it.each([
    ['an API without the relationship', 'dynamic', {}],
    ['a static inventory', 'static', byNone],
    ['a VCS inventory without a source', 'vcs', byNone],
  ])('keeps the badge on %s', async (_, type, relationships) => {
    const user = userEvent.setup();
    await renderPage(host(true, relationships), type, []);
    const badge = await screen.findByRole('button', { name: 'Enabled' });
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByText(/Set by source/)).not.toBeInTheDocument();
    await user.click(badge);
    await waitFor(() => expect(ansibleHostsApi.update).toHaveBeenCalledWith('host-1', { enabled: false }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('names the source and asks first on a VCS inventory with a source', async () => {
    const user = userEvent.setup();
    await renderPage(host(false, bySource), 'vcs');
    const toggle = await screen.findByRole('switch', { name: 'web1 enabled' });
    expect(screen.getByText('Set by source fleet')).toBeInTheDocument();
    await user.click(toggle);
    expect(await screen.findByText(/^Source fleet sets this by state\.name\./)).toBeInTheDocument();
    expect(ansibleHostsApi.update).not.toHaveBeenCalled();
  });

  it('stays open with the reason when the change is refused, and returns the focus once closed', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleHostsApi.update).mockRejectedValueOnce(new Error('You cannot change this host'));
    await renderPage(host(false, bySource));
    await user.click(await screen.findByRole('switch', { name: 'web1 enabled' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Enable host' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('You cannot change this host');
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Enable host' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(ansibleHostsApi.update).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.getByRole('switch', { name: 'web1 enabled' })).toHaveFocus());

    await user.click(screen.getByRole('switch', { name: 'web1 enabled' }));
    expect(within(await screen.findByRole('dialog')).queryByRole('alert')).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.getByRole('switch', { name: 'web1 enabled' })).toHaveFocus());
  });
});
