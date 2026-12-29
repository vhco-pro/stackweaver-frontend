// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Only a caller who may change OIDC configurations is offered the actions; others read the list.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { oidcConfigApi, permissionsApi, vaultOIDCConfigApi, type OIDCConfiguration } from '@/api/client';
import OIDCConfigurations from './OIDCConfigurations';

vi.mock('@/api/client', () => ({
  azureOIDCConfigApi: {}, awsOIDCConfigApi: {}, gcpOIDCConfigApi: {},
  vaultOIDCConfigApi: { create: vi.fn(), update: vi.fn() },
  oidcConfigApi: { list: vi.fn() },
  permissionsApi: { getEffective: vi.fn() },
}));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const config = { id: 'awsoidc-1', provider: 'aws' as const, role_arn: 'arn:aws:iam::123456789012:role/example' };

function renderPage(permissions?: Record<string, boolean>) {
  if (permissions) vi.mocked(permissionsApi.getEffective).mockResolvedValue(permissions as Awaited<ReturnType<typeof permissionsApi.getEffective>>);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/settings/oidc']}>
        <Routes><Route path="/app/:orgName/settings/oidc" element={<OIDCConfigurations />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

describe('OIDCConfigurations actions', () => {
  beforeEach(() => {
    vi.mocked(oidcConfigApi.list).mockResolvedValue([config] as Awaited<ReturnType<typeof oidcConfigApi.list>>);
  });

  it.each([
    ['an owner', { 'org:manage-workload-identity': true }],
    ['an API that does not state the permission', { 'org:manage-vcs-settings': true }],
  ])('are offered to %s', async (_who, permissions) => {
    renderPage(permissions);
    expect(await screen.findByRole('button', { name: 'Edit configuration' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete configuration' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Add OIDC/ })).toBeInTheDocument();
  });

  it('offers unregistered providers and selects the first available', async () => {
    vi.mocked(oidcConfigApi.list).mockResolvedValue([
      config,
      { id: 'azoidc-1', provider: 'azure' },
    ] as OIDCConfiguration[]);
    renderPage({ 'org:manage-workload-identity': true });

    fireEvent.click(await screen.findByRole('button', { name: /Add OIDC/ }));
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['GCP OIDC', 'Vault OIDC']);
    expect(screen.getByRole('tab', { name: 'GCP OIDC', selected: true })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('123456789012')).toBeInTheDocument();
  });

  it('hides Add OIDC when all providers are registered', async () => {
    vi.mocked(oidcConfigApi.list).mockResolvedValue([
      config,
      { id: 'azoidc-1', provider: 'azure' },
      { id: 'gcpoidc-1', provider: 'gcp' },
      { id: 'vaultoidc-1', provider: 'vault' },
    ] as OIDCConfiguration[]);
    renderPage({ 'org:manage-workload-identity': true });

    expect(await screen.findAllByRole('button', { name: 'Edit configuration' })).toHaveLength(4);
    expect(screen.queryByRole('button', { name: /Add OIDC/ })).not.toBeInTheDocument();
  });

  it.each(['create', 'edit'] as const)('preserves Vault CA line breaks on %s', async (dialog) => {
    const vault = {
      id: 'vaultoidc-1', provider: 'vault', address: 'https://vault.example.test',
      organization_name: 'acme', role: 'stackweaver', namespace: '', auth_path: '', encoded_cacert: '',
    } satisfies OIDCConfiguration;
    vi.mocked(oidcConfigApi.list).mockResolvedValue(dialog === 'edit' ? [vault] : []);
    renderPage({ 'org:manage-workload-identity': true });

    if (dialog === 'edit') {
      fireEvent.click(await screen.findByRole('button', { name: 'Edit configuration' }));
    } else {
      fireEvent.click(await screen.findByRole('button', { name: /Add OIDC/ }));
      fireEvent.click(screen.getByRole('tab', { name: 'Vault OIDC' }));
      fireEvent.change(screen.getByLabelText('Address'), { target: { value: vault.address } });
      fireEvent.change(screen.getByLabelText('Role', { exact: true }), { target: { value: vault.role } });
    }

    const pem = '-----BEGIN CERTIFICATE-----\nY2VydGlmaWNhdGU=\n-----END CERTIFICATE-----';
    const ca = screen.getByLabelText('Encoded CA Certificate');
    fireEvent.change(ca, { target: { value: pem } });
    expect(ca).toHaveValue(pem);
    fireEvent.click(screen.getByRole('button', { name: dialog === 'edit' ? 'Save Changes' : 'Create' }));
    if (dialog === 'edit') {
      expect(vaultOIDCConfigApi.update).toHaveBeenCalledWith(vault.id, expect.objectContaining({ encoded_cacert: pem }));
    } else {
      expect(vaultOIDCConfigApi.create).toHaveBeenCalledWith('acme', expect.objectContaining({ encoded_cacert: pem }));
    }
  });

  it('requires a new selection when the selected provider is registered during creation', async () => {
    const client = renderPage({ 'org:manage-workload-identity': true });
    const azure = { id: 'azoidc-1', provider: 'azure' } as OIDCConfiguration;

    fireEvent.click(await screen.findByRole('button', { name: /Add OIDC/ }));
    expect(screen.getByRole('tab', { name: 'Azure OIDC', selected: true })).toBeInTheDocument();

    client.setQueryData(['oidc-configs', 'acme'], [config, azure]);
    expect(await screen.findByRole('status')).toHaveTextContent('Azure OIDC was registered while this form was open.');
    expect(screen.queryByRole('tab', { selected: true })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled();

    client.setQueryData(['oidc-configs', 'acme'], [config]);
    expect(await screen.findByRole('tab', { name: 'Azure OIDC' })).toBeVisible();
    expect(screen.queryByRole('tab', { selected: true })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'GCP OIDC' }));
    expect(screen.getByRole('tab', { name: 'GCP OIDC', selected: true })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create' })).toBeEnabled();
  });

  it('keeps the dialog open when the last provider is registered during creation', async () => {
    const registered = [
      config,
      { id: 'azoidc-1', provider: 'azure' },
      { id: 'gcpoidc-1', provider: 'gcp' },
    ] as OIDCConfiguration[];
    vi.mocked(oidcConfigApi.list).mockResolvedValue(registered);
    const client = renderPage({ 'org:manage-workload-identity': true });

    fireEvent.click(await screen.findByRole('button', { name: /Add OIDC/ }));
    expect(screen.getByRole('tab', { name: 'Vault OIDC', selected: true })).toBeInTheDocument();
    client.setQueryData(['oidc-configs', 'acme'], [...registered, { id: 'vaultoidc-1', provider: 'vault' }]);

    expect(await screen.findByRole('status')).toHaveTextContent('All providers are registered.');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    client.setQueryData(['oidc-configs', 'acme'], registered);
    expect(await screen.findByRole('button', { name: /Add OIDC/ })).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('are not offered when the permissions cannot be read, with a way to retry', async () => {
    vi.mocked(permissionsApi.getEffective).mockRejectedValueOnce(new Error('unavailable'));
    renderPage();
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(await screen.findByText(config.role_arn)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit configuration' })).not.toBeInTheDocument();
    vi.mocked(permissionsApi.getEffective).mockResolvedValue({ 'org:manage-workload-identity': true } as unknown as Awaited<ReturnType<typeof permissionsApi.getEffective>>);
    fireEvent.click(retry);
    expect(await screen.findByRole('button', { name: 'Edit configuration' })).toBeInTheDocument();
  });

  it('are not offered to someone who may only read', async () => {
    const client = renderPage({ 'org:manage-vcs-settings': true, 'org:manage-workload-identity': false });
    expect(await screen.findByText(config.role_arn)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit configuration' })).not.toBeInTheDocument();
    // The answer has reached the page once the query holds it.
    await waitFor(() => { expect(client.getQueryData(['effective-permissions', 'acme'])).toBeDefined(); });
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByRole('button', { name: 'Edit configuration' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete configuration' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add OIDC/ })).not.toBeInTheDocument();
  });
});
