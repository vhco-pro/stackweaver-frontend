// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { act, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { organizationsApi, registryApi, registryProvidersApi, registryStorageApi } from '@/api/client';
import { toast } from '@/lib/toast';
import ProviderPublish from './ProviderPublish';

vi.mock('@/api/client', () => ({
  organizationsApi: { get: vi.fn() },
  registryApi: { providers: { get: vi.fn(), publishPlatform: vi.fn() } },
  registryProvidersApi: { listVersions: vi.fn(), deleteVersion: vi.fn() },
  registryStorageApi: { get: vi.fn() },
}));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

afterEach(() => { vi.restoreAllMocks(); });

it('refreshes only the uploaded provider after navigation and keeps the current draft', async () => {
  const user = userEvent.setup();
  vi.mocked(organizationsApi.get).mockResolvedValue(organization);
  const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => undefined);
  vi.mocked(registryApi.providers.get).mockImplementation((_org, _registry, namespace, name) => Promise.resolve({
    id: name, name, namespace, registry_name: 'private', can_delete: true, created_at: '', updated_at: '',
  }));
  let finishUpload = () => {};
  const upload = new Promise((resolve) => { finishUpload = () => { resolve({}); }; });
  vi.mocked(registryApi.providers.publishPlatform).mockReturnValue(upload);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const router = createMemoryRouter([{
    path: '/app/:orgName/registry/providers/:registryName/:namespace/:providerName',
    element: <ProviderPublish />,
  }], { initialEntries: ['/app/acme/registry/providers/private/acme/alpha'] });
  const alphaKey = ['provider', 'acme', 'private', 'acme', 'alpha'];
  const betaKey = ['provider', 'acme', 'private', 'acme', 'beta'];

  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  await screen.findByRole('heading', { name: 'alpha' });
  await user.type(screen.getByLabelText('Version *'), '1.0.0');
  await user.click(screen.getByRole('combobox', { name: 'Operating System *' }));
  await user.click(screen.getByRole('option', { name: 'Linux' }));
  await user.click(screen.getByRole('combobox', { name: 'Architecture *' }));
  await user.click(screen.getByRole('option', { name: 'amd64' }));
  const zip = new File(['test upload'], 'alpha.zip', { type: 'application/zip' });
  await user.upload(screen.getByLabelText('Provider Binary (ZIP) *'), zip);
  await user.click(screen.getByRole('button', { name: 'Upload Binary' }));
  expect(registryApi.providers.publishPlatform).toHaveBeenCalledWith('acme', 'private', 'acme', 'alpha', '1.0.0', 'linux', 'amd64', zip);

  await act(() => router.navigate('/app/acme/registry/providers/private/acme/beta'));
  await screen.findByRole('heading', { name: 'beta' });
  await user.type(screen.getByLabelText('Version *'), '2.0.0');
  await act(() => {
    finishUpload();
    return upload;
  });

  expect(toast.success).toHaveBeenCalledWith('Provider binary uploaded successfully');
  expect(reload).not.toHaveBeenCalled();
  expect(client.getQueryState(alphaKey)?.isInvalidated).toBe(true);
  expect(client.getQueryState(betaKey)?.isInvalidated).toBe(false);
  expect(screen.getByLabelText('Version *')).toHaveValue('2.0.0');
});

const organization = { id: 'acme', name: 'acme', created_at: '', updated_at: '' };
const providerAddress = ['acme', 'private', 'acme', 'alpha'] as const;

function renderVersions() {
  vi.mocked(registryApi.providers.get).mockResolvedValue({
    id: 'alpha', name: 'alpha', namespace: 'acme', registry_name: 'private', can_delete: true, created_at: '', updated_at: '',
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{
    path: '/app/:orgName/registry/providers/:registryName/:namespace/:providerName',
    element: <ProviderPublish />,
  }], { initialEntries: ['/app/acme/registry/providers/private/acme/alpha'] });
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  return client;
}

