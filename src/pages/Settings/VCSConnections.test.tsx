// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The organization switch on VCS Connections (#1113, D2, AC-26, AC-27): "Allow stored VCS
// credentials on agent pools" reads and saves the organization attribute
// `allow-stored-vcs-credentials-on-agent-pools`, its line names the stored credential it lets
// reach agent pools, and a member who may not manage the organization sees it disabled with a note.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import VCSConnections from './VCSConnections';
import { organizationsApi, permissionsApi, projectsApi, vcsConnectionsApi, type EffectivePermissions, type Organization, type VCSConnection } from '@/api/client';

vi.mock('@/api/client', () => ({
  vcsConnectionsApi: { list: vi.fn().mockResolvedValue([]), listWithSupport: vi.fn().mockResolvedValue({ connections: [], supportedProviders: [] }), updateScope: vi.fn() },
  projectsApi: { listAll: vi.fn() },
  organizationsApi: { get: vi.fn(), update: vi.fn() },
  permissionsApi: { getEffective: vi.fn() },
}));

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const LABEL = 'Allow stored VCS credentials on agent pools';

// The server's copy of the attribute, which a PATCH changes and a later GET reads back.
let stored = false;

function org(): Organization {
  return { id: 'acme', name: 'acme', allow_stored_vcs_credentials_on_agent_pools: stored, created_at: '', updated_at: '' };
}

function permissions(owner: boolean): EffectivePermissions {
  return { 'org:admin': owner, 'org:manage-membership': true } as Partial<EffectivePermissions> as EffectivePermissions;
}

