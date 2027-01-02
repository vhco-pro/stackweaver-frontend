// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, Outlet, RouterProvider, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { organizationsApi, registryApi, type Module, type Organization, type Provider } from '@/api/client';
import Registry from './Registry';
import ProviderList from './Registry/ProviderList';

vi.mock('@/api/client', () => ({
  organizationsApi: { list: vi.fn() },
  registryApi: { modules: { list: vi.fn() }, providers: { list: vi.fn() } },
}));

// Keep the test at the page boundary: opening the real publishing dialog would
// introduce unrelated VCS requests. Observe its organization without writing.
vi.mock('@/components/registry/CreateModuleDialog', () => ({
  CreateModuleDialog: ({ open, orgName }: { open: boolean; orgName: string }) => open
    ? <div role="dialog" aria-label="Create module">Create for {orgName}</div>
    : null,
}));

const organization = (name: string): Organization => ({ id: name, name, created_at: '', updated_at: '' });
const organizations = [organization('bravo'), organization('alpha')];
const responseFor = (data = organizations): Awaited<ReturnType<typeof organizationsApi.list>> => ({
  data,
  total: data.length,
});
const moduleFor = (orgName: string): Module => ({
  id: `${orgName}-module`, organization_id: orgName, name: `${orgName}-module`, provider: 'aws',
  verified: false, auto_publish_tags: false, created_at: '', updated_at: '',
});
const clients: QueryClient[] = [];

function newClient(cached = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  clients.push(client);
  if (cached) {
    client.setQueryData(['registry-organizations', undefined], organizations);
    for (const org of organizations) client.setQueryData(['registry-organizations', org.name], organizations);
  }
  return client;
}

function NavigationProbe() {
  const location = useLocation();
  const navigate = useNavigate();
  return <>
    <output data-testid="current-path">{location.pathname}</output>
    <button onClick={() => { void navigate(-1); }}>Back</button>
    <Outlet />
  </>;
}

