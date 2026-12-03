// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { ansiblePlaybooksApi, type AnsiblePlaybook } from '@/api/ansible';
import { vcsConnectionsApi } from '@/api/client';
import PlaybookDetail from './PlaybookDetail';

vi.mock('@/api/ansible', () => ({
  ansiblePlaybooksApi: {
    get: vi.fn(),
    listVcsFiles: vi.fn().mockResolvedValue({ data: [] }),
  },
}));

vi.mock('@/api/client', () => ({
  vcsConnectionsApi: {
    list: vi.fn().mockResolvedValue([{ id: 'vcs-1', provider: 'github', name: 'Example VCS' }]),
    listAllRepositories: vi.fn().mockResolvedValue([]),
    listBranches: vi.fn().mockResolvedValue([]),
    listProjects: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ currentOrg: null }),
}));

function renderCachedPlaybook() {
  const playbook: AnsiblePlaybook = {
    id: 'playbook-1', project_id: 'project-1', name: 'Patch web servers',
    description: 'Scheduled maintenance', playbook_path: 'ops/patch.yml',
    vcs_connection_id: 'vcs-1', vcs_repository: 'acme/playbooks', vcs_branch: 'stable',
    created_at: '2026-10-21T12:00:00Z', updated_at: '2026-10-21T12:00:00Z',
  };
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(['playbookDetail', playbook.id, 'acme'], {
    playbook, templates: [], recentJobs: [],
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/ansible/playbooks/playbook-1']}>
        <Routes>
          <Route path="/app/:orgName/ansible/playbooks/:playbookId" element={<PlaybookDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it('opens the saved playbook configuration from fresh cache', async () => {
  const user = userEvent.setup();
  renderCachedPlaybook();
  await user.click(screen.getByRole('button', { name: /^Edit$/ }));
  const edit = within(screen.getByRole('dialog', { name: 'Edit Playbook' }));
  expect(edit.getByLabelText('Name')).toHaveValue('Patch web servers');
  expect(edit.getByLabelText('Description')).toHaveValue('Scheduled maintenance');
  expect(await edit.findByDisplayValue('ops/patch.yml')).toBeInTheDocument();
  expect(ansiblePlaybooksApi.get).not.toHaveBeenCalled();
});

it('restores the saved repository after cancelling an Azure project change', async () => {
  vi.mocked(vcsConnectionsApi.list).mockResolvedValueOnce([{
    id: 'vcs-1', organization_id: 'acme', provider: 'azure_devops',
    account_name: 'acme', account_type: 'organization', created_at: '', updated_at: '',
  }]);
  vi.mocked(vcsConnectionsApi.listProjects).mockResolvedValueOnce([
    { id: 'ops', name: 'Operations' }, { id: 'other', name: 'Other project' },
  ]);
  const repository = { id: 1, description: '', private: false, default_branch: 'stable', url: '', clone_url: '', ssh_url: '' };
  vi.mocked(vcsConnectionsApi.listAllRepositories)
    .mockResolvedValueOnce([{ ...repository, name: 'playbooks', full_name: 'acme/playbooks' }])
    .mockResolvedValueOnce([{ ...repository, id: 2, name: 'other', full_name: 'acme/other' }]);
  const user = userEvent.setup();
  renderCachedPlaybook();
  const openEdit = () => user.click(screen.getByRole('button', { name: /^Edit$/ }));
  await openEdit();
  const edit = within(screen.getByRole('dialog', { name: 'Edit Playbook' }));
  expect(await edit.findByText('acme/playbooks')).toBeInTheDocument();
  await user.click(await edit.findByRole('combobox', { name: 'Project' }));
  await user.click(await screen.findByRole('option', { name: 'Other project' }));
  expect(edit.getByRole('combobox', { name: 'Project' })).toHaveTextContent('Other project');

  await user.click(edit.getByRole('button', { name: 'Cancel' }));
  await openEdit();
  const reopened = within(screen.getByRole('dialog', { name: 'Edit Playbook' }));
  expect(reopened.getByRole('combobox', { name: 'Project' })).toHaveTextContent('All projects');
  expect(await reopened.findByText('acme/playbooks')).toBeInTheDocument();
});
