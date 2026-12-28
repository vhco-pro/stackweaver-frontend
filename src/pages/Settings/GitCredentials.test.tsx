// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// The Git credentials settings page (private Git module credentials, AC-12): it lists the
// organization's credentials with their kind, host, path prefix and grants, and creates, edits,
// grants and deletes them in dialogs. Secrets are write-only: a dialog never prefills one, and
// editing offers to replace it. The Settings hub entry and the page itself show only when the
// organization payload carries `can-manage-git-credentials`, which an older API does not send.

import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, MemoryRouter, Route, RouterProvider, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { gitCredentialsApi, type GitCredential } from '@/api/gitCredentials';
import { organizationsApi, projectsApi, vcsConnectionsApi, workspacesApi, type Organization } from '@/api/client';
import { OrganizationGuard } from '@/components/routes/OrganizationGuard';
import { OrganizationContext } from '@/contexts/OrganizationContext';
import GitCredentials from './GitCredentials';
import Settings from '../Settings';
import { toast } from '@/lib/toast';

vi.mock('@/api/gitCredentials', () => ({
  gitCredentialsApi: {
    list: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    grantWorkspaces: vi.fn(),
    revokeWorkspaces: vi.fn(),
    grantProjects: vi.fn(),
    revokeProjects: vi.fn(),
  },
  workspaceSshKeyApi: { assign: vi.fn() },
}));

vi.mock('@/api/client', () => ({
  organizationsApi: { get: vi.fn() },
  projectsApi: { listAll: vi.fn() },
  workspacesApi: { list: vi.fn(), search: vi.fn(), getById: vi.fn() },
  vcsConnectionsApi: { list: vi.fn() },
  agentPoolsApi: { list: vi.fn() },
  organizationMembershipsApi: { list: vi.fn() },
  usageApi: { get: vi.fn() },
}));

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => ({ canManageWorkspaces: true }) }));
vi.mock('@/hooks/usePlatformAdmin', () => ({
  usePlatformAdmin: () => ({ isSiteAdmin: false, declared: false, canCreateOrganizations: true, loading: false, isError: false }),
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ session: null }) }));

const PROJECT_ID = '0b9c1d6e-1111-4c1e-9d55-6a1f2b3c4d5e';

function cred(overrides: Partial<GitCredential>): GitCredential {
  return {
    id: 'gitcred-1',
    name: 'gitlab-modules',
    kind: 'https-token',
    host: 'gitlab.example.com',
    path_prefix: 'platform/modules',
    username: 'git',
    known_hosts: '',
    global: false,
    secret_set: true,
    vcs_connection_id: null,
    workspace_ids: [],
    project_ids: [],
    created_at: '',
    updated_at: '',
    ...overrides,
  };
}

const httpsCred = cred({ project_ids: [PROJECT_ID], workspace_ids: ['ws-net'] });
const sshCred = cred({ id: 'sshkey-1', name: 'deploy-key', kind: 'ssh-key', host: 'git.example.com', path_prefix: '', username: '', global: true });
const appCred = cred({ id: 'gitcred-2', name: 'github-acme', kind: 'github-app', host: 'github.com', path_prefix: 'acme/modules', username: '', secret_set: false, vcs_connection_id: 'vcs-app' });

