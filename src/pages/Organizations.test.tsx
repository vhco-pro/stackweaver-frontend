// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Pins organization creation on the Organizations page against the account resource's
// `permissions.can-create-organizations`. When it is false (the deployment lets only platform
// administrators create organizations and this person is not one), the page offers "Create
// Organization" neither in the header nor in the empty state, and the empty state says who
// creates organizations instead. When it is true the page is unchanged. The page reads the
// permission from the account resource alone and never asks /platform/settings.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { accountApi, deletedResourcesApi, organizationsApi, platformSettingsApi, type Organization, type UserProfile } from '@/api/client';
import { toast } from '@/lib/toast';
import { WELCOME_QUERY_KEY } from '@/hooks/useWelcomeState';
import Organizations from './Organizations';

vi.mock('@/api/client', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/api/client')>(),
  accountApi: { details: vi.fn() },
  deletedResourcesApi: { list: vi.fn(), restore: vi.fn() },
  organizationsApi: { list: vi.fn(), create: vi.fn(), delete: vi.fn() },
  platformSettingsApi: { get: vi.fn() },
}));

vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ switchOrganization: vi.fn() }),
}));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ session: { user: { id: 'ada' } } }),
}));

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const profile = (canCreate: boolean): UserProfile => ({
  id: 'user-1',
  email: 'ada@example.com',
  name: 'Ada',
  username: 'ada',
  bio: '',
  company: '',
  location: '',
  created_at: '',
  updated_at: '',
  is_site_admin: false,
  platform_admin_declared: false,
  can_create_organizations: canCreate,
});

const acme: Organization = { id: 'acme', name: 'acme', created_at: '', updated_at: '' };

/** What the dashboard read before: the welcome page shows. */
let client: QueryClient;
const welcomeRead = () => client.getQueryData(WELCOME_QUERY_KEY);

function renderPage(cachedOrganizations?: Organization[]) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  client.setQueryData(WELCOME_QUERY_KEY, { active: true });
  if (cachedOrganizations) client.setQueryData(['organizations'], cachedOrganizations);
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/organizations']}>
        <Organizations />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const SUBSTITUTE =
  'Organizations on this installation are created by a platform administrator. Ask yours to create one and add you to it.';

