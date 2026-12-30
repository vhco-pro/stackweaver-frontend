// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { afterEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { requestsTo, stubJsonApiFetch } from '@/test/jsonapi-fetch';
import TeamDetail from './TeamDetail';

vi.mock('@/components/settings/TeamToken', () => ({ TeamToken: () => null }));
vi.mock('@/components/workspace/WorkspaceNotifications', () => ({ WorkspaceNotifications: () => null }));

afterEach(() => vi.unstubAllGlobals());

const teamRead = 'GET /teams/team-1';

function renderTeamDetail() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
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