function org(permissions: Record<string, boolean>): Organization {
  return { id: 'acme', name: 'acme', created_at: '', updated_at: '', permissions };
}

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/app/:orgName/settings" element={<Settings />} />
          <Route path="/app/:orgName/settings/git-credentials" element={<GitCredentials />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const renderPage = () => renderAt('/app/acme/settings/git-credentials');

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(organizationsApi.get).mockResolvedValue(org({ 'can-manage-git-credentials': true }));
  vi.mocked(gitCredentialsApi.list).mockResolvedValue([httpsCred, sshCred, appCred]);
  vi.mocked(gitCredentialsApi.create).mockImplementation((_org, input) => Promise.resolve(cred({ id: 'gitcred-new', name: input.name ?? '' })));
  vi.mocked(gitCredentialsApi.update).mockImplementation((id) => Promise.resolve(cred({ id })));
  vi.mocked(gitCredentialsApi.delete).mockResolvedValue({});
  vi.mocked(gitCredentialsApi.grantWorkspaces).mockResolvedValue({});
  vi.mocked(gitCredentialsApi.revokeWorkspaces).mockResolvedValue({});
  vi.mocked(gitCredentialsApi.grantProjects).mockResolvedValue({});
  vi.mocked(gitCredentialsApi.revokeProjects).mockResolvedValue({});
  vi.mocked(projectsApi.listAll).mockResolvedValue([
    { id: PROJECT_ID, organization_id: 'acme', name: 'infra', created_at: '', updated_at: '' },
  ]);
  vi.mocked(workspacesApi.search).mockResolvedValue({
    data: [], projects: [],
    meta: { pagination: { 'current-page': 1, 'page-size': 100, 'prev-page': null, 'next-page': null, 'total-pages': 0, 'total-count': 0 } },
  });
  vi.mocked(workspacesApi.list).mockResolvedValue({
    data: [
      { id: 'ws-net', project_id: PROJECT_ID, name: 'net-prod', created_at: '', updated_at: '' },
      { id: 'ws-app', project_id: PROJECT_ID, name: 'app-prod', created_at: '', updated_at: '' },
    ],
    meta: { pagination: { 'current-page': 1, 'page-size': 100, 'prev-page': null, 'next-page': null, 'total-pages': 1, 'total-count': 2 } },
  });
  vi.mocked(vcsConnectionsApi.list).mockResolvedValue([
    { id: 'vcs-app', organization_id: 'acme', provider: 'github', account_name: 'acme', account_type: 'organization', installation_id: '42', created_at: '', updated_at: '' },
    { id: 'vcs-ado', organization_id: 'acme', provider: 'azure_devops', account_name: 'acme-ado', account_type: 'organization', created_at: '', updated_at: '' },
  ]);
});

/** Lets a resolved query render before asserting that something stays hidden. */
const settle = () => new Promise((resolve) => { setTimeout(resolve, 20); });

async function rowFor(name: string) {
  const rows = await screen.findAllByTestId('git-credential-row');
  const row = rows.find((r) => within(r).queryByText(name));
  if (!row) throw new Error(`no row for ${name}`);
  return row;
}

async function chooseKind(user: ReturnType<typeof userEvent.setup>, label: string) {
  await user.click(screen.getByRole('combobox', { name: 'Kind' }));
  await user.click(await screen.findByRole('option', { name: label }));
}

