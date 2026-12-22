// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// Editing a team sends its organization access only when the edit changes it. The dialog shows one
// choice where a team may hold several permissions of a group, so sending an untouched selection
// would rewrite the stored ones, and the API refuses that for the owners team.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { organizationMembershipsApi, teamsApi, type Team } from '@/api/client';
import UsersPage from './Users';

vi.mock('@/api/client', () => ({
  organizationMembershipsApi: { list: vi.fn(), create: vi.fn(), delete: vi.fn() },
  teamsApi: { list: vi.fn(), update: vi.fn(), listOrganizationMemberships: vi.fn() },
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
