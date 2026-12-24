// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// A credential serves the whole organization or one project, and its form says which.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ansibleCredentialsApi } from '@/api/ansible';
import { projectsApi } from '@/api/client';
import { toast } from '@/lib/toast';
import Credentials from './Credentials';

vi.mock('@/api/ansible', () => ({
  ansibleCredentialsApi: { list: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
}));
vi.mock('@/api/client', () => ({ projectsApi: { listAll: vi.fn() } }));
vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ currentOrg: { id: 'org-1', name: 'acme' } }),
}));
const permissions = vi.hoisted(() => ({ canManageCredentials: true, canManageAnsible: true }));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => permissions }));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const inProject = { project: { data: { id: 'prj-1', type: 'projects' } } };
const organizationWide = { project: { data: null } };
const credential = (relationships: Record<string, unknown>) => ({
  id: 'cred-1',
  type: 'ansible-credentials',
  attributes: { name: 'deploy-key', 'credential-type': 'ssh' },
  relationships,
});

async function renderPage(relationships: Record<string, unknown>) {
  const document = { data: credential(relationships) } as never;
  vi.mocked(ansibleCredentialsApi.list).mockResolvedValue({ data: [credential(relationships)] } as never);
  vi.mocked(ansibleCredentialsApi.create).mockResolvedValue(document);
  vi.mocked(ansibleCredentialsApi.update).mockResolvedValue(document);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/app/acme/ansible/credentials']}>
        <Credentials />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByText('deploy-key');
}

async function openEdit(relationships: Record<string, unknown>) {
  await renderPage(relationships);
  await userEvent.click(screen.getByRole('button', { name: 'Credential actions' }));
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
  return within(await screen.findByRole('dialog'));
}

const pick = async (dialog: ReturnType<typeof within>, option: string) => {
  await userEvent.click(dialog.getByRole('combobox', { name: 'Available to' }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
};

describe('where a credential is available', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(permissions, { canManageCredentials: true, canManageAnsible: true });
    vi.mocked(projectsApi.listAll).mockResolvedValue([{ id: 'prj-1', name: 'web' }, { id: 'prj-2', name: 'data' }] as never);
  });

  it('is chosen for a new one, and nothing is created until it is', async () => {
    await renderPage(organizationWide);
    for (const [option, project] of [['Whole organization', null], ['data', 'prj-2']] as const) {
      vi.mocked(ansibleCredentialsApi.create).mockClear();
      await userEvent.click(screen.getByRole('button', { name: 'New Credential' }));
      const dialog = within(await screen.findByRole('dialog'));
      expect(dialog.getByRole('combobox', { name: 'Available to' })).toHaveTextContent('Choose who can use it');
      await userEvent.type(dialog.getByLabelText('Name'), 'new-key');
      await userEvent.click(dialog.getByRole('button', { name: 'Create' }));
      expect(ansibleCredentialsApi.create).not.toHaveBeenCalled();
      expect(toast.error).toHaveBeenLastCalledWith('Choose who can use the credential');
      await pick(dialog, option);
      await userEvent.click(dialog.getByRole('button', { name: 'Create' }));
      await waitFor(() => expect(ansibleCredentialsApi.create).toHaveBeenCalledWith(
        'acme', expect.objectContaining({ name: 'new-key', project_id: project })));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    }
  });

  it('is not offered as the whole organization to who may not manage Ansible there', async () => {
    permissions.canManageAnsible = false;
    const dialog = await openEdit(inProject);
    await userEvent.click(dialog.getByRole('combobox', { name: 'Available to' }));
    expect(await screen.findByRole('option', { name: 'data' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Whole organization' })).toBeNull();
  });

  it('decides who may create, edit and delete', async () => {
    permissions.canManageAnsible = false;
    await renderPage(organizationWide);
    expect(screen.queryByRole('button', { name: 'New Credential' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Credential actions' })).toBeNull();
  });

  it('is sent on an edit only when it changed', async () => {
    const dialog = await openEdit(inProject);
    await waitFor(() => expect(dialog.getByRole('combobox', { name: 'Available to' })).toHaveTextContent('web'));
    await userEvent.click(dialog.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(ansibleCredentialsApi.update).toHaveBeenCalled());
    expect(vi.mocked(ansibleCredentialsApi.update).mock.calls[0][1]).not.toHaveProperty('project_id');
  });

  it('widens to the whole organization', async () => {
    const dialog = await openEdit(inProject);
    await pick(dialog, 'Whole organization');
    await userEvent.click(dialog.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(ansibleCredentialsApi.update).toHaveBeenCalledWith(
      'cred-1', expect.objectContaining({ project_id: null })));
  });

  it('narrows to a project', async () => {
    const dialog = await openEdit(organizationWide);
    await pick(dialog, 'web');
    await userEvent.click(dialog.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(ansibleCredentialsApi.update).toHaveBeenCalledWith(
      'cred-1', expect.objectContaining({ project_id: 'prj-1' })));
  });

  it('still offers the organization, and says so, when the projects cannot be loaded', async () => {
    vi.mocked(projectsApi.listAll).mockRejectedValue(new Error('unavailable'));
    const dialog = await openEdit(inProject);
    expect(await dialog.findByText(/projects could not be loaded/)).toBeInTheDocument();
    await pick(dialog, 'Whole organization');
  });

  it('is left out of the edit when the API does not say', async () => {
    const dialog = await openEdit({});
    expect(dialog.queryByRole('combobox', { name: 'Available to' })).toBeNull();
  });
});