function renderPage(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/settings/vcs-connections']}>
        <Routes>
          <Route path="/app/:orgName/settings/vcs-connections" element={<VCSConnections />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('the Allow stored VCS credentials on agent pools switch', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stored = false;
    vi.mocked(organizationsApi.get).mockImplementation(() => Promise.resolve(org()));
    vi.mocked(organizationsApi.update).mockImplementation((_name, body) => {
      const attrs = (body as { data: { attributes: Record<string, unknown> } }).data.attributes;
      stored = attrs['allow-stored-vcs-credentials-on-agent-pools'] as boolean;
      return Promise.resolve(org());
    });
  });

  it('reads the attribute, and its line names the stored credential', async () => {
    stored = true;
    vi.mocked(permissionsApi.getEffective).mockResolvedValue(permissions(true));
    renderPage();

    const toggle = await screen.findByRole('switch', { name: LABEL });
    await waitFor(() => { expect(toggle).toBeChecked(); });
    expect(screen.getByText(LABEL)).toBeInTheDocument();
    expect(screen.getByText(/stored credential/)).toHaveTextContent(
      'A stored credential (from a GitHub token, GitLab, Bitbucket, Azure DevOps or Generic Git connection) then reaches the agent pools that run this organization\'s file syncs. GitHub App connections always give file syncs a read-only token for one repository.',
    );
  });

  it('saves the attribute when an owner turns it on and off, and shows the saved value', async () => {
    vi.mocked(permissionsApi.getEffective).mockResolvedValue(permissions(true));
    const user = userEvent.setup();
    renderPage();

    const toggle = await screen.findByRole('switch', { name: LABEL });
    await waitFor(() => { expect(toggle).toBeEnabled(); });
    expect(toggle).not.toBeChecked();

    await user.click(toggle);
    await waitFor(() => { expect(toggle).toBeChecked(); });
    expect(organizationsApi.update).toHaveBeenLastCalledWith('acme', {
      data: { type: 'organizations', attributes: { 'allow-stored-vcs-credentials-on-agent-pools': true } },
    });
    expect(stored).toBe(true);

    await user.click(toggle);
    await waitFor(() => { expect(toggle).not.toBeChecked(); });
    expect(organizationsApi.update).toHaveBeenLastCalledWith('acme', {
      data: { type: 'organizations', attributes: { 'allow-stored-vcs-credentials-on-agent-pools': false } },
    });
    expect(stored).toBe(false);
  });

  it('is disabled with a note for a member who manages membership but is not an owner', async () => {
    stored = true;
    vi.mocked(permissionsApi.getEffective).mockResolvedValue(permissions(false));
    renderPage();

    const toggle = await screen.findByRole('switch', { name: LABEL });
    await waitFor(() => { expect(toggle).toBeChecked(); });
    expect(await screen.findByText(/Only organization owners can change this setting/)).toBeInTheDocument();
    expect(toggle).toBeDisabled();
    expect(organizationsApi.update).not.toHaveBeenCalled();
  });

  it('follows org:manage-membership against an API that does not report org:admin', async () => {
    vi.mocked(permissionsApi.getEffective).mockResolvedValue({ 'org:manage-membership': true } as EffectivePermissions);
    const user = userEvent.setup();
    renderPage();

    const toggle = await screen.findByRole('switch', { name: LABEL });
    await waitFor(() => { expect(toggle).toBeEnabled(); });
    await user.click(toggle);
    await waitFor(() => { expect(toggle).toBeChecked(); });
    expect(stored).toBe(true);
  });

  it('shows an error with a retry and no switch when the first read fails, and the saved value after a retry', async () => {
    stored = true;
    vi.mocked(permissionsApi.getEffective).mockResolvedValue(permissions(true));
    vi.mocked(organizationsApi.get).mockRejectedValueOnce(new Error('unavailable'));
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText(/Could not load the organization setting/)).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: LABEL })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Retry/ }));
    const toggle = await screen.findByRole('switch', { name: LABEL });
    await waitFor(() => { expect(toggle).toBeChecked(); });
    expect(screen.queryByText(/Could not load the organization setting/)).not.toBeInTheDocument();
  });

  it('shows an error with a retry and no switch when a cached value fails to refresh, and the saved value after a retry', async () => {
    stored = true;
    vi.mocked(permissionsApi.getEffective).mockResolvedValue(permissions(true));
    vi.mocked(organizationsApi.get).mockRejectedValueOnce(new Error('unavailable'));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    // A cached false from an earlier visit, stale so that the page refreshes it.
    client.setQueryData(['orgSettings', 'acme'], { ...org(), allow_stored_vcs_credentials_on_agent_pools: false }, { updatedAt: 0 });
    const user = userEvent.setup();
    renderPage(client);

    expect(await screen.findByText(/Could not load the organization setting/)).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: LABEL })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Retry/ }));
    const toggle = await screen.findByRole('switch', { name: LABEL });
    await waitFor(() => { expect(toggle).toBeChecked(); });
  });
});


it('shows live resource counts and the saved attach outcome for the matching connection', async () => {
  vi.mocked(organizationsApi.get).mockResolvedValue(org());
  vi.mocked(permissionsApi.getEffective).mockResolvedValue(permissions(true));
  const common = { organization_id: 'acme', provider: 'github', account_type: 'organization', created_at: '', updated_at: '' } as const;
  vi.mocked(vcsConnectionsApi.listWithSupport).mockResolvedValueOnce({
    supportedProviders: ['github'],
    connections: [
      {
        ...common,
        id: 'one',
        account_name: 'infra',
        'resource-count': 6,
        'last-reattach': { at: '2026-12-27T12:00:00Z', counts: { workspaces: { attached: 1, 'not-attached': 2 } } },
      },
      { ...common, id: 'two', account_name: 'platform', 'resource-count': 0 },
    ],
  });

  renderPage();

  const first = within(await screen.findByRole('row', { name: /infra/ }));
  expect(first.getByText('6')).toBeInTheDocument();
  await userEvent.click(first.getByText('Last attach: 1 attached, 2 still detached'));
  expect(first.getByText('Workspaces: 1 attached, 2 still detached')).toBeVisible();
  const second = within(screen.getByRole('row', { name: /platform/ }));
  expect(second.getByRole('cell', { name: '0' })).toBeInTheDocument();
  expect(second.queryByText(/Last attach/)).not.toBeInTheDocument();

});