describe('Organizations: creation follows the account permission', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(deletedResourcesApi.list).mockResolvedValue([]);
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({ data: [] }))));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('offers to retry instead of showing an empty list after a refused organization read', async () => {
    vi.mocked(accountApi.details).mockResolvedValue(profile(true));
    vi.mocked(organizationsApi.list).mockRejectedValueOnce(new Error('Unavailable'))
      .mockResolvedValue({ data: [acme], total: 1 });
    renderPage();

    expect(await screen.findByText('Could not load organizations')).toBeVisible();
    expect(screen.queryByText('No Organizations Found')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: /acme/ })).toBeVisible();
  });

  it('updates the directory when the switcher refreshes the shared organization list', async () => {
    vi.mocked(accountApi.details).mockResolvedValue(profile(false));
    vi.mocked(organizationsApi.list).mockResolvedValue({ data: [acme], total: 1 });
    renderPage();

    expect(await screen.findByRole('link', { name: /^acme\b/ })).toBeVisible();
    act(() => { client.setQueryData(['organizations'], [{ ...acme, name: 'renamed-acme' }]); });

    expect(await screen.findByRole('link', { name: /^renamed-acme\b/ })).toHaveAttribute('href', '/app/renamed-acme/workspaces');
    expect(screen.queryByRole('link', { name: /^acme\b/ })).not.toBeInTheDocument();
  });

  it('fetches current organizations on entry even when the shared list is fresh', async () => {
    vi.mocked(accountApi.details).mockResolvedValue(profile(false));
    vi.mocked(organizationsApi.list).mockResolvedValue({ data: [acme], total: 1 });
    renderPage([]);

    expect(await screen.findByRole('link', { name: /^acme\b/ })).toBeVisible();
  });

  it('hides creation in the empty state and says who creates organizations when it is not allowed', async () => {
    vi.mocked(accountApi.details).mockResolvedValue(profile(false));
    vi.mocked(organizationsApi.list).mockResolvedValue({ data: [], total: 0 });
    renderPage();

    expect(await screen.findByText(SUBSTITUTE)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Create Organization/ })).not.toBeInTheDocument();
    expect(platformSettingsApi.get).not.toHaveBeenCalled();
  });

  it('hides creation in the header when it is not allowed', async () => {
    vi.mocked(accountApi.details).mockResolvedValue(profile(false));
    vi.mocked(organizationsApi.list).mockResolvedValue({ data: [acme], total: 1 });
    renderPage();

    expect(await screen.findByText('acme')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Create Organization/ })).not.toBeInTheDocument();
    expect(platformSettingsApi.get).not.toHaveBeenCalled();
  });

  it('offers creation in the empty state and the header when it is allowed', async () => {
    vi.mocked(accountApi.details).mockResolvedValue(profile(true));
    vi.mocked(organizationsApi.list).mockResolvedValue({ data: [], total: 0 });
    const view = renderPage();

    expect(await screen.findByText('Get started by creating your first organization.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Create Organization/ })).toBeInTheDocument();
    expect(screen.queryByText(SUBSTITUTE)).not.toBeInTheDocument();
    view.unmount();

    vi.mocked(organizationsApi.list).mockResolvedValue({ data: [acme], total: 1 });
    renderPage();
    expect(await screen.findByText('acme')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Create Organization/ })).toBeInTheDocument();
    expect(platformSettingsApi.get).not.toHaveBeenCalled();
  });
  it('lets an owner restore their last deleted organization', async () => {
    const user = userEvent.setup();
    vi.mocked(accountApi.details).mockResolvedValue(profile(false));
    vi.mocked(organizationsApi.list).mockResolvedValue({ data: [], total: 0 });
    vi.mocked(deletedResourcesApi.list).mockResolvedValueOnce([{
      id: 'gone', type: 'deleted-organizations', attributes: {
        name: 'last-org', project: null, 'deleted-at': '2026-06-01T10:00:00Z',
        'deleted-by': 'user-1', 'purge-after': '2026-07-01T10:00:00Z',
        'state-version-count': 0, 'current-state-serial': null, 'state-bytes': 0,
        'run-count': 0, 'configuration-version-count': 0, 'workspace-count': 0,
      },
    }]);
    vi.mocked(deletedResourcesApi.restore).mockResolvedValue({});
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Actions for last-org' }));
    await user.click(screen.getByRole('menuitem', { name: 'Restore' }));
    await user.click(screen.getByRole('button', { name: 'Restore' }));
    await waitFor(() => {
      expect(deletedResourcesApi.restore).toHaveBeenCalledWith('deleted-organizations', 'gone', undefined);
      expect(screen.queryByText('last-org')).not.toBeInTheDocument();
    });
    await waitFor(() => { expect(welcomeRead()).toBeUndefined(); });
  });


  it('creates the organization under the name it shows', async () => {
    const user = userEvent.setup();
    vi.mocked(accountApi.details).mockResolvedValue(profile(true));
    vi.mocked(organizationsApi.list).mockResolvedValue({ data: [], total: 0 });
    vi.mocked(organizationsApi.create).mockResolvedValue({ ...acme, name: 'Acme-Cloud' });
    renderPage();

    await user.click(await screen.findByRole('button', { name: /Create Organization/ }));
    const create = screen.getByRole('button', { name: 'Create' });
    expect(create).toBeDisabled();
    await user.type(screen.getByLabelText('Organization name'), 'Acme Cloud');
    const shown = screen.getByText('Acme-Cloud', { selector: 'strong' }).textContent;
    await user.type(screen.getByLabelText('Description'), 'Ours');
    await user.click(create);
    await waitFor(() => { expect(organizationsApi.create).toHaveBeenCalledWith({ name: shown, description: 'Ours' }); });
    await waitFor(() => { expect(welcomeRead()).toBeUndefined(); });
  });

  it('says beside the field that a name was taken meanwhile', async () => {
    const user = userEvent.setup();
    vi.mocked(accountApi.details).mockResolvedValue(profile(true));
    vi.mocked(organizationsApi.list).mockResolvedValue({ data: [], total: 0 });
    vi.mocked(organizationsApi.create).mockRejectedValue(Object.assign(new Error('Organization with this name already exists'), { status: 409 }));
    renderPage();

    await user.click(await screen.findByRole('button', { name: /Create Organization/ }));
    await user.type(screen.getByLabelText('Organization name'), 'acme');
    await user.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByText('acme is not available. Try another name.')).toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('gives opening and deleting the card separate controls', async () => {
    vi.mocked(accountApi.details).mockResolvedValue(profile(true));
    vi.mocked(organizationsApi.list).mockResolvedValue({ data: [acme], total: 1 });
    renderPage();

    const remove = await screen.findByRole('button', { name: 'Delete organization acme' });
    const link = screen.getByRole('link', { name: /acme/ });
    expect(link).toHaveAttribute('href', '/app/acme/workspaces');
    expect(remove.closest('a')).toBeNull();

    // The dashboard asks again after the last organization is gone.
    expect(welcomeRead()).toBeDefined();
    vi.mocked(organizationsApi.delete).mockResolvedValue(undefined);
    await userEvent.click(remove);
    await userEvent.type(within(await screen.findByRole('dialog')).getByRole('textbox'), 'acme');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^Delete/ }));
    await waitFor(() => { expect(welcomeRead()).toBeUndefined(); });
  });
});

