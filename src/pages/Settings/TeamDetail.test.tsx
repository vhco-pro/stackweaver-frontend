// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { requestsTo, stubJsonApiFetch } from '@/test/jsonapi-fetch';
import TeamDetail from './TeamDetail';

vi.mock('@/components/settings/TeamToken', () => ({ TeamToken: () => <p>Token controls</p> }));
vi.mock('@/components/workspace/WorkspaceNotifications', () => ({ WorkspaceNotifications: ({ canManage }: { canManage?: boolean }) => <p>{canManage ? 'Notification controls' : 'Notifications only'}</p> }));

afterEach(() => vi.unstubAllGlobals());

const teamRead = 'GET /teams/team-1';
const permissionsRead = 'GET /organizations/acme/effective-permissions';

function renderTeamDetail(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/settings/teams/team-1']}>
        <Routes>
          <Route path="/app/:orgName/settings/teams/:teamId" element={<TeamDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it('lets the user retry a team read after the roster query returns 500', async () => {
  const user = userEvent.setup();
  let rosterAvailable = false;
  const sent = stubJsonApiFetch({
    [teamRead]: () => rosterAvailable
      ? { body: { data: { id: 'team-1', type: 'teams', attributes: { name: 'Platform' } } } }
      : { status: 500, body: { errors: [{ status: '500', title: 'Internal Server Error', detail: 'Could not read team memberships' }] } },
  });
  renderTeamDetail();

  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load team.');
  expect(screen.queryByText('Team not found.')).not.toBeInTheDocument();
  expect(requestsTo(sent(), teamRead)).toHaveLength(1);

  rosterAvailable = true;
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('heading', { name: 'Platform' })).toBeVisible();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(requestsTo(sent(), teamRead)).toHaveLength(2);
});

it('keeps the team not found message for a 404', async () => {
  const sent = stubJsonApiFetch({
    [teamRead]: { status: 404, body: { errors: [{ status: '404', title: 'Not Found', detail: 'Team not found' }] } },
  });
  renderTeamDetail();

  expect(await screen.findByText('Team not found.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  expect(requestsTo(sent(), teamRead)).toHaveLength(1);
});

it('shows what the team may do across the organization, and no token controls to a reader', async () => {
  stubJsonApiFetch({
    [teamRead]: { body: { data: { id: 'team-1', type: 'teams', attributes: {
      name: 'Platform',
      'organization-access': { 'manage-workspaces': false, 'read-workspaces': true, 'manage-vcs-settings': true },
      permissions: { 'can-update-api-token': false, 'can-update-visibility': false },
    } } } },
  });
  renderTeamDetail();

  const access = within(await screen.findByRole('region', { name: 'Organization access' }));
  expect(access.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Read workspaces', 'Manage VCS settings']);
  expect(screen.queryByText('Token controls')).not.toBeInTheDocument();
  expect(screen.getByText('Only organization owners can manage the team token.')).toBeVisible();
  expect(screen.getByText('Notifications only')).toBeVisible();
});

it('offers the token and notification controls to an owner', async () => {
  stubJsonApiFetch({
    [teamRead]: { body: { data: { id: 'team-1', type: 'teams', attributes: {
      name: 'Platform', 'organization-access': {}, permissions: { 'can-update-api-token': true, 'can-update-visibility': true },
    } } } },
  });
  renderTeamDetail();
  expect(await screen.findByText('Token controls')).toBeVisible();
  expect(screen.getByText('Notification controls')).toBeVisible();
  expect(screen.getByText('This team has no permissions across the organization.')).toBeVisible();
});

it.each([
  { caller: 'who manages teams', permissions: { 'org:manage-teams': true }, text: 'Notification controls' },
  { caller: 'who may only look', permissions: { 'org:manage-teams': false }, text: 'Notifications only' },
])('shows $text of the owners team to somebody $caller', async ({ permissions, text }) => {
  // can-update-visibility speaks for the team itself, which only an owner changes.
  stubJsonApiFetch({
    [teamRead]: { body: { data: { id: 'team-1', type: 'teams', attributes: {
      name: 'owners', 'organization-access': {}, permissions: { 'can-update-api-token': false, 'can-update-visibility': false },
    } } } },
    [permissionsRead]: { body: { data: { id: 'acme', type: 'effective-permissions', attributes: permissions } } },
  });
  renderTeamDetail();
  expect(await screen.findByText(text)).toBeVisible();
});

it('reads the team again when the page is opened after an edit', async () => {
  let access = { 'read-workspaces': true, 'manage-workspaces': false };
  stubJsonApiFetch({
    [teamRead]: () => ({ body: { data: { id: 'team-1', type: 'teams', attributes: { name: 'Platform', 'organization-access': access } } } }),
  });
  // The application keeps an answer for a while, as its own client does.
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
  renderTeamDetail(client);
  expect(await screen.findByText('Read workspaces')).toBeVisible();

  cleanup();
  access = { 'read-workspaces': true, 'manage-workspaces': true };
  renderTeamDetail(client);
  expect(await screen.findByText('Manage workspaces')).toBeVisible();
});
