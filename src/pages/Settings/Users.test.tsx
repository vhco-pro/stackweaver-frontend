// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Editing a team sends its organization access only when the edit changes it. The dialog shows one
// choice where a team may hold several permissions of a group, so sending an untouched selection
// would rewrite the stored ones, and the API refuses that for the owners team.

import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { organizationMembershipsApi, organizationsApi, permissionsApi, teamsApi, type EffectivePermissions, type Organization, type Team } from '@/api/client';
import { OrganizationSelector } from '@/components/OrganizationSelector';
import { OrganizationProvider } from '@/contexts/OrganizationContext';
import { toast } from '@/lib/toast';
import UsersPage from './Users';

vi.mock('@/api/client', () => ({
  organizationMembershipsApi: { list: vi.fn(), create: vi.fn(), delete: vi.fn() },
  organizationsApi: { list: vi.fn() },
  teamsApi: { list: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(), listMembers: vi.fn() },
  permissionsApi: { getEffective: vi.fn() },
}));

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ loading: false, session: { id: 'session-1', user: { id: 'session-1', email: 'owner@example.test' } } }),
}));
vi.mock('@/hooks/useOrganizationInvitations', () => ({ useOrganizationInvitations: () => ({ data: [] }) }));

afterEach(() => { localStorage.clear(); });

const owners = {
  id: 'team-1',
  name: 'owners',
  visibility: 'organization',
  'allow-member-token-management': true,
  'sso-team-id': null,
  permissions: { 'can-update-membership': true, 'can-update-visibility': true },
  'organization-access': {
    'manage-organization-access': true, 'manage-teams': true, 'manage-membership': true,
    'manage-projects': true, 'read-projects': true, 'manage-policies': true,
  },
} as unknown as Team;

const ansibleReaders = {
  ...owners,
  id: 'team-2',
  name: 'ansible-readers',
  permissions: { ...owners.permissions, 'can-destroy': true },
  'organization-access': { 'read-ansible': true, 'read-ansible-playbooks': true, 'read-ansible-jobs': true },
} as unknown as Team;

