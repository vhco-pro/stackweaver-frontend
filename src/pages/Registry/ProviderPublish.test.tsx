// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { createHash } from 'node:crypto';
import { fireEvent, act, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { organizationsApi, registryApi, registryGPGKeysApi, registryProvidersApi, registryStorageApi } from '@/api/client';
import { toast } from '@/lib/toast';
import ProviderPublish from './ProviderPublish';

vi.mock('@/api/client', () => ({
  organizationsApi: { get: vi.fn() },
  registryApi: { providers: { get: vi.fn(), publishPlatform: vi.fn() } },
  registryGPGKeysApi: { list: vi.fn(), create: vi.fn() },
  registryProvidersApi: { listVersions: vi.fn(), deleteVersion: vi.fn() },
  registryStorageApi: { get: vi.fn() },
}));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

afterEach(() => { vi.restoreAllMocks(); });

const keyId = '1234ABCD1234ABCD';
const linuxPackage = { name: 'terraform-provider-alpha_1.0.0_linux_amd64.zip', contents: 'linux package' };
const macPackage = { name: 'terraform-provider-alpha_1.0.0_darwin_arm64.zip', contents: 'mac package' };

beforeEach(() => {
  vi.mocked(registryGPGKeysApi.list).mockResolvedValue([keyId]);
  vi.mocked(registryProvidersApi.listVersions).mockResolvedValue([]);
});

async function fillPublish(user: ReturnType<typeof userEvent.setup>, packages: typeof linuxPackage[], tampered?: string, version = '1.0.0', separator = '  ') {
  await user.type(screen.getByLabelText('Version *'), version);
  await user.click(await screen.findByRole('combobox', { name: 'Signing key *' }));
  await user.click(screen.getByRole('option', { name: keyId }));
  const checksums = packages.map(({ name, contents }) =>
    `${createHash('sha256').update(contents).digest('hex').toUpperCase()}${separator}${name}\r\n`).join('');
  const shasums = new File([checksums], 'SHA256SUMS');
  const signature = new File(['signature'], 'SHA256SUMS.sig');
  const files = packages.map(({ name, contents }) => new File([name === tampered ? 'tampered' : contents], name));
  await user.upload(screen.getByLabelText('SHA256SUMS *'), shasums);
  await user.upload(screen.getByLabelText('SHA256SUMS signature *'), signature);
  await user.upload(screen.getByLabelText('Platform archives (ZIP) *'), files);
  return { shasums, signature, files };
}

it.each(['stored', 'refused'])('reports an upload that was %s after navigation and keeps the current draft', async (outcome) => {
  const user = userEvent.setup();
  vi.mocked(organizationsApi.get).mockResolvedValue(organization);
  const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => undefined);
  vi.mocked(registryApi.providers.get).mockImplementation((_org, _registry, namespace, name) => Promise.resolve({
    id: name, name, namespace, registry_name: 'private', can_delete: true, created_at: '', updated_at: '',
  }));
  let finishUpload = () => {};
  const refusal = 'Registry storage limit exceeded';
  const upload = new Promise((resolve, reject) => {
    finishUpload = () => {
      if (outcome === 'stored') resolve({});
      else reject(new Error(refusal));
    };
  });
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
  const { shasums, signature, files: [zip] } = await fillPublish(user, [linuxPackage]);
  await user.click(screen.getByRole('button', { name: 'Upload archives' }));
  await waitFor(() => {
    expect(registryApi.providers.publishPlatform).toHaveBeenCalledWith(
      'acme', 'private', 'acme', 'alpha', '1.0.0', 'linux', 'amd64', zip,
      expect.objectContaining({ keyId, shasums, signature }), expect.any(Function),
    );
  });

  await act(() => router.navigate('/app/acme/registry/providers/private/acme/beta'));
  await screen.findByRole('heading', { name: 'beta' });
  await user.type(screen.getByLabelText('Version *'), '2.0.0');
  await act(() => {
    finishUpload();
    return upload.catch(() => undefined);
  });

  if (outcome === 'stored') {
    expect(toast.success).toHaveBeenCalledWith('Provider archives published');
  } else {
    expect(toast.error).toHaveBeenCalledWith('Provider archives refused', { description: `linux/amd64: ${refusal}` });
  }
  expect(reload).not.toHaveBeenCalled();
  expect(client.getQueryState(alphaKey)?.isInvalidated).toBe(outcome === 'stored');
  expect(client.getQueryState(betaKey)?.isInvalidated).toBe(false);
  expect(screen.getByLabelText('Version *')).toHaveValue('2.0.0');
});

