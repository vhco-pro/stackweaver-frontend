// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Pins the organization's default OpenTofu version, an organization setting on this page (the
// install-wide versions page has no organization to act on). The options are the open list of
// enabled versions without the deprecated ones, choosing one saves it through the organization
// update, and the empty choice clears it with a JSON null (#1069, Q4: null clears, "" keeps).

import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { deletedResourcesApi, organizationsApi, permissionsApi, registryStorageApi, storageApi, terraformVersionsApi, type EffectivePermissions, type Organization, type OrganizationStorageUsage, type TerraformVersionResource } from '@/api/client';
import OrganizationSettings from './Organization';

vi.mock('@/api/client', () => ({
  storageApi: { get: vi.fn().mockRejectedValue(Object.assign(new Error('not found'), { status: 404 })) },
  registryStorageApi: { get: vi.fn().mockImplementation(() => new Promise(() => {})) },
  platformSettingsApi: { get: vi.fn().mockImplementation(() => new Promise(() => {})) },
  organizationsApi: { get: vi.fn(), update: vi.fn() },
  deletedResourcesApi: { list: vi.fn(), restore: vi.fn(), purge: vi.fn() },
  terraformVersionsApi: { listEnabled: vi.fn() },
  permissionsApi: { getEffective: vi.fn() },
}));

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function version(v: string, overrides: Partial<TerraformVersionResource['attributes']> = {}): TerraformVersionResource {
  return {
    id: `tv-${v}`,
    type: 'terraform-versions',
    attributes: {
      version: v,
      url: '',
      sha: '',
      deprecated: false,
      'deprecated-reason': null,
      official: true,
      enabled: true,
      beta: false,
      usage: 0,
      'created-at': '2026-06-01T10:00:00Z',
      ...overrides,
    },
  };
}

const baseOrg: Organization = {
  id: 'acme',
  name: 'acme',
  email: 'ops@acme.test',
  collaborator_auth_policy: 'password',
  created_at: '2026-06-01T10:00:00Z',
  updated_at: '2026-06-01T10:00:00Z',
};

// The stored default, as the organization resource answers it; the update changes it.
let storedDefault = '';

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/settings/organization']}>
        <Routes>
          <Route path="/app/:orgName/settings/organization" element={<OrganizationSettings />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

function ownerIs(owner: boolean) {
  vi.mocked(permissionsApi.getEffective).mockResolvedValue(
    { 'org:admin': owner, 'org:manage-membership': true } as Partial<EffectivePermissions> as EffectivePermissions,
  );
}

const versionSelect = () => screen.getByRole('combobox', { name: 'Default OpenTofu version' });

// Radix Select drives its listbox with pointer capture and scrolls the chosen option into view;
// the DOM implementation provides neither.
beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
});

