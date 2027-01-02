// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { PlaybookImportWizard } from '@/components/ansible/PlaybookImportWizard';
import * as repoBrowser from '@/components/ansible/useVcsRepoBrowser';
import Jobs from './Ansible/Jobs';

// Pins that a page left open follows what it shows: a list reads itself again while something in it
// is running, a detail follows a change made by a run or a sync, and a filter finds what it names.

import Playbooks from './Ansible/Playbooks';
import Runners from './Settings/Runners';
import AgentPools from './Settings/AgentPools';
import PlaybookDetail from './Ansible/PlaybookDetail';
import Inventories from './Ansible/Inventories';
import WorkspaceDetail from './WorkspaceDetail';
import InventoryDetail from './Ansible/InventoryDetail';
import { ansibleInventoriesApi, ansiblePlaybooksApi } from '@/api/ansible';
import { toast } from '@/lib/toast';
import type { ComponentType } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, MemoryRouter, Route, RouterProvider, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { requestsTo, stubJsonApiFetch, type Routes as ApiRoutes } from '@/test/jsonapi-fetch';

vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ currentOrg: null, organizations: [], refreshOrganizations: vi.fn(), switchOrganization: vi.fn() }),
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'user-1' } } }) }));
vi.mock('@/hooks/usePermissions', async (original) => ({
  ...(await original<typeof import('@/hooks/usePermissions')>()),
  usePermissions: () => new Proxy({ permissions: {}, projectChoices: { data: { pages: [] } } }, { get: (target, key) => (key in target ? Reflect.get(target, key) as unknown : true) }),
}));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const page = (data: unknown[]) => ({ body: { data, meta: { pagination: { 'current-page': 1, 'total-pages': 1, 'total-count': data.length } } } });

function show(Page: ComponentType, path: string, url: string, known: ApiRoutes) {
  const sent = stubJsonApiFetch(new Proxy(known, { get: (target, key: string) => target[key] ?? page([]) }));
  // The app's own defaults, retry included, apart from the wait before a retry.
  const client = new QueryClient({ defaultOptions: { queries: { retry: 1, retryDelay: 10, staleTime: 30_000 } } });
  const { unmount } = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <Routes><Route path={path} element={<Page />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { sent, client, unmount, user: userEvent.setup({ advanceTimers: (ms) => { vi.advanceTimersByTime(ms); } }) };
}

const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.scrollIntoView = () => undefined;
});
beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

const workspace = (name: string, extra: object = {}) => ({ id: `ws-${name}`, type: 'workspaces', attributes: { name, 'created-at': '2026-06-01T10:00:00Z', 'updated-at': '2026-06-01T10:00:00Z', permissions: {}, ...extra } });

