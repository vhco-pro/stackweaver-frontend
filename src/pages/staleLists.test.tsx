// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Pins that a change made on one page reaches the lists other pages cached before it.

import type { ReactElement } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { stubJsonApiFetch, type Routes as ApiRoutes } from '@/test/jsonapi-fetch';
import RunnerDetail from './Settings/RunnerDetail';
import TofuVersions from './Settings/TofuVersions';
import ScheduleDetail from './Ansible/ScheduleDetail';
import InventoryDetail from './Ansible/InventoryDetail';
import PlaybookDetail from './Ansible/PlaybookDetail';

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'user-1' } } }) }));
vi.mock('@/hooks/usePermissions', async (original) => ({
  ...(await original<typeof import('@/hooks/usePermissions')>()),
  usePermissions: () => ({ canManageSchedules: true, canManageInventories: true, permissions: {} }),
}));

afterEach(() => { vi.unstubAllGlobals(); });

const none = { body: { data: [], meta: { pagination: { 'current-page': 1, 'total-pages': 1, 'total-count': 0 } } } };

function show(page: ReactElement, path: string, url: string, known: ApiRoutes, cached: unknown[]) {
  stubJsonApiFetch(new Proxy(known, { get: (target, key: string) => target[key] ?? none }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  client.setQueryData(cached, ['before']);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <Routes><Route path={path} element={page} /><Route path="*" element={<p>left</p>} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

describe('a list cached before the change', () => {
  it('marks the launcher list stale after deletion', async () => {
    const client = show(<RunnerDetail />, '/app/:orgName/settings/runners/:runnerId', '/app/acme/settings/runners/run-1', {
      'GET /runners/run-1': { body: { data: { id: 'run-1', type: 'runners', attributes: { name: 'fedora', status: 'offline' } } } },
      'DELETE /runners/run-1': { status: 204 },
    }, ['runners', 'acme']);
    await userEvent.click(await screen.findByRole('button', { name: /delete/i }));
    await userEvent.click(within(await screen.findByRole('alertdialog').catch(() => screen.findByRole('dialog'))).getByRole('button', { name: /delete/i }));
    expect(await screen.findByText('left')).toBeInTheDocument();
    expect(client.getQueryState(['runners', 'acme'])?.isInvalidated).toBe(true);
  });

  it('marks the schedule list stale after deletion', async () => {
    const client = show(<ScheduleDetail />, '/app/:orgName/ansible/schedules/:scheduleId', '/app/acme/ansible/schedules/sch-1', {
      'GET /ansible/schedules/sch-1': { body: { data: { id: 'sch-1', type: 'ansible-schedules', attributes: { name: 'nightly', status: 'enabled', rrule: 'FREQ=DAILY', timezone: 'UTC' } } } },
      'DELETE /ansible/schedules/sch-1': { status: 204 },
    }, ['schedules', 'acme']);
    await screen.findAllByText('nightly');
    const direct = screen.queryByRole('button', { name: /^delete/i });
    if (!direct) await userEvent.click(screen.getByRole('button', { name: /more|actions/i }));
    await userEvent.click(direct ?? await screen.findByRole('menuitem', { name: /delete/i }));
    await userEvent.click(within(await screen.findByRole('alertdialog').catch(() => screen.findByRole('dialog'))).getByRole('button', { name: /delete/i }));
    expect(await screen.findByText('left')).toBeInTheDocument();
    expect(client.getQueryState(['schedules', 'acme'])?.isInvalidated).toBe(true);
  });

  it('marks the inventory list stale and removes the detail after deletion', async () => {
    let deleted = false;
    const listKey = ['inventories', 'acme'];
    const client = show(<InventoryDetail />, '/app/:orgName/ansible/inventories/:inventoryId', '/app/acme/ansible/inventories/inv-1', {
      'GET /ansible/inventories/inv-1': () => deleted ? { status: 404 } : { body: { data: { id: 'inv-1', type: 'ansible-inventories', attributes: { name: 'fleet', 'inventory-type': 'static' } } } },
      'DELETE /ansible/inventories/inv-1': () => {
        deleted = true;
        return { status: 204 };
      },
    }, listKey);

    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Delete Inventory' }));
    await user.type(dialog.getByLabelText('Inventory Name'), 'fleet');
    await user.click(dialog.getByRole('button', { name: 'Delete Inventory' }));
    expect(await screen.findByText('left')).toBeInTheDocument();
    expect(client.getQueryState(listKey)?.isInvalidated).toBe(true);
    expect(client.getQueryData(['inventoryDetail', 'inv-1', 'acme'])).toBeUndefined();
  });

  it('marks the playbook list stale and removes the detail after deletion', async () => {
    let deleted = false;
    const listKey = ['playbooks', 'acme'];
    const client = show(<PlaybookDetail />, '/app/:orgName/ansible/playbooks/:playbookId', '/app/acme/ansible/playbooks/pb-1', {
      'GET /ansible/playbooks/pb-1': () => deleted ? { status: 404 } : { body: { data: { id: 'pb-1', type: 'ansible-playbooks', attributes: { name: 'site', 'playbook-path': 'site.yml', 'last-sync-status': 'successful' } } } },
      'DELETE /ansible/playbooks/pb-1': () => {
        deleted = true;
        return { status: 204 };
      },
    }, listKey);

    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Delete playbook' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Delete Playbook' }));
    await user.click(dialog.getByRole('button', { name: 'Delete Playbook' }));
    expect(await screen.findByText('left')).toBeInTheDocument();
    expect(client.getQueryState(listKey)?.isInvalidated).toBe(true);
    expect(client.getQueryData(['ansible-playbook', 'pb-1'])).toBeUndefined();
  });

  it('is read again after an OpenTofu version is disabled', async () => {
    const version = { id: 'tv-1', type: 'terraform-versions', attributes: { version: '1.10.0', enabled: true } };
    const client = show(<TofuVersions />, '/x', '/x', {
      'GET /admin/terraform-versions': { body: { data: [version], meta: { pagination: { 'current-page': 1, 'total-pages': 1, 'total-count': 1 } } } },
      'PATCH /admin/terraform-versions/tv-1': { body: { data: version } },
    }, ['enabledTofuVersions']);
    await screen.findByText('1.10.0');
    await userEvent.click(screen.queryByRole('switch') ?? screen.getByRole('button', { name: /disable/i }));
    await waitFor(() => { expect(client.getQueryState(['enabledTofuVersions'])?.isInvalidated).toBe(true); });
  });
});