describe('Organization settings: legacy storage controls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ownerIs(true);
    vi.mocked(organizationsApi.get).mockResolvedValue({ ...baseOrg, registry_storage_limit: 0 });
    vi.mocked(terraformVersionsApi.listEnabled).mockResolvedValue({ data: [] });
  });

  it('keeps the legacy controls available while the storage request is pending', async () => {
    vi.mocked(storageApi.get).mockImplementationOnce(() => new Promise(() => {}));
    renderPage();

    await screen.findByText('Run Defaults');
    expect(screen.getByLabelText('Cache size limit (GiB)')).toBeVisible();
    expect(screen.getByRole('region', { name: 'Registry Storage' })).toBeVisible();
    expect(registryStorageApi.get).toHaveBeenCalledWith('acme');
  });

  it('gives the sections of one organization different keys', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      renderPage();
      await screen.findByText('Run Defaults');
      expect(await screen.findByRole('region', { name: 'Registry Storage' })).toBeVisible();
      expect(errors.mock.calls.filter(([message]) => String(message).includes('same key'))).toEqual([]);
    } finally {
      errors.mockRestore();
    }
  });

  it('shows the legacy controls when the storage endpoint returns 404', async () => {
    renderPage();

    expect(await screen.findByLabelText('Cache size limit (GiB)')).toBeVisible();
    expect(screen.getByRole('region', { name: 'Registry Storage' })).toBeVisible();
    expect(registryStorageApi.get).toHaveBeenCalledWith('acme');
  });

  it('keeps the legacy controls available when the storage request fails', async () => {
    const unavailable = Object.assign(new Error('unavailable'), { status: 503 });
    vi.mocked(storageApi.get)
      .mockRejectedValueOnce(unavailable)
      .mockRejectedValueOnce(unavailable)
      .mockRejectedValueOnce(unavailable);
    const client = renderPage();

    await screen.findByText('Run Defaults');
    await waitFor(() => {
      expect(client.getQueryState(['organization-storage', 'acme'])?.status).toBe('error');
    });
    expect(screen.getByLabelText('Cache size limit (GiB)')).toBeVisible();
    expect(screen.getByRole('region', { name: 'Registry Storage' })).toBeVisible();
    expect(registryStorageApi.get).toHaveBeenCalledWith('acme');
  });

  it.each(['Cache size limit (GiB)', 'Storage limit (GiB)'])(
    'keeps the %s draft when the storage read succeeds',
    async (label) => {
      let resolveStorage!: (usage: OrganizationStorageUsage) => void;
      const read = new Promise<OrganizationStorageUsage>((resolve) => { resolveStorage = resolve; });
      vi.mocked(storageApi.get).mockReturnValueOnce(read);
      renderPage();
      const user = userEvent.setup();
      const field = await screen.findByLabelText(label, { exact: true });
      await user.type(field, '2');

      resolveStorage({
        'state-bytes': 0, 'configuration-bytes': 0, 'logs-bytes': 0, 'artifacts-bytes': 0,
        'cache-bytes': 0, 'registry-bytes': 0, 'total-bytes': 0, 'measured-at': null,
        complete: false, 'unsized-count': 0, 'storage-quota': null, 'storage-quota-level': 'none',
        'over-quota': false, 'cache-size-limit': null, 'registry-storage-limit': 0,
      });

      const other = label === 'Cache size limit (GiB)' ? 'Storage limit (GiB)' : 'Cache size limit (GiB)';
      await waitFor(() => { expect(screen.queryByLabelText(other, { exact: true })).not.toBeInTheDocument(); });
      expect(field).toBeVisible();
      expect(field).toHaveValue(label === 'Cache size limit (GiB)' ? 2 : '2');
      await user.clear(field);
      expect(field).not.toBeInTheDocument();
    },
  );
});

describe('Organization settings: default OpenTofu version', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    storedDefault = '';
    ownerIs(true);
    vi.mocked(organizationsApi.get).mockImplementation(() =>
      Promise.resolve({ ...baseOrg, default_terraform_version: storedDefault }),
    );
    vi.mocked(organizationsApi.update).mockImplementation((_name, body) => {
      const attrs = (body as { data: { attributes: Record<string, unknown> } }).data.attributes;
      if ('default-terraform-version' in attrs) {
        const v = attrs['default-terraform-version'];
        if (v === null) storedDefault = '';
        else if (typeof v === 'string' && v !== '') storedDefault = v;
      }
      return Promise.resolve({ ...baseOrg, default_terraform_version: storedDefault });
    });
    vi.mocked(terraformVersionsApi.listEnabled).mockResolvedValue({
      data: [version('1.9.0'), version('1.10.2'), version('1.6.0', { deprecated: true })],
      meta: { 'installation-default-version': '1.13.1' },
    });
  });

  it('saves only the general field that changed, so another owner\'s newer value stays', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('combobox', { name: 'Collaborator authentication policy' }));
    await user.click(await screen.findByRole('option', { name: 'Two-factor mandatory' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(organizationsApi.update).toHaveBeenCalledWith('acme', {
        data: { type: 'organizations', attributes: { 'collaborator-auth-policy': 'two_factor_mandatory' } },
      });
    });
  });

  it('says that the versions could not be read and reads them again', async () => {
    vi.mocked(terraformVersionsApi.listEnabled).mockRejectedValueOnce(new Error('unavailable'));
    const user = userEvent.setup();
    renderPage();
    const alert = (await screen.findByText('The OpenTofu versions could not be read.')).closest('[role="alert"]') as HTMLElement;
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    await waitFor(() => { expect(versionSelect()).toHaveTextContent('Installation default (1.13.1)'); });
    expect(screen.queryByText('The OpenTofu versions could not be read.')).toBeNull();
  });

  it('offers the enabled, non-deprecated versions newest first, sets one and clears it', async () => {
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => {
      expect(versionSelect()).toHaveTextContent('Installation default (1.13.1)');
    });
    expect(screen.getByText(/runs the installation's engine/)).toBeInTheDocument();
    expect(screen.getByText(/downloaded once per organization/)).toBeInTheDocument();

    await waitFor(() => { expect(versionSelect()).toBeEnabled(); });
    await user.click(versionSelect());
    const options = (await screen.findAllByRole('option')).map((o) => o.textContent);
    expect(options).toEqual(['Installation default (1.13.1)', '1.10.2', '1.9.0']);

    await user.click(screen.getByRole('option', { name: '1.10.2' }));
    await waitFor(() => {
      expect(organizationsApi.update).toHaveBeenCalledWith('acme', {
        data: { type: 'organizations', attributes: { 'default-terraform-version': '1.10.2' } },
      });
    });
    await waitFor(() => {
      expect(versionSelect()).toHaveTextContent('1.10.2');
    });

    await user.click(versionSelect());
    await user.click(await screen.findByRole('option', { name: 'Installation default (1.13.1)' }));
    await waitFor(() => {
      expect(organizationsApi.update).toHaveBeenLastCalledWith('acme', {
        data: { type: 'organizations', attributes: { 'default-terraform-version': null } },
      });
    });
    await waitFor(() => {
      expect(versionSelect()).toHaveTextContent('Installation default (1.13.1)');
    });
    expect(organizationsApi.update).toHaveBeenCalledTimes(2);
  });

  it('disables every control, with a note, for a member who is not an owner', async () => {
    ownerIs(false);
    renderPage();

    expect(await screen.findByText('Only organization owners can change these settings.')).toBeInTheDocument();
    for (const control of [versionSelect(), ...screen.getAllByRole('switch'), screen.getByLabelText('Admin email')]) {
      expect(control).toBeDisabled();
    }
  });

  it('keeps a stored default that is no longer offered selectable', async () => {
    storedDefault = '1.6.0';
    renderPage();

    await waitFor(() => {
      expect(versionSelect()).toHaveTextContent('1.6.0');
    });
  });
});

