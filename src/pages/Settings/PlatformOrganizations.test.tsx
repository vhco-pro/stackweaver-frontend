// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Pins the install-wide Organizations page: a read-only table of every organization, where a
// row the viewer is a member of links into it and every other row says "Not a member" and
// links nowhere, a search that is passed to the admin route, and the not-found state a
// non-administrator gets when the admin route answers 404.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { deletedResourcesApi, adminOrganizationsApi, organizationsApi, type AdminOrganization, type Organization } from '@/api/client';
import { WELCOME_QUERY_KEY } from '@/hooks/useWelcomeState';
import PlatformOrganizations from './PlatformOrganizations';

vi.mock('@/api/client', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/api/client')>(),
  adminOrganizationsApi: { list: vi.fn(), update: vi.fn() },
  deletedResourcesApi: { list: vi.fn(), purge: vi.fn(), restore: vi.fn() },
  organizationsApi: { list: vi.fn() },
}));

const demo: AdminOrganization = {
  name: 'demo',
  external_id: 'demo-id',
  notification_email: 'ops@demo.test',
  created_at: '2026-06-01T00:00:00Z',
  member_count: 4,
  workspace_count: 6,
};
const other: AdminOrganization = { name: 'other', external_id: 'other-id', created_at: '2026-06-02T00:00:00Z', member_count: 1, workspace_count: 0 };
const memberOf: Organization[] = [{ id: 'demo', name: 'demo', created_at: '', updated_at: '' }];

