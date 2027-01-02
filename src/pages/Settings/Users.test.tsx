// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Editing a team sends its organization access only when the edit changes it. The dialog shows one
// choice where a team may hold several permissions of a group, so sending an untouched selection
// would rewrite the stored ones, and the API refuses that for the owners team.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { organizationMembershipsApi, permissionsApi, teamsApi, type EffectivePermissions, type Team } from '@/api/client';
import { toast } from '@/lib/toast';
import UsersPage from './Users';

vi.mock('@/api/client', () => ({
  organizationMembershipsApi: { list: vi.fn(), create: vi.fn(), delete: vi.fn() },
  teamsApi: { list: vi.fn(), create: vi.fn(), update: vi.fn(), listMembers: vi.fn() },
  permissionsApi: { getEffective: vi.fn() },
}));

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const owners = {
  id: 'team-1',
  name: 'owners',
  visibility: 'organization',
  'allow-member-token-management': true,
  'sso-team-id': null,
  'organization-access': {
    'manage-organization-access': true, 'manage-teams': true, 'manage-membership': true,
    'manage-projects': true, 'read-projects': true, 'manage-policies': true,
  },
} as unknown as Team;

const ansibleReaders = {
  ...owners,
  id: 'team-2',
  name: 'ansible-readers',
  'organization-access': { 'read-ansible': true, 'read-ansible-playbooks': true, 'read-ansible-jobs': true },
} as unknown as Team;

async function openEditor(team = 'owners') {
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