describe('organization invitations', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(accountApi.details).mockResolvedValue(profile(false));
    vi.mocked(organizationsApi.list).mockResolvedValue({ data: [], total: 0 });
  });
  afterEach(() => vi.unstubAllGlobals());

  const invitation = (id: string, name: string) => ({
    type: 'organization-invitations',
    id,
    attributes: { 'organization-name': name, 'created-at': '2026-07-12T12:00:00Z' },
  });

  it('accepts and declines invitations and refreshes the organizations after acceptance', async () => {
    let invitations = [invitation('invite-1', 'acme'), invitation('invite-2', 'globex')];
    const request = vi.fn((path: string) => {
      if (path.endsWith('/invite-1/actions/accept')) {
        invitations = invitations.filter(({ id }) => id !== 'invite-1');
        vi.mocked(organizationsApi.list).mockResolvedValue({ data: [acme], total: 1 });
        return Promise.resolve(Response.json({ data: {} }));
      }
      if (path.endsWith('/invite-2/actions/decline')) {
        invitations = [];
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      return Promise.resolve(Response.json({ data: invitations }));
    });
    vi.stubGlobal('fetch', request);
    const user = userEvent.setup();
    renderPage();

    const section = await screen.findByRole('region', { name: 'Invitations' });
    expect(screen.queryByText(SUBSTITUTE)).not.toBeInTheDocument();
    expect(within(section).getByText('acme')).toBeInTheDocument();
    expect(within(section).getByText('globex')).toBeInTheDocument();
    await user.click(within(section).getAllByRole('button', { name: 'Accept' })[0]);
    expect(await screen.findByRole('link', { name: /acme/ })).toBeInTheDocument();
    expect(organizationsApi.list).toHaveBeenCalledTimes(2);
    expect(welcomeRead()).toBeUndefined();
    await user.click(within(section).getByRole('button', { name: 'Decline' }));
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Invitations' })).not.toBeInTheDocument();
    });
    expect(request).toHaveBeenCalledWith(expect.stringMatching(/invite-1\/actions\/accept$/), expect.objectContaining({ method: 'POST' }));
    expect(request).toHaveBeenCalledWith(expect.stringMatching(/invite-2\/actions\/decline$/), expect.objectContaining({ method: 'POST' }));
  });

  it('clears a withdrawn invitation when accepting it returns 404', async () => {
    let invitations = [invitation('invite-1', 'acme')];
    vi.stubGlobal('fetch', vi.fn((path: string) => {
      if (path.endsWith('/invite-1/actions/accept')) {
        invitations = [];
        return Promise.resolve(Response.json({
          errors: [{ status: '404', title: 'Not Found', detail: 'Invitation not found' }],
        }, { status: 404 }));
      }
      return Promise.resolve(Response.json({ data: invitations }));
    }));
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Accept' }));
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/invitation not found/i));
      expect(screen.queryByRole('region', { name: 'Invitations' })).not.toBeInTheDocument();
    });
    expect(organizationsApi.list).toHaveBeenCalledTimes(1);
  });

  it.each([200, 404])('keeps the existing page when the invitation list returns %s with no invitations', async (status) => {
    const request = vi.fn(() => Promise.resolve(Response.json({ data: [] }, { status })));
    vi.stubGlobal('fetch', request);
    vi.mocked(organizationsApi.list).mockResolvedValue({ data: [acme], total: 1 });
    renderPage();

    expect(await screen.findByRole('link', { name: /acme/ })).toBeInTheDocument();
    await waitFor(() => { expect(request).toHaveBeenCalledWith(expect.stringContaining('/account/organization-invitations'), expect.anything()); });
    expect(screen.queryByRole('region', { name: 'Invitations' })).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();
  });
});