async function openTeams(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/settings/users']}>
        <Routes>
          <Route path="/app/:orgName/settings/users" element={<UsersPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await user.click(await screen.findByRole('tab', { name: /Teams/ }));
  return user;
}

async function openEditor(team = 'owners', client?: QueryClient) {
  const user = await openTeams(client);
  await user.click(await screen.findByRole('button', { name: `Edit team ${team}` }));
  await screen.findByRole('dialog');
  return user;
}

const sent = () => vi.mocked(teamsApi.update).mock.calls[0][1];

describe('editing a team', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(organizationMembershipsApi.list).mockResolvedValue({ data: [] } as never);
    vi.mocked(teamsApi.list).mockResolvedValue({ data: [owners, ansibleReaders] } as never);
    vi.mocked(teamsApi.update).mockResolvedValue(owners as never);
    vi.mocked(permissionsApi.getEffective).mockResolvedValue({} as EffectivePermissions);
  });

  it('leaves the organization access out when only the SSO team id changes', async () => {
    const user = await openEditor();
    await user.type(screen.getByPlaceholderText('sso-team-id'), 'platform-owners');
    await user.click(screen.getByRole('button', { name: /^(Save|Update)/ }));
    await waitFor(() => { expect(teamsApi.update).toHaveBeenCalledTimes(1); });
    expect(sent()['sso-team-id']).toBe('platform-owners');
    expect(sent()['organization-access']).toBeUndefined();
  });

  it.each(['rename', 'delete'])('reads the access lists again after a team %s', async action => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const access = ['team-access', 'workspaces', 'ws-1'];
    client.setQueryData(access, []);
    if (action === 'rename') {
      const user = await openEditor('ansible-readers', client);
      await user.click(screen.getByRole('button', { name: /^(Save|Update)/ }));
    } else {
      const user = await openTeams(client);
      await user.click(await screen.findByRole('button', { name: 'Delete team ansible-readers' }));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /^Delete/ }));
    }
    await waitFor(() => { expect(client.getQueryState(access)?.isInvalidated).toBe(true); });
  });

  it('sends the organization access when the edit changes it', async () => {
    const user = await openEditor();
    await user.click(screen.getByRole('checkbox', { name: /^Manage policies/i }));
    await user.click(screen.getByRole('button', { name: /^(Save|Update)/ }));
    await waitFor(() => { expect(teamsApi.update).toHaveBeenCalledTimes(1); });
    // The groups the edit leaves alone keep what is stored.
    expect(sent()['organization-access']).toEqual({ 'manage-policies': false });
  });

  it('sends a changed group whole, so nothing of the old choice stays', async () => {
    const user = await openEditor();
    await user.click(within(screen.getByRole('radiogroup', { name: /project permissions/i })).getByRole('radio', { name: 'None' }));
    await user.click(screen.getByRole('button', { name: /^(Save|Update)/ }));
    await waitFor(() => { expect(teamsApi.update).toHaveBeenCalledTimes(1); });
    expect(sent()['organization-access']).toEqual({ 'manage-projects': false, 'read-projects': false });
  });

  const member = (email: string, ...teams: string[]) =>
    ({ data: [{ id: 'ou-1', user: { id: 'user-1', email }, teams: teams.map((id) => ({ id, name: id })) }] }) as never;

  it.each([
    ['belongs to no team', member('owner@example.test')],
    ['belongs to another team', member('owner@example.test', 'team-1')],
    ['manages a team of others', member('other@example.test', 'team-2')],
  ])('does not offer Secret to a team manager who %s', async (_, members) => {
    vi.mocked(permissionsApi.getEffective).mockResolvedValue({ 'org:manage-teams': true } as EffectivePermissions);
    vi.mocked(organizationMembershipsApi.list).mockResolvedValue(members);
    const user = await openEditor('ansible-readers');
    const visibility = screen.getByRole('combobox', { name: 'Visibility' });
    expect(visibility).toHaveAccessibleDescription('Making this team secret takes the Access secret teams permission or membership of the team.');
    await user.click(visibility);
    expect(await screen.findByRole('option', { name: 'Secret' })).toHaveAttribute('aria-disabled', 'true');
  });

  it.each([
    ['a member of the team', { 'org:manage-teams': true }, member('Owner@example.test', 'team-2')],
    ['someone with the secret teams permission', { 'org:manage-teams': true, 'org:access-secret-teams': true }, member('owner@example.test')],
  ])('changes the visibility of a team for %s', async (_, permissions, members) => {
    vi.mocked(permissionsApi.getEffective).mockResolvedValue(permissions as EffectivePermissions);
    vi.mocked(organizationMembershipsApi.list).mockResolvedValue(members);
    const user = await openEditor('ansible-readers');
    const visibility = screen.getByRole('combobox', { name: 'Visibility' });
    expect(visibility).toHaveTextContent('Organization');
    await waitFor(() => { expect(visibility).not.toHaveAccessibleDescription(); });
    await user.click(visibility);
    await user.click(await screen.findByRole('option', { name: 'Secret' }));
    await user.click(screen.getByRole('button', { name: /^(Save|Update)/ }));
    await waitFor(() => { expect(teamsApi.update).toHaveBeenCalledTimes(1); });
    expect(sent().visibility).toBe('secret');
  });

  it('raises workspace access when the edit enables project management', async () => {
    const user = await openEditor('ansible-readers');
    await user.click(screen.getByRole('radio', { name: 'Manage all projects' }));
    expect(screen.getByRole('radio', { name: 'Manage all workspaces' })).toBeChecked();
    await user.click(screen.getByRole('button', { name: /^(Save|Update)/ }));
    await waitFor(() => { expect(teamsApi.update).toHaveBeenCalledTimes(1); });
    expect(sent()['organization-access']).toEqual({
      'manage-projects': true, 'read-projects': false, 'manage-workspaces': true, 'read-workspaces': false,
    });
  });

  it.each([false, true])('restores the workspace choice after clearing project management (explicit workspace read: %s)', async (readSelected) => {
    const user = await openEditor('ansible-readers');
    if (readSelected) await user.click(screen.getByRole('radio', { name: 'View all workspaces' }));
    await user.click(screen.getByRole('radio', { name: 'Manage all projects' }));
    expect(screen.getByRole('radio', { name: 'Manage all workspaces' })).toBeChecked();
    await user.click(within(screen.getByRole('radiogroup', { name: /project permissions/i })).getByRole('radio', { name: 'None' }));
    await user.click(screen.getByRole('button', { name: /^(Save|Update)/ }));
    await waitFor(() => { expect(teamsApi.update).toHaveBeenCalledTimes(1); });
    expect(sent()['organization-access']).toEqual(readSelected ? { 'manage-workspaces': false, 'read-workspaces': true } : undefined);
  });

  it('lowers project access when the edit lowers workspace access', async () => {
    const user = await openEditor('ansible-readers');
    await user.click(screen.getByRole('radio', { name: 'Manage all workspaces' }));
    await user.click(screen.getByRole('radio', { name: 'Manage all projects' }));
    await user.click(screen.getByRole('radio', { name: 'View all workspaces' }));
    expect(screen.getByRole('radio', { name: 'View all projects' })).toBeChecked();
  });

  it('offers no rename or deletion of a system team', async () => {
    await openEditor();
    expect(screen.getByLabelText('Team Name')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Delete team owners', hidden: true })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Delete team ansible-readers', hidden: true })).toBeEnabled();
  });

  const reads = ['playbooks', 'inventories', 'credentials', 'job-templates', 'jobs', 'schedules'].map((r) => `read-ansible-${r}`);

  it('clears every Ansible read permission when the access is set to None', async () => {
    const user = await openEditor('ansible-readers');
    await user.click(within(screen.getByRole('radiogroup', { name: 'Ansible permissions' })).getByRole('radio', { name: 'None' }));
    await user.click(screen.getByRole('button', { name: /^(Save|Update)/ }));
    await waitFor(() => { expect(teamsApi.update).toHaveBeenCalledTimes(1); });
    expect(sent()['organization-access']).toMatchObject({
      'read-ansible': false, 'manage-ansible': false, ...Object.fromEntries(reads.map((r) => [r, false])),
    });
  });

  it('offers a read permission per resource in Custom, which managing the resource includes', async () => {
    const user = await openEditor('ansible-readers');
    await user.click(screen.getByRole('radio', { name: 'Custom' }));
    expect(screen.getByRole('checkbox', { name: 'Read playbooks' })).toBeChecked();
    await user.click(screen.getByRole('checkbox', { name: 'Read playbooks' }));
    await user.click(screen.getByRole('checkbox', { name: 'Manage inventories' }));
    expect(screen.getByRole('checkbox', { name: 'Read inventories' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Read inventories' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: /^(Save|Update)/ }));
    await waitFor(() => { expect(teamsApi.update).toHaveBeenCalledTimes(1); });
    // The API stores one of the two per resource, so managing is sent without reading.
    expect(sent()['organization-access']).toMatchObject({
      'read-ansible': false, 'read-ansible-playbooks': false, 'read-ansible-jobs': true,
      'manage-ansible-inventories': true, 'read-ansible-inventories': false,
    });
  });
});

// A new team is secret unless its creator says otherwise, and creating a secret team takes the secret
// teams permission beside one that manages teams. The dialog starts on what the user may create.
describe('creating a team', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(organizationMembershipsApi.list).mockResolvedValue({ data: [] } as never);
    vi.mocked(teamsApi.list).mockResolvedValue({ data: [owners] } as never);
    vi.mocked(teamsApi.create).mockResolvedValue(owners as never);
  });

  async function openCreate(permissions: Record<string, boolean>) {
    vi.mocked(permissionsApi.getEffective).mockResolvedValue(permissions as EffectivePermissions);
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/app/acme/settings/users']}>
          <Routes>
            <Route path="/app/:orgName/settings/users" element={<UsersPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await user.click(await screen.findByRole('tab', { name: /Teams/ }));
    await waitFor(() => { expect(permissionsApi.getEffective).toHaveBeenCalled(); });
    await user.click(await screen.findByRole('button', { name: 'Create Team' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByPlaceholderText('engineering-team'), 'platform');
    return { user, dialog };
  }

  it('starts on Organization and explains Secret for a team manager without the secret teams permission', async () => {
    const { user, dialog } = await openCreate({ 'org:manage-teams': true });
    const visibility = within(dialog).getByRole('combobox', { name: 'Visibility' });
    await waitFor(() => { expect(visibility).toHaveTextContent('Organization'); });
    expect(visibility).toHaveAccessibleDescription(/Secret teams take the Access secret teams permission/);
    await user.click(visibility);
    expect(await screen.findByRole('option', { name: 'Secret' })).toHaveAttribute('aria-disabled', 'true');
    await user.keyboard('{Escape}');
    await user.click(within(dialog).getByRole('button', { name: 'Create Team' }));
    await waitFor(() => { expect(teamsApi.create).toHaveBeenCalledTimes(1); });
    expect(vi.mocked(teamsApi.create).mock.calls[0][1].visibility).toBe('organization');
  });

  it('starts on Secret for someone who may create secret teams', async () => {
    const { user, dialog } = await openCreate({ 'org:manage-teams': true, 'org:access-secret-teams': true });
    const visibility = within(dialog).getByRole('combobox', { name: 'Visibility' });
    await waitFor(() => { expect(visibility).toHaveTextContent('Secret'); });
    expect(visibility).not.toHaveAccessibleDescription();
    await user.click(within(dialog).getByRole('button', { name: 'Create Team' }));
    await waitFor(() => { expect(teamsApi.create).toHaveBeenCalledTimes(1); });
    expect(vi.mocked(teamsApi.create).mock.calls[0][1].visibility).toBe('secret');
  });

  it('offers no visibility to submit until the permissions are known', async () => {
    let settle: (permissions: EffectivePermissions) => void = () => {};
    vi.mocked(permissionsApi.getEffective).mockReturnValue(new Promise((resolve) => { settle = resolve; }));
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/app/acme/settings/users']}>
          <Routes>
            <Route path="/app/:orgName/settings/users" element={<UsersPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await user.click(await screen.findByRole('tab', { name: /Teams/ }));
    await user.click(await screen.findByRole('button', { name: 'Create Team' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByPlaceholderText('engineering-team'), 'platform');
    expect(within(dialog).getByRole('combobox', { name: 'Visibility' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Create Team' })).toBeDisabled();

    settle({ 'org:manage-teams': true, 'org:access-secret-teams': true } as unknown as EffectivePermissions);
    await waitFor(() => { expect(within(dialog).getByRole('combobox', { name: 'Visibility' })).toHaveTextContent('Secret'); });
    expect(within(dialog).getByRole('button', { name: 'Create Team' })).toBeEnabled();
  });

  it('says so when the permissions cannot be read, and creates nothing', async () => {
    vi.mocked(permissionsApi.getEffective).mockRejectedValue(new Error('unavailable'));
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/app/acme/settings/users']}>
          <Routes>
            <Route path="/app/:orgName/settings/users" element={<UsersPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await user.click(await screen.findByRole('tab', { name: /Teams/ }));
    await user.click(await screen.findByRole('button', { name: 'Create Team' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByPlaceholderText('engineering-team'), 'platform');
    await waitFor(() => {
      expect(within(dialog).getByRole('combobox', { name: 'Visibility' })).toHaveAccessibleDescription(/could not be read/);
    });
    expect(within(dialog).getByRole('button', { name: 'Create Team' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('locks a permission that another choice includes and says which', async () => {
    const { user, dialog } = await openCreate({ 'org:manage-teams': true, 'org:manage-organization-access': true });
    const box = (name: string) => within(dialog).getByRole('checkbox', { name });
    await user.click(box('Manage Workspaces'));
    expect(box('Read Workspaces')).toBeChecked();
    expect(box('Read Workspaces')).toBeDisabled();
    expect(box('Read Workspaces')).toHaveAccessibleDescription('Included with Manage Workspaces');
    await user.click(box('Read Workspaces'));
    expect(box('Manage Workspaces')).toBeChecked();

    await user.click(box('Manage Projects'));
    for (const included of ['Manage Workspaces', 'Read Projects', 'Read Workspaces']) {
      expect(box(included)).toBeChecked();
      expect(box(included)).toBeDisabled();
      expect(box(included)).toHaveAccessibleDescription('Included with Manage Projects');
    }

    await user.click(box('Manage Projects'));
    expect(box('Manage Workspaces')).toBeChecked();
    expect(box('Manage Workspaces')).toBeEnabled();
    expect(box('Read Projects')).not.toBeChecked();
    expect(box('Read Projects')).not.toHaveAccessibleDescription();
  });

  it.each([
    ['Manage Workspaces', false, false, true],
    ['Manage Projects', true, false, true],
    ['Read Projects', false, true, false],
  ] as const)('saves %s with only the required workspace grant added', async (choice, manageProjects, readProjects, manageWorkspaces) => {
    const { user, dialog } = await openCreate({ 'org:manage-teams': true, 'org:manage-organization-access': true });
    await user.click(within(dialog).getByRole('checkbox', { name: choice }));
    expect(within(dialog).getByRole('checkbox', { name: 'Read Workspaces' })).toBeChecked();
    await user.click(within(dialog).getByRole('button', { name: 'Create Team' }));
    await waitFor(() => { expect(teamsApi.create).toHaveBeenCalledTimes(1); });
    expect(vi.mocked(teamsApi.create).mock.calls[0][1]['organization-access']).toMatchObject({
      'manage-projects': manageProjects,
      'read-projects': readProjects,
      'manage-workspaces': manageWorkspaces,
      'read-workspaces': !manageWorkspaces,
    });
  });

  it.each([false, true])('saves only remaining permissions after clearing Manage Projects (explicit Read Workspaces: %s)', async (readWorkspacesSelected) => {
    const { user, dialog } = await openCreate({ 'org:manage-teams': true, 'org:manage-organization-access': true });
    const readWorkspaces = within(dialog).getByRole('checkbox', { name: 'Read Workspaces' });
    const manageProjects = within(dialog).getByRole('checkbox', { name: 'Manage Projects' });
    await user.click(within(dialog).getByRole('checkbox', { name: 'Manage Policies' }));
    if (readWorkspacesSelected) await user.click(readWorkspaces);
    const manageWorkspaces = within(dialog).getByRole('checkbox', { name: 'Manage Workspaces' });
    await user.click(manageProjects);
    for (const included of [manageWorkspaces, readWorkspaces]) {
      expect(included).toBeChecked();
      expect(included).toBeDisabled();
    }
    await user.click(manageProjects);
    expect(manageWorkspaces).not.toBeChecked();
    expect(manageWorkspaces).toBeEnabled();
    expect(readWorkspaces).toBeEnabled();
    if (readWorkspacesSelected) expect(readWorkspaces).toBeChecked();
    else expect(readWorkspaces).not.toBeChecked();
    await user.click(within(dialog).getByRole('button', { name: 'Create Team' }));
    await waitFor(() => { expect(teamsApi.create).toHaveBeenCalledTimes(1); });
    expect(vi.mocked(teamsApi.create).mock.calls[0][1]['organization-access']).toMatchObject({
      'manage-policies': true,
      'manage-projects': false,
      'manage-workspaces': false,
      'read-projects': false,
      'read-workspaces': readWorkspacesSelected,
    });
  });

  it('keeps a choice the user makes', async () => {
    const { user, dialog } = await openCreate({ 'org:manage-teams': true, 'org:access-secret-teams': true });
    await user.click(within(dialog).getByRole('combobox', { name: 'Visibility' }));
    await user.click(await screen.findByRole('option', { name: 'Organization' }));
    await user.click(within(dialog).getByRole('button', { name: 'Create Team' }));
    await waitFor(() => { expect(teamsApi.create).toHaveBeenCalledTimes(1); });
    expect(vi.mocked(teamsApi.create).mock.calls[0][1].visibility).toBe('organization');
  });
});

it('invites by email and lets an administrator withdraw the pending invitation', async () => {
  const email = 'invited@example.com';
  const invitation = {
    id: 'membership-1', organization_id: 'acme', user_id: 'placeholder-1', role: 'member' as const,
    status: 'invited' as const, created_at: '', updated_at: '',
    user: { id: 'placeholder-1', email, name: '' }, teams: undefined,
  };
  vi.mocked(organizationMembershipsApi.list).mockResolvedValueOnce({ data: [], meta: undefined })
    .mockResolvedValue({ data: [invitation], meta: undefined });
  vi.mocked(organizationMembershipsApi.create).mockResolvedValue(invitation);
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/app/acme/settings/users']}>
        <Routes>
          <Route path="/app/:orgName/settings/users" element={<UsersPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await user.click(await screen.findByRole('button', { name: 'Invite User' }));
  const dialog = within(screen.getByRole('dialog'));
  await user.type(dialog.getByPlaceholderText('user@example.com'), email);
  await user.click(dialog.getByRole('button', { name: 'Invite User' }));
  expect(organizationMembershipsApi.create).toHaveBeenCalledWith('acme', { email });
  expect(toast.success).toHaveBeenCalledWith(expect.stringMatching(/sign in with this address and accept/i));
  await user.click(await screen.findByRole('button', { name: `Withdraw invitation for ${email}` }));
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Withdraw invitation' }));
  expect(organizationMembershipsApi.delete).toHaveBeenCalledWith(invitation.id);
});

it('blocks saving team members until the organization membership list loads', async () => {
  const member = {
    id: 'membership-1', organization_id: 'acme', user_id: 'user-1', role: 'member' as const,
    status: 'active' as const, teams: [],
    created_at: '', updated_at: '', user: { id: 'user-1', email: 'member@example.com', name: 'Member' },
  };
  let rejectMemberships: (error: Error) => void = () => {};
  let resolveRetry: () => void = () => {};
  vi.mocked(organizationMembershipsApi.list)
    .mockResolvedValueOnce({ data: [], meta: undefined })
    .mockImplementationOnce(() => new Promise((_, reject) => { rejectMemberships = reject; }))
    .mockImplementation(() => new Promise((resolve) => {
      resolveRetry = () => { resolve({ data: [member], meta: undefined }); };
    }));
  vi.mocked(teamsApi.list).mockResolvedValue({ data: [owners] } as never);
  vi.mocked(teamsApi.listMembers).mockResolvedValue({ data: [member], withoutMembership: [] });
  vi.mocked(permissionsApi.getEffective).mockResolvedValue({} as EffectivePermissions);

  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/app/acme/settings/users']}>
        <Routes>
          <Route path="/app/:orgName/settings/users" element={<UsersPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await user.click(await screen.findByRole('tab', { name: /Teams/ }));
  await user.click(await screen.findByRole('button', { name: 'Manage members of owners' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Manage Team Members' }));

  rejectMemberships(Object.assign(new Error("Could not read the membership's teams"), { status: 500 }));
  expect(await dialog.findByRole('alert')).toHaveTextContent('Could not load organization members.');
  const save = dialog.getByRole('button', { name: 'Save Changes' });
  expect(save).toBeDisabled();

  await user.click(dialog.getByRole('button', { name: 'Try again' }));
  expect(save).toBeDisabled();
  resolveRetry();
  const candidate = await dialog.findByRole('checkbox', { name: 'Select member@example.com' });
  await waitFor(() => { expect(candidate).toBeChecked(); });
  expect(dialog.queryByRole('alert')).not.toBeInTheDocument();
  expect(save).toBeEnabled();
});

it('shows a retry, not an empty organization, when the members cannot be read', async () => {
  const member = {
    id: 'membership-1', organization_id: 'acme', user_id: 'user-1', role: 'member' as const,
    status: 'active' as const, teams: [],
    created_at: '', updated_at: '', user: { id: 'user-1', email: 'member@example.com', name: 'Member' },
  };
  vi.mocked(organizationMembershipsApi.list)
    .mockRejectedValueOnce(Object.assign(new Error("Could not read the membership's teams"), { status: 500 }))
    .mockResolvedValue({ data: [member], meta: undefined });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/app/acme/settings/users']}>
        <Routes>
          <Route path="/app/:orgName/settings/users" element={<UsersPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

  expect(await screen.findByRole('alert')).toHaveTextContent("Could not read the membership's teams");
  expect(screen.queryByText('No users found')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('member@example.com')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

const forbidden = () => Object.assign(new Error('Forbidden'), { status: 403 });
const self = {
  id: 'my-membership', organization_id: 'acme', user_id: 'my-user', role: 'member' as const,
  status: 'active' as const, created_at: '', updated_at: '', teams: [],
  user: { id: 'my-user', email: 'owner@example.test', name: 'Owner' },
};
const teammate = {
  ...self, id: 'their-membership', user_id: 'their-user',
  user: { id: 'their-user', email: 'teammate@example.test', name: 'Teammate' },
};
const acme: Organization = { id: 'acme', name: 'acme', created_at: '', updated_at: '' };
const globex: Organization = { ...acme, id: 'globex', name: 'globex' };

function renderWithSwitcher(path = '/app/acme/settings/users') {
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } })}>
      <MemoryRouter initialEntries={[path]}>
        <OrganizationProvider>
          <OrganizationSelector />
          <Routes>
            <Route path="/app/:orgName/settings/users" element={<UsersPage />} />
            <Route path="/app/:orgName/settings" element={<h1>Organization settings</h1>} />
            <Route path="/organizations" element={<h1>Your organizations</h1>} />
          </Routes>
        </OrganizationProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return user;
}

it('opens a visible team roster from a direct link after the organization roster returns 403', async () => {
  vi.mocked(organizationsApi.list).mockResolvedValue({ data: [acme], total: 1 });
  vi.mocked(organizationMembershipsApi.list).mockClear().mockRejectedValue(forbidden());
  vi.mocked(permissionsApi.getEffective).mockResolvedValue({} as EffectivePermissions);
  vi.mocked(teamsApi.list).mockResolvedValue({ data: [{ ...ansibleReaders, permissions: {} }], meta: undefined });
  vi.mocked(teamsApi.listMembers).mockResolvedValue({ data: [teammate], withoutMembership: [] });

  const user = renderWithSwitcher();
  await user.click(await screen.findByRole('button', { name: 'View members of ansible-readers' }));
  const roster = within(screen.getByRole('dialog', { name: 'Team Members' }));
  expect(await roster.findByText('teammate@example.test')).toBeVisible();
  expect(roster.queryByRole('button', { name: 'Save Changes' })).not.toBeInTheDocument();
  expect(organizationMembershipsApi.list).toHaveBeenCalledTimes(1);
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('button', { name: 'Create Team' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Edit team|Delete team/ })).not.toBeInTheDocument();
});

it('returns to the organization list after removing your own membership', async () => {
  let present = true;
  vi.mocked(organizationsApi.list).mockImplementation(() => {
    const data = present ? [acme, globex] : [globex];
    return Promise.resolve({ data, total: data.length });
  });
  vi.mocked(organizationMembershipsApi.list).mockImplementation(() => {
    if (!present) return Promise.reject(forbidden());
    return Promise.resolve({ data: [self, teammate], meta: undefined });
  });
  vi.mocked(organizationMembershipsApi.delete).mockImplementation(() => {
    present = false;
    return Promise.resolve();
  });

  const user = renderWithSwitcher();
  await user.click(await screen.findByRole('button', { name: 'Remove owner@example.test' }));
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove User' }));

  expect(await screen.findByRole('heading', { name: 'Your organizations' })).toBeVisible();
  expect(organizationMembershipsApi.delete).toHaveBeenLastCalledWith(self.id);
  await user.click(screen.getByRole('button', { name: 'All organizations' }));
  expect(await screen.findByRole('menuitemradio', { name: 'globex' })).toBeVisible();
  expect(screen.queryByRole('menuitemradio', { name: 'acme' })).not.toBeInTheDocument();
});

it('leaves the organization after removing your own membership even when the list cannot be read again', async () => {
  let present = true;
  vi.mocked(organizationsApi.list).mockImplementation(() => present
    ? Promise.resolve({ data: [acme, globex], total: 2 })
    : Promise.reject(Object.assign(new Error('Unavailable'), { status: 503 })));
  vi.mocked(organizationMembershipsApi.list).mockResolvedValue({ data: [self, teammate], meta: undefined });
  vi.mocked(organizationMembershipsApi.delete).mockImplementation(() => {
    present = false;
    return Promise.resolve();
  });

  const user = renderWithSwitcher();
  await user.click(await screen.findByRole('button', { name: 'Remove owner@example.test' }));
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove User' }));

  expect(await screen.findByRole('heading', { name: 'Your organizations' })).toBeVisible();
});

it('refreshes the switcher when organizations change in another session', async () => {
  vi.mocked(organizationsApi.list).mockResolvedValue({ data: [acme, globex], total: 2 });
  const user = renderWithSwitcher('/organizations');
  await user.click(await screen.findByRole('button', { name: 'All organizations' }));
  expect(await screen.findByRole('menuitemradio', { name: 'acme' })).toBeVisible();
  await user.keyboard('{Escape}');

  vi.mocked(organizationsApi.list).mockResolvedValue({ data: [{ ...acme, name: 'renamed-acme' }], total: 1 });
  await user.click(screen.getByRole('button', { name: 'All organizations' }));
  expect(await screen.findByRole('menuitemradio', { name: 'renamed-acme' })).toBeVisible();
  expect(screen.queryByRole('menuitemradio', { name: 'acme' })).not.toBeInTheDocument();
  expect(screen.queryByRole('menuitemradio', { name: 'globex' })).not.toBeInTheDocument();
});

// The API says on each team what the caller may do with it, so the page offers nothing it would refuse.
describe('a caller without every team permission', () => {
  const membershipOnly = {
    'can-update-membership': true, 'can-destroy': false, 'can-update-organization-access': false,
    'can-update-api-token': false, 'can-update-visibility': false,
  };
  const ownerMember = {
    id: 'membership-ann', organization_id: 'acme', user_id: 'ann', role: 'viewer' as const, status: 'active' as const,
    created_at: '', updated_at: '', user: { id: 'ann', email: 'ann@example.com', name: 'Ann' }, teams: [{ id: 'team-1', name: 'owners' }],
  };

  async function openTeams(permissions: Record<string, boolean>, ofTeam: Record<string, boolean>) {
    vi.clearAllMocks();
    vi.mocked(organizationMembershipsApi.list).mockResolvedValue({ data: [ownerMember], meta: undefined });
    vi.mocked(teamsApi.list).mockResolvedValue({ data: [
      { ...owners, permissions: { ...membershipOnly, 'can-update-membership': false } }, { ...ansibleReaders, permissions: ofTeam },
    ] } as never);
    vi.mocked(teamsApi.listMembers).mockResolvedValue({ data: [ownerMember], withoutMembership: [] });
    vi.mocked(permissionsApi.getEffective).mockResolvedValue({ 'org:admin': false, ...permissions } as unknown as EffectivePermissions);
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/app/acme/settings/users']}>
          <Routes>
            <Route path="/app/:orgName/settings/users" element={<UsersPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() => { expect(screen.getByRole('button', { name: 'Remove ann@example.com' })).toBeDisabled(); });
    await user.click(screen.getByRole('tab', { name: /Teams/ }));
    await screen.findByRole('button', { name: 'Manage members of ansible-readers' });
    return user;
  }

  it('offers a membership manager the roster, and no team to create, edit or delete', async () => {
    await openTeams({ 'org:manage-membership': true }, membershipOnly);
    expect(screen.getByRole('button', { name: 'Manage members of ansible-readers' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Edit team ansible-readers' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete team ansible-readers' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create Team' })).not.toBeInTheDocument();
  });

  it('shows a team manager the organization access without letting them change it', async () => {
    const user = await openTeams({ 'org:manage-membership': true, 'org:manage-teams': true },
      { ...membershipOnly, 'can-destroy': true, 'can-update-visibility': true });
    await user.click(screen.getByRole('button', { name: 'Edit team ansible-readers' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByLabelText('Team Name')).toBeEnabled();
    expect(dialog.getByRole('checkbox', { name: /^Manage policies/i })).toBeDisabled();
    expect(dialog.getByText(/needs the Manage organization access permission/)).toBeInTheDocument();
  });

  it('shows the owners roster read-only to someone who is not an owner', async () => {
    const user = await openTeams({ 'org:manage-membership': true, 'org:manage-teams': true }, membershipOnly);
    await user.click(screen.getByRole('button', { name: 'View members of owners' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(await dialog.findByText('ann@example.com')).toBeVisible();
    expect(dialog.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(dialog.queryByRole('button', { name: 'Save Changes' })).not.toBeInTheDocument();
    expect(dialog.getByText('Only owners can change the members of this team.')).toBeInTheDocument();
    // The API gives no role, so none is shown.
    expect(dialog.queryByText(/viewer/)).not.toBeInTheDocument();
  });
});
