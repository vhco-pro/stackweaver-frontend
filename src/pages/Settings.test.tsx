// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Pins the Settings hub's platform section: at /settings a platform administrator sees a
// "Platform" heading with its three cards beneath the user settings, and anyone else sees no
// trace of it. The organization hub carries no "OpenTofu Versions" card for anyone, because the
// versions are install-wide and live under the platform section.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Settings from './Settings';

const platform = vi.hoisted(() => ({ isSiteAdmin: false }));
const grants = vi.hoisted(() => ({ workspaces: true, runTasks: false }));

vi.mock('@/hooks/usePlatformAdmin', () => ({
  usePlatformAdmin: () => ({
    isSiteAdmin: platform.isSiteAdmin,
    declared: false,
    canCreateOrganizations: true,
    loading: false,
    isError: false,
  }),
}));

vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({ canManageWorkspaces: grants.workspaces, permissions: { 'org:manage-run-tasks': grants.runTasks } }),
}));

// By default no session email, so the hub's membership and agent-pool probes stay disabled.
const auth = vi.hoisted(() => ({ session: null as { user: { email: string } } | null }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ session: auth.session }) }));

const probes = vi.hoisted(() => ({ agentPools: vi.fn(), memberships: vi.fn(), get: vi.fn(), usage: vi.fn(), storage: vi.fn() }));
vi.mock('@/api/client', () => ({
  agentPoolsApi: { list: probes.agentPools },
  organizationMembershipsApi: { list: probes.memberships },
  apiClient: { get: probes.get },
  usageApi: { get: probes.usage },
  storageApi: { get: probes.storage },
  organizationsApi: { get: vi.fn().mockResolvedValue({ id: 'acme', name: 'acme', created_at: '', updated_at: '', permissions: {} }) },
}));

let client: QueryClient;

beforeEach(() => {
  grants.workspaces = true;
  grants.runTasks = false;
  probes.storage.mockRejectedValue(Object.assign(new Error('not found'), { status: 404 }));
  probes.usage.mockRejectedValue(Object.assign(new Error('not found'), { status: 404 }));
});

function renderAt(path: string) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/settings" element={<Settings />} />
          <Route path="/app/:orgName/settings" element={<Settings />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Settings hub: the platform section', () => {
  beforeEach(() => {
    platform.isSiteAdmin = false;
    auth.session = null;
  });

  it('shows the Platform heading and its three cards to a platform administrator', () => {
    platform.isSiteAdmin = true;
    renderAt('/settings');

    const section = screen.getByRole('region', { name: 'Platform' });
    const links = within(section).getAllByRole('link');
    expect(links.map((l) => l.getAttribute('href'))).toEqual([
      '/settings/platform/administrators',
      '/settings/platform/terraform-versions',
      '/settings/platform/organizations',
    ]);
    expect(within(section).getByText('Platform Administrators')).toBeInTheDocument();
    expect(within(section).getByText('OpenTofu Versions')).toBeInTheDocument();
    expect(within(section).getByText('Organizations')).toBeInTheDocument();
    // The user settings are still there, above it.
    expect(screen.getByRole('link', { name: /Profile/ })).toHaveAttribute('href', '/settings/profile');
  });

  it('shows no trace of the platform section to anyone else', () => {
    renderAt('/settings');

    expect(screen.getByRole('link', { name: /Profile/ })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Platform' })).not.toBeInTheDocument();
    expect(screen.queryByText('Platform Administrators')).not.toBeInTheDocument();
    expect(screen.queryByText('OpenTofu Versions')).not.toBeInTheDocument();
    expect(document.querySelector('a[href^="/settings/platform/"]')).toBeNull();
  });

  it('shows no OpenTofu Versions card and no platform section on an organization hub', () => {
    platform.isSiteAdmin = true;
    renderAt('/app/acme/settings');

    expect(screen.getByRole('link', { name: /Variables/ })).toHaveAttribute('href', '/app/acme/settings/variable-sets');
    expect(screen.queryByText('OpenTofu Versions')).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Platform' })).not.toBeInTheDocument();
    expect(document.querySelector('a[href$="/terraform-versions"]')).toBeNull();
  });
});

describe('Settings hub: the usage card', () => {
  it('links to Usage after the organization usage route answers', async () => {
    probes.usage.mockResolvedValue({ month: '2026-01' });
    renderAt('/app/acme/settings');

    expect(await screen.findByRole('link', { name: /Usage/ })).toHaveAttribute('href', '/app/acme/settings/usage');
  });

  it('omits the Usage link after a 404', async () => {
    renderAt('/app/acme/settings');

    await waitFor(() => {
      expect(probes.usage).toHaveBeenCalledWith('acme', undefined);
      expect(client.isFetching({ queryKey: ['usage-summary'] })).toBe(0);
      expect(screen.queryByRole('link', { name: /Usage/ })).not.toBeInTheDocument();
    });
  });
});

it('keeps Users & Teams available to an organization member who cannot list users', async () => {
  auth.session = { user: { email: 'member@example.com' } };
  probes.memberships.mockRejectedValue(Object.assign(new Error('Forbidden'), { status: 403 }));
  probes.agentPools.mockResolvedValue({ data: [] });
  renderAt('/app/acme/settings');

  await waitFor(() => { expect(client.isFetching()).toBe(0); });
  expect(screen.getByRole('link', { name: /Users & Teams/ })).toHaveAttribute('href', '/app/acme/settings/users');
});

