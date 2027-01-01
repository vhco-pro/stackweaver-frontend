// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { deletedResourcesApi, organizationsApi, platformSettingsApi, registryStorageApi, terraformVersionsApi } from '@/api/client';
import OrganizationSettings from '@/pages/Settings/Organization';

vi.mock('@/api/client', () => ({
  storageApi: { get: vi.fn().mockRejectedValue(Object.assign(new Error('not found'), { status: 404 })) },
  organizationsApi: { get: vi.fn(), updateRegistryStorageLimit: vi.fn() },
  platformSettingsApi: { get: vi.fn() },
  registryStorageApi: { get: vi.fn() },
  deletedResourcesApi: { list: vi.fn() },
  terraformVersionsApi: { listEnabled: vi.fn() },
}));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => ({ isOrganizationOwner: true, loading: false }) }));
vi.mock('./OrgRunDefaults', () => ({ OrgRunDefaults: () => <h2>Run Defaults</h2> }));

const GIB = 1024 ** 3;
const organization = { id: 'acme', name: 'acme', created_at: '', updated_at: '' };
const defaultUsage = { usedBytes: 2 * GIB, removingBytes: 0, limitBytes: 50 * GIB, limitLevel: 'deployment' } as const;

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/settings/organization']}>
        <Routes>
          <Route path="/app/:orgName/settings/organization" element={<OrganizationSettings />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return user;
}

beforeEach(() => {
  vi.mocked(organizationsApi.get).mockResolvedValue({ ...organization, registry_storage_limit: 0 });
  vi.mocked(deletedResourcesApi.list).mockResolvedValue([]);
  vi.mocked(terraformVersionsApi.listEnabled).mockResolvedValue({ data: [] });
  vi.mocked(registryStorageApi.get).mockResolvedValue(defaultUsage);
  vi.mocked(platformSettingsApi.get).mockResolvedValue({
    organization_creation: 'everyone',
    deployment: {
      registry_storage_limit: 50 * GIB, images_allowed_registries: [], hosted_default_max_concurrent_jobs: 0,
      run_timeout_default: 0, sync_timeout: 0, job_log_max_bytes: 0, cache_size_limit: 0,
      runner_rate_limit: { rps: 0, burst: 0 }, job_rate_limit: { rps: 0, burst: 0 }, mirror: null,
    },
  });
});

it('shows usage and changes the limit while displaying the API refusal on a subsequent edit', async () => {
  vi.mocked(organizationsApi.updateRegistryStorageLimit)
    .mockImplementationOnce(() => {
      vi.mocked(registryStorageApi.get).mockResolvedValue({
        ...defaultUsage, limitBytes: 4 * GIB, limitLevel: 'organization',
      });
      return Promise.resolve({ ...organization, registry_storage_limit: 4 * GIB });
    })
    .mockRejectedValueOnce(new Error('Only a platform administrator can set a higher limit.'));
  const user = renderPage();
  const card = within(await screen.findByRole('region', { name: 'Registry Storage' }));
  expect(await card.findByText('2 GiB')).toBeInTheDocument();
  expect(card.getByText('50 GiB (deployment default)')).toBeInTheDocument();

  const limit = await card.findByPlaceholderText('50 GiB');
  await user.type(limit, '4');
  const save = card.getByRole('button', { name: 'Save storage limit' });
  await user.click(save);
  expect(organizationsApi.updateRegistryStorageLimit).toHaveBeenCalledWith('acme', 4 * GIB);
  expect(await card.findByText('4 GiB (organization)')).toBeInTheDocument();

  await user.clear(limit);
  await user.type(limit, '51');
  await user.click(save);
  expect(await card.findByText('Only a platform administrator can set a higher limit.')).toBeInTheDocument();
});

it('shows loading and retries a failed usage request', async () => {
  let refuseUsage: (error: Error) => void = () => undefined;
  vi.mocked(registryStorageApi.get).mockReturnValueOnce(new Promise((_, reject) => { refuseUsage = reject; }));
  const user = renderPage();
  const card = within(await screen.findByRole('region', { name: 'Registry Storage' }));
  expect(card.getByRole('status')).toHaveAccessibleName('Loading registry storage');
  refuseUsage(new Error('Usage is unavailable.'));
  expect(await card.findByText('Usage is unavailable.')).toBeInTheDocument();
  await user.click(card.getByRole('button', { name: 'Retry' }));
  expect(await card.findByText('2 GiB')).toBeInTheDocument();
});

it('rejects explicit zero and sub-byte limits and clears an override with empty input', async () => {
  vi.mocked(organizationsApi.get).mockResolvedValue({ ...organization, registry_storage_limit: 4 * GIB });
  vi.mocked(organizationsApi.updateRegistryStorageLimit).mockClear().mockResolvedValue({ ...organization, registry_storage_limit: 0 });
  const user = renderPage();
  const card = within(await screen.findByRole('region', { name: 'Registry Storage' }));
  const input = card.getByRole('textbox', { name: 'Storage limit (GiB)' });
  const save = card.getByRole('button', { name: 'Save storage limit' });

  for (const invalid of ['0', '0.0000000001']) {
    await user.clear(input);
    await user.type(input, invalid);
    expect(card.getByText('Enter at least one byte. Leave the field empty to use the deployment default.')).toBeInTheDocument();
    expect(save).toBeDisabled();
  }
  expect(organizationsApi.updateRegistryStorageLimit).not.toHaveBeenCalled();

  await user.clear(input);
  await user.click(save);
  expect(organizationsApi.updateRegistryStorageLimit).toHaveBeenCalledWith('acme', 0);
});

it('keeps the existing settings and makes no storage request when the old API omits the limit', async () => {
  vi.mocked(organizationsApi.get).mockResolvedValue(organization);
  renderPage();
  expect(await screen.findByRole('heading', { name: 'Run Defaults' })).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Registry Storage' })).not.toBeInTheDocument();
  expect(registryStorageApi.get).not.toHaveBeenCalled();
});
