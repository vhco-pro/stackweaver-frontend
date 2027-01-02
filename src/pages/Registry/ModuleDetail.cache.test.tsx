// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, MemoryRouter, Route, RouterProvider, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { registryApi, type Module, type ModuleVersion } from '@/api/client';
import ModuleDetail from './ModuleDetail';

vi.mock('@/api/client', () => ({
  registryApi: { modules: {
    get: vi.fn(), getVersions: vi.fn(), publishVersion: vi.fn(),
    deleteVersion: vi.fn(), delete: vi.fn(), update: vi.fn(),
  } },
}));

// Exercise the real page's metadata and controls without loading syntax engines.
vi.mock('vhcopress/renderer', () => ({
  MarkdownRenderer: ({ content }: { content: string }) => <article>{content}</article>,
}));
vi.mock('@/components/code/HclSyntaxHighlighter', () => ({
  HclSyntaxHighlighter: ({ code }: { code: string }) => <pre>{code}</pre>,
}));

const module: Module = {
  id: 'fixture-module', organization_id: 'fixture', name: 'network', provider: 'aws',
  verified: false, auto_publish_tags: false, created_at: '', updated_at: '',
};
const version = (n: number): ModuleVersion => ({
  id: `version-${n}`, module_id: module.id, version: `${n}.0.0`,
  published_at: '2026-10-21T12:00:00Z', downloads: 0, created_at: '', updated_at: '',
  readme: `Readme for version ${n}`,
  inputs: { inputs: [{ name: `input_${n}`, type: 'string', required: true }] },
  outputs: { outputs: [{ name: `output_${n}` }] },
});
const registryKey = ['modules', 'fixture'];
const moduleKey = ['moduleDetail', 'fixture', 'network', 'aws'];
const queryKey = ['moduleVersions', 'fixture', 'network', 'aws'];
const clients: QueryClient[] = [];

function mount(versions: ModuleVersion[], cached = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  clients.push(client);
  client.setQueryData(registryKey, [module]);
  vi.mocked(registryApi.modules.getVersions).mockResolvedValue(versions);
  if (cached) {
    client.setQueryData(moduleKey, module);
    client.setQueryData(queryKey, versions);
  }
  render(<QueryClientProvider client={client}>
    <MemoryRouter initialEntries={['/app/fixture/registry/modules/network/aws']}>
      <Routes>
        <Route path="/app/:orgName/registry/modules/:moduleName/:provider" element={<ModuleDetail />} />
        <Route path="/app/:orgName/registry" element={<h1>Registry</h1>} />
      </Routes>
    </MemoryRouter>
  </QueryClientProvider>);
  return client;
}

async function refetch(client: QueryClient, versions: ModuleVersion[]) {
  vi.mocked(registryApi.modules.getVersions).mockResolvedValue(versions);
  await act(async () => { await client.refetchQueries({ queryKey }); });
}

