// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// The connection cards are not form controls, so a form that locks itself while it saves has to tell
// the picker.

import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { vcsConnectionsApi } from '@/api/client';
import { ansiblePlaybooksApi } from '@/api/ansible';
import { useVcsRepoBrowser } from '@/components/ansible/useVcsRepoBrowser';
import { VcsRepoBranchPicker } from './VcsRepoBranchPicker';

it.each([[false, 1], [true, 0]])('with disabled %s, a click on a connection selects it %i time(s)', async (disabled, times) => {
  const selectConnection = vi.fn();
  const browser = {
    connections: [{ id: 'vcs-1', provider: 'github', account_name: 'acme', account_type: 'Organization' }],
    connectionId: '', repositories: [], branches: [], files: [], selectConnection,
  } as unknown as ReturnType<typeof useVcsRepoBrowser>;
  render(<MemoryRouter><VcsRepoBranchPicker organizationName="acme" browser={browser} disabled={disabled} /></MemoryRouter>);

  await userEvent.click(screen.getByText('Organization'));
  expect(selectConnection).toHaveBeenCalledTimes(times);
});

it('opens VCS connections inside the frontend mount', async () => {
  const open = vi.spyOn(window, 'open').mockReturnValue(null);
  const browser = {
    connections: [{ id: 'vcs-1', provider: 'github', account_name: 'acme', account_type: 'Organization' }],
    connectionId: '', repositories: [],
  } as unknown as ReturnType<typeof useVcsRepoBrowser>;
  render(
    <MemoryRouter basename="/stack" initialEntries={['/stack/app/acme']}>
      <VcsRepoBranchPicker organizationName="acme" browser={browser} />
    </MemoryRouter>,
  );

  try {
    await userEvent.click(screen.getByRole('button', { name: 'Connect to a different VCS' }));
    expect(open).toHaveBeenCalledWith('/stack/app/acme/settings/vcs-connections', '_blank');
  } finally {
    open.mockRestore();
  }
});

it.each(['project-one', 'none'])('lists connections for %s and does not browse a missing selection', async (project) => {
  vi.spyOn(vcsConnectionsApi, 'list').mockResolvedValue([
    { id: 'visible', provider: 'github', account_name: 'visible-app', account_type: 'organization', organization_id: 'acme', created_at: '', updated_at: '' },
  ]);
  const repos = vi.spyOn(vcsConnectionsApi, 'listAllRepositories').mockResolvedValue([]);
  const branches = vi.spyOn(vcsConnectionsApi, 'listBranches').mockResolvedValue([]);
  const files = vi.spyOn(ansiblePlaybooksApi, 'listVcsFiles').mockResolvedValue({ data: [] });
  function Form() {
    const browser = useVcsRepoBrowser('acme', true, { connectionId: 'hidden', repository: 'acme/infra', branch: 'main' }, project);
    return <VcsRepoBranchPicker organizationName="acme" browser={browser} />;
  }
  try {
    render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><Form /></QueryClientProvider></MemoryRouter>);
    expect(await screen.findByText('VCS connection not available')).toBeInTheDocument();
    expect(vcsConnectionsApi.list).toHaveBeenCalledWith('acme', project);
    expect(screen.getByRole('button', { name: /visible-app/ })).toBeInTheDocument();
    expect(repos).not.toHaveBeenCalled();
    expect(branches).not.toHaveBeenCalled();
    expect(files).not.toHaveBeenCalled();
  } finally {
    vi.restoreAllMocks();
  }
});

it('accepts a nested repository and a typed branch for a connection without repository listing', () => {
  const client = new QueryClient();
  const selectRepository = vi.fn();
  const selectBranch = vi.fn();
  const conn = { id: 'git-1', provider: 'git', account_name: 'Internal', account_type: 'server',
    url: 'https://git.example.test/prefix', capabilities: ['branch-listing'] };
  const browser = {
    connections: [conn], connectionId: conn.id, connection: conn, repository: 'team/group/repo.git', branch: '',
    repositories: [], branches: [], files: [], selectRepository, selectBranch,
  } as unknown as ReturnType<typeof useVcsRepoBrowser>;
  render(
    <MemoryRouter>
      <QueryClientProvider client={client}><VcsRepoBranchPicker organizationName="acme" browser={browser} /></QueryClientProvider>
    </MemoryRouter>,
  );
  expect(screen.getByText('https://git.example.test/prefix/team/group/repo.git')).toBeVisible();
  fireEvent.change(screen.getByRole('textbox', { name: 'Repository' }), { target: { value: 'single.git' } });
  fireEvent.change(screen.getByRole('combobox', { name: 'Branch' }), { target: { value: 'release' } });
  expect(selectRepository).toHaveBeenCalledWith('single.git');
  expect(selectBranch).toHaveBeenCalledWith('release');
});
