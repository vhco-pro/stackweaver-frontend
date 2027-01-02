// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The team members dialog must only ever act on the members of the team it is open for.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { organizationMembershipsApi, teamsApi, type Team } from '@/api/client';
import { toast } from '@/lib/toast';
import UsersSettings from './Users';

vi.mock('@/api/client', () => ({
  organizationMembershipsApi: { list: vi.fn(), create: vi.fn(), delete: vi.fn() },
  permissionsApi: { getEffective: vi.fn().mockResolvedValue({ 'org:manage-membership': true }) },
  teamsApi: {
    list: vi.fn(),
    listMembers: vi.fn(),
    addOrganizationMemberships: vi.fn(),
    removeOrganizationMemberships: vi.fn(),
    removeUsers: vi.fn(),
  },
}));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

// The organization's list carries more than the team's, so its shape serves both calls.
type Membership = Awaited<ReturnType<typeof organizationMembershipsApi.list>>['data'][number];
const membership = (id: string) =>
  ({ id, role: 'member', user: { id, email: `${id}@example.com`, name: id } }) as unknown as Membership;
const team = (id: string) => ({
  id, name: id, visibility: 'organization', 'users-count': 1,
  permissions: { 'can-update-membership': true },
}) as unknown as Team;

async function openTeams() {
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } })}>
      <MemoryRouter initialEntries={['/app/acme/settings/users']}>
        <Routes>
          <Route path="/app/:orgName/settings/users" element={<UsersSettings />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await user.click(await screen.findByRole('tab', { name: /teams/i }));
  return user;
}

const openMembers = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
  await user.click(await screen.findByRole('button', { name: `Manage members of ${name}` }));
  return within(await screen.findByRole('dialog'));
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(organizationMembershipsApi.list).mockResolvedValue({ data: [membership('ann'), membership('bob')].map((row) => ({ ...row, user: row.user, teams: undefined })), meta: undefined });
  vi.mocked(teamsApi.list).mockResolvedValue({ data: [team('alpha'), team('beta')], meta: undefined });
});