function tab(name: string) {
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${name}( |$)`) }));
}

async function deleteSelected(selectedVersion: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Manage Module for Organization' }));
  const manage = screen.getByRole('dialog', { name: 'Manage Module for Organization' });
  fireEvent.click(within(manage).getByRole('button', { name: `Delete Version ${selectedVersion}` }));
  const confirm = screen.getByRole('dialog', { name: `Delete version ${selectedVersion}?` });
  fireEvent.click(within(confirm).getByRole('button', { name: `Delete Version ${selectedVersion}` }));
  await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Manage Module for Organization' })).not.toBeInTheDocument(); });
}

describe('ModuleDetail cached selection', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(registryApi.modules.get).mockResolvedValue(module);
    vi.mocked(registryApi.modules.publishVersion).mockResolvedValue({});
    vi.mocked(registryApi.modules.deleteVersion).mockResolvedValue(undefined);
  });

  afterEach(() => {
    for (const client of clients.splice(0)) client.clear();
  });

  it('reports refused copies of both the configuration and a default value', async () => {
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('Denied'));
    try {
      mount([{
        ...version(1),
        inputs: { inputs: [{ name: 'region', type: 'string', default: 'eu' }] },
      }], true);
      fireEvent.click(screen.getByRole('button', { name: 'Copy configuration' }));
      expect(await screen.findByText('Copying configuration failed')).toHaveAttribute('role', 'alert');

      fireEvent.click(screen.getByRole('button', { name: 'Copy default value' }));
      expect(await screen.findByText('Copying default value failed')).toHaveAttribute('role', 'alert');
    } finally {
      write.mockRestore();
    }
  });

  it('displays and copies a string default containing cty. verbatim', async () => {
    const defaultValue = 'https://cty.example.com';
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    try {
      mount([{
        ...version(1),
        inputs: { inputs: [{ name: 'endpoint', type: 'string', default: defaultValue, required: false }] },
      }], true);

      expect(screen.getByText(defaultValue)).toBeVisible();
      fireEvent.click(screen.getByRole('button', { name: 'Copy default value' }));
      await waitFor(() => { expect(write).toHaveBeenCalledWith(defaultValue); });
    } finally {
      write.mockRestore();
    }
  });

  it('shows the first cached version metadata without requesting the fresh cache again', async () => {
    mount([version(1), version(2)], true);
    expect(await screen.findByText('input_1')).toBeInTheDocument();
    expect(screen.getByText(/version = "1.0.0"/)).toBeInTheDocument();
    tab('Outputs');
    expect(screen.getByText('output_1')).toBeInTheDocument();
    tab('Readme');
    expect(screen.getByText('Readme for version 1')).toBeInTheDocument();
    expect(registryApi.modules.get).not.toHaveBeenCalled();
    expect(registryApi.modules.getVersions).not.toHaveBeenCalled();
  });

  it('opens the empty Versions view from a cached result and allows manual tabs afterward', () => {
    mount([], true);
    expect(screen.getByText('No versions published yet')).toBeInTheDocument();
    tab('Inputs');
    expect(screen.getByText('No inputs defined for this module.')).toBeInTheDocument();
    expect(registryApi.modules.get).not.toHaveBeenCalled();
    expect(registryApi.modules.getVersions).not.toHaveBeenCalled();
  });

  it('keeps the first returned version as the cold default without sorting', async () => {
    mount([version(1), version(2)]);
    expect(screen.getByText('Loading module...')).toBeInTheDocument();
    expect(await screen.findByText('input_1')).toBeInTheDocument();
    expect(screen.queryByText('input_2')).not.toBeInTheDocument();
    expect(registryApi.modules.get).toHaveBeenCalledWith('fixture', 'network', 'aws');
    expect(registryApi.modules.getVersions).toHaveBeenCalledWith('fixture', 'network', 'aws');
  });

  it('preserves the automatic version object when a refetch inserts a new first version or updates metadata', async () => {
    const client = mount([version(1)]);
    await screen.findByText('input_1');
    const updated = { ...version(1), inputs: { inputs: [{ name: 'changed_input', required: true }] } };
    await refetch(client, [version(2), updated]);
    await screen.findByRole('button', { name: 'Versions 2' });
    expect(screen.getByText('input_1')).toBeInTheDocument();
    expect(screen.queryByText('changed_input')).not.toBeInTheDocument();
    expect(screen.queryByText('input_2')).not.toBeInTheDocument();
  });

  it('preserves an explicit version object and a chosen tab on nonempty refetch', async () => {
    const client = mount([version(2), version(1)]);
    await screen.findByText('input_2');
    tab('Versions');
    fireEvent.click(screen.getByText('1.0.0'));
    tab('Readme');
    expect(screen.getByText('Readme for version 1')).toBeInTheDocument();
    await refetch(client, [version(3), version(2), { ...version(1), readme: 'Updated readme' }]);
    await screen.findByRole('button', { name: 'Versions 3' });
    expect(screen.getByText('Readme for version 1')).toBeInTheDocument();
    expect(screen.queryByText('Updated readme')).not.toBeInTheDocument();
    tab('Inputs');
    expect(screen.getByText('input_1')).toBeInTheDocument();
  });

  it('switches to a remaining release when a refresh drops the selected version', async () => {
    const client = mount([version(2), version(1)]);
    await screen.findByText('input_2');
    tab('Readme');

    await refetch(client, [version(1)]);

    expect(await screen.findByText('Readme for version 1')).toBeInTheDocument();
    expect(screen.queryByText('Readme for version 2')).not.toBeInTheDocument();
    expect(screen.getByText(/version = "1.0.0"/)).toBeInTheDocument();
  });

  it('resets on each empty success, permits manual tabs, and retains the tab when versions return', async () => {
    const client = mount([version(1)]);
    await screen.findByText('input_1');
    tab('Readme');
    const empty: ModuleVersion[] = [];
    await refetch(client, empty);
    expect(await screen.findByText('No versions published yet')).toBeInTheDocument();
    tab('Inputs');
    expect(screen.getByText('No inputs defined for this module.')).toBeInTheDocument();
    await refetch(client, empty);
    expect(await screen.findByText('No versions published yet')).toBeInTheDocument();
    tab('Outputs');
    await refetch(client, [version(2)]);
    expect(await screen.findByText('output_2')).toBeInTheDocument();
    expect(screen.queryByText('input_1')).not.toBeInTheDocument();
  });

  it('initializes cold empty results to Versions and permits a later tab choice', async () => {
    mount([]);
    await screen.findByText('No versions published yet');
    tab('Readme');
    expect(screen.getByText('No README available for this version.')).toBeInTheDocument();
  });

  it('discards the upload draft when browser history opens another cached module', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    clients.push(client);
    client.setQueryData(moduleKey, module);
    client.setQueryData(queryKey, []);
    client.setQueryData(['moduleDetail', 'fixture', 'storage', 'aws'], { ...module, id: 'storage-module', name: 'storage' });
    client.setQueryData(['moduleVersions', 'fixture', 'storage', 'aws'], []);
    const router = createMemoryRouter(
      [{ path: '/app/:orgName/registry/modules/:moduleName/:provider', element: <ModuleDetail /> }],
      { initialEntries: ['/app/fixture/registry/modules/storage/aws', '/app/fixture/registry/modules/network/aws'] },
    );
    render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Upload Version' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Upload Module Version' }));
    fireEvent.change(dialog.getByLabelText('Version *'), { target: { value: '2.0.0' } });
    const file = new File(['fixture archive'], 'network.tar.gz', { type: 'application/gzip' });
    fireEvent.change(dialog.getByLabelText('Tarball File *'), { target: { files: [file] } });
    expect(dialog.getByRole('button', { name: 'Upload' })).toBeEnabled();

    await act(() => router.navigate(-1));
    expect(screen.getByRole('heading', { name: 'storage', hidden: true })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Upload Version' }));
    expect(screen.getByLabelText('Version *')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Upload' })).toBeDisabled();
  });

  it('resets selection to the refreshed first version after a mocked upload', async () => {
    const client = mount([]);
    await screen.findByText('No versions published yet');
    fireEvent.click(screen.getByRole('button', { name: 'Upload Version' }));
    const dialog = screen.getByRole('dialog', { name: 'Upload Module Version' });
    const file = new File(['fixture archive'], 'module.tar.gz', { type: 'application/gzip' });
    fireEvent.change(within(dialog).getByLabelText('Version *'), { target: { value: '2.0.0' } });
    fireEvent.change(within(dialog).getByLabelText('Tarball File *'), { target: { files: [file] } });
    vi.mocked(registryApi.modules.getVersions).mockResolvedValue([version(2), version(1)]);
    const form = within(dialog).getByRole('button', { name: 'Upload' }).closest('form');
    if (!form) throw new Error('Upload form is missing');
    let finishUpload!: (result: Record<string, never>) => void;
    const pending = new Promise<Record<string, never>>(resolve => { finishUpload = resolve; });
    vi.mocked(registryApi.modules.publishVersion).mockReturnValueOnce(pending);
    fireEvent.submit(form);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.getByRole('dialog', { name: 'Upload Module Version' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(within(dialog).queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
    await act(async () => { finishUpload({}); await pending; });
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Upload Module Version' })).not.toBeInTheDocument(); });
    tab('Inputs');
    expect(await screen.findByText('input_2')).toBeInTheDocument();
    expect(registryApi.modules.publishVersion).toHaveBeenCalledWith('fixture', 'network', 'aws', '2.0.0', file);
    expect(client.getQueryState(registryKey)?.isInvalidated).toBe(true);
  });

  it('resets to the refreshed first remaining version after a mocked deletion', async () => {
    const client = mount([version(2), version(1)]);
    await screen.findByText('input_2');
    vi.mocked(registryApi.modules.getVersions).mockResolvedValue([version(1)]);
    await deleteSelected('2.0.0');
    expect(await screen.findByText('input_1')).toBeInTheDocument();
    expect(screen.queryByText('input_2')).not.toBeInTheDocument();
    expect(registryApi.modules.deleteVersion).toHaveBeenCalledWith('fixture', 'network', 'aws', '2.0.0');
    expect(client.getQueryState(registryKey)?.isInvalidated).toBe(true);
  });

  it('evicts the inactive registry list after deleting a module', async () => {
    vi.mocked(registryApi.modules.delete).mockResolvedValue(undefined);
    const client = mount([], true);
    fireEvent.click(screen.getByRole('button', { name: 'Manage Module for Organization' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Manage Module for Organization' })).getByRole('button', { name: 'Delete Module' }));
    const confirm = screen.getByRole('dialog', { name: 'Delete module network/aws?' });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete Module' }));
    await screen.findByRole('heading', { name: 'Registry' });
    expect(registryApi.modules.delete).toHaveBeenCalledWith('fixture', 'network', 'aws');
    expect(client.getQueryState(registryKey)).toBeUndefined();
  });

  it('can upload a second module release from the Versions tab', async () => {
    mount([version(1)], true);
    tab('Versions');
    fireEvent.click(screen.getByRole('button', { name: 'Upload Version' }));
    const dialog = screen.getByRole('dialog', { name: 'Upload Module Version' });
    const file = new File(['archive'], 'module.tar.gz');
    fireEvent.change(within(dialog).getByLabelText('Version *'), { target: { value: '2.0.0' } });
    fireEvent.change(within(dialog).getByLabelText('Tarball File *'), { target: { files: [file] } });
    vi.mocked(registryApi.modules.getVersions).mockResolvedValue([version(2), version(1)]);
    const form = within(dialog).getByRole('button', { name: 'Upload' }).closest('form');
    if (!form) throw new Error('Upload form is missing');
    fireEvent.submit(form);

    expect(await screen.findByRole('button', { name: /2\.0\.0 Latest/ })).toHaveAttribute('aria-current', 'true');
    expect(registryApi.modules.publishVersion).toHaveBeenCalledWith('fixture', 'network', 'aws', '2.0.0', file);
  });

  it.each(['publish', 'delete'])('refreshes the catalogue and storage on return after a version %s', async (action) => {
    const previous = action === 'publish' ? [] : [version(1)];
    const client = mount(previous, true);
    const modulesKey = ['modules', 'fixture'];
    const storageKey = ['registry-storage', 'fixture'];
    const otherOrgKey = ['modules', 'other'];
    client.setQueryData(modulesKey, [{ ...module, latest_version: previous[0]?.version }]);
    client.setQueryData(storageKey, { usedBytes: 100 });
    client.setQueryData(otherOrgKey, []);

    if (action === 'publish') {
      vi.mocked(registryApi.modules.getVersions).mockResolvedValue([version(2)]);
      fireEvent.click(screen.getByRole('button', { name: 'Upload Version' }));
      const dialog = screen.getByRole('dialog', { name: 'Upload Module Version' });
      fireEvent.change(within(dialog).getByLabelText('Version *'), { target: { value: '2.0.0' } });
      fireEvent.change(within(dialog).getByLabelText('Tarball File *'), {
        target: { files: [new File(['archive'], 'module.tar.gz')] },
      });
      const form = within(dialog).getByRole('button', { name: 'Upload' }).closest('form');
      if (!form) throw new Error('Upload form is missing');
      fireEvent.submit(form);
      await screen.findByRole('button', { name: 'Versions 1' });
      tab('Inputs');
      expect(await screen.findByText('input_2')).toBeVisible();
    } else {
      vi.mocked(registryApi.modules.getVersions).mockResolvedValue([]);
      await deleteSelected('1.0.0');
      expect(await screen.findByText('No versions published yet')).toBeVisible();
    }

    expect(client.getQueryState(modulesKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(storageKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(otherOrgKey)?.isInvalidated).toBe(false);
  });

  it('opens the empty Versions view after deleting the last version through mocked APIs', async () => {
    mount([version(1)]);
    await screen.findByText('input_1');
    vi.mocked(registryApi.modules.getVersions).mockResolvedValue([]);
    await deleteSelected('1.0.0');
    expect(await screen.findByText('No versions published yet')).toBeInTheDocument();
    expect(screen.queryByText('input_1')).not.toBeInTheDocument();
    expect(registryApi.modules.deleteVersion).toHaveBeenCalledWith('fixture', 'network', 'aws', '1.0.0');
  });

  it('leaves selection cleared when a successful deletion is followed by a failed refetch', async () => {
    mount([version(1)]);
    await screen.findByText('input_1');
    vi.mocked(registryApi.modules.getVersions).mockRejectedValue(new Error('fixture refetch failure'));
    await deleteSelected('1.0.0');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load module versions');
    expect(screen.queryByText('No inputs defined for this module.')).not.toBeInTheDocument();
    expect(screen.queryByText('input_1')).not.toBeInTheDocument();
  });

  it('clears the old selection while a deletion refetch is pending, then selects its first result', async () => {
    mount([version(2), version(1)]);
    await screen.findByText('input_2');
    let finishRefetch: (versions: ModuleVersion[]) => void = () => { throw new Error('Refetch not initialized'); };
    const pending = new Promise<ModuleVersion[]>(resolve => { finishRefetch = resolve; });
    vi.mocked(registryApi.modules.getVersions).mockReturnValue(pending);
    const deletion = deleteSelected('2.0.0');
    await screen.findByText('Loading module versions...');
    expect(screen.queryByText('No inputs defined for this module.')).not.toBeInTheDocument();
    expect(screen.queryByText('input_2')).not.toBeInTheDocument();
    await act(async () => { finishRefetch([version(1)]); await pending; });
    await deletion;
    expect(await screen.findByText('input_1')).toBeInTheDocument();
  });

  it('keeps the previous versions visible and reports a failed refresh', async () => {
    const client = mount([version(1)]);
    await screen.findByText('input_1');
    vi.mocked(registryApi.modules.getVersions).mockRejectedValue(new Error('fixture failure'));
    await act(async () => { await client.refetchQueries({ queryKey }); });
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load module versions');
    expect(screen.getByText('input_1')).toBeVisible();
    expect(screen.queryByText('No versions published yet')).not.toBeInTheDocument();
  });

  it('keeps module management available when versions fail on first load', async () => {
    vi.mocked(registryApi.modules.getVersions).mockRejectedValueOnce(new Error('Unavailable'));
    mount([version(1)]);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not load module versions');
    expect(screen.getByRole('heading', { name: 'network' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Manage Module for Organization' })).toBeEnabled();
    tab('Versions');
    expect(screen.queryByText('No versions published yet')).not.toBeInTheDocument();
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    tab('Inputs');
    expect(await screen.findByText('input_1')).toBeVisible();
    expect(registryApi.modules.get).toHaveBeenCalledTimes(1);
  });

  it('shows not found when the versions 404 arrives before the module 404', async () => {
    const missing = Object.assign(new Error('fixture missing'), { status: 404 });
    let refuseModule!: (reason: Error) => void;
    const pending = new Promise<Module>((_resolve, reject) => { refuseModule = reject; });
    vi.mocked(registryApi.modules.get).mockReturnValue(pending);
    vi.mocked(registryApi.modules.getVersions).mockRejectedValueOnce(missing);
    mount([]);

    await act(async () => { await Promise.resolve(); });
    await act(async () => { refuseModule(missing); await pending.catch(() => undefined); });
    expect(await screen.findByText('Module not found')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('preserves the module-not-found view when the module request rejects', async () => {
    vi.mocked(registryApi.modules.get).mockRejectedValue(Object.assign(new Error('fixture missing'), { status: 404 }));
    mount([]);
    expect(await screen.findByText('Module not found')).toBeInTheDocument();
  });
});

describe('ModuleDetail editing', () => {
  const tagBased: Module = { ...module, description: 'Network', auto_publish_tags: true, vcs_connection_id: 'vc-1', vcs_repository: 'acme/network' };

  beforeEach(() => { vi.resetAllMocks(); });
  afterEach(() => { for (const client of clients.splice(0)) client.clear(); });

  const openEditor = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Manage Module for Organization' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit module' }));
    return screen.getByRole('dialog', { name: 'Edit module' });
  };

  it('stops publishing from tags and clears the description, sending false and an empty text', async () => {
    vi.mocked(registryApi.modules.get).mockResolvedValue(tagBased);
    vi.mocked(registryApi.modules.update).mockResolvedValue({ ...tagBased, description: '', auto_publish_tags: false });
    mount([version(1)]);
    const editor = await openEditor();
    expect(within(editor).getByRole('button', { name: 'Save module' })).toBeDisabled();

    fireEvent.change(within(editor).getByLabelText('Description'), { target: { value: '' } });
    fireEvent.click(within(editor).getByRole('checkbox'));
    vi.mocked(registryApi.modules.get).mockResolvedValue({ ...tagBased, description: '', auto_publish_tags: false });
    fireEvent.click(within(editor).getByRole('button', { name: 'Save module' }));

    await waitFor(() => { expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); });
    expect(registryApi.modules.update).toHaveBeenCalledWith('fixture', 'network', 'aws', { description: '', auto_publish_tags: false });
    expect(screen.queryByText('Tag-Based')).not.toBeInTheDocument();
    expect(screen.queryByText('Network')).not.toBeInTheDocument();
  });

  it('sends only the changed field and keeps the text when saving fails', async () => {
    vi.mocked(registryApi.modules.get).mockResolvedValue(tagBased);
    vi.mocked(registryApi.modules.update).mockRejectedValue(new Error('Could not save the module'));
    mount([version(1)]);
    const editor = await openEditor();
    fireEvent.change(within(editor).getByLabelText('Description'), { target: { value: 'Corrected' } });
    fireEvent.click(within(editor).getByRole('button', { name: 'Save module' }));

    expect(await within(editor).findByRole('alert')).toHaveTextContent('Could not save the module');
    expect(within(editor).getByLabelText('Description')).toHaveValue('Corrected');
    expect(registryApi.modules.update).toHaveBeenCalledWith('fixture', 'network', 'aws', { description: 'Corrected' });
  });

  it('offers no tag setting for a module without a connection', async () => {
    vi.mocked(registryApi.modules.get).mockResolvedValue(module);
    mount([version(1)]);
    expect(within(await openEditor()).queryByRole('checkbox')).not.toBeInTheDocument();
  });
});
