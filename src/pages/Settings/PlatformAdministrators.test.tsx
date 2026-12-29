// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Pins the Platform Administrators page: the list of administrators with the declared one
// badged and offered no remove action, the add dialog that looks one account up by its exact
// email address (saying so when no account has it, and never offering a search), removal behind
// the in-app confirmation, the read-only deployment settings panel, and the not-found state a
// non-administrator gets, with no data, when the admin route answers 404.

import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { adminUsersApi, platformSettingsApi, type AdminUser, type PlatformSettings } from '@/api/client';
import { fetchWelcomeResults } from '@/api/welcome';
import PlatformAdministrators from './PlatformAdministrators';

vi.mock('@/api/client', () => ({
  accountApi: { details: vi.fn() },
  adminUsersApi: {
    lookupAdmins: vi.fn(),
    lookupByEmail: vi.fn(),
    grantAdmin: vi.fn(),
    revokeAdmin: vi.fn(),
  },
  platformSettingsApi: { get: vi.fn() },
}));

vi.mock('@/api/welcome', () => ({ fetchWelcomeResults: vi.fn() }));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const declared: AdminUser = {
  id: 'user-root',
  username: 'admin@stackweaver.local',
  email: 'admin@stackweaver.local',
  name: 'Root Admin',
  is_admin: true,
  platform_admin_declared: true,
};

const granted: AdminUser = {
  id: 'user-ada',
  username: 'ada',
  email: 'ada@example.com',
  name: 'Ada Lovelace',
  is_admin: true,
  platform_admin_declared: false,
};

const grace: AdminUser = {
  id: 'user-grace',
  username: 'grace',
  email: 'grace@example.com',
  name: 'Grace Hopper',
  is_admin: false,
  platform_admin_declared: false,
};

const settings: PlatformSettings = {
  organization_creation: 'platform-admins',
  deployment: {
    images_allowed_registries: [], hosted_default_max_concurrent_jobs: 0, run_timeout_default: 7200,
    sync_timeout: 3600, job_log_max_bytes: 0, cache_size_limit: 0,
    runner_rate_limit: { rps: 20, burst: 40 }, job_rate_limit: { rps: 20, burst: 40 }, mirror: null,
  },
};

function renderPage() {
  // The page retries a failed load (never a 404); no delay between attempts here.
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/settings/platform/administrators']}>
        <PlatformAdministrators />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const pagination = { 'current-page': 1, 'page-size': 100, 'total-pages': 1, 'total-count': 2 };

// Radix menus use pointer capture and scroll the focused item into view.
beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
});

