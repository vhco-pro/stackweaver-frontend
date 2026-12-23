// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// The Git credentials panel on a workspace's Variables tab (private Git module credentials, AC-12):
// it lists the credentials that reach the workspace with the scope that grants each one, and its
// SSH key selector assigns or clears the workspace's SSH key through the TFE relationship. It shows
// only when the organization payload carries `can-manage-git-credentials`.

import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { gitCredentialsApi, workspaceSshKeyApi, type GitCredential } from '@/api/gitCredentials';
import { organizationsApi, type Organization } from '@/api/client';
import { WorkspaceGitCredentials } from '@/components/workspace/WorkspaceGitCredentials';

vi.mock('@/api/gitCredentials', () => ({
  gitCredentialsApi: { list: vi.fn() },
  workspaceSshKeyApi: { assign: vi.fn() },
}));
vi.mock('@/api/client', () => ({ organizationsApi: { get: vi.fn() } }));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const PROJECT_ID = '0b9c1d6e-1111-4c1e-9d55-6a1f2b3c4d5e';
const OTHER_PROJECT = '9f9f9f9f-2222-4c1e-9d55-6a1f2b3c4d5e';

function cred(overrides: Partial<GitCredential>): GitCredential {
  return {
    id: 'gitcred-x',
    name: 'x',
    kind: 'https-token',
    host: 'git.example.com',
    path_prefix: '',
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

const credentials: GitCredential[] = [
  cred({ id: 'gitcred-global', name: 'org-wide', global: true }),
  cred({ id: 'gitcred-project', name: 'project-token', project_ids: [PROJECT_ID] }),
  cred({ id: 'gitcred-ws', name: 'workspace-token', workspace_ids: ['ws-1'] }),
  cred({ id: 'gitcred-elsewhere', name: 'other-team', project_ids: [OTHER_PROJECT], workspace_ids: ['ws-2'] }),
  cred({ id: 'sshkey-1', name: 'deploy-key', kind: 'ssh-key', host: '', username: '' }),
  cred({ id: 'sshkey-2', name: 'other-key', kind: 'ssh-key', host: '', username: '' }),
];

function org(permissions: Record<string, boolean>): Organization {
  return { id: 'acme', name: 'acme', created_at: '', updated_at: '', permissions };
}

function renderPanel(sshKeyId: string | null = null, onChange = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <WorkspaceGitCredentials
          orgName="acme"
          workspace={{ id: 'ws-1', project_id: PROJECT_ID, ssh_key_id: sshKeyId }}
          onSshKeyChange={onChange}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return onChange;
}

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(organizationsApi.get).mockResolvedValue(org({ 'can-manage-git-credentials': true }));
  vi.mocked(gitCredentialsApi.list).mockResolvedValue(credentials);
  vi.mocked(workspaceSshKeyApi.assign).mockResolvedValue(undefined);
});

describe('the workspace Git credentials panel', () => {
  it('lists the credentials that reach the workspace with their scope', async () => {
    renderPanel('sshkey-1');
    const list = await screen.findByRole('list', { name: 'Git credentials for this workspace' });
    const items = within(list).getAllByRole('listitem');
    const byName = (name: string) => items.find((i) => within(i).queryByText(name));

    expect(byName('org-wide')).toHaveTextContent('All workspaces');
    expect(byName('project-token')).toHaveTextContent("This workspace's project");
    expect(byName('workspace-token')).toHaveTextContent('This workspace');
    expect(byName('deploy-key')).toHaveTextContent('Assigned SSH key');
    expect(byName('other-team')).toBeUndefined();
    expect(byName('other-key')).toBeUndefined();
  });

  it('assigns the SSH key through the workspace relationship', async () => {
    const user = userEvent.setup();
    const onChange = renderPanel(null);
    await user.click(await screen.findByRole('combobox', { name: 'SSH key' }));
    await user.click(await screen.findByRole('option', { name: 'deploy-key' }));
    await waitFor(() => { expect(workspaceSshKeyApi.assign).toHaveBeenCalledWith('ws-1', 'sshkey-1'); });
    await waitFor(() => { expect(onChange).toHaveBeenCalled(); });
  });

  it('clears the SSH key with None', async () => {
    const user = userEvent.setup();
    renderPanel('sshkey-1');
    await user.click(await screen.findByRole('combobox', { name: 'SSH key' }));
    await user.click(await screen.findByRole('option', { name: 'None' }));
    await waitFor(() => { expect(workspaceSshKeyApi.assign).toHaveBeenCalledWith('ws-1', null); });
  });

  it('shows an error with a retry when the credentials fail to load', async () => {
    vi.mocked(gitCredentialsApi.list).mockRejectedValueOnce(new Error('unavailable'));
    const user = userEvent.setup();
    renderPanel();
    expect(await screen.findByText('Could not load the Git credentials.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Retry/ }));
    expect(await screen.findByRole('list', { name: 'Git credentials for this workspace' })).toBeInTheDocument();
  });

  it('is hidden when the organization payload has no can-manage-git-credentials', async () => {
    vi.mocked(organizationsApi.get).mockResolvedValue(org({}));
    renderPanel();
    await waitFor(() => { expect(organizationsApi.get).toHaveBeenCalled(); });
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    expect(screen.queryByRole('heading', { name: 'Git credentials' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'SSH key' })).not.toBeInTheDocument();
    expect(gitCredentialsApi.list).not.toHaveBeenCalled();
  });
});