function renderRegistry(client: QueryClient, initialEntries = ['/registry']) {
  const router = createMemoryRouter([{
    element: <NavigationProbe />,
    children: [
      { path: '/before', element: <p>Before Registry</p> },
      { path: '/registry', element: <Registry /> },
      { path: '/app/:orgName/registry', element: <Registry /> },
      { path: '/app/:orgName/registry/providers', element: <ProviderList /> },
    ],
  }], { initialEntries, initialIndex: initialEntries.length - 1 });
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

describe('Registry organization cache', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(organizationsApi.list).mockResolvedValue(responseFor());
    vi.mocked(registryApi.modules.list).mockImplementation(orgName => Promise.resolve([moduleFor(orgName)]));
  });

  afterEach(() => {
    for (const client of clients.splice(0)) client.clear();
  });

  it('redirects a cached bare route to the first returned organization without refetching it', async () => {
    renderRegistry(newClient(true));
    await waitFor(() => { expect(screen.getByTestId('current-path')).toHaveTextContent('/app/bravo/registry'); });
    expect(await screen.findByRole('heading', { name: 'bravo-module' })).toBeInTheDocument();
    expect(organizationsApi.list).not.toHaveBeenCalled();
    expect(registryApi.modules.list).toHaveBeenCalledWith('bravo');
    expect(registryApi.modules.list).not.toHaveBeenCalledWith('alpha');
  });

  it('retains the first-organization default when organizations arrive from the network', async () => {
    renderRegistry(newClient());
    expect(screen.getByText('Loading organizations...')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'bravo-module' })).toBeInTheDocument();
    expect(screen.getByTestId('current-path')).toHaveTextContent('/app/bravo/registry');
    expect(organizationsApi.list).toHaveBeenCalled();
    expect(registryApi.modules.list).toHaveBeenCalledWith('bravo');
    expect(registryApi.modules.list).not.toHaveBeenCalledWith('alpha');
  });

  it('replaces the bare history entry so Back returns to the preceding page', async () => {
    renderRegistry(newClient(true), ['/before', '/registry']);
    await waitFor(() => { expect(screen.getByTestId('current-path')).toHaveTextContent('/app/bravo/registry'); });
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByText('Before Registry')).toBeInTheDocument();
    expect(screen.getByTestId('current-path')).toHaveTextContent('/before');
  });

  it('honors an explicit route rather than the first organization and preserves filters and dialog scope', async () => {
    renderRegistry(newClient(true), ['/app/alpha/registry']);
    expect(await screen.findByRole('heading', { name: 'alpha-module' })).toBeInTheDocument();
    expect(registryApi.modules.list).toHaveBeenCalledWith('alpha');
    expect(registryApi.modules.list).not.toHaveBeenCalledWith('bravo');
    const filter = screen.getByRole('textbox', { name: 'Filter providers and modules' });
    fireEvent.change(filter, { target: { value: 'missing module' } });
    expect(screen.getByText('No modules match your search.')).toBeInTheDocument();
    fireEvent.change(filter, { target: { value: '' } });
    expect(screen.getByRole('heading', { name: 'alpha-module' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add New Module' }));
    expect(screen.getByRole('dialog', { name: 'Create module' })).toHaveTextContent('Create for alpha');
  });

  it('carries the search to Providers', async () => {
    vi.mocked(registryApi.providers.list).mockResolvedValue(
      ['corp-network', 'corp-storage'].map(name => ({ id: name, name, namespace: 'alpha', registry_name: 'private' })) as Provider[],
    );
    renderRegistry(newClient(true), ['/app/alpha/registry']);
    await screen.findByRole('heading', { name: 'alpha-module' });
    fireEvent.change(screen.getByRole('textbox', { name: 'Filter providers and modules' }), { target: { value: 'corp-network' } });
    fireEvent.click(screen.getByRole('button', { name: 'Providers' }));
    expect(await screen.findByText('corp-network')).toBeInTheDocument();
    expect(screen.queryByText('corp-storage')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Search providers' })).toHaveValue('corp-network');
  });

  it('uses the URL organization after same-component changes with fresh cached organization results', async () => {
    const router = renderRegistry(newClient(true), ['/app/alpha/registry']);
    expect(await screen.findByRole('heading', { name: 'alpha-module' })).toBeInTheDocument();
    await act(async () => { await router.navigate('/app/bravo/registry'); });
    expect(await screen.findByRole('heading', { name: 'bravo-module' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'alpha-module' })).not.toBeInTheDocument();
    expect(registryApi.modules.list).toHaveBeenCalledWith('bravo');
    expect(organizationsApi.list).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Add New Module' }));
    expect(screen.getByRole('dialog', { name: 'Create module' })).toHaveTextContent('Create for bravo');
    await act(async () => { await router.navigate('/app/alpha/registry'); });
    expect(await screen.findByRole('heading', { name: 'alpha-module' })).toBeInTheDocument();
    expect(registryApi.modules.list).toHaveBeenCalledTimes(2);
  });

  it('keeps the organizations loading screen while its request is pending', () => {
    vi.mocked(organizationsApi.list).mockReturnValue(new Promise(() => {}));
    renderRegistry(newClient());
    expect(screen.getByText('Loading organizations...')).toBeInTheDocument();
    expect(screen.getByTestId('current-path')).toHaveTextContent('/registry');
    expect(registryApi.modules.list).not.toHaveBeenCalled();
    expect(screen.queryByText('Please select an organization to view modules.')).not.toBeInTheDocument();
  });

  it('keeps the empty-organizations screen without redirecting or requesting modules', async () => {
    vi.mocked(organizationsApi.list).mockResolvedValue(responseFor([]));
    renderRegistry(newClient());
    expect(await screen.findByText('No organizations found. Please create an organization first.')).toBeInTheDocument();
    expect(screen.getByTestId('current-path')).toHaveTextContent('/registry');
    expect(registryApi.modules.list).not.toHaveBeenCalled();
  });
});

describe('Registry: a module row', () => {
  it('shows when the latest version was published and its downloads, as the API reports them', async () => {
    vi.mocked(organizationsApi.list).mockResolvedValue(responseFor());
    vi.mocked(registryApi.modules.list).mockResolvedValue([
      { ...moduleFor('alpha'), auto_publish_tags: true, latest_version: '1.2.0', published_at: '2020-02-03T10:00:00Z', downloads: 1234 },
      { ...moduleFor('bravo'), auto_publish_tags: true, latest_version: '', published_at: '0001-01-01T00:00:00Z', downloads: 0 },
    ]);
    renderRegistry(newClient(), ['/app/alpha/registry']);
    expect(await screen.findByText('2020-02-03')).toBeInTheDocument();
    expect(screen.getByText('1234')).toBeInTheDocument();
    // A module with no version was never published.
    expect(screen.queryByText(/0001/)).not.toBeInTheDocument();
    expect(screen.queryByText('a minute ago')).not.toBeInTheDocument();
  });
});

describe('Registry module read failure', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(organizationsApi.list).mockResolvedValue(responseFor());
  });

  afterEach(() => {
    for (const client of clients.splice(0)) client.clear();
  });

  it('offers a retry instead of saying that there are no modules', async () => {
    vi.mocked(registryApi.modules.list).mockRejectedValueOnce(new Error('page two failed'))
      .mockImplementation(orgName => Promise.resolve([moduleFor(orgName)]));
    renderRegistry(newClient(true), ['/app/bravo/registry']);
    expect(await screen.findByText('Could not load modules')).toBeInTheDocument();
    expect(screen.queryByText('No Modules Found')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'bravo-module' })).toBeInTheDocument();
  });
});
