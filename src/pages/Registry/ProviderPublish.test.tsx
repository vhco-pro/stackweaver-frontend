// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { registryApi } from '@/api/client';
import { toast } from '@/lib/toast';
import ProviderPublish from './ProviderPublish';

vi.mock('@/api/client', () => ({ registryApi: { providers: { get: vi.fn(), publishPlatform: vi.fn() } } }));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

afterEach(() => { vi.restoreAllMocks(); });

it('refreshes only the uploaded provider after navigation and keeps the current draft', async () => {
  const user = userEvent.setup();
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