describe('Users: the team members dialog', () => {
  it('shows an error, and nothing to save, when the members of the second team do not load', async () => {
    vi.mocked(teamsApi.listMembers).mockImplementation((id) =>
      id === 'alpha' ? Promise.resolve({ data: [membership('ann')], withoutMembership: [] }) : Promise.reject(new Error('unavailable')));
    const user = await openTeams();

    const alpha = await openMembers(user, 'alpha');
    expect(await alpha.findByText('Current Member')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => { expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); });

    const beta = await openMembers(user, 'beta');
    expect(await beta.findByText('Could not load the team members')).toBeInTheDocument();
    expect(beta.queryByText('Current Member')).not.toBeInTheDocument();
    expect(beta.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(beta.getByRole('button', { name: 'Save Changes' })).toBeDisabled();
  });

  it('lists a member who joined the organization after the page was opened', async () => {
    const user = await openTeams();
    await waitFor(() => { expect(organizationMembershipsApi.list).toHaveBeenCalled(); });
    const all = ['ann', 'bob', 'dana'].map(membership);
    vi.mocked(organizationMembershipsApi.list).mockResolvedValue({ data: all, meta: undefined });
    vi.mocked(teamsApi.listMembers).mockResolvedValue({ data: [membership('dana')], withoutMembership: [] });

    const dialog = await openMembers(user, 'alpha');
    expect(await dialog.findByRole('checkbox', { name: 'Select dana@example.com' })).toBeChecked();
  });

  it('tells a pending invitation from the signed-in account with the same address', async () => {
    const sam = membership('sam');
    const invited = { ...sam, id: 'sam-invited', status: 'invited' as const };
    vi.mocked(organizationMembershipsApi.list).mockResolvedValue({ data: [{ ...sam, status: 'active' }, invited], meta: undefined });
    vi.mocked(teamsApi.listMembers).mockResolvedValue({ data: [], withoutMembership: [] });
    const dialog = await openMembers(await openTeams(), 'alpha');

    expect(await dialog.findByRole('checkbox', { name: 'Select sam@example.com' })).toBeInTheDocument();
    expect(dialog.getByRole('checkbox', { name: 'Select the pending invitation of sam@example.com' })).toBeInTheDocument();
    expect(dialog.getByText('sam • pending invitation')).toBeInTheDocument();
  });

  describe('with a member who has no organization membership', () => {
    const cleo = { id: 'cleo', email: 'cleo@example.com', name: 'Cleo' };
    const withCleo = { data: [membership('ann')], withoutMembership: [cleo] };

    it('lists them as a current member', async () => {
      vi.mocked(teamsApi.listMembers).mockResolvedValue(withCleo);
      const dialog = await openMembers(await openTeams(), 'alpha');

      expect(await dialog.findByText(/Cleo • no organization membership/)).toBeInTheDocument();
      expect(dialog.getAllByText('Current Member')).toHaveLength(2);
      expect(dialog.getByRole('checkbox', { name: 'Select cleo@example.com' })).toBeChecked();
    });

    it('removes them by their address, and does not offer them again', async () => {
      let answer = withCleo;
      vi.mocked(teamsApi.listMembers).mockImplementation(() => Promise.resolve(answer));
      vi.mocked(teamsApi.removeUsers).mockImplementation(() => {
        answer = { ...withCleo, withoutMembership: [] };
        return Promise.resolve({} as Awaited<ReturnType<typeof teamsApi.removeUsers>>);
      });
      const user = await openTeams();
      const dialog = await openMembers(user, 'alpha');
      await user.click(await dialog.findByRole('checkbox', { name: 'Select cleo@example.com' }));
      await user.click(dialog.getByRole('button', { name: 'Save Changes' }));

      await waitFor(() => { expect(dialog.queryByText('cleo@example.com')).not.toBeInTheDocument(); });
      expect(teamsApi.removeUsers).toHaveBeenCalledExactlyOnceWith('alpha', ['cleo@example.com']);
      expect(teamsApi.addOrganizationMemberships).not.toHaveBeenCalled();
      expect(teamsApi.removeOrganizationMemberships).not.toHaveBeenCalled();
      expect(dialog.getByRole('checkbox', { name: 'Select ann@example.com' })).toBeChecked();
    });

    it('writes nothing for them when they are unticked and ticked again', async () => {
      vi.mocked(teamsApi.listMembers).mockResolvedValue(withCleo);
      const user = await openTeams();
      const dialog = await openMembers(user, 'alpha');
      const box = await dialog.findByRole('checkbox', { name: 'Select cleo@example.com' });
      await user.click(box);
      await user.click(box);
      await user.click(dialog.getByRole('button', { name: 'Save Changes' }));

      expect(teamsApi.removeUsers).not.toHaveBeenCalled();
      expect(teamsApi.addOrganizationMemberships).not.toHaveBeenCalled();
    });

    // The API counts them as an owner too, so removing the members first could leave only them.
    it('removes them before the members, and keeps them when the API refuses', async () => {
      vi.mocked(teamsApi.listMembers).mockResolvedValue(withCleo);
      vi.mocked(teamsApi.removeUsers).mockRejectedValue(new Error("The 'owners' team must keep at least one member."));
      const user = await openTeams();
      const dialog = await openMembers(user, 'alpha');
      await user.click(await dialog.findByRole('checkbox', { name: 'Select cleo@example.com' }));
      await user.click(dialog.getByRole('checkbox', { name: 'Select ann@example.com' }));
      await user.click(dialog.getByRole('button', { name: 'Save Changes' }));

      await waitFor(() => { expect(toast.error).toHaveBeenCalledWith("The 'owners' team must keep at least one member."); });
      expect(teamsApi.removeUsers).toHaveBeenCalledWith('alpha', ['cleo@example.com']);
      expect(teamsApi.removeOrganizationMemberships).not.toHaveBeenCalled();
      expect(dialog.getByText('cleo@example.com')).toBeInTheDocument();
    });
  });

  it('adds and removes against the open team, from its own members', async () => {
    let members = [membership('ann')];
    vi.mocked(teamsApi.listMembers).mockImplementation(() => Promise.resolve({ data: members, withoutMembership: [] }));
    vi.mocked(teamsApi.addOrganizationMemberships).mockImplementation(() => {
      members = [membership('ann'), membership('bob')];
      return Promise.resolve({} as Awaited<ReturnType<typeof teamsApi.addOrganizationMemberships>>);
    });
    vi.mocked(teamsApi.removeOrganizationMemberships).mockImplementation(() => {
      members = [membership('bob')];
      return Promise.resolve({} as Awaited<ReturnType<typeof teamsApi.removeOrganizationMemberships>>);
    });
    const user = await openTeams();

    const beta = await openMembers(user, 'beta');
    await user.click(await beta.findByRole('checkbox', { name: 'Select ann@example.com' }));
    await user.click(beta.getByRole('checkbox', { name: 'Select bob@example.com' }));
    await user.click(beta.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => { expect(teamsApi.removeOrganizationMemberships).toHaveBeenCalledWith('beta', ['ann']); });
    expect(teamsApi.addOrganizationMemberships).toHaveBeenCalledWith('beta', ['bob']);
    await waitFor(() => {
      expect(beta.getByRole('checkbox', { name: 'Select bob@example.com' })).toBeChecked();
      expect(beta.getByRole('checkbox', { name: 'Select ann@example.com' })).not.toBeChecked();
    });
  });

  it('keeps the selection for retry when the first write is refused', async () => {
    vi.mocked(teamsApi.listMembers).mockResolvedValue({ data: [membership('ann')], withoutMembership: [] });
    vi.mocked(teamsApi.addOrganizationMemberships).mockRejectedValue(new Error('Addition refused'));
    const user = await openTeams();
    const dialog = await openMembers(user, 'beta');
    const ann = await dialog.findByRole('checkbox', { name: 'Select ann@example.com' });
    const bob = dialog.getByRole('checkbox', { name: 'Select bob@example.com' });
    await user.click(ann);
    await user.click(bob);
    const save = dialog.getByRole('button', { name: 'Save Changes' });
    await user.click(save);

    expect(teamsApi.addOrganizationMemberships).toHaveBeenCalledWith('beta', ['bob']);
    await waitFor(() => { expect(save).toBeEnabled(); });
    expect(teamsApi.removeOrganizationMemberships).not.toHaveBeenCalled();
    expect(ann).not.toBeChecked();
    expect(bob).toBeChecked();

    await user.click(save);
    expect(teamsApi.addOrganizationMemberships).toHaveBeenCalledTimes(2);
    await waitFor(() => { expect(save).toBeEnabled(); });
  });

  it('refreshes the saved roster after the addition succeeds and the removal is refused', async () => {
    const members = [membership('ann')];
    vi.mocked(teamsApi.listMembers).mockImplementation(() => Promise.resolve({ data: [...members], withoutMembership: [] }));
    vi.mocked(teamsApi.addOrganizationMemberships).mockImplementation(() => {
      members.push(membership('bob'));
      return Promise.resolve({} as Awaited<ReturnType<typeof teamsApi.addOrganizationMemberships>>);
    });
    vi.mocked(teamsApi.removeOrganizationMemberships).mockRejectedValue(new Error('Removal refused'));
    const user = await openTeams();
    const dialog = await openMembers(user, 'beta');
    const ann = await dialog.findByRole('checkbox', { name: 'Select ann@example.com' });
    await user.click(ann);
    await user.click(dialog.getByRole('checkbox', { name: 'Select bob@example.com' }));
    await user.click(dialog.getByRole('button', { name: 'Save Changes' }));

    expect(teamsApi.removeOrganizationMemberships).toHaveBeenCalledWith('beta', ['ann']);
    await waitFor(() => {
      expect(dialog.getByRole('checkbox', { name: 'Select ann@example.com' })).toBeChecked();
      expect(dialog.getByRole('checkbox', { name: 'Select bob@example.com' })).toBeChecked();
      expect(dialog.getAllByText('Current Member')).toHaveLength(2);
    });

    await user.click(dialog.getByRole('checkbox', { name: 'Select ann@example.com' }));
    await user.click(dialog.getByRole('button', { name: 'Save Changes' }));
    expect(teamsApi.removeOrganizationMemberships).toHaveBeenCalledTimes(2);
    expect(teamsApi.addOrganizationMemberships).toHaveBeenCalledTimes(1);
  });
});

describe('Users: the teams table', () => {
  it('counts one member in the singular', async () => {
    await openTeams();
    expect(await screen.findAllByText('1 member')).toHaveLength(2);
  });
});

describe('Users: retrying the team members dialog', () => {
  it('repeats both failed reads in one retry', async () => {
    vi.mocked(teamsApi.listMembers)
      .mockRejectedValueOnce(new Error('unavailable'))
      .mockResolvedValue({ data: [membership('ann')], withoutMembership: [] });
    const list = vi.mocked(organizationMembershipsApi.list);
    const answer = await list('acme');
    list.mockReset();
    list.mockRejectedValue(new Error('unavailable'));
    const user = await openTeams();
    const dialog = await openMembers(user, 'beta');
    await dialog.findByText('Could not load the team members');
    list.mockResolvedValue(answer);
    await user.click(dialog.getByRole('button', { name: 'Try again' }));

    expect(await dialog.findByRole('checkbox', { name: 'Select ann@example.com' })).toBeChecked();
    expect(dialog.queryByRole('alert')).not.toBeInTheDocument();
  });
});