const organization = { id: 'acme', name: 'acme', created_at: '', updated_at: '' };
const providerAddress = ['acme', 'private', 'acme', 'alpha'] as const;
const publishedVersion = { id: 'v1', version: '1.0.0', protocols: ['6.0'], size_bytes: 2048, can_delete: true, created_at: '' };

function renderVersions() {
  vi.mocked(registryApi.providers.get).mockResolvedValue({
    id: 'alpha', name: 'alpha', namespace: 'acme', registry_name: 'private', can_delete: true, created_at: '', updated_at: '',
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{
    path: '/app/:orgName/registry/providers/:registryName/:namespace/:providerName',
    element: <ProviderPublish />,
  }, {
    path: '/outside',
    element: <h1>Another page</h1>,
  }], { initialEntries: ['/app/acme/registry/providers/private/acme/alpha'] });
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  return { client, router };
}

it('can retry loading a provider after the registry is unavailable', async () => {
  const user = userEvent.setup();
  vi.mocked(organizationsApi.get).mockResolvedValue(organization);
  vi.mocked(registryApi.providers.get)
    .mockRejectedValueOnce(Object.assign(new Error('Registry unavailable'), { status: 503 }));
  renderVersions();

  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('Could not load provider');
  expect(screen.queryByText('Provider not found')).not.toBeInTheDocument();
  await user.click(within(alert).getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('heading', { name: 'Publish Provider Binary' })).toBeVisible();
});