describe('Organization settings: deletion recovery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ownerIs(true);
    vi.mocked(terraformVersionsApi.listEnabled).mockResolvedValue({ data: [] });
    vi.mocked(deletedResourcesApi.list).mockResolvedValue([]);
  });

  it('hides recovery controls and skips the list on an older API', async () => {
    vi.mocked(organizationsApi.get).mockResolvedValue(baseOrg);
    renderPage();

    await screen.findByRole('heading', { name: 'Organization Settings' });
    expect(screen.queryByLabelText('Deletion retention (days)')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Recently deleted' })).not.toBeInTheDocument();
    expect(deletedResourcesApi.list).not.toHaveBeenCalled();
  });

  it('saves the retention window and confirms purge with the exact resource name', async () => {
    const user = userEvent.setup();
    let retention = 30;
    vi.mocked(organizationsApi.get).mockImplementation(() => Promise.resolve({ ...baseOrg, deletion_retention_days: retention }));
    vi.mocked(organizationsApi.update).mockImplementation((_name, body) => {
      const { data } = body as { data: { attributes: { 'deletion-retention-days': number } } };
      retention = data.attributes['deletion-retention-days'];
      return Promise.resolve({ ...baseOrg, deletion_retention_days: retention });
    });
    let purged = false;
    vi.mocked(deletedResourcesApi.list).mockImplementation((kind) => Promise.resolve(
      kind === 'deleted-workspaces' && !purged ? [{
        id: 'ws-one', type: kind, attributes: {
          name: 'app', project: 'default', 'project-id': 'one', 'deleted-at': '2026-06-01T10:00:00Z',
          'deleted-by': 'alice', 'purge-after': '2026-07-01T10:00:00Z',
          'state-version-count': 3, 'current-state-serial': 9, 'state-bytes': 230,
          'run-count': 5, 'configuration-version-count': 2,
        },
      }] : [],
    ));
    vi.mocked(deletedResourcesApi.purge).mockImplementation(() => { purged = true; return Promise.resolve(); });
    renderPage();

    const retentionField = await screen.findByRole('spinbutton', { name: 'Deletion retention (days)' });
    expect(retentionField).toHaveValue(30);
    await user.clear(retentionField);
    await user.type(retentionField, '45');
    await user.click(screen.getByRole('button', { name: 'Save retention' }));
    await waitFor(() => {
      expect(organizationsApi.update).toHaveBeenCalledWith('acme', {
        data: { type: 'organizations', attributes: { 'deletion-retention-days': 45 } },
      });
    });

    await user.click(await screen.findByRole('button', { name: 'Actions for app' }));
    await user.click(screen.getByRole('menuitem', { name: 'Purge' }));
    const button = screen.getByRole('button', { name: 'Purge permanently' });
    expect(button).toBeDisabled();
    await user.type(screen.getByLabelText('Type the resource name'), 'app');
    await user.click(button);
    await waitFor(() => { expect(deletedResourcesApi.purge).toHaveBeenCalledWith('deleted-workspaces', 'ws-one'); });
    await waitFor(() => { expect(screen.queryByText('app', { exact: true })).not.toBeInTheDocument(); });
  });
});