// Access to the launchers card is decided by a stable key, not by its title, so the card keeps
// following the manage-agent-pools probe under the glossary's name (one-launcher spec, AC39).
describe('Settings hub: the launchers card', () => {
  beforeEach(() => {
    platform.isSiteAdmin = false;
    auth.session = { user: { email: 'member@example.com' } };
    probes.memberships.mockResolvedValue({ data: [] });
  });

  it('is hidden from a user without manage-agent-pools access', async () => {
    probes.agentPools.mockRejectedValue(Object.assign(new Error('Forbidden'), { status: 403 }));
    renderAt('/app/acme/settings');

    await waitFor(() => { expect(probes.agentPools).toHaveBeenCalled(); });
    await waitFor(() => { expect(screen.queryByRole('link', { name: /Launchers/ })).not.toBeInTheDocument(); });
    expect(screen.queryByRole('link', { name: /Agent Pools/ })).not.toBeInTheDocument();
    expect(document.querySelector('a[href="/app/acme/settings/runners"]')).toBeNull();
    expect(screen.getByRole('link', { name: /Variables/ })).toBeInTheDocument();
  });

  it('is shown, titled Launchers, to a user with access', async () => {
    probes.agentPools.mockResolvedValue({ data: [] });
    renderAt('/app/acme/settings');

    const card = await screen.findByRole('link', { name: /Launchers/ });
    expect(card).toHaveAttribute('href', '/app/acme/settings/runners');
    expect(screen.queryByText('Runners')).not.toBeInTheDocument();
  });
});

// Credential types (#991) sit beside Credentials, and only where the API has them.
describe('Settings hub: the credential types card', () => {
  beforeEach(() => {
    platform.isSiteAdmin = false;
    auth.session = null;
    probes.get.mockReset();
  });

  it('is shown right after Credentials', async () => {
    probes.get.mockResolvedValue({ data: [] });
    renderAt('/app/acme/settings');

    const card = await screen.findByRole('link', { name: /Credential Types/ });
    expect(card).toHaveAttribute('href', '/app/acme/settings/credential-types');
    const links = screen.getAllByRole('link').map((link) => link.getAttribute('href'));
    expect(links[links.indexOf('/app/acme/settings/credentials') + 1]).toBe('/app/acme/settings/credential-types');
  });

  /** Until every query has its answer, an absent card says nothing. */
  const settled = () => waitFor(() => {
    expect(client.getQueryState(['credentialTypes', 'acme'])?.fetchStatus).toBe('idle');
    expect(client.isFetching()).toBe(0);
  });

  it('is hidden when the API has none', async () => {
    probes.get.mockRejectedValue(Object.assign(new Error('Not Found'), { status: 404 }));
    renderAt('/app/acme/settings');

    await settled();
    expect(screen.queryByRole('link', { name: /Credential Types/ })).not.toBeInTheDocument();
    expect(document.querySelector('a[href="/app/acme/settings/credentials"]')).toBeInTheDocument();
  });

  it('goes when the access to the types was lost', async () => {
    probes.get.mockResolvedValue({ data: [] });
    renderAt('/app/acme/settings');
    await screen.findByRole('link', { name: /Credential Types/ });
    probes.get.mockRejectedValue(Object.assign(new Error('Forbidden'), { status: 403 }));
    await client.invalidateQueries();
    await settled();
    await waitFor(() => { expect(screen.queryByRole('link', { name: /Credential Types/ })).not.toBeInTheDocument(); });
  });
});


it.each([
  { workspaces: true, runTasks: false, visible: true },
  { workspaces: false, runTasks: true, visible: true },
  { workspaces: false, runTasks: false, visible: false },
])('shows Run Tasks with the workspace grant $workspaces or run task grant $runTasks', ({ workspaces, runTasks, visible }) => {
  grants.workspaces = workspaces;
  grants.runTasks = runTasks;
  renderAt('/app/acme/settings');
  const link = screen.queryByRole('link', { name: /Run Tasks/ });
  if (visible) expect(link).toHaveAttribute('href', '/app/acme/settings/run-tasks');
  else expect(link).not.toBeInTheDocument();
});

describe('Settings hub: the storage card', () => {
  it('links to Storage only after the storage route answers', async () => {
    let answer = () => {};
    const response = new Promise((resolve) => {
      answer = () => { resolve({}); };
    });
    probes.storage.mockReturnValue(response);
    renderAt('/app/acme/settings');
    expect(probes.storage).toHaveBeenCalledWith('acme');
    expect(screen.queryByRole('link', { name: /^Storage/ })).not.toBeInTheDocument();

    await act(async () => {
      answer();
      await response;
    });
    expect(await screen.findByRole('link', { name: /^Storage/ })).toHaveAttribute('href', '/app/acme/settings/storage');
  });

  it('keeps the Storage link after a failed refresh of a working route', async () => {
    probes.storage.mockResolvedValue({});
    renderAt('/app/acme/settings');
    expect(await screen.findByRole('link', { name: /^Storage/ })).toBeVisible();

    probes.storage.mockRejectedValue(new Error('network error'));
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['organization-storage', 'acme'] });
      await new Promise<void>((resolve) => { notifyManager.schedule(resolve); });
    });
    expect(client.getQueryState(['organization-storage', 'acme'])?.status).toBe('error');
    expect(screen.getByRole('link', { name: /^Storage/ })).toBeVisible();
  });

  it('omits the Storage link after a 404', async () => {
    renderAt('/app/acme/settings');
    await waitFor(() => {
      expect(probes.storage).toHaveBeenCalledWith('acme');
      expect(client.isFetching({ queryKey: ['organization-storage', 'acme'] })).toBe(0);
    });
    expect(screen.queryByRole('link', { name: /^Storage/ })).not.toBeInTheDocument();
  });
});