describe('project scope', () => {
  const connection: VCSConnection = {
    id: 'connection', organization_id: 'acme', provider: 'github', account_name: 'infra-app',
    account_type: 'organization', created_at: '', updated_at: '',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(organizationsApi.get).mockResolvedValue(org());
    vi.mocked(permissionsApi.getEffective).mockResolvedValue({
      ...permissions(true), 'org:manage-vcs-settings': true,
    });
  });

  it('uses the existing row layout against an API without scope', async () => {
    vi.mocked(vcsConnectionsApi.listWithSupport).mockResolvedValue({ connections: [connection], supportedProviders: [] });
    renderPage();

    expect(await screen.findByText('infra-app')).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Scope' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Actions for infra-app' })).not.toBeInTheDocument();
  });

  it('shows the scope, lets a manager edit it and shows the conflict in the dialog', async () => {
    vi.mocked(vcsConnectionsApi.listWithSupport).mockResolvedValue({ connections: [{ ...connection, 'organization-scoped': true }], supportedProviders: [] });
    vi.mocked(projectsApi.listAll).mockResolvedValue([
      { id: 'project', name: 'Infrastructure', organization_id: 'acme', created_at: '', updated_at: '' },
    ]);
    vi.mocked(vcsConnectionsApi.updateScope).mockRejectedValue(Object.assign(new Error('Scope would cut off existing resources'), {
      status: 409,
      meta: { counts: { workspaces: 2 }, 'retained-counts': { workspaces: 1 }, users: [{ kind: 'workspaces', id: 'ws-1', name: 'prod', project: 'project' }] },
    }));
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText('Whole organization')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Actions for infra-app' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Limit to projects' }));
    await user.click(await screen.findByRole('combobox', { name: 'Allowed projects' }));
    await user.click(await screen.findByRole('option', { name: 'Infrastructure' }));
    await user.click(screen.getByRole('button', { name: 'Save scope' }));
    expect(vcsConnectionsApi.updateScope).toHaveBeenCalledWith('connection', false, ['project']);
    expect(await screen.findByText('2 workspaces (1 affected by deletion)')).toBeInTheDocument();
    expect(screen.getByText('Review Recently deleted in Organization Settings.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'prod' })).toHaveAttribute('href', '/app/acme/workspaces/prod');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('shows the saved scope in the table without a reload', async () => {
    let allowed: string[] | undefined;
    vi.mocked(vcsConnectionsApi.listWithSupport).mockImplementation(() => Promise.resolve({
      connections: [{ ...connection, 'organization-scoped': !allowed, allowedProjectIds: allowed ?? [], allowedProjectCount: allowed?.length ?? 0 }], supportedProviders: [],
    }));
    vi.mocked(projectsApi.listAll).mockResolvedValue([
      { id: 'project', name: 'Infrastructure', organization_id: 'acme', created_at: '', updated_at: '' },
    ]);
    vi.mocked(vcsConnectionsApi.updateScope).mockImplementation((_id, _organizationScoped, ids) => {
      allowed = ids;
      return Promise.resolve(connection);
    });
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText('Whole organization')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Actions for infra-app' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Limit to projects' }));
    await user.click(await screen.findByRole('combobox', { name: 'Allowed projects' }));
    await user.click(await screen.findByRole('option', { name: 'Infrastructure' }));
    await user.click(screen.getByRole('button', { name: 'Save scope' }));
    expect(await screen.findByText('1 project')).toBeInTheDocument();
  });

  it('says that the connections could not load, and loads them on a retry', async () => {
    vi.mocked(vcsConnectionsApi.listWithSupport).mockRejectedValueOnce(new Error('unavailable'));
    vi.mocked(vcsConnectionsApi.listWithSupport).mockResolvedValue({ connections: [connection], supportedProviders: [] });
    const user = userEvent.setup();
    renderPage();

    const failure = await screen.findByText('Could not load the VCS connections');
    expect(screen.queryByText('No VCS Connections')).not.toBeInTheDocument();
    await user.click(within(failure.closest<HTMLElement>('[role="alert"]')!).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('infra-app')).toBeInTheDocument();
  });
});