it('shows provider not found for a 404 response', async () => {
  vi.mocked(organizationsApi.get).mockResolvedValue(organization);
  vi.mocked(registryApi.providers.get)
    .mockRejectedValueOnce(Object.assign(new Error('Provider missing'), { status: 404 }));
  renderVersions();

  expect(await screen.findByText('Provider not found')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
});

it.each([
  ['version', 'Version *', 'The version is invalid'],
  ['key_id', 'Signing key *', 'The signing key was removed'],
  ['shasums', 'SHA256SUMS *', 'SHA256SUMS omits a published archive'],
  ['shasums_sig', 'SHA256SUMS signature *', 'The signature does not match SHA256SUMS'],
])('shows a %s refusal at its shared input', async (field, label, detail) => {
  vi.mocked(organizationsApi.get).mockResolvedValue(organization);
  const publish = vi.mocked(registryApi.providers.publishPlatform).mockClear()
    .mockRejectedValue(Object.assign(new Error(detail), { status: 422, field }));
  const user = userEvent.setup();
  renderVersions();
  await screen.findByRole('heading', { name: 'alpha' });
  await fillPublish(user, [linuxPackage, macPackage]);
  await user.click(screen.getByRole('button', { name: 'Upload archives' }));

  await screen.findAllByText(detail);
  expect(screen.getByLabelText(label, { exact: true })).toHaveAccessibleDescription(expect.stringContaining(detail));
  expect(screen.getAllByText(detail)).toHaveLength(1);
  expect(publish).toHaveBeenCalledTimes(1);

  await user.clear(screen.getByLabelText('Version *'));
  expect(screen.queryByText(detail)).not.toBeInTheDocument();
});

it('marks a long architecture before uploading any archive', async () => {
  vi.mocked(organizationsApi.get).mockResolvedValue(organization);
  const user = userEvent.setup();
  renderVersions();
  await screen.findByRole('heading', { name: 'Publish Provider Binary' });
  await fillPublish(user, [linuxPackage]);
  const arch = screen.getByLabelText('Architecture *');
  fireEvent.change(arch, { target: { value: 'a'.repeat(51) } });
  await user.click(screen.getByRole('button', { name: 'Upload archives' }));

  expect(arch).toHaveAccessibleDescription('Architecture must be at most 50 characters.');
  expect(registryApi.providers.publishPlatform).not.toHaveBeenCalled();
});

it('checks every selected archive before uploading any platform', async () => {
  vi.mocked(organizationsApi.get).mockResolvedValue(organization);
  const user = userEvent.setup();
  renderVersions();
  await screen.findByRole('heading', { name: 'Publish Provider Binary' });
  await fillPublish(user, [linuxPackage, macPackage], macPackage.name);
  await user.click(screen.getByRole('button', { name: 'Upload archives' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(`Checksum mismatch for ${macPackage.name}`);
  expect(registryApi.providers.publishPlatform).not.toHaveBeenCalled();
});

it('replaces rejected checksum files and retries only outstanding archives', async () => {
  vi.mocked(organizationsApi.get).mockResolvedValue(organization);
  const detail = 'SHA256SUMS omits a concurrently published archive';
  const publish = vi.mocked(registryApi.providers.publishPlatform).mockClear()
    .mockResolvedValueOnce({})
    .mockRejectedValueOnce(Object.assign(new Error(detail), { status: 422, field: 'shasums' }))
    .mockResolvedValueOnce({});
  const user = userEvent.setup();
  renderVersions();
  await screen.findByRole('heading', { name: 'Publish Provider Binary' });
  const { files, shasums } = await fillPublish(user, [linuxPackage, macPackage]);
  await user.click(screen.getByRole('button', { name: 'Upload archives' }));

  const checksumInput = screen.getByLabelText('SHA256SUMS *', { exact: true });
  const signatureInput = screen.getByLabelText('SHA256SUMS signature *');
  await screen.findByText(detail);
  expect(screen.getByText('linux/amd64 stored')).toBeVisible();
  expect(checksumInput).toBeEnabled();
  expect(signatureInput).toBeEnabled();
  const replacementSums = new File([await shasums.text(), '0'.repeat(64), '  other.zip\n'], 'SHA256SUMS');
  const replacementSig = new File(['replacement signature'], 'SHA256SUMS.sig');
  await user.upload(checksumInput, replacementSums);
  await user.upload(signatureInput, replacementSig);
  await user.click(screen.getByRole('button', { name: 'Retry remaining archives' }));

  await waitFor(() => { expect(publish).toHaveBeenCalledTimes(3); });
  expect(publish).toHaveBeenNthCalledWith(3, ...providerAddress, '1.0.0', 'darwin', 'arm64', files[1],
    expect.objectContaining({ shasums: replacementSums, signature: replacementSig }), expect.any(Function));
});

it('lets the publisher replace the signing key after a partial upload', async () => {
  vi.mocked(organizationsApi.get).mockResolvedValue(organization);
  const newKey = '4321DCBA4321DCBA';
  const detail = 'The signing key is not registered';
  const publish = vi.mocked(registryApi.providers.publishPlatform).mockClear()
    .mockResolvedValueOnce({})
    .mockRejectedValueOnce(Object.assign(new Error(detail), { status: 422, field: 'key_id' }))
    .mockResolvedValueOnce({});
  vi.mocked(registryGPGKeysApi.create).mockResolvedValue(newKey);
  const user = userEvent.setup();
  renderVersions();
  await screen.findByRole('heading', { name: 'Publish Provider Binary' });
  const { files } = await fillPublish(user, [linuxPackage, macPackage]);
  await user.click(screen.getByRole('button', { name: 'Upload archives' }));

  await screen.findByText(detail);
  expect(screen.getByText('linux/amd64 stored')).toBeVisible();
  expect(screen.getByRole('combobox', { name: 'Signing key *' })).toBeEnabled();
  await user.click(screen.getByRole('button', { name: 'Add a GPG public key' }));
  const dialog = await screen.findByRole('dialog', { name: 'Add a GPG public key' });
  await user.type(within(dialog).getByLabelText('GPG public key'),
    '-----BEGIN PGP PUBLIC KEY BLOCK-----\npublic key fixture\n-----END PGP PUBLIC KEY BLOCK-----');
  await user.click(within(dialog).getByRole('button', { name: 'Add key' }));
  await waitFor(() => { expect(screen.getByRole('combobox', { name: 'Signing key *' })).toHaveTextContent(newKey); });
  await user.click(screen.getByRole('button', { name: 'Retry remaining archives' }));

  await waitFor(() => { expect(publish).toHaveBeenCalledTimes(3); });
  expect(publish).toHaveBeenNthCalledWith(3, ...providerAddress, '1.0.0', 'darwin', 'arm64', files[1],
    expect.objectContaining({ keyId: newKey }), expect.any(Function));
});

it('asks for a CLI-compatible checksum file before uploading a starred entry', async () => {
  vi.mocked(organizationsApi.get).mockResolvedValue(organization);
  const publish = vi.mocked(registryApi.providers.publishPlatform).mockClear().mockResolvedValue({});
  const user = userEvent.setup();
  renderVersions();
  await screen.findByRole('heading', { name: 'Publish Provider Binary' });
  await fillPublish(user, [linuxPackage], undefined, '1.0.0', ' *');
  await user.click(screen.getByRole('button', { name: 'Upload archives' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(`Include one checksum and the exact filename for ${linuxPackage.name}`);
  expect(publish).not.toHaveBeenCalled();
});

it('reports a checksum mismatch after navigation', async () => {
  vi.mocked(organizationsApi.get).mockResolvedValue(organization);
  let finishChecksum = () => {};
  const checksum = new Promise<ArrayBuffer>((resolve) => {
    finishChecksum = () => resolve(new ArrayBuffer(32));
  });
  const digest = vi.spyOn(crypto.subtle, 'digest').mockReturnValueOnce(checksum);
  const user = userEvent.setup();
  const { router } = renderVersions();
  await screen.findByRole('heading', { name: 'Publish Provider Binary' });
  await fillPublish(user, [linuxPackage]);
  await user.click(screen.getByRole('button', { name: 'Upload archives' }));
  await waitFor(() => { expect(digest).toHaveBeenCalledOnce(); });
  await act(() => router.navigate('/outside'));
  await act(() => {
    finishChecksum();
    return checksum;
  });

  expect(toast.error).toHaveBeenCalledWith('Checking archive checksums failed', {
    description: `Checksum mismatch for ${linuxPackage.name}. Choose the archive listed in SHA256SUMS.`,
  });
  expect(registryApi.providers.publishPlatform).not.toHaveBeenCalled();
});

it('blocks malformed protocols and sends a corrected list', async () => {
  vi.mocked(organizationsApi.get).mockResolvedValue(organization);
  const publish = vi.mocked(registryApi.providers.publishPlatform).mockResolvedValue({});
  const user = userEvent.setup();
  renderVersions();
  await screen.findByRole('heading', { name: 'Publish Provider Binary' });
  await fillPublish(user, [linuxPackage]);
  const protocols = screen.getByLabelText('Plugin protocols *');
  await user.clear(protocols);
  await user.type(protocols, '5.0 6.0');
  await user.click(screen.getByRole('button', { name: 'Upload archives' }));

  expect(protocols).toBeInvalid();
  expect(publish).not.toHaveBeenCalled();

  await user.clear(protocols);
  await user.type(protocols, '5.0,6.0');
  await user.click(screen.getByRole('button', { name: 'Upload archives' }));
  await waitFor(() => { expect(publish.mock.calls[0]?.[8]).toMatchObject({ protocols: '5.0,6.0' }); });
});

it('keeps entered protocols when correcting an unpublished version', async () => {
  vi.mocked(organizationsApi.get).mockResolvedValue(organization);
  const publish = vi.mocked(registryApi.providers.publishPlatform).mockResolvedValue({});
  const user = userEvent.setup();
  renderVersions();
  await screen.findByRole('heading', { name: 'Publish Provider Binary' });
  await fillPublish(user, [linuxPackage]);
  const protocols = screen.getByLabelText('Plugin protocols *');
  await user.clear(protocols);
  await user.type(protocols, '6.0');
  const version = screen.getByLabelText('Version *');
  await user.clear(version);
  await user.type(version, '1.1.0');

  expect(protocols).toHaveValue('6.0');
  await user.click(screen.getByRole('button', { name: 'Upload archives' }));
  await waitFor(() => { expect(publish.mock.calls[0]).toEqual([
    ...providerAddress, '1.1.0', 'linux', 'amd64', expect.any(File),
    expect.objectContaining({ protocols: '6.0' }), expect.any(Function),
  ]); });
});

it('prefills the existing protocols for a version with a v prefix', async () => {
  vi.mocked(organizationsApi.get).mockResolvedValue(organization);
  vi.mocked(registryProvidersApi.listVersions).mockResolvedValue([publishedVersion]);
  const publish = vi.mocked(registryApi.providers.publishPlatform).mockResolvedValue({});
  const user = userEvent.setup();
  renderVersions();
  await screen.findByRole('heading', { name: 'Publish Provider Binary' });
  await fillPublish(user, [linuxPackage], undefined, '0.1.0');
  const protocols = screen.getByLabelText('Plugin protocols *');
  await user.clear(protocols);
  await user.type(protocols, '5.0,6.0');
  const version = screen.getByLabelText('Version *');
  await user.clear(version);
  await user.type(version, 'v1.0.0');

  expect(protocols).toHaveValue('6.0');
  await user.click(screen.getByRole('button', { name: 'Upload archives' }));
  await waitFor(() => { expect(publish.mock.calls[0]?.[8]).toMatchObject({ protocols: '6.0' }); });
});

it('asks for confirmation before uploading with newly published protocols', async () => {
  vi.mocked(organizationsApi.get).mockResolvedValue(organization);
  const publish = vi.mocked(registryApi.providers.publishPlatform).mockResolvedValue({});
  const user = userEvent.setup();
  renderVersions();
  await screen.findByRole('heading', { name: 'Publish Provider Binary' });
  await fillPublish(user, [linuxPackage]);
  expect(screen.getByLabelText('Plugin protocols *')).toHaveValue('5.0');

  vi.mocked(registryProvidersApi.listVersions).mockResolvedValue([publishedVersion]);
  await user.click(screen.getByRole('button', { name: 'Upload archives' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('The published plugin protocols changed');
  expect(screen.getByLabelText('Plugin protocols *')).toHaveValue('6.0');
  expect(publish).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Upload archives' }));
  await waitFor(() => { expect(publish.mock.calls[0]?.[8]).toMatchObject({ protocols: '6.0' }); });
});

it('shows a busy platform and retries only the platform the API refused', async () => {
  vi.mocked(organizationsApi.get).mockResolvedValue(organization);
  const publish = vi.mocked(registryApi.providers.publishPlatform);
  let releaseBusy = () => {};
  const busy = new Promise((resolve) => { releaseBusy = () => { resolve({}); }; });
  publish
    .mockImplementationOnce(async (...args) => {
      args[9]?.(5);
      await busy;
      args[9]?.(null);
      return {};
    })
    .mockRejectedValueOnce(new Error('Registry storage limit exceeded'))
    .mockResolvedValueOnce({});
  const user = userEvent.setup();
  renderVersions();
  await screen.findByRole('heading', { name: 'Publish Provider Binary' });
  await fillPublish(user, [linuxPackage, macPackage]);
  await user.click(screen.getByRole('button', { name: 'Upload archives' }));
  expect(await screen.findByText('Waiting 5 seconds to retry linux/amd64')).toBeVisible();
  expect(publish).toHaveBeenCalledOnce();
  await act(() => {
    releaseBusy();
    return busy;
  });
  expect(await screen.findByRole('alert')).toHaveTextContent('Registry storage limit exceeded');
  expect(screen.getByText('linux/amd64 stored')).toBeVisible();
  expect(screen.getByText(macPackage.name)).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Retry remaining archives' }));
  await waitFor(() => { expect(toast.success).toHaveBeenCalledWith('Provider archives published'); });
  expect(publish.mock.calls.map((call) => call.slice(5, 7))).toEqual([
    ['linux', 'amd64'], ['darwin', 'arm64'], ['darwin', 'arm64'],
  ]);
  expect(publish.mock.calls.map((call) => call[8].protocols)).toEqual(['5.0', '5.0', '5.0']);
});

it('clears the matching publish draft when a partially uploaded version is deleted', async () => {
  vi.mocked(organizationsApi.get).mockResolvedValue({ ...organization, registry_storage_limit: 0 });
  vi.mocked(registryProvidersApi.listVersions).mockResolvedValue([publishedVersion]);
  vi.mocked(registryProvidersApi.deleteVersion).mockImplementation(() => {
    vi.mocked(registryProvidersApi.listVersions).mockResolvedValue([]);
    return Promise.resolve(undefined);
  });
  vi.mocked(registryApi.providers.publishPlatform)
    .mockResolvedValueOnce({})
    .mockRejectedValueOnce(new Error('Registry storage limit exceeded'));
  const user = userEvent.setup();
  renderVersions();
  await screen.findByRole('heading', { name: 'Publish Provider Binary' });
  await fillPublish(user, [linuxPackage, macPackage], undefined, 'v1.0.0');
  await user.click(screen.getByRole('button', { name: 'Upload archives' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Registry storage limit exceeded');
  expect(screen.getByText('linux/amd64 stored')).toBeVisible();

  await user.click(screen.getByRole('button', { name: 'Actions for version 1.0.0' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Delete version' }));
  const dialog = await screen.findByRole('dialog', { name: 'Delete version 1.0.0?' });
  await user.click(within(dialog).getByRole('button', { name: 'Delete version' }));
  expect(await screen.findByText('No versions published.')).toBeVisible();
  expect(screen.getByLabelText('Version *')).toHaveValue('');
  expect(screen.queryByText('linux/amd64 stored')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Upload archives' })).toBeDisabled();
});

it('keeps the selected files when deleting a version after every archive was refused', async () => {
  vi.mocked(organizationsApi.get).mockResolvedValue({ ...organization, registry_storage_limit: 0 });
  vi.mocked(registryProvidersApi.listVersions).mockResolvedValue([publishedVersion]);
  vi.mocked(registryProvidersApi.deleteVersion).mockImplementation(() => {
    vi.mocked(registryProvidersApi.listVersions).mockResolvedValue([]);
    return Promise.resolve(undefined);
  });
  const conflict = 'platform linux/amd64 already exists for this version';
  const publish = vi.mocked(registryApi.providers.publishPlatform)
    .mockResolvedValue({})
    .mockRejectedValueOnce(Object.assign(new Error(conflict), { status: 409 }));
  const user = userEvent.setup();
  renderVersions();
  await screen.findByRole('heading', { name: 'Publish Provider Binary' });
  const { shasums, signature, files: [zip] } = await fillPublish(user, [linuxPackage], undefined, 'v1.0.0');
  await user.click(screen.getByRole('button', { name: 'Upload archives' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(conflict);

  await user.click(screen.getByRole('button', { name: 'Actions for version 1.0.0' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Delete version' }));
  const dialog = await screen.findByRole('dialog', { name: 'Delete version 1.0.0?' });
  await user.click(within(dialog).getByRole('button', { name: 'Delete version' }));
  expect(await screen.findByText('No versions published.')).toBeVisible();
  expect(screen.getByLabelText('Version *')).toHaveValue('v1.0.0');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Remove linux/amd64 archive' })).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Upload archives' }));
  await waitFor(() => { expect(publish).toHaveBeenLastCalledWith(
    ...providerAddress, 'v1.0.0', 'linux', 'amd64', zip,
    { keyId, shasums, signature, protocols: '6.0' }, expect.any(Function),
  ); });
});

it('lets the user remove a conflict after an upload response is lost', async () => {
  vi.mocked(organizationsApi.get).mockResolvedValue(organization);
  const conflict = 'platform linux/amd64 already exists for this version';
  const publish = vi.mocked(registryApi.providers.publishPlatform)
    .mockRejectedValueOnce(new TypeError('Network error'))
    .mockResolvedValueOnce({})
    .mockRejectedValueOnce(Object.assign(new Error(conflict), { status: 409 }));
  const user = userEvent.setup();
  renderVersions();
  await screen.findByRole('heading', { name: 'Publish Provider Binary' });
  await fillPublish(user, [linuxPackage, macPackage]);
  await user.click(screen.getByRole('button', { name: 'Upload archives' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Network error');
  await user.click(screen.getByRole('button', { name: 'Retry remaining archives' }));
  expect(await screen.findByText(conflict)).toHaveAttribute('role', 'alert');
  expect(screen.queryByText('linux/amd64 stored')).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Remove linux/amd64 archive' }));
  expect(screen.queryByText(linuxPackage.name)).not.toBeInTheDocument();
  expect(screen.getByText('darwin/arm64 stored')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Upload archives' })).toBeDisabled();
  expect(publish).toHaveBeenCalledTimes(3);
  expect(toast.success).not.toHaveBeenCalled();
});

it('registers and selects a new public key when another key is already registered', async () => {
  vi.mocked(organizationsApi.get).mockResolvedValue(organization);
  const newKey = '4321DCBA4321DCBA';
  const armor = '-----BEGIN PGP PUBLIC KEY BLOCK-----\npublic key fixture\n-----END PGP PUBLIC KEY BLOCK-----';
  vi.mocked(registryGPGKeysApi.create).mockResolvedValue(newKey);
  const user = userEvent.setup();
  renderVersions();
  await screen.findByRole('combobox', { name: 'Signing key *' });
  await user.click(screen.getByRole('button', { name: 'Add a GPG public key' }));
  const dialog = await screen.findByRole('dialog', { name: 'Add a GPG public key' });
  await user.type(within(dialog).getByLabelText('GPG public key'), armor);
  await user.click(within(dialog).getByRole('button', { name: 'Add key' }));
  expect(registryGPGKeysApi.create).toHaveBeenCalledWith('acme', armor);
  expect(await screen.findByRole('combobox', { name: 'Signing key *' })).toHaveTextContent(newKey);
});

it('lists sizes and confirms deletion only for versions the caller can delete', async () => {
  vi.mocked(organizationsApi.get).mockResolvedValue({ ...organization, registry_storage_limit: 0 });
  const protectedVersion = { ...publishedVersion, id: 'v2', version: '2.0.0', size_bytes: 4096, can_delete: false };
  vi.mocked(registryProvidersApi.listVersions)
    .mockResolvedValueOnce([publishedVersion, protectedVersion])
    .mockResolvedValue([protectedVersion]);
  vi.mocked(registryProvidersApi.deleteVersion).mockResolvedValue(undefined);
  const updatedUsage = { usedBytes: 4096, removingBytes: 0, limitBytes: 65536, limitLevel: 'deployment' } as const;
  vi.mocked(registryStorageApi.get)
    .mockResolvedValueOnce({ ...updatedUsage, usedBytes: 6144 })
    .mockResolvedValue(updatedUsage);
  const { client } = renderVersions();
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
  const { client } = renderVersions();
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
