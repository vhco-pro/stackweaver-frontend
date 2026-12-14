// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// The organization switch on VCS Connections (#1113, D2, AC-26, AC-27): "Allow stored VCS
// credentials on agent pools" reads and saves the organization attribute
// `allow-stored-vcs-credentials-on-agent-pools`, its line names the stored credential it lets
// reach agent pools, and a member who may not manage the organization sees it disabled with a note.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import VCSConnections from './VCSConnections';
import { organizationsApi, permissionsApi, type EffectivePermissions, type Organization } from '@/api/client';

vi.mock('@/api/client', () => ({
  vcsConnectionsApi: { list: vi.fn().mockResolvedValue([]) },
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

function permissions(manage: boolean): EffectivePermissions {
  return { 'org:manage-membership': manage } as EffectivePermissions;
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
      'A stored credential (from a GitHub token, GitLab, Bitbucket or Azure DevOps connection) then reaches the agent pools that run this organization\'s file syncs. GitHub App connections always give file syncs a read-only token for one repository.',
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

  it('is disabled with a note for a member who may not manage the organization', async () => {
    stored = true;
    vi.mocked(permissionsApi.getEffective).mockResolvedValue(permissions(false));
    renderPage();

    const toggle = await screen.findByRole('switch', { name: LABEL });
    await waitFor(() => { expect(toggle).toBeChecked(); });
    expect(await screen.findByText(/Only members who may manage the organization can change this setting/)).toBeInTheDocument();
    expect(toggle).toBeDisabled();
    expect(organizationsApi.update).not.toHaveBeenCalled();
  });

  it('is enabled and saves for a member whose effective permissions grant org:manage-membership without the owners team', async () => {
    // The page reads only the effective permissions, which grant org:manage-membership to a member of
    // a team with delegated membership management as they do to the owners team.
    vi.mocked(permissionsApi.getEffective).mockResolvedValue(permissions(true));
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