it('lists sizes and confirms deletion only for versions the caller can delete', async () => {
  vi.mocked(organizationsApi.get).mockResolvedValue({ ...organization, registry_storage_limit: 0 });
  const protectedVersion = { id: 'v2', version: '2.0.0', size_bytes: 4096, can_delete: false, created_at: '' };
  vi.mocked(registryProvidersApi.listVersions)
    .mockResolvedValueOnce([{ id: 'v1', version: '1.0.0', size_bytes: 2048, can_delete: true, created_at: '' }, protectedVersion])
    .mockResolvedValue([protectedVersion]);
  vi.mocked(registryProvidersApi.deleteVersion).mockResolvedValue(undefined);
  const updatedUsage = { usedBytes: 4096, removingBytes: 0, limitBytes: 65536, limitLevel: 'deployment' } as const;
  vi.mocked(registryStorageApi.get)
    .mockResolvedValueOnce({ ...updatedUsage, usedBytes: 6144 })
    .mockResolvedValue(updatedUsage);
  const client = renderVersions();
  const storageKey = ['registry-storage', 'acme'];
  await client.fetchQuery({ queryKey: storageKey, queryFn: () => registryStorageApi.get('acme') });
  const user = userEvent.setup();

  const row = await screen.findByRole('row', { name: /1\.0\.0/ });
  expect(within(row).getByText('2 KiB')).toBeInTheDocument();
  expect(within(screen.getByRole('row', { name: /2\.0\.0/ })).queryByRole('button')).not.toBeInTheDocument();
  await user.click(within(row).getByRole('button', { name: 'Actions for version 1.0.0' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Delete version' }));
  expect(registryProvidersApi.deleteVersion).not.toHaveBeenCalled();
  const dialog = await screen.findByRole('dialog', { name: 'Delete version 1.0.0?' });
  await user.click(within(dialog).getByRole('button', { name: 'Delete version' }));

  expect(registryProvidersApi.deleteVersion).toHaveBeenCalledWith(...providerAddress, '1.0.0');
  await waitFor(() => {
    expect(screen.queryByRole('row', { name: /1\.0\.0/ })).not.toBeInTheDocument();
    expect(client.getQueryData(storageKey)).toEqual(updatedUsage);
  });
  expect(registryProvidersApi.listVersions).toHaveBeenCalledTimes(2);
  expect(registryStorageApi.get).toHaveBeenCalledTimes(2);
});

it('keeps the existing publish page when the organization response has no storage limit', async () => {
  vi.mocked(organizationsApi.get).mockResolvedValue(organization);
  const client = renderVersions();
  await screen.findByRole('heading', { name: 'Publish Provider Binary' });
  await waitFor(() => { expect(client.getQueryData(['organization', 'acme'])).toEqual(organization); });
  expect(registryProvidersApi.listVersions).not.toHaveBeenCalled();
  expect(screen.queryByRole('heading', { name: 'Published Versions' })).not.toBeInTheDocument();
});

it('retries the organization request when it prevents loading published versions', async () => {
  const updatedOrganization = { ...organization, registry_storage_limit: 0 };
  let finishRetry = () => {};
  const retryResponse = new Promise<typeof updatedOrganization>((resolve) => {
    finishRetry = () => resolve(updatedOrganization);
  });
  vi.mocked(organizationsApi.get)
    .mockClear()
    .mockRejectedValueOnce(new Error('Organization settings are unavailable.'))
    .mockReturnValueOnce(retryResponse);
  vi.mocked(registryProvidersApi.listVersions).mockClear().mockResolvedValue([]);
  const user = userEvent.setup();
  renderVersions();

  expect(await screen.findByRole('alert')).toHaveTextContent('Organization settings are unavailable.');
  expect(registryProvidersApi.listVersions).not.toHaveBeenCalled();
  const retry = screen.getByRole('button', { name: 'Retry' });
  act(() => retry.focus());
  await user.keyboard('{Enter}');
  expect(await screen.findByRole('status', { name: 'Loading organization settings' })).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Published Versions' })).toBeVisible();
  expect(retry).toHaveFocus();
  expect(retry).toHaveAttribute('aria-disabled', 'true');
  await user.keyboard('{Enter}');
  expect(organizationsApi.get).toHaveBeenCalledTimes(2);
  expect(registryProvidersApi.listVersions).not.toHaveBeenCalled();

  await act(() => {
    finishRetry();
    return retryResponse;
  });
  expect(await screen.findByText('No versions published.')).toBeInTheDocument();
  expect(registryProvidersApi.listVersions).toHaveBeenCalledWith(...providerAddress);
});