describe('PlatformAdministrators', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(adminUsersApi.lookupAdmins).mockResolvedValue({ data: [declared, granted], pagination });
    vi.mocked(platformSettingsApi.get).mockResolvedValue(settings);
    vi.mocked(fetchWelcomeResults).mockResolvedValue(null);
  });

  it('badges the declared administrator and offers it no remove action', async () => {
    renderPage();

    const list = await screen.findByRole('list', { name: 'Platform administrators' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(2);

    const [declaredRow, grantedRow] = rows;
    expect(within(declaredRow).getByText('Root Admin')).toBeInTheDocument();
    expect(within(declaredRow).getByText('Declared by the deployment')).toBeInTheDocument();
    expect(within(declaredRow).queryByRole('button')).not.toBeInTheDocument();

    expect(within(grantedRow).queryByText('Declared by the deployment')).not.toBeInTheDocument();
    expect(within(grantedRow).getByRole('button', { name: 'Actions for ada@example.com' })).toBeInTheDocument();

    expect(adminUsersApi.lookupAdmins).toHaveBeenCalledWith({ page: 1, pageSize: 100 });
  });

  it('shows the deployment settings panel with the organization-creation value and the guide link', async () => {
    renderPage();

    const panel = await screen.findByRole('region', { name: 'Deployment settings' });
    expect(await within(panel).findByTestId('organization-creation-value')).toHaveTextContent('Platform administrators only');
    expect(within(panel).getByText(/Declared administrators are set in the deployment configuration/)).toBeInTheDocument();
    // The product serves no docs (#1143): the guide opens on the public docs site, in a new tab.
    const link = within(panel).getByRole('link', { name: /Platform administration guide/ });
    expect(link).toHaveAttribute('href', 'https://stackweaver.sh/docs/user-guides/administration/platform-administration');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('compares the welcome pages and names the one in effect', async () => {
    vi.mocked(platformSettingsApi.get).mockResolvedValue({ ...settings, welcome_variant: 'takes-shape' });
    vi.mocked(fetchWelcomeResults).mockResolvedValue([
      { variant: 'one-at-a-time', started: 0, created: 0, finished: 0, connectedGit: 0, invited: 0, medianSeconds: null },
      { variant: 'takes-shape', started: 40, created: 30, finished: 20, connectedGit: 10, invited: 4, medianSeconds: 90 },
      { variant: 'combined', started: 8, created: 8, finished: 6, connectedGit: 2, invited: 0, medianSeconds: 40 },
    ]);
    renderPage();

    expect(await screen.findByText(/Takes shape for every new person/)).toHaveTextContent('(takes-shape)');
    const table = within(await screen.findByRole('region', { name: 'Welcome page results' })).getByRole('table');
    const rows = within(table).getAllByRole('row').map((row) => [...row.children].map((cell) => cell.textContent));
    expect(rows).toEqual([
      ['Page', 'Started', 'Finished', 'Created an organization', 'Median time to it', 'Connected Git', 'Invited somebody'],
      ['One at a time', '0', '0', '0', 'None yet', '0', '0'],
      ['Takes shape', '40', '20 (50%)', '30 (75%)', '2 min', '10 (25%)', '4 (10%)'],
      ['Combined', '8', '6 (75%)', '8 (100%)', '40 s', '2 (25%)', '0 (0%)'],
    ]);
  });

  it('shows neither the results nor the setting with an API that has no welcome page', async () => {
    renderPage();
    const panel = await screen.findByRole('region', { name: 'Deployment settings' });
    await within(panel).findByTestId('organization-creation-value');
    expect(within(panel).queryByText('Welcome page')).not.toBeInTheDocument();
    await waitFor(() => { expect(screen.queryByRole('region', { name: 'Welcome page results' })).not.toBeInTheDocument(); });
  });

  it('says no account has the address on an empty lookup, grants nothing and offers no search', async () => {
    vi.mocked(adminUsersApi.lookupByEmail).mockResolvedValue(null);
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Add administrator' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Email address'), 'nobody@example.com');
    await user.click(within(dialog).getByRole('button', { name: 'Add administrator' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('No account has this email address');
    expect(adminUsersApi.lookupByEmail).toHaveBeenCalledWith('nobody@example.com');
    expect(adminUsersApi.grantAdmin).not.toHaveBeenCalled();
    // An exact lookup only: no suggestions, no list of accounts.
    expect(within(dialog).queryByRole('listbox')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('option')).not.toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('grants the account the exact lookup found and lists it', async () => {
    vi.mocked(adminUsersApi.lookupByEmail).mockResolvedValue(grace);
    vi.mocked(adminUsersApi.grantAdmin).mockResolvedValue({ ...grace, is_admin: true });
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Add administrator' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Email address'), 'grace@example.com');
    vi.mocked(adminUsersApi.lookupAdmins).mockResolvedValue({
      data: [declared, granted, { ...grace, is_admin: true }],
      pagination: { ...pagination, 'total-count': 3 },
    });
    await user.click(within(dialog).getByRole('button', { name: 'Add administrator' }));

    await waitFor(() => {
      expect(adminUsersApi.grantAdmin).toHaveBeenCalledWith('user-grace');
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(await screen.findByText('Grace Hopper')).toBeInTheDocument();
  });

  it('removes a granted administrator only after the confirmation', async () => {
    vi.mocked(adminUsersApi.revokeAdmin).mockResolvedValue({ ...granted, is_admin: false });
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Actions for ada@example.com' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Remove administrator' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Remove administrator?')).toBeInTheDocument();
    expect(adminUsersApi.revokeAdmin).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: 'Remove administrator' }));
    await waitFor(() => {
      expect(adminUsersApi.revokeAdmin).toHaveBeenCalledWith('user-ada');
    });
    expect(adminUsersApi.revokeAdmin).toHaveBeenCalledTimes(1);
  });

  it('shows a non-administrator the not-found state and no data', async () => {
    vi.mocked(adminUsersApi.lookupAdmins).mockRejectedValue(Object.assign(new Error('not found'), { status: 404 }));
    renderPage();

    expect(await screen.findByText('Page not found')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Platform administrators' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add administrator' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Deployment settings' })).not.toBeInTheDocument();
    expect(platformSettingsApi.get).not.toHaveBeenCalled();
    expect(adminUsersApi.lookupAdmins).toHaveBeenCalledTimes(1);
  });

  it('offers a retry when the list fails to load', async () => {
    vi.mocked(adminUsersApi.lookupAdmins).mockRejectedValue(Object.assign(new Error('server down'), { status: 500 }));
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText('server down')).toBeInTheDocument();
    vi.mocked(adminUsersApi.lookupAdmins).mockResolvedValue({ data: [declared, granted], pagination });
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Ada Lovelace')).toBeInTheDocument();
  });
});