describe('Git credentials page', () => {
  it('discards the credential draft when browser Back changes the organization', async () => {
    const user = userEvent.setup();
    const acme = org({ 'can-manage-git-credentials': true });
    const globex = { ...acme, id: 'globex', name: 'globex' };
    vi.mocked(organizationsApi.get).mockImplementation((name) => Promise.resolve(name === 'acme' ? acme : globex));
    vi.mocked(gitCredentialsApi.list).mockImplementation((name) => Promise.resolve([cred({ name: `${name}-modules` })]));
    const router = createMemoryRouter([{
      path: '/app/:orgName/settings/git-credentials',
      element: <OrganizationGuard><GitCredentials /></OrganizationGuard>,
    }], { initialEntries: ['/app/acme/settings/git-credentials'] });

    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <OrganizationContext.Provider value={{
          currentOrg: acme,
          organizations: [acme, globex],
          loading: false,
          setCurrentOrg: vi.fn(),
          switchOrganization: vi.fn(),
          hasAccess: (name) => name === acme.name || name === globex.name,
          refreshOrganizations: vi.fn(),
        }}>
          <RouterProvider router={router} />
        </OrganizationContext.Provider>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('acme-modules')).toBeInTheDocument();
    await act(() => router.navigate('/app/globex/settings/git-credentials'));
    expect(await screen.findByText('globex-modules')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Add credential/ }));
    await user.type(screen.getByLabelText('Token'), 'globex-test-token');
    expect(screen.getByLabelText('Token')).toHaveValue('globex-test-token');

    await act(() => router.navigate(-1));
    expect(await screen.findByText('acme-modules')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Add credential/ }));
    expect(screen.getByLabelText('Token')).toHaveValue('');
  });

  it('lists each credential with its kind, host, path prefix and grants', async () => {
    renderPage();
    const https = await rowFor('gitlab-modules');
    expect(within(https).getByText('HTTPS token')).toBeInTheDocument();
    expect(within(https).getByText('gitlab.example.com')).toBeInTheDocument();
    expect(within(https).getByText('platform/modules')).toBeInTheDocument();
    await waitFor(() => { expect(https).toHaveTextContent('Project infra'); });
    expect(https).toHaveTextContent('Workspace net-prod');

    const ssh = await rowFor('deploy-key');
    expect(within(ssh).getByText('SSH key')).toBeInTheDocument();
    expect(ssh).toHaveTextContent('All workspaces');

    const app = await rowFor('github-acme');
    expect(within(app).getByText('GitHub App')).toBeInTheDocument();
    expect(within(app).getByText('acme/modules')).toBeInTheDocument();
  });

  it('shows an error with a retry when the list fails to load', async () => {
    vi.mocked(gitCredentialsApi.list).mockRejectedValueOnce(new Error('unavailable'));
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByText('Could not load the Git credentials.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Retry/ }));
    expect(await rowFor('gitlab-modules')).toBeInTheDocument();
  });

  it('offers to add the first credential when there is none', async () => {
    vi.mocked(gitCredentialsApi.list).mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText('No Git credentials yet')).toBeInTheDocument();
  });

  it('creates an HTTPS token credential with host, path prefix, username git and token', async () => {
    const user = userEvent.setup();
    renderPage();
    await rowFor('gitlab-modules');
    await user.click(screen.getByRole('button', { name: /Add credential/ }));

    expect(screen.getByLabelText('Username')).toHaveValue('git');
    expect(screen.queryByLabelText('Private key')).not.toBeInTheDocument();
    await user.click(screen.getByLabelText('Name'));
    await user.paste('gitea');
    await user.click(screen.getByLabelText('Host'));
    await user.paste('git.internal.example');
    await user.click(screen.getByLabelText('Path prefix'));
    await user.paste('infra');
    await user.click(screen.getByLabelText('Token'));
    await user.paste('glpat-secret');
    await user.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => {
      expect(gitCredentialsApi.create).toHaveBeenCalledWith('acme', expect.objectContaining({
        name: 'gitea',
        kind: 'https-token',
        host: 'git.internal.example',
        path_prefix: 'infra',
        username: 'git',
        token: 'glpat-secret',
        global: false,
      }));
    });
    const input = vi.mocked(gitCredentialsApi.create).mock.calls[0][1];
    expect(input).not.toHaveProperty('private_key');
  });

  it('creates an SSH key credential with an optional host, private key and known hosts', async () => {
    const user = userEvent.setup();
    renderPage();
    await rowFor('gitlab-modules');
    await user.click(screen.getByRole('button', { name: /Add credential/ }));
    await chooseKind(user, 'SSH key');

    expect(screen.queryByLabelText('Token')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Username')).not.toBeInTheDocument();
    await user.click(screen.getByLabelText('Name'));
    await user.paste('ssh-modules');
    await user.click(screen.getByLabelText('Private key'));
    await user.paste('-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----');
    await user.click(screen.getByLabelText('Known hosts'));
    await user.paste('git.example.com ssh-ed25519 AAAA');
    await user.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => {
      expect(gitCredentialsApi.create).toHaveBeenCalledWith('acme', expect.objectContaining({
        name: 'ssh-modules',
        kind: 'ssh-key',
        host: '',
        private_key: '-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----',
        known_hosts: 'git.example.com ssh-ed25519 AAAA',
      }));
    });
    const input = vi.mocked(gitCredentialsApi.create).mock.calls[0][1];
    expect(input).not.toHaveProperty('token');
  });

  it('creates a GitHub App credential from one of the GitHub App connections', async () => {
    const user = userEvent.setup();
    renderPage();
    await rowFor('gitlab-modules');
    await user.click(screen.getByRole('button', { name: /Add credential/ }));
    await chooseKind(user, 'GitHub App');

    expect(screen.queryByLabelText('Host')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Token')).not.toBeInTheDocument();
    await user.click(screen.getByLabelText('Name'));
    await user.paste('github-modules');
    await user.click(screen.getByRole('combobox', { name: 'GitHub App connection' }));
    // Only the GitHub App connection is offered; the Azure DevOps one cannot mint a token.
    expect(screen.queryByRole('option', { name: /acme-ado/ })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('option', { name: /acme/ }));
    await user.click(screen.getByLabelText('Path prefix'));
    await user.paste('acme');
    await user.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => {
      expect(gitCredentialsApi.create).toHaveBeenCalledWith('acme', expect.objectContaining({
        name: 'github-modules',
        kind: 'github-app',
        vcs_connection_id: 'vcs-app',
        path_prefix: 'acme',
      }));
    });
  });

  it('never prefills a secret on edit, and sends one only after Replace', async () => {
    const user = userEvent.setup();
    renderPage();
    const row = await rowFor('gitlab-modules');
    await user.click(within(row).getByRole('button', { name: /Edit/ }));

    expect(screen.getByLabelText('Name')).toHaveValue('gitlab-modules');
    expect(screen.queryByRole('combobox', { name: 'Kind' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Token')).not.toBeInTheDocument();
    expect(screen.getByText('A token is set.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => { expect(gitCredentialsApi.update).toHaveBeenCalledTimes(1); });
    expect(vi.mocked(gitCredentialsApi.update).mock.calls[0][1]).not.toHaveProperty('token');

    await user.click(within(row).getByRole('button', { name: /Edit/ }));
    await user.click(screen.getByRole('button', { name: 'Replace token' }));
    const token = screen.getByLabelText('Token');
    expect(token).toHaveValue('');
    await user.click(token);
    await user.paste('new-secret');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => { expect(gitCredentialsApi.update).toHaveBeenCalledTimes(2); });
    expect(vi.mocked(gitCredentialsApi.update).mock.calls[1]).toEqual(['gitcred-1', expect.objectContaining({ token: 'new-secret' })]);
  });

  it('omits the untouched project grants when editing workspace grants', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(within(await rowFor('gitlab-modules')).getByRole('button', { name: /Edit/ }));
    await user.click(screen.getByRole('button', { name: /Workspaces/ }));
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'net-prod' }));
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => { expect(gitCredentialsApi.update).toHaveBeenCalledTimes(1); });
    const input = vi.mocked(gitCredentialsApi.update).mock.calls[0][1];
    expect(input.workspace_ids).toEqual([]);
    expect(input).not.toHaveProperty('project_ids');
  });

  it('renames a GitHub App credential when the grant filter returns no connections', async () => {
    vi.mocked(gitCredentialsApi.list).mockResolvedValue([{ ...appCred, project_ids: [PROJECT_ID] }]);
    vi.mocked(vcsConnectionsApi.list).mockResolvedValue([]);
    const user = userEvent.setup();
    renderPage();
    await user.click(within(await rowFor('github-acme')).getByRole('button', { name: /Edit/ }));
    await waitFor(() => {
      expect(screen.getByRole('combobox', { name: 'GitHub App connection' })).toHaveTextContent('VCS connection not available');
    });
    await user.type(screen.getByLabelText('Name'), '-renamed');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => { expect(gitCredentialsApi.update).toHaveBeenCalledTimes(1); });
    const input = vi.mocked(gitCredentialsApi.update).mock.calls[0][1];
    expect(input.name).toBe('github-acme-renamed');
    expect(input).not.toHaveProperty('workspace_ids');
    expect(input).not.toHaveProperty('project_ids');
    expect(input).not.toHaveProperty('vcs_connection_id');
    expect(input).not.toHaveProperty('global');
  });

  it('revokes a project grant when the remaining grant hides the connection', async () => {
    const unreadableProject = '022dfc43-202a-41f0-b44f-16d56af224a0';
    vi.mocked(gitCredentialsApi.list).mockResolvedValue([{ ...appCred, project_ids: [PROJECT_ID, unreadableProject] }]);
    vi.mocked(vcsConnectionsApi.list).mockResolvedValue([]);
    const user = userEvent.setup();
    renderPage();
    await user.click(within(await rowFor('github-acme')).getByRole('button', { name: /Edit/ }));
    await user.click(screen.getByRole('button', { name: /Projects/ }));
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'infra' }));
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.getByRole('combobox', { name: 'GitHub App connection' })).toHaveTextContent('VCS connection not available');
    });
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toBeEnabled();
    await user.click(save);
    await waitFor(() => {
      expect(gitCredentialsApi.update).toHaveBeenCalledWith(appCred.id, expect.objectContaining({ project_ids: [unreadableProject] }));
    });
  });

  it('retries workspace pagination before looking up the granted connection', async () => {
    const first = await workspacesApi.list('acme');
    vi.mocked(workspacesApi.list).mockClear().mockImplementation((_org, page) => {
      if (page === 2) return Promise.reject(new Error('unavailable'));
      return Promise.resolve({ data: [], meta: { pagination: { ...first.meta.pagination, 'next-page': 2, 'total-pages': 2 } } });
    });
    vi.mocked(gitCredentialsApi.list).mockResolvedValue([{ ...appCred, workspace_ids: ['ws-net'] }]);
    const user = userEvent.setup();
    renderPage();
    await user.click(within(await rowFor('github-acme')).getByRole('button', { name: /Edit/ }));
    const dialog = within(screen.getByRole('dialog'));
    expect(await dialog.findByRole('alert')).toHaveTextContent('Could not load workspaces.');
    expect(vcsConnectionsApi.list).not.toHaveBeenCalledWith('acme', 'none');

    vi.mocked(workspacesApi.list).mockResolvedValue(first);
    await user.click(dialog.getByRole('button', { name: 'Retry' }));
    await waitFor(() => { expect(vcsConnectionsApi.list).toHaveBeenCalledWith('acme', PROJECT_ID); });
    expect(workspacesApi.list).toHaveBeenLastCalledWith('acme', 1);
  });

  it('uses the project of a granted workspace on the next page', async () => {
    const first = await workspacesApi.list('acme');
    vi.mocked(workspacesApi.list)
      .mockResolvedValueOnce({ data: [], meta: { pagination: { ...first.meta.pagination, 'next-page': 2, 'total-pages': 2 } } })
      .mockResolvedValueOnce({ ...first, meta: { pagination: { ...first.meta.pagination, 'current-page': 2, 'prev-page': 1, 'total-pages': 2 } } });
    vi.mocked(gitCredentialsApi.list).mockResolvedValue([{ ...appCred, workspace_ids: ['ws-net'] }]);
    const user = userEvent.setup();
    renderPage();
    await user.click(within(await rowFor('github-acme')).getByRole('button', { name: /Edit/ }));

    await waitFor(() => { expect(vcsConnectionsApi.list).toHaveBeenCalledWith('acme', PROJECT_ID); });
    expect(screen.getByRole('button', { name: /Workspaces.*net-prod/ })).toBeInTheDocument();
  });

  it('retries a VCS connection load instead of showing an unavailable connection', async () => {
    const connections = await vcsConnectionsApi.list('acme');
    vi.mocked(vcsConnectionsApi.list).mockRejectedValue(new Error('offline'));
    const user = userEvent.setup();
    renderPage();
    await user.click(within(await rowFor('github-acme')).getByRole('button', { name: /Edit/ }));
    const dialog = within(screen.getByRole('dialog'));
    expect(await dialog.findByRole('alert')).toHaveTextContent('Could not load VCS connections.');
    expect(dialog.queryByText('VCS connection not available')).not.toBeInTheDocument();
    vi.mocked(vcsConnectionsApi.list).mockResolvedValue(connections);
    await user.click(dialog.getByRole('button', { name: 'Retry' }));
    await waitFor(() => { expect(dialog.getByRole('combobox', { name: 'GitHub App connection' })).toHaveTextContent('acme'); });
  });

  it('sends replacements for both grant lists in one request', async () => {
    const user = userEvent.setup();
    renderPage();
    const row = await rowFor('gitlab-modules');
    await user.click(within(row).getByRole('button', { name: /Edit/ }));

    // Revoke the project grant and net-prod, grant app-prod.
    await user.click(screen.getByRole('button', { name: /Projects/ }));
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'infra' }));
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: /Workspaces/ }));
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'net-prod' }));
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'app-prod' }));
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(gitCredentialsApi.update).toHaveBeenCalledWith('gitcred-1', expect.objectContaining({
        workspace_ids: ['ws-app'], project_ids: [],
      }));
    });
    expect(gitCredentialsApi.update).toHaveBeenCalledTimes(1);
    expect(gitCredentialsApi.grantWorkspaces).not.toHaveBeenCalled();
    expect(gitCredentialsApi.revokeWorkspaces).not.toHaveBeenCalled();
    expect(gitCredentialsApi.revokeProjects).not.toHaveBeenCalled();
    expect(gitCredentialsApi.grantProjects).not.toHaveBeenCalled();
  });

  it('makes a credential global with the all-workspaces switch', async () => {
    const user = userEvent.setup();
    renderPage();
    const row = await rowFor('gitlab-modules');
    await user.click(within(row).getByRole('button', { name: /Edit/ }));
    await user.click(screen.getByRole('switch', { name: 'All workspaces in the organization' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(gitCredentialsApi.update).toHaveBeenCalledWith('gitcred-1', expect.objectContaining({ global: true }));
    });
  });

  it('rechecks the connection for the grants and the global switch, and shows a refused edit', async () => {
    const otherProject = '1c334f37-cdd1-4601-aaa0-f169971e0d57';
    const workspaceList = await workspacesApi.list('acme');
    vi.mocked(workspacesApi.list).mockResolvedValue({
      ...workspaceList,
      data: workspaceList.data.map(w => w.id === 'ws-app' ? { ...w, project_id: otherProject } : w),
    });
    vi.mocked(gitCredentialsApi.list).mockResolvedValue([{ ...appCred, project_ids: [PROJECT_ID] }]);
    vi.mocked(gitCredentialsApi.update).mockRejectedValue(new Error('VCS connection not found'));
    const user = userEvent.setup();
    renderPage();

    const row = await rowFor('github-acme');
    await user.click(within(row).getByRole('button', { name: /Edit/ }));
    await waitFor(() => { expect(vcsConnectionsApi.list).toHaveBeenCalledWith('acme', PROJECT_ID); });
    await user.click(screen.getByRole('button', { name: /Workspaces/ }));
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'app-prod' }));
    await user.keyboard('{Escape}');
    await waitFor(() => { expect(vcsConnectionsApi.list).toHaveBeenCalledWith('acme', `${PROJECT_ID},${otherProject}`); });
    await user.click(screen.getByRole('switch', { name: 'All workspaces in the organization' }));
    await waitFor(() => { expect(vcsConnectionsApi.list).toHaveBeenCalledWith('acme', 'none'); });
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('VCS connection not found');
    });
    expect(gitCredentialsApi.update).toHaveBeenCalledExactlyOnceWith('gitcred-2', expect.objectContaining({
      global: true, workspace_ids: ['ws-app'],
    }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('deletes a credential after confirmation', async () => {
    const user = userEvent.setup();
    renderPage();
    const row = await rowFor('deploy-key');
    await user.click(within(row).getByRole('button', { name: 'Delete Git credential deploy-key' }));
    expect(gitCredentialsApi.delete).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => { expect(gitCredentialsApi.delete).toHaveBeenCalledWith('sshkey-1'); });
  });

  it('shows that Git credentials are not available when the organization does not offer them', async () => {
    vi.mocked(organizationsApi.get).mockResolvedValue(org({}));
    renderPage();
    expect(await screen.findByText('Git credentials are not available')).toBeInTheDocument();
    expect(gitCredentialsApi.list).not.toHaveBeenCalled();
  });
});

