// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { accountApi, activitiesApi } from '@/api/client';
import Activities from './Activities';

vi.mock('@/api/client', () => ({ accountApi: { details: vi.fn() }, activitiesApi: { list: vi.fn() } }));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ session: { user: { id: 'viewer-session' } } }),
}));
vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({
    // As the API client builds them: an organization's id is its name.
    organizations: [{ id: 'acme', external_id: 'org-acme', name: 'acme' }, { id: 'globex', external_id: 'org-globex', name: 'globex' }],
  }),
}));
beforeEach(() => {
  vi.mocked(accountApi.details).mockResolvedValue({
    id: 'viewer',
    email: 'viewer@example.com',
    name: 'Viewer',
    username: 'viewer',
    bio: '',
    company: '',
    location: '',
    created_at: '',
    updated_at: '',
    is_site_admin: false,
    platform_admin_declared: false,
    can_create_organizations: true,
  });
});
afterEach(() => vi.mocked(activitiesApi.list).mockReset());

it.each([
  {
    action: 'team_sync.membership_removed', resource_type: 'team', actor_type: 'system',
    description: 'Team membership removed by SSO sync', label: 'System',
  },
  { action: 'purge', resource_type: 'workspace', actor_type: 'system', description: 'Purge workspace', label: 'System' },
  { action: 'state.recovered', resource_type: 'state_version', actor_type: 'operator', description: 'Recovered state version', label: 'Operator' },
  { action: 'purge', resource_type: 'workspace', description: 'Purge workspace', label: 'Actor unavailable' },
  { action: 'delete', resource_type: 'workspace', actor_type: 'user', user_id: 'viewer', description: 'Deleted workspace', label: 'You' },
  { action: 'delete', resource_type: 'workspace', user_id: 'colleague', description: 'Deleted workspace', label: 'Another member' },
  {
    action: 'delete', resource_type: 'workspace', actor_type: 'user', user_id: 'colleague', actor_name: 'Ada Example', actor_email: 'ada@example.com',
    description: 'Deleted workspace', label: 'Ada Example (ada@example.com)',
  },
  {
    action: 'delete', resource_type: 'workspace', actor_type: 'user', user_id: 'colleague', actor_email: 'ada@example.com',
    description: 'Deleted workspace', label: 'ada@example.com',
  },
  {
    action: 'delete', resource_type: 'workspace', actor_type: 'user', user_id: 'viewer', actor_name: 'Viewer', actor_email: 'viewer@example.com',
    description: 'Deleted workspace', label: 'You',
  },
  {
    action: 'delete', resource_type: 'workspace', actor_type: 'user', user_id: 'colleague', actor_former_member: true,
    description: 'Deleted workspace', label: 'Former member',
  },
  {
    action: 'delete', resource_type: 'workspace', actor_type: 'token', user_id: 'colleague', actor_name: 'Ada Example', actor_email: 'ada@example.com',
    description: 'Deleted workspace', label: 'Ada Example (ada@example.com), with an API token',
  },
  {
    action: 'delete', resource_type: 'workspace', actor_type: 'token', user_id: 'viewer', actor_name: 'deploy key',
    description: 'Deleted workspace', label: 'API token "deploy key"',
  },
  { action: 'delete', resource_type: 'workspace', actor_type: 'token', user_id: 'viewer', description: 'Deleted workspace', label: 'API token' },
])('labels the actor for $action as $label', async ({ description, label, ...attributes }) => {
  vi.mocked(activitiesApi.list).mockResolvedValue({
    data: [{
      id: 'removal',
      type: 'activity',
      attributes: {
        ...attributes,
        organization_id: 'org-acme',
        created_at: '2026-12-27T09:00:00Z',
      },
    }],
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/activities']}>
        <Routes>
          <Route path="/app/:orgName/activities" element={<Activities />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByText(description);
  await waitFor(() => expect(screen.getByText(/ · /).textContent?.split(' · ')[0]).toBe(label));
});

it('pages through the selected organization and keeps its rows out of other feeds', async () => {
  const list = vi.mocked(activitiesApi.list);
  list.mockImplementation(({ organization_id, page } = {}) => {
    const activity = {
      id: `${organization_id}/${page}`,
      type: 'activity',
      attributes: {
        action: 'create',
        resource_type: 'team',
        user_id: 'user-id',
        organization_id,
        created_at: '2026-12-27T09:00:00Z',
        details: { resource_name: organization_id ? `${organization_id} page ${page}` : 'personal team' },
      },
    };
    return Promise.resolve({
      data: organization_id === 'org-globex' ? [] : [activity],
      meta: { pagination: {
        'current-page': page ?? 1, 'page-size': 50, 'prev-page': null,
        'next-page': organization_id === 'org-acme' && page === 1 ? 2 : null,
        'total-pages': 2, 'total-count': 2,
      } },
    });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/activities']}>
        <Link to="/app/acme/activities">Acme</Link>
        <Link to="/app/globex/activities">Globex</Link>
        <Link to="/activities">Personal</Link>
        <Routes>
          <Route path="/app/:orgName/activities" element={<Activities />} />
          <Route path="/activities" element={<Activities />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

  await screen.findByText(/org-acme page 1/);
  await user.click(screen.getByRole('button', { name: 'Load More' }));
  expect(await screen.findByText(/org-acme page 2/)).toBeVisible();
  expect(list).toHaveBeenLastCalledWith({ page: 2, pageSize: 50, organization_id: 'org-acme' });

  await user.click(screen.getByRole('link', { name: 'Globex' }));
  expect(await screen.findByText('No activities found')).toBeVisible();
  expect(screen.queryByText(/org-acme page/)).not.toBeInTheDocument();
  expect(list).toHaveBeenLastCalledWith({ page: 1, pageSize: 50, organization_id: 'org-globex' });

  await user.click(screen.getByRole('link', { name: 'Personal' }));
  expect(await screen.findByText(/personal team/)).toBeVisible();
  expect(screen.queryByText(/org-acme page/)).not.toBeInTheDocument();
  await user.click(screen.getByRole('link', { name: 'Acme' }));
  expect(await screen.findByText(/org-acme page 2/)).toBeVisible();
});

it('drops an answer that arrives after the reader moved to another organization', async () => {
  type Page = Awaited<ReturnType<typeof activitiesApi.list>>;
  const answer = (name: string): Page => ({
    data: [{ id: name, type: 'activity', attributes: {
      action: 'create', resource_type: 'team', created_at: '2026-12-27T09:00:00Z', details: { resource_name: name },
    } }],
  });
  let answerAcme: (page: Page) => void = () => {};
  const acme = new Promise<Page>((resolve) => { answerAcme = resolve; });
  vi.mocked(activitiesApi.list).mockImplementation(({ organization_id } = {}) =>
    organization_id === 'org-acme' ? acme
      : organization_id === 'org-globex' ? Promise.resolve(answer('globex team'))
        : Promise.reject(new Error('unscoped request')));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/activities']}>
        <Link to="/app/globex/activities">Globex</Link>
        <Routes>
          <Route path="/app/:orgName/activities" element={<Activities />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(activitiesApi.list).toHaveBeenCalledWith({ page: 1, pageSize: 50, organization_id: 'org-acme' }));
  await user.click(screen.getByRole('link', { name: 'Globex' }));
  expect(await screen.findByText(/globex team/)).toBeVisible();
  expect(activitiesApi.list).toHaveBeenLastCalledWith({ page: 1, pageSize: 50, organization_id: 'org-globex' });

  await act(async () => { answerAcme(answer('acme team')); await acme; });
  await waitFor(() => expect(JSON.stringify(client.getQueryCache().getAll().map((query) => query.state.data))).toContain('acme team'));
  expect(screen.queryByText(/acme team/)).not.toBeInTheDocument();
  expect(screen.getByText(/globex team/)).toBeVisible();
});

it('retries the first and next activity pages and keeps the first page visible', async () => {
  function page(number: number, name: string, next: number | null) {
    return {
      data: [{ id: String(number), type: 'activities', attributes: {
        action: 'create', resource_type: 'workspace', created_at: '2026-12-27T09:00:00Z',
        details: { resource_name: name },
      } }],
      meta: { pagination: {
        'current-page': number, 'page-size': 50, 'prev-page': number > 1 ? number - 1 : null,
        'next-page': next, 'total-pages': 2, 'total-count': 2,
      } },
    };
  }
  vi.mocked(activitiesApi.list)
    .mockRejectedValueOnce(new Error('Unavailable'))
    .mockResolvedValueOnce(page(1, 'first workspace', 2))
    .mockRejectedValueOnce(new Error('Unavailable'))
    .mockResolvedValueOnce(page(2, 'second workspace', null));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  render(<QueryClientProvider client={client}><MemoryRouter><Activities /></MemoryRouter></QueryClientProvider>);
  const firstError = await screen.findByRole('alert');
  expect(screen.queryByText('No activities found')).not.toBeInTheDocument();
  await user.click(within(firstError).getByRole('button', { name: 'Try again' }));
  const first = await screen.findByText(/first workspace/);

  await user.click(screen.getByRole('button', { name: 'Load More' }));
  const nextError = await screen.findByRole('alert');
  expect(first).toBeVisible();
  await user.click(within(nextError).getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText(/second workspace/)).toBeVisible();
  expect(first).toBeVisible();
  expect(activitiesApi.list).toHaveBeenLastCalledWith({ page: 2, pageSize: 50 });
});