function renderPage(client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } })) {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <PlatformOrganizations />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('PlatformOrganizations', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(deletedResourcesApi.list).mockResolvedValue([]);
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => Promise.resolve(new Response('404 page not found', { status: 404 }))));
    vi.mocked(adminOrganizationsApi.list).mockResolvedValue({
      data: [demo, other],
      pagination: { 'current-page': 1, 'page-size': 20, 'total-pages': 1, 'total-count': 2 },
    });
    vi.mocked(organizationsApi.list).mockResolvedValue({ data: memberOf, total: memberOf.length });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('links the rows the viewer is a member of and says "Not a member" on the others', async () => {
    renderPage();

    expect(screen.queryByRole('columnheader', { name: 'Storage' })).not.toBeInTheDocument();
    const demoRow = (await screen.findByText('ops@demo.test')).closest('tr') as HTMLElement;
    await waitFor(() => {
      expect(within(demoRow).getByRole('link', { name: 'demo' })).toHaveAttribute('href', '/app/demo/workspaces');
    });
    expect(within(demoRow).getByText('4')).toBeInTheDocument();
    expect(within(demoRow).getByText('6')).toBeInTheDocument();

    const otherRow = screen.getByText('other').closest('tr') as HTMLElement;
    expect(within(otherRow).getByText('Not a member')).toBeInTheDocument();
    expect(within(otherRow).queryByRole('link')).not.toBeInTheDocument();
  });

  it('shows the measured storage total and quota mark when the API reports them', async () => {
    const measured = { ...demo, storage_total_bytes: 3 * 1024 ** 3, storage_over_quota: true };
    vi.mocked(adminOrganizationsApi.list).mockResolvedValue({ data: [measured, other] });
    renderPage();

    expect(await screen.findByRole('columnheader', { name: 'Storage' })).toBeVisible();
    const row = screen.getByRole('row', { name: /ops@demo.test/ });
    expect(within(row).getByRole('cell', { name: '3 GiB Over quota' })).toBeVisible();
    expect(within(screen.getByRole('row', { name: /other.*Not a member/ })).queryByText('Over quota')).not.toBeInTheDocument();
  });

  it.each([
    { otherBytes: null, incomplete: undefined, otherLabel: 'Not measured' },
    { otherBytes: 0, incomplete: undefined, otherLabel: '0' },
    { otherBytes: 0, incomplete: true, otherLabel: '0 Incomplete' },
  ])('shows the Storage column with an unmeasured row and $otherLabel', async ({ otherBytes, incomplete, otherLabel }) => {
    const api = await vi.importActual<typeof import('@/api/client')>('@/api/client');
    vi.mocked(adminOrganizationsApi.list).mockImplementation(api.adminOrganizationsApi.list);
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(Response.json({
      data: [
        { id: 'demo', type: 'organizations', attributes: { name: 'demo', 'storage-total-bytes': null } },
        { id: 'other', type: 'organizations', attributes: {
          name: 'other', 'member-count': 1, 'workspace-count': 2, 'storage-total-bytes': otherBytes,
          'storage-incomplete': incomplete,
        } },
      ],
    }));
    renderPage();

    expect(await screen.findByRole('columnheader', { name: 'Storage' })).toBeVisible();
    expect(within(screen.getByRole('row', { name: /demo/ })).getByRole('cell', { name: 'Not measured' })).toBeVisible();
    expect(within(screen.getByRole('row', { name: /other.*Not a member/ })).getByRole('cell', { name: otherLabel })).toBeVisible();
  });

  it('sets the registry storage limit for an organization the administrator has not joined', async () => {
    const target = { ...other, registry_storage_limit: 50 * 1024 ** 3 };
    vi.mocked(adminOrganizationsApi.list).mockResolvedValue({ data: [demo, target] });
    vi.mocked(adminOrganizationsApi.update).mockResolvedValue({ ...target, registry_storage_limit: 80 * 1024 ** 3 });
    const user = userEvent.setup();
    renderPage();

    const row = await screen.findByRole('row', { name: /other.*Not a member/ });
    await user.click(within(row).getByRole('button', { name: 'Actions for other' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Set registry storage limit' }));
    const dialog = await screen.findByRole('dialog', { name: 'Registry storage limit for other' });
    const input = within(dialog).getByRole('textbox', { name: 'Storage limit (GiB)' });
    const save = within(dialog).getByRole('button', { name: 'Save storage limit' });
    await user.clear(input);
    await user.type(input, '0');
    expect(within(dialog).getByText('Enter at least one byte. Leave the field empty to use the deployment default.')).toBeInTheDocument();
    expect(save).toBeDisabled();
    expect(adminOrganizationsApi.update).not.toHaveBeenCalled();
    await user.clear(input);
    await user.type(input, '80');
    await user.click(save);

    expect(adminOrganizationsApi.update).toHaveBeenCalledWith('other', { registryStorageLimit: 80 * 1024 ** 3 });
    await waitFor(() => { expect(dialog).not.toBeInTheDocument(); });
    expect(screen.queryByRole('button', { name: 'Actions for demo' })).not.toBeInTheDocument();
  });

  it('keeps the existing directory without registry storage actions when the old API omits the limit', async () => {
    renderPage();
    expect(await screen.findByRole('link', { name: 'Open demo' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Actions for other' })).not.toBeInTheDocument();
    expect(adminOrganizationsApi.update).not.toHaveBeenCalled();
  });

  it('passes the search to the admin route', async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByText('ops@demo.test');
    await user.type(screen.getByLabelText('Search organizations'), 'de');
    await waitFor(() => {
      expect(adminOrganizationsApi.list).toHaveBeenLastCalledWith({ search: 'de', page: 1, pageSize: 20 });
    });
  });

  it('shows loading until the recorded search returns no matches', async () => {
    vi.mocked(adminOrganizationsApi.list).mockResolvedValue({ data: [] });
    const fetch = vi.mocked(globalThis.fetch);
    let resolveSearch!: (response: Response) => void;
    const pending = new Promise<Response>(resolve => { resolveSearch = resolve; });
    fetch.mockImplementation(input => {
      const url = new URL(input instanceof Request ? input.url : input, 'https://stackweaver.test');
      return url.searchParams.get('q') === 'x' ? pending : Promise.resolve(Response.json({ data: [] }));
    });
    renderPage();

    await screen.findByText('No organization has been created on this installation yet.');
    await userEvent.type(screen.getByLabelText('Search organizations'), 'x');
    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/admin\/usage-organizations\?q=x$/), expect.anything());
    });
    expect(await screen.findByRole('status', { name: 'Loading usage' })).toBeVisible();
    expect(screen.queryByText('No organizations match your search.')).not.toBeInTheDocument();

    resolveSearch(Response.json({ data: [] }));
    expect(await screen.findByText('No organizations match your search.')).toBeVisible();
    expect(screen.queryByRole('status', { name: 'Loading usage' })).not.toBeInTheDocument();
  });

  it('shows the recorded search error without claiming there are no matches', async () => {
    vi.mocked(adminOrganizationsApi.list).mockResolvedValue({ data: [] });
    vi.mocked(globalThis.fetch).mockImplementation(input => {
      const url = new URL(input instanceof Request ? input.url : input, 'https://stackweaver.test');
      return url.searchParams.get('q') === 'x'
        ? Promise.resolve(new Response('Server error', { status: 500 }))
        : Promise.resolve(Response.json({ data: [] }));
    });
    renderPage();

    await userEvent.type(await screen.findByLabelText('Search organizations'), 'x');
    expect(await screen.findByText('Could not load usage.')).toBeVisible();
    expect(screen.queryByText('No organizations match your search.')).not.toBeInTheDocument();
  });

  it('shows a non-administrator the not-found state and no data', async () => {
    vi.mocked(adminOrganizationsApi.list).mockRejectedValue(Object.assign(new Error('not found'), { status: 404 }));
    renderPage();

    expect(await screen.findByText('Page not found')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Search organizations')).not.toBeInTheDocument();
    expect(organizationsApi.list).not.toHaveBeenCalled();
    expect(deletedResourcesApi.list).not.toHaveBeenCalled();
  });
  it('lets a platform administrator purge a deleted organization outside their memberships', async () => {
    const user = userEvent.setup();
    let purged = false;
    vi.mocked(deletedResourcesApi.list).mockImplementation(() => Promise.resolve(purged ? [] : [{
      id: 'gone', type: 'deleted-organizations', attributes: {
        name: 'retired-org', project: null, 'deleted-at': '2026-06-01T10:00:00Z',
        'deleted-by': 'someone', 'purge-after': '2026-07-01T10:00:00Z',
        'state-version-count': 0, 'current-state-serial': null, 'state-bytes': 0,
        'run-count': 0, 'configuration-version-count': 0, 'workspace-count': 0,
      },
    }]));
    vi.mocked(deletedResourcesApi.purge).mockImplementation(() => {
      purged = true;
      return Promise.resolve();
    });
    vi.mocked(globalThis.fetch).mockImplementation((input) => {
      const url = new URL(input instanceof Request ? input.url : input, 'https://stackweaver.test');
      if (url.pathname.endsWith('/admin/usage-organizations')) {
        const match = url.searchParams.get('q') === 'retired-org';
        return Promise.resolve(Response.json({ data: match ? [{
          id: 'gone:retired-org', type: 'usage-organizations',
          attributes: { 'organization-id': 'gone', name: 'retired-org' },
        }] : [] }));
      }
      if (url.pathname.endsWith('/gone/usage')) {
        return Promise.resolve(usageSummary('gone', 'retired-org', '2026-01', purged ? 0 : 4));
      }
      return Promise.resolve(new Response(null, { status: 404 }));
    });
    renderPage();

    await user.type(await screen.findByLabelText('Search organizations'), 'retired-org');
    await user.click(await screen.findByRole('button', { name: 'Usage for retired-org' }));
    const recorded = screen.getByRole('region', { name: 'Recorded usage' });
    expect(await within(recorded).findByText('4')).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Actions for retired-org' }));
    await user.click(screen.getByRole('menuitem', { name: 'Purge' }));
    await user.type(screen.getByLabelText('Type the resource name'), 'retired-org');
    await user.click(screen.getByRole('button', { name: 'Purge permanently' }));
    await waitFor(() => {
      expect(deletedResourcesApi.purge).toHaveBeenCalledWith('deleted-organizations', 'gone');
      expect(screen.queryByRole('button', { name: 'Actions for retired-org' })).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(within(recorded).getByText('Current members').nextElementSibling).toHaveTextContent(/^0$/);
    });
    expect(within(recorded).getByRole('row', { name: /^Hosted 5 0 0 7/ })).toBeInTheDocument();
  });


  it('lets the dashboard ask again whether the welcome page shows after a restore', async () => {
    vi.mocked(deletedResourcesApi.list).mockResolvedValue([{
      id: 'gone', type: 'deleted-organizations', attributes: {
        name: 'last-org', project: null, 'deleted-at': '2026-06-01T10:00:00Z',
        'deleted-by': 'user-1', 'purge-after': '2026-07-01T10:00:00Z',
        'state-version-count': 0, 'current-state-serial': null, 'state-bytes': 0,
        'run-count': 0, 'configuration-version-count': 0, 'workspace-count': 0,
      },
    }]);
    vi.mocked(deletedResourcesApi.restore).mockResolvedValue({});
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(WELCOME_QUERY_KEY, { active: true });
    renderPage(client);

    await userEvent.click(await screen.findByRole('button', { name: 'Actions for last-org' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Restore' }));
    await userEvent.click(screen.getByRole('button', { name: 'Restore' }));
    await waitFor(() => { expect(deletedResourcesApi.restore).toHaveBeenCalled(); });
    await waitFor(() => { expect(client.getQueryData(WELCOME_QUERY_KEY)).toBeUndefined(); });
  });

  it('shows a live row by immutable ID and reads the selected month', async () => {
    const fetch = vi.mocked(globalThis.fetch);
    fetch.mockImplementation((input) => {
      const url = new URL(input instanceof Request ? input.url : input, 'https://stackweaver.test');
      if (url.pathname.endsWith('/admin/usage-organizations')) {
        return Promise.resolve(Response.json({ data: [] }));
      }
      return Promise.resolve(usageSummary('demo-id', 'demo', url.searchParams.get('month') ?? '2026-01'));
    });
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Usage for demo' }));
    expect(await screen.findByRole('row', { name: /^Hosted 5 0 0 7/ })).toBeInTheDocument();
    await user.click(screen.getByRole('combobox', { name: 'Month (UTC)' }));
    // The page names months in the reader's language, and a test runs in that of its host.
    const december = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date('2025-12-01T00:00:00Z'));
    await user.click(await screen.findByRole('option', { name: december }));

    expect(await screen.findByRole('row', { name: /^Hosted 8 0 0 7/ })).toBeInTheDocument();
    expect(fetch).toHaveBeenLastCalledWith(expect.stringMatching(/\/admin\/organizations\/demo-id\/usage\?month=2025-12$/), expect.anything());
  });

  it('finds an organization by a recorded name even after it has been purged', async () => {
    vi.mocked(adminOrganizationsApi.list).mockResolvedValue({ data: [] });
    const fetch = vi.mocked(globalThis.fetch);
    fetch.mockImplementation((input) => {
      const url = new URL(input instanceof Request ? input.url : input, 'https://stackweaver.test');
      if (url.pathname.endsWith('/admin/usage-organizations')) {
        return Promise.resolve(Response.json({
          data: url.searchParams.get('q') === 'retired' ? [{
            id: 'archived-id:retired',
            type: 'usage-organizations',
            attributes: { 'organization-id': 'archived-id', name: 'retired' },
          }] : [],
        }));
      }
      return Promise.resolve(usageSummary('archived-id', 'retired', '2026-01'));
    });
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText('Search organizations'), 'retired');
    await user.click(await screen.findByRole('button', { name: 'Usage for retired' }));

    expect(screen.queryByText('No organizations match your search.')).not.toBeInTheDocument();
    expect(screen.getByText('Recorded usage is listed below.')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Recorded usage' })).toHaveTextContent(
      'These results can include current, renamed, and deleted organizations.',
    );
    expect(await screen.findByRole('row', { name: /^Hosted 5 0 0 7/ })).toBeInTheDocument();
    expect(fetch).toHaveBeenLastCalledWith(expect.stringMatching(/\/admin\/organizations\/archived-id\/usage$/), expect.anything());
  });

  it('keeps usage available when one live organization returns 404', async () => {
    vi.mocked(globalThis.fetch).mockImplementation(input => {
      const url = new URL(input instanceof Request ? input.url : input, 'https://stackweaver.test');
      if (url.pathname.endsWith('/admin/usage-organizations')) {
        return Promise.resolve(Response.json({ data: [] }));
      }
      if (url.pathname.endsWith('/demo-id/usage')) {
        return Promise.resolve(new Response(null, { status: 404 }));
      }
      return Promise.resolve(usageSummary('other-id', 'other', '2026-01'));
    });
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Usage for demo' }));
    expect(await screen.findByText('Could not load usage.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Usage for other' }));
    expect(await screen.findByRole('row', { name: /^Hosted 5 0 0 7/ })).toBeVisible();
  });

  it('lets an administrator retry usage after the row summary returns 500', async () => {
    const fetch = vi.mocked(globalThis.fetch);
    fetch.mockImplementation(() => Promise.resolve(new Response('Server error', { status: 500 })));
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Usage for demo' }));
    expect(await screen.findByText('Could not load usage.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Usage for other' })).toBeInTheDocument();

    fetch.mockImplementation(input => {
      const url = new URL(input instanceof Request ? input.url : input, 'https://stackweaver.test');
      return url.pathname.endsWith('/admin/usage-organizations')
        ? Promise.resolve(Response.json({ data: [] }))
        : Promise.resolve(usageSummary('demo-id', 'demo', '2026-01'));
    });
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('row', { name: /^Hosted 5 0 0 7/ })).toBeInTheDocument();
  });

  it('keeps the existing directory and omits usage when the recorded-name route answers 404', async () => {
    const fetch = vi.mocked(globalThis.fetch);
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByRole('link', { name: 'Open demo' })).toBeInTheDocument();
    await user.type(screen.getByLabelText('Search organizations'), 'missing');
    await waitFor(() => {
      expect(adminOrganizationsApi.list).toHaveBeenLastCalledWith({ search: 'missing', page: 1, pageSize: 20 });
    });
    expect(fetch).not.toHaveBeenCalledWith(expect.stringMatching(/\/admin\/usage-organizations\?q=.+/), expect.anything());
    expect(screen.queryByRole('button', { name: /usage for/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Recorded usage' })).not.toBeInTheDocument();
  });

  it('says that nothing matches when the recorded-name route answers 404', async () => {
    vi.mocked(adminOrganizationsApi.list).mockResolvedValue({ data: [] });
    renderPage();

    await screen.findByText('No organization has been created on this installation yet.');
    await userEvent.type(screen.getByLabelText('Search organizations'), 'x');
    expect(await screen.findByText('No organizations match your search.')).toBeVisible();
    expect(screen.queryByText('Could not load usage.')).not.toBeInTheDocument();
  });

  it('offers a retry when it cannot tell whether recorded names can be searched', async () => {
    vi.mocked(adminOrganizationsApi.list).mockResolvedValue({ data: [] });
    const fetch = vi.mocked(globalThis.fetch);
    fetch.mockImplementation(() => Promise.resolve(new Response('Server error', { status: 500 })));
    renderPage();

    await userEvent.type(await screen.findByLabelText('Search organizations'), 'x');
    expect(await screen.findByText('Could not load usage.')).toBeVisible();
    expect(screen.queryByText('No organizations match your search.')).not.toBeInTheDocument();

    fetch.mockImplementation(() => Promise.resolve(Response.json({ data: [] })));
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByText('No organizations match your search.')).toBeVisible();
  });
});


function usageSummary(id: string, name: string, month: string, memberCount = 4) {
  return Response.json({
    data: {
      type: 'usage-summaries',
      id,
      attributes: {
        month,
        'organization-name': name,
        'member-count': memberCount,
        hosted: { runs: month === '2026-01' ? 5 : 8, jobs: 0, syncs: 0, seconds: 410, minutes: 7 },
        own: { runs: 0, jobs: 0, syncs: 0, seconds: 0, minutes: 0 },
      },
    },
  });
}