describe('page refresh', { timeout: 12_000 }, () => {
  it('follows a running job to its end, then stops', async () => {
    let status = 'running';
    const { sent } = show(Jobs, '/app/:orgName/ansible/jobs', '/app/acme/ansible/jobs', {
      'GET /organizations/acme/ansible/jobs': () => page([{ id: 'job-1', type: 'ansible-jobs', attributes: { name: 'deploy', status, 'created-at': '2026-06-01T10:00:00Z' } }]),
    });
    const reads = () => requestsTo(sent(), 'GET /organizations/acme/ansible/jobs').length;
    await screen.findByText('deploy');
    const before = reads();
    status = 'successful';
    await pass(5100);
    expect(reads()).toBe(before + 1);
    await pass(20_000);
    expect(reads()).toBe(before + 1);
  });

  it('follows a playbook sync to its end', async () => {
    let status = 'syncing';
    const { sent } = show(Playbooks, '/app/:orgName/ansible/playbooks', '/app/acme/ansible/playbooks', {
      'GET /organizations/acme/ansible/playbooks': () => page([{ id: 'pb-1', type: 'ansible-playbooks', attributes: { name: 'site', 'playbook-path': 'site.yml', 'last-sync-status': status } }]),
    });
    const reads = () => requestsTo(sent(), 'GET /organizations/acme/ansible/playbooks').length;
    await screen.findByText('site');
    const before = reads();
    status = 'successful';
    await pass(5100);
    expect(reads()).toBe(before + 1);
    await pass(20_000);
    expect(reads()).toBe(before + 1);
  });

  it('keeps the first playbook sync action disabled while another sync starts', async () => {
    const playbooks = ['site-a', 'site-b'].map((name) => ({
      id: name, type: 'ansible-playbooks',
      attributes: { name, 'playbook-path': 'site.yml', 'last-sync-status': 'successful' },
      relationships: { 'vcs-connection': { data: { id: 'vcs-1', type: 'vcs-connections' } } },
    }));
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    const sync = vi.spyOn(ansiblePlaybooksApi, 'sync').mockImplementation(async (id) => {
      await pending;
      return { data: playbooks[id === 'site-a' ? 0 : 1] };
    });
    const { user } = show(Playbooks, '/app/:orgName/ansible/playbooks', '/app/acme/ansible/playbooks', {
      'GET /organizations/acme/ansible/playbooks': page(playbooks),
      'GET /ansible/playbooks/site-a': { body: { data: playbooks[0] } },
      'GET /ansible/playbooks/site-b': { body: { data: playbooks[1] } },
    });
    const openSync = async (index: number) => {
      await user.click((await screen.findAllByRole('button', { name: 'Playbook actions' }))[index]);
      return screen.getByRole('menuitem', { name: 'Sync from VCS' });
    };
    try {
      await user.click(await openSync(0));
      await user.click(await openSync(1));
      await user.click(await openSync(0));
      expect(sync.mock.calls).toEqual([['site-a'], ['site-b']]);
    } finally {
      await act(() => { finish(); return pending; });
      await pass(2100);
      sync.mockRestore();
    }
  });

  it.each(['recovers', 'stays unavailable'])('follows a playbook sync when the detail read %s', async (outage) => {
    let status = 'successful';
    let unavailable = false;
    const { user, sent } = show(PlaybookDetail, '/app/:orgName/ansible/playbooks/:playbookId', '/app/acme/ansible/playbooks/pb-1', {
      'GET /ansible/playbooks/pb-1': () => unavailable
        ? { status: 503, body: { errors: [{ detail: 'Unavailable' }] } }
        : { body: { data: { id: 'pb-1', type: 'ansible-playbooks', attributes: {
          name: 'site', 'playbook-path': 'site.yml', 'last-sync-status': status,
        }, relationships: { 'vcs-connection': { data: { id: 'vcs-1', type: 'vcs-connections' } } } } } },
      'POST /ansible/playbooks/pb-1/actions/sync': { status: 202, body: { data: { id: 'pb-1', type: 'ansible-playbooks' } } },
    });
    const sync = await screen.findByRole('button', { name: 'Sync now' });
    status = 'syncing';
    await user.click(sync);
    const reads = () => requestsTo(sent(), 'GET /ansible/playbooks/pb-1').length;
    await waitFor(() => { expect(reads()).toBe(2); });
    await pass(100);
    expect(sync).toBeDisabled();

    unavailable = true;
    await pass(4500);
    expect(await screen.findByText('Could not refresh playbook')).toBeInTheDocument();
    expect(sync).toBeDisabled();
    if (outage === 'recovers') {
      status = 'successful';
      unavailable = false;
      await pass(3500);
      expect(toast.success).toHaveBeenCalledWith('Playbook synced from VCS');
    } else {
      await pass(22_000);
    }
    expect(sync).toBeEnabled();
    const before = reads();
    await pass(10_000);
    expect(reads()).toBe(before);
  });

  it('finds the launcher that comes back online', async () => {
    let status = 'offline';
    show(Runners, '/app/:orgName/settings/runners', '/app/acme/settings/runners', {
      'GET /organizations/acme/runners': () => page([{ id: 'run-1', type: 'runners', attributes: { name: 'fedora', status, labels: [] } }]),
    });
    await screen.findByText('fedora');
    expect(screen.queryByText(/^online$/i)).not.toBeInTheDocument();
    status = 'online';
    await pass(30_100);
    expect((await screen.findAllByText(/^online$/i)).length).toBeGreaterThan(0);
  });

  it('follows the launchers of an open agent pool, and says when they did not load', async () => {
    let answer: { status?: number; body: unknown } = { status: 500, body: { errors: [{ status: '500', title: 'Error', detail: 'no database' }] } };
    let count = 0;
    const { user, sent } = show(AgentPools, '/app/:orgName/settings/agent-pools', '/app/acme/settings/agent-pools?pool=apool-1', {
      'GET /organizations/acme/agent-pools': () => page([{ id: 'apool-1', type: 'agent-pools', attributes: { name: 'build', 'organization-scoped': true, 'agent-count': count } }]),
      'GET /organizations/acme/runners': () => answer,
    });
    await screen.findByText('Could not load launchers in this pool');
    answer = page([]);
    await user.click(screen.getByRole('button', { name: /try again/i }));
    await waitFor(() => { expect(screen.queryByText('Could not load launchers in this pool')).not.toBeInTheDocument(); });
    expect(screen.getByText('0 launchers')).toBeVisible();
    count = 1;
    answer = page([{ id: 'run-1', type: 'runners', attributes: { name: 'fedora', status: 'online', labels: [] } }]);
    await pass(30_100);
    expect(await screen.findByText('fedora')).toBeInTheDocument();
    expect(screen.getByText('1 launcher')).toBeVisible();
    expect(screen.queryByText('0 launchers')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Collapse build' }));
    expect(screen.queryByText('fedora')).not.toBeInTheDocument();
    const launcherReads = requestsTo(sent(), 'GET /organizations/acme/runners').length;
    count = 2;
    await pass(30_100);
    expect(requestsTo(sent(), 'GET /organizations/acme/runners')).toHaveLength(launcherReads);
    expect(screen.getByText('2 launchers')).toBeVisible();
  });

  it('reads the templates of a playbook again when one of its jobs ends', async () => {
    let status = 'running';
    const { sent } = show(PlaybookDetail, '/app/:orgName/ansible/playbooks/:playbookId', '/app/acme/ansible/playbooks/pb-1', {
      'GET /ansible/playbooks/pb-1': { body: { data: { id: 'pb-1', type: 'ansible-playbooks', attributes: { name: 'site', 'playbook-path': 'site.yml', 'last-sync-status': 'successful' } } } },
      'GET /organizations/acme/ansible/jobs': () => page([{ id: 'job-1', type: 'ansible-jobs', attributes: { name: 'deploy', status, 'created-at': '2026-06-01T10:00:00Z' } }]),
    });
    const reads = () => requestsTo(sent(), 'GET /organizations/acme/ansible/job-templates').length;
    await waitFor(() => { expect(reads()).toBeGreaterThan(0); });
    await waitFor(() => { expect(requestsTo(sent(), 'GET /organizations/acme/ansible/jobs').length).toBeGreaterThan(0); });
    await pass(5100);
    const before = reads();
    status = 'successful';
    await pass(5100);
    expect(reads()).toBe(before + 1);
  });

  it('counts the hosts of an inventory again when its sync ends', async () => {
    let done = false;
    const { sent } = show(Inventories, '/app/:orgName/ansible/inventories', '/app/acme/ansible/inventories', {
      'GET /ansible/inventories/inv-1/hosts': () => ({ body: { data: [], meta: { pagination: { 'total-count': done ? 5 : 0 } } } }),
      'GET /organizations/acme/ansible/inventories': () => page([{ id: 'inv-1', type: 'ansible-inventories', attributes: {
        name: 'prod', 'inventory-type': 'vcs', 'last-sync-status': done ? 'successful' : 'syncing', 'last-sync-at': done ? '2026-11-22T08:00:00Z' : '2026-11-21T08:00:00Z',
      } }]),
    });
    const counts = () => requestsTo(sent(), 'GET /ansible/inventories/inv-1/hosts').length;
    await screen.findByText('prod');
    await waitFor(() => { expect(counts()).toBe(1); });
    done = true;
    await pass(6000);
    expect(await screen.findByText('5', { exact: true })).toBeVisible();
    expect(counts()).toBe(2);
  });

  const dynamicInventory = (status: string) => ({ body: { data: { id: 'inv-1', type: 'ansible-inventories', attributes: {
    name: 'cloud', 'inventory-type': 'dynamic', 'last-sync-status': status,
  } } } });

  it('follows a sync started elsewhere through an outage', async () => {
    let answer: { status?: number; body: unknown } = dynamicInventory('syncing');
    const { sent } = show(InventoryDetail, '/app/:orgName/ansible/inventories/:inventoryId', '/app/acme/ansible/inventories/inv-1', {
      'GET /ansible/inventories/inv-1': () => answer,
    });
    const reads = () => requestsTo(sent(), 'GET /ansible/inventories/inv-1').length;
    await screen.findByRole('heading', { name: 'cloud' });
    answer = { status: 503, body: { errors: [{ status: '503', title: 'Error', detail: 'away' }] } };
    await pass(4100);
    await screen.findByText(/Could not refresh inventory/);
    answer = dynamicInventory('successful');
    await pass(4100);
    await waitFor(() => { expect(screen.queryByText(/Could not refresh inventory/)).not.toBeInTheDocument(); });
    const settled = reads();
    await pass(9000);
    expect(reads()).toBe(settled);
  });

  it('reads the hosts after the status of the sync that found them', async () => {
    let hostsRead = false;
    let sourcesSeen = false;
    let hostsAfterSources = false;
    show(InventoryDetail, '/app/:orgName/ansible/inventories/:inventoryId', '/app/acme/ansible/inventories/inv-1', {
      'GET /ansible/inventories/inv-1': dynamicInventory('successful'),
      'GET /ansible/inventories/inv-1/sources': () => { sourcesSeen = true; return page([]); },
      'GET /ansible/inventories/inv-1/hosts': () => { hostsRead = true; hostsAfterSources = sourcesSeen; return page([]); },
    });
    await screen.findByRole('heading', { name: 'cloud' });
    await waitFor(() => { expect(hostsRead).toBe(true); });
    expect(hostsAfterSources).toBe(true);
  });

  it('keeps each inventory retry disabled while its own sync request is pending', async () => {
    const inventories = ['prod-a', 'prod-b'].map((name) => ({
      id: name, type: 'ansible-inventories',
      attributes: { name, 'inventory-type': 'vcs', 'last-sync-status': 'failed', 'last-sync-error': name },
    }));
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    const sync = vi.spyOn(ansibleInventoriesApi, 'sync').mockImplementation(async (id) => {
      await pending;
      return { data: inventories[id === 'prod-a' ? 0 : 1] };
    });
    const { user } = show(Inventories, '/app/:orgName/ansible/inventories', '/app/acme/ansible/inventories', {
      'GET /organizations/acme/ansible/inventories': page(inventories),
    });
    const showRetry = async (name: string) => {
      const status = await screen.findByLabelText(`Sync failed: ${name}`);
      await user.hover(status);
      await pass(200);
      return screen.getByRole('button', { name: /retry sync|retrying/i });
    };
    try {
      await user.click(await showRetry('prod-a'));
      await user.click(await showRetry('prod-b'));
      const firstRetry = await showRetry('prod-a');
      await user.click(firstRetry);
      expect(sync.mock.calls).toEqual([['prod-a'], ['prod-b']]);
      expect(firstRetry).toBeDisabled();
    } finally {
      await act(() => { finish(); return pending; });
      sync.mockRestore();
    }
  });

  it.each([
    ['adding hosts', 'hosts', 'Host', 'Hostname / IP', 'web-2'],
    ['adding groups', 'groups', 'Group', 'Name', 'edge'],
    ['deleting hosts', 'hosts', 'Host', '', ''],
    ['deleting groups', 'groups', 'Group', '', ''],
  ])('refreshes the inventory card after %s and going back', async (operation, collection, kind, field, name) => {
    vi.useRealTimers();
    const inventory = { id: 'inv-1', type: 'ansible-inventories', attributes: { name: 'prod', 'inventory-type': 'static' } };
    const resource = (id: string, name: string) => ({ id, type: `ansible-inventory-${collection}`, attributes: { name } });
    const items = [resource('first', 'existing')];
    const otherCollection = collection === 'hosts' ? 'groups' : 'hosts';
    stubJsonApiFetch(new Proxy({
      'GET /organizations/acme/ansible/inventories': page([inventory]),
      'GET /ansible/inventories/inv-1': { body: { data: inventory } },
      [`GET /ansible/inventories/inv-1/${collection}`]: () => page(items),
      [`GET /ansible/inventories/inv-1/${otherCollection}`]: {
        body: { data: [], meta: { pagination: { 'total-count': 3 } } },
      },
      [`POST /ansible/inventories/inv-1/${collection}`]: () => {
        const created = resource('second', name);
        items.push(created);
        return { status: 201, body: { data: created } };
      },
      [`DELETE /ansible/${collection}/first`]: () => {
        items.pop();
        return { status: 204 };
      },
    } satisfies ApiRoutes, { get: (target: ApiRoutes, key: string) => target[key] ?? page([]) }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/app/acme/ansible/inventories']}>
          <Routes>
            <Route path="/app/:orgName/ansible/inventories" element={<Inventories />} />
            <Route path="/app/:orgName/ansible/inventories/:inventoryId" element={<InventoryDetail />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const user = userEvent.setup();
    expect(await screen.findByText('1', { exact: true })).toBeVisible();
    await user.click(screen.getByRole('link', { name: 'prod' }));
    await user.click(await screen.findByRole('tab', { name: new RegExp(`${kind}s`) }));
    if (operation.startsWith('adding')) {
      const action = `Add ${kind}`;
      await user.click(screen.getByRole('button', { name: action }));
      const dialog = within(screen.getByRole('dialog', { name: action }));
      await user.type(dialog.getByLabelText(new RegExp(field)), name);
      await user.click(dialog.getByRole('button', { name: action }));
      expect((await screen.findAllByText(name))[0]).toBeVisible();
    } else {
      await user.click(screen.getByRole('button', { name: `${kind} actions` }));
      await user.click(await screen.findByRole('menuitem', { name: 'Delete' }));
      await waitFor(() => { expect(screen.queryAllByText('existing')).toHaveLength(0); });
    }
    await user.click(screen.getByRole('link', { name: 'Back to inventories' }));
    expect(await screen.findByText(operation.startsWith('adding') ? '2' : '0', { exact: true }, { timeout: 2000 })).toBeVisible();
  });

  it('reads the runs again by itself after one read of them failed', async () => {
    const path = '/app/:orgName/workspaces/:workspaceName';
    const at = (tab: string) => `/app/acme/workspaces/net?tab=${tab}`;
    const run = (status: string) => page([{ id: 'run-live', type: 'runs', attributes: { status, operation: 'plan-and-apply', 'created-at': '2026-06-01T10:00:00Z' } }]);
    const unavailable = { status: 503, body: { errors: [{ status: '503', title: 'Unavailable', detail: 'The service is restarting' }] } };
    let runs: ReturnType<typeof page> | typeof unavailable = run('applying');
    show(WorkspaceDetail, path, at('runs'), {
      'GET /organizations/acme/workspaces/net': { body: { data: workspace('net') } },
      'GET /workspaces/ws-net/runs': () => runs,
    });
    expect(await screen.findByText(/run-live/)).toBeInTheDocument();
    runs = unavailable;
    await act(() => vi.advanceTimersByTimeAsync(6_000));
    expect(await screen.findByText(/Could not load run history/)).toBeInTheDocument();
    runs = run('applied');
    await act(() => vi.advanceTimersByTimeAsync(16_000));
    expect(await screen.findByText(/run-live/)).toBeInTheDocument();
    expect(screen.queryByText(/Could not load run history/)).not.toBeInTheDocument();
  });

  it('shows a first run read failure on Overview and recovers without an active run', async () => {
    let available = false;
    const { sent } = show(WorkspaceDetail, '/app/:orgName/workspaces/:workspaceName', '/app/acme/workspaces/net', {
      'GET /organizations/acme/workspaces/net': { body: { data: workspace('net') } },
      'GET /workspaces/ws-net/runs': () => available ? page([]) : {
        status: 503, body: { errors: [{ detail: 'The service is restarting' }] },
      },
    });
    await waitFor(() => { expect(requestsTo(sent(), 'GET /workspaces/ws-net/runs')).toHaveLength(2); });
    expect(await screen.findByText(/Could not load run history/)).toBeVisible();
    available = true;
    await pass(16_000);
    expect(requestsTo(sent(), 'GET /workspaces/ws-net/runs')).toHaveLength(3);
    expect(screen.queryByText(/Could not load run history/)).not.toBeInTheDocument();
  });

  it('opens the renamed workspace instead of reloading the old address', async () => {
    const { user, sent } = show(WorkspaceDetail, '/app/:orgName/workspaces/:workspaceName', '/app/acme/workspaces/net?tab=runs', {
      'GET /organizations/acme/workspaces/net': { body: { data: workspace('net') } },
      'PATCH /organizations/acme/workspaces/net': { body: { data: workspace('edge') } },
      'GET /organizations/acme/workspaces/edge': { body: { data: workspace('edge') } },
    });
    await user.click(await screen.findByRole('button', { name: /^Edit$/ }));
    const dialog = within(screen.getByRole('dialog', { name: 'Edit Workspace' }));
    const name = dialog.getByRole('textbox', { name: /^Name/ });
    await user.clear(name);
    await user.type(name, 'edge');
    await user.click(dialog.getByRole('button', { name: 'Update Workspace' }));
    expect(await screen.findByRole('heading', { name: 'edge' })).toBeVisible();
    expect(requestsTo(sent(), 'GET /organizations/acme/workspaces/edge')).toHaveLength(1);
  });

  it('keeps the active workspace and refreshes the list when another workspace rename finishes', async () => {
    const sent = stubJsonApiFetch(new Proxy({
      'GET /organizations/acme/workspaces/net': { body: { data: workspace('net') } },
      'GET /organizations/acme/workspaces/other': { body: { data: workspace('other') } },
      'GET /organizations/acme/workspaces/edge': { body: { data: workspace('edge') } },
    } satisfies ApiRoutes, { get: (target: ApiRoutes, key: string) => target[key] ?? page([]) }));
    const read = globalThis.fetch;
    let finishRename!: (response: Response) => void;
    const pending = new Promise<Response>(resolve => { finishRename = resolve; });
    const rename = vi.fn(() => pending);
    vi.stubGlobal('fetch', (input: string, init?: RequestInit) =>
      init?.method === 'PATCH' ? rename() : read(input, init));
    const router = createMemoryRouter(
      [{ path: '/app/:orgName/workspaces/:workspaceName', element: <WorkspaceDetail /> }],
      { initialEntries: ['/app/acme/workspaces/net?tab=runs'] },
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(['workspaces', 'acme'], [workspace('net')]);
    render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
    const user = userEvent.setup({ advanceTimers: (ms) => { vi.advanceTimersByTime(ms); } });
    await user.click(await screen.findByRole('button', { name: /^Edit$/ }));
    const dialog = within(screen.getByRole('dialog', { name: 'Edit Workspace' }));
    const name = dialog.getByRole('textbox', { name: /^Name/ });
    await user.clear(name);
    await user.type(name, 'edge');
    await user.click(dialog.getByRole('button', { name: 'Update Workspace' }));
    await waitFor(() => { expect(rename).toHaveBeenCalledTimes(1); });

    await act(() => router.navigate('/app/acme/workspaces/other'));
    await screen.findByRole('heading', { name: 'other' });
    await act(async () => {
      finishRename(Response.json({ data: workspace('edge') }));
      await pending;
    });
    await waitFor(() => { expect(client.getQueryState(['workspaces', 'acme'])?.isInvalidated).toBe(true); });
    expect(router.state.location.pathname).toBe('/app/acme/workspaces/other');
    expect(requestsTo(sent(), 'GET /organizations/acme/workspaces/edge')).toHaveLength(0);
  });

  it('saves a sensitive workspace variable with its pasted line breaks', async () => {
    const { user, sent } = show(WorkspaceDetail, '/app/:orgName/workspaces/:workspaceName', '/app/acme/workspaces/net?tab=variables', {
      'GET /organizations/acme/workspaces/net': { body: { data: workspace('net') } },
      'POST /workspaces/ws-net/vars': { status: 201, body: { data: { id: 'var-1', type: 'vars', attributes: { key: 'CERT', sensitive: true } } } },
    });
    await user.click(await screen.findByRole('button', { name: /^Add Variable$/i }));
    const dialog = within(screen.getByRole('dialog', { name: 'Add Variable' }));
    const certificate = 'certificate header\ncertificate data\n';
    await user.type(dialog.getByLabelText('Key'), 'CERT');
    await user.click(dialog.getByRole('checkbox', { name: /^Sensitive/ }));
    await user.click(dialog.getByLabelText('Value'));
    await user.paste(certificate);
    expect(dialog.getByLabelText('Value')).toHaveAttribute('type', 'password');
    await user.click(dialog.getByRole('button', { name: 'Create' }));
    await waitFor(() => {
      expect(requestsTo(sent(), 'POST /workspaces/ws-net/vars')[0]?.body).toMatchObject({
        data: { attributes: { key: 'CERT', sensitive: true, value: certificate } },
      });
    });
  });

  it('filters the workspace run list by failed status from the menu', async () => {
    const { user } = show(WorkspaceDetail, '/app/:orgName/workspaces/:workspaceName', '/app/acme/workspaces/net?tab=runs', {
      'GET /organizations/acme/workspaces/net': { body: { data: workspace('net') } },
      'GET /workspaces/ws-net/runs': (_body, query) => page([
        { id: 'run-failed', type: 'runs', attributes: { operation: 'plan-and-apply', status: 'errored', 'created-at': '2026-06-01T10:00:00Z' } },
        { id: 'run-applied', type: 'runs', attributes: { operation: 'plan-and-apply', status: 'applied', 'created-at': '2026-06-01T10:00:00Z' } },
      ].filter(({ attributes }) => (query.get('filter[status]')?.split(',') ?? [attributes.status]).includes(attributes.status))),
    });
    expect(await screen.findByText(/run-failed/)).toBeVisible();
    await user.click(screen.getByRole('combobox'));
    await user.click(await screen.findByRole('option', { name: 'Failed' }));
    expect(await screen.findByText(/run-failed/)).toBeVisible();
    expect(screen.queryByText(/run-applied/)).not.toBeInTheDocument();
  });

  it('distinguishes an unreadable workspace variable list from an empty one', async () => {
    show(WorkspaceDetail, '/app/:orgName/workspaces/:workspaceName', '/app/acme/workspaces/net?tab=variables', {
      'GET /organizations/acme/workspaces/net': { body: { data: workspace('net') } },
      'GET /workspaces/ws-net/vars': { status: 503, body: { errors: [{ detail: 'Unavailable' }] } },
    });
    expect(await screen.findByText('Could not load workspace variables')).toBeVisible();
    expect(screen.queryByText('There are no variables added.')).not.toBeInTheDocument();
  });

  it('loads current resources again when the newest state version changes', async () => {
    let version = 1;
    const { client, sent } = show(WorkspaceDetail, '/app/:orgName/workspaces/:workspaceName', '/app/acme/workspaces/net', {
      'GET /organizations/acme/workspaces/net': { body: { data: workspace('net') } },
      'GET /workspaces/ws-net/state-versions': () => page([{
        id: `sv-${version}`, type: 'state-versions', attributes: { 'state-version': version },
      }]),
      'GET /workspaces/ws-net/current-state-version-resources': page([]),
    });
    const resourceReads = () => requestsTo(sent(), 'GET /workspaces/ws-net/current-state-version-resources');
    await waitFor(() => { expect(resourceReads()).toHaveLength(1); });
    version = 2;
    await act(() => client.invalidateQueries({ queryKey: ['workspace-detail', 'acme', 'net'] }));
    await waitFor(() => { expect(resourceReads()).toHaveLength(2); });
  });

  it('reads the file again after a sync', async () => {
    let synced = 1;
    const { client, user } = show(InventoryDetail, '/app/:orgName/ansible/inventories/:inventoryId', '/app/acme/ansible/inventories/inv-1', {
      'GET /ansible/inventories/inv-1': () => ({ body: { data: {
        id: 'inv-1', type: 'ansible-inventories',
        attributes: { name: 'hosts', 'inventory-type': 'vcs', 'vcs-repository': 'acme/infra', 'vcs-branch': 'main', 'inventory-path': 'hosts.yml', 'vcs-connection-id': 'vcs-1', 'last-sync-status': 'successful', 'last-sync-at': `2026-11-2${synced}T08:00:00Z` },
      } } }),
      'GET /vcs-connections/vcs-1/repositories/acme/infra/contents/hosts.yml': () => ({ body: { data: { id: 'hosts.yml', type: 'vcs-files', attributes: { content: `web${synced}`, ref: 'main' } } } }),
    });
    await user.click(await screen.findByRole('tab', { name: /content/i }));
    await waitFor(() => { expect(document.body.textContent).toContain('web1'); });
    synced = 2;
    await act(() => client.invalidateQueries({ predicate: (q) => !String(q.queryKey[0]).includes('file') }));
    await waitFor(() => { expect(document.body.textContent).toContain('web2'); });
  });

  it.each(['recovers', 'stays unavailable'])('follows an accepted inventory sync when the detail read %s', async (outage) => {
    let unavailable = false;
    let completed = false;
    const { user, sent } = show(InventoryDetail, '/app/:orgName/ansible/inventories/:inventoryId', '/app/acme/ansible/inventories/inv-1', {
      'GET /ansible/inventories/inv-1': () => unavailable
        ? { status: 503, body: { errors: [{ detail: 'Unavailable' }] } }
        : { body: { data: {
          id: 'inv-1', type: 'ansible-inventories',
          attributes: { name: 'prod', 'inventory-type': 'vcs', 'last-sync-status': 'successful',
            'last-sync-at': completed ? '2026-11-22T08:00:00Z' : '2026-11-21T08:00:00Z',
            'last-sync-hosts-discovered': 1, 'vcs-repository': 'acme/infra', 'vcs-connection-id': 'vcs-1', 'inventory-path': 'hosts.yml' },
        } } },
      'POST /ansible/inventories/inv-1/actions/sync': { status: 202 },
    });
    const sync = await screen.findByRole('button', { name: /sync from vcs/i });
    unavailable = true;
    await user.click(sync);
    await screen.findByText('Could not refresh inventory');
    expect(sync).toBeDisabled();
    if (outage === 'recovers') {
      completed = true;
      unavailable = false;
      await pass(5000);
      expect(toast.success).toHaveBeenCalledWith('Inventory sync completed. 1 host discovered.');
    } else {
      await pass(65_000);
      expect(toast.warning).toHaveBeenCalledWith('Sync is taking longer than expected');
    }
    expect(screen.getByRole('button', { name: /sync from vcs/i })).toBeEnabled();
    const reads = requestsTo(sent(), 'GET /ansible/inventories/inv-1').length;
    await pass(8000);
    expect(requestsTo(sent(), 'GET /ansible/inventories/inv-1')).toHaveLength(reads);
  });

  it.each([
    { status: 'failed', toastKind: 'error', reason: 'Inventory file was not found' },
    { status: 'canceled', toastKind: 'warning', reason: 'Inventory configuration changed' },
  ] as const)('reports an inventory sync that is $status without an applied timestamp change', async ({ status, toastKind, reason }) => {
    let outcome = 'successful';
    const inventory = () => ({ data: {
      id: 'inv-1', type: 'ansible-inventories',
      attributes: { name: 'prod', 'inventory-type': 'vcs', 'last-sync-status': outcome,
        'last-sync-at': '2026-11-21T08:00:00Z', 'last-sync-error': outcome === status ? reason : '',
        'vcs-repository': 'acme/infra', 'vcs-connection-id': 'vcs-1', 'inventory-path': 'hosts.yml' },
    } });
    const { user, sent } = show(InventoryDetail, '/app/:orgName/ansible/inventories/:inventoryId', '/app/acme/ansible/inventories/inv-1', {
      'GET /ansible/inventories/inv-1': () => ({ body: inventory() }),
      'GET /organizations/acme/effective-permissions': { body: { data: { attributes: {} } } },
      'POST /ansible/inventories/inv-1/actions/sync': () => {
        outcome = 'syncing';
        const accepted = inventory();
        if (status === 'failed') outcome = status;
        return { status: 202, body: accepted };
      },
    });
    const sync = await screen.findByRole('button', { name: /sync from vcs/i });
    await user.click(sync);
    const reads = () => requestsTo(sent(), 'GET /ansible/inventories/inv-1').length;
    await waitFor(() => { expect(reads()).toBe(2); });
    if (status === 'canceled') {
      expect(sync).toBeDisabled();
      outcome = status;
      await pass(5000);
    }
    expect(await screen.findByText(reason)).toBeVisible();
    expect(toast[toastKind]).toHaveBeenCalledWith(`Inventory sync ${status}: ${reason}`);
    expect(sync).toBeEnabled();
    const completedReads = reads();
    await pass(65_000);
    expect(reads()).toBe(completedReads);
    expect(toast.warning).not.toHaveBeenCalledWith('Sync is taking longer than expected');
  });

  it('stops inventory sync reads when the page closes', async () => {
    const { user, sent, unmount } = show(InventoryDetail, '/app/:orgName/ansible/inventories/:inventoryId', '/app/acme/ansible/inventories/inv-1', {
      'GET /ansible/inventories/inv-1': { body: { data: {
        id: 'inv-1', type: 'ansible-inventories',
        attributes: { name: 'prod', 'inventory-type': 'vcs', 'last-sync-status': 'syncing',
          'vcs-repository': 'acme/infra', 'vcs-connection-id': 'vcs-1', 'inventory-path': 'hosts.yml' },
      } } },
      'POST /ansible/inventories/inv-1/actions/sync': { status: 202 },
    });
    await user.click(await screen.findByRole('button', { name: /sync from vcs/i }));
    await waitFor(() => { expect(requestsTo(sent(), 'POST /ansible/inventories/inv-1/actions/sync')).toHaveLength(1); });
    unmount();
    const reads = requestsTo(sent(), 'GET /ansible/inventories/inv-1').length;
    await pass(5000);
    expect(requestsTo(sent(), 'GET /ansible/inventories/inv-1')).toHaveLength(reads);
  });

  it('imports only what the directory filter shows', async () => {
    const file = (path: string) => ({ path, registered: false });
    vi.spyOn(repoBrowser, 'useVcsRepoBrowser').mockReturnValue({
      connectionId: 'vcs-1', connection: { capabilities: ['file-browsing'] }, repository: 'acme/infra', branch: 'main', files: [file('a/one.yml'), file('b/two.yml')], loadingFiles: false,
      connections: [], repositories: [], branches: [], projects: [],
    } as never);
    const { user, sent } = show(() => <PlaybookImportWizard open onOpenChange={vi.fn()} organizationName="acme" defaultProject={{ data: 'proj-1', isSuccess: true, isError: false, refetch: vi.fn() }} playbooks={[]} onImported={vi.fn()} />, '/x', '/x', {
      'POST /organizations/acme/ansible/playbooks/actions/bulk-import': { body: { data: [], meta: { created: 1, failed: 0, 'failed-rows': [] } } },
    });
    await user.click(await screen.findByRole('button', { name: 'Select all (2)' }));
    await user.type(screen.getByPlaceholderText('e.g. playbooks'), 'a');
    await user.click(screen.getByRole('button', { name: 'Import 1 playbook' }));
    await waitFor(() => { expect(sent().some((r) => r.method === 'POST')).toBe(true); });
    const body = JSON.stringify(sent().find((r) => r.method === 'POST')!.body);
    expect(body).toContain('a/one.yml');
    expect(body).not.toContain('b/two.yml');
  });
});