describe('the Settings hub entry for Git credentials', () => {
  it('links to the page when the organization payload allows it', async () => {
    renderAt('/app/acme/settings');
    const link = await screen.findByRole('link', { name: /Git Credentials/ });
    expect(link).toHaveAttribute('href', '/app/acme/settings/git-credentials');
  });

  it('is hidden when the organization payload has no can-manage-git-credentials', async () => {
    vi.mocked(organizationsApi.get).mockResolvedValue(org({ 'can-update-ssh-keys': true }));
    renderAt('/app/acme/settings');
    await waitFor(() => { expect(organizationsApi.get).toHaveBeenCalled(); });
    await settle();
    expect(await screen.findByRole('link', { name: /VCS Connections/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Git Credentials/ })).not.toBeInTheDocument();
  });

  it('is hidden when the caller may not manage Git credentials', async () => {
    vi.mocked(organizationsApi.get).mockResolvedValue(org({ 'can-manage-git-credentials': false }));
    renderAt('/app/acme/settings');
    await waitFor(() => { expect(organizationsApi.get).toHaveBeenCalled(); });
    await settle();
    expect(screen.queryByRole('link', { name: /Git Credentials/ })).not.toBeInTheDocument();
  });
});

it('grants a workspace found by fleet search and resolves it when reopening the credential', async () => {
  const match = { id: 'ws-120', name: 'network-120', project_id: PROJECT_ID, created_at: '', updated_at: '' };
  vi.mocked(workspacesApi.search).mockImplementation((_org, options) => Promise.resolve({
    data: options?.q === 'network' ? [match] : [], projects: [],
    meta: {
      'fleet-search': true,
      pagination: { 'current-page': 1, 'page-size': 100, 'prev-page': null, 'next-page': null, 'total-pages': 1, 'total-count': 1 },
    },
  }));
  vi.mocked(workspacesApi.getById).mockImplementation(id => Promise.resolve({ ...match, id, name: id === match.id ? match.name : 'net-prod' }));
  vi.mocked(gitCredentialsApi.update).mockImplementation(() => {
    vi.mocked(gitCredentialsApi.list).mockResolvedValue([{ ...httpsCred, workspace_ids: ['ws-net', match.id] }]);
    return Promise.resolve(httpsCred);
  });

  const user = userEvent.setup();
  renderPage();
  const row = await rowFor('gitlab-modules');
  await user.click(within(row).getByRole('button', { name: /Edit/ }));
  await user.click(await screen.findByRole('button', { name: 'Workspaces' }));
  fireEvent.change(await screen.findByRole('textbox', { name: 'Search workspaces' }), { target: { value: 'network' } });
  await user.click(await screen.findByRole('menuitemcheckbox', { name: 'network-120' }));
  await user.keyboard('{Escape}');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => {
    expect(gitCredentialsApi.update).toHaveBeenCalledWith(httpsCred.id, expect.objectContaining({ workspace_ids: ['ws-net', match.id] }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  await user.click(within(await rowFor('gitlab-modules')).getByRole('button', { name: /Edit/ }));
  expect(await screen.findByRole('button', { name: 'Remove network-120' })).toBeVisible();
  expect(vi.mocked(workspacesApi.getById).mock.calls).toContainEqual([match.id]);
  expect(vi.mocked(workspacesApi.list).mock.calls).toHaveLength(0);
});


it('filters connections by a selected workspace outside the first fleet page', async () => {
  const match = { id: 'ws-120', name: 'network-120', project_id: PROJECT_ID, created_at: '', updated_at: '' };
  vi.mocked(workspacesApi.search).mockResolvedValue({
    data: [], projects: [],
    meta: { 'fleet-search': true, pagination: {
      'current-page': 1, 'page-size': 100, 'prev-page': null, 'next-page': 2, 'total-pages': 2, 'total-count': 101,
    } },
  });
  vi.mocked(workspacesApi.getById).mockResolvedValue(match);
  vi.mocked(gitCredentialsApi.list).mockResolvedValue([{ ...appCred, workspace_ids: [match.id] }]);
  const user = userEvent.setup();
  renderPage();
  await user.click(within(await rowFor(appCred.name)).getByRole('button', { name: /Edit/ }));
  await waitFor(() => { expect(vcsConnectionsApi.list).toHaveBeenCalledWith('acme', PROJECT_ID); });
  expect(vcsConnectionsApi.list).not.toHaveBeenCalledWith('acme', 'none');
});

it('filters by live grants and keeps retained grants when adding a project', async () => {
  const retainedProject = '022dfc43-202a-41f0-b44f-16d56af224a0';
  const retainedWorkspace = 'ws-deleted';
  vi.mocked(workspacesApi.search).mockResolvedValue({
    data: [], projects: [],
    meta: { 'fleet-search': true, pagination: {
      'current-page': 1, 'page-size': 100, 'prev-page': null, 'next-page': null, 'total-pages': 0, 'total-count': 0,
    } },
  });
  vi.mocked(workspacesApi.getById).mockRejectedValue(Object.assign(new Error('Workspace not found'), { status: 404 }));
  vi.mocked(gitCredentialsApi.list).mockResolvedValue([{
    ...appCred, project_ids: [retainedProject], workspace_ids: [retainedWorkspace],
  }]);

  const user = userEvent.setup();
  renderPage();
  await user.click(within(await rowFor(appCred.name)).getByRole('button', { name: /Edit/ }));
  const dialog = within(screen.getByRole('dialog'));
  await user.click(dialog.getByRole('button', { name: /Projects/ }));
  await user.click(await screen.findByRole('menuitemcheckbox', { name: 'infra' }));
  await user.keyboard('{Escape}');
  await waitFor(() => { expect(vcsConnectionsApi.list).toHaveBeenCalledWith('acme', PROJECT_ID); });
  expect(dialog.queryByText('Could not load workspaces.')).not.toBeInTheDocument();
  expect(vi.mocked(vcsConnectionsApi.list).mock.calls.every(([, filter]) => !filter?.includes(retainedProject))).toBe(true);
  await user.click(dialog.getByRole('button', { name: 'Save' }));
  await waitFor(() => {
    expect(gitCredentialsApi.update).toHaveBeenCalledWith(appCred.id, expect.objectContaining({ project_ids: [retainedProject, PROJECT_ID] }));
  });
  expect(vi.mocked(gitCredentialsApi.update).mock.calls[0][1]).not.toHaveProperty('workspace_ids');
});
