// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Pins the delete confirmation: clicking a version's delete button opens the in-app dialog
// and deletes nothing, cancelling deletes nothing, and the version is deleted only once the
// dialog's confirm button is clicked.
//
// The page is install-wide, mounted at /settings/platform/terraform-versions with no
// organization, so it carries no organization default-version control (that moved to
// Settings -> Organization) and reads no organization. A non-administrator, to whom the admin
// route answers 404, sees the not-found state and no versions.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { adminTerraformVersionsApi, type TerraformVersionResource } from '@/api/client';
import TofuVersions from './TofuVersions';

vi.mock('@/api/client', () => ({
  adminTerraformVersionsApi: {
    list: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const customVersion: TerraformVersionResource = {
  id: 'tv-custom',
  type: 'terraform-versions',
  attributes: {
    version: '1.99.0',
    url: 'https://example.com/tofu_1.99.0_linux_amd64.zip',
    sha: '',
    deprecated: false,
    'deprecated-reason': null,
    official: false,
    enabled: true,
    beta: false,
    usage: 0,
    'created-at': '2026-06-01T10:00:00Z',
  },
};

const singleVersionPage = {
  data: [customVersion],
  meta: { pagination: { 'current-page': 1, 'page-size': 20, 'total-pages': 1, 'total-count': 1 } },
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(complete => { resolve = complete; });
  return { promise, resolve };
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0, staleTime: 30_000 } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/settings/platform/terraform-versions']}>
        <Routes>
          <Route path="/settings/platform/terraform-versions" element={<TofuVersions />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('TofuVersions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(adminTerraformVersionsApi.list).mockResolvedValue(singleVersionPage);
    vi.mocked(adminTerraformVersionsApi.delete).mockResolvedValue(undefined);
  });

  it('asks before deleting, deletes nothing on cancel, and deletes once on confirm', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Delete OpenTofu 1.99.0' }));

    // The click opens the in-app dialog and deletes nothing yet.
    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Delete OpenTofu 1.99.0?')).toBeInTheDocument();
    expect(
      within(dialog).getByText('OpenTofu 1.99.0 will no longer be available to workspaces. You can add it again later.')
    ).toBeInTheDocument();
    expect(adminTerraformVersionsApi.delete).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(adminTerraformVersionsApi.delete).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Delete OpenTofu 1.99.0' }));
    dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Delete version' }));

    await waitFor(() => {
      expect(adminTerraformVersionsApi.delete).toHaveBeenCalledWith('tv-custom');
    });
    expect(adminTerraformVersionsApi.delete).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('discards a search response read before a pending deletion succeeded', async () => {
    const user = userEvent.setup();
    const deletion = deferred<void>();
    const oldSearch = deferred<Awaited<ReturnType<typeof adminTerraformVersionsApi.list>>>();
    const list = vi.mocked(adminTerraformVersionsApi.list);
    vi.mocked(adminTerraformVersionsApi.delete).mockReturnValueOnce(deletion.promise);
    list.mockResolvedValueOnce(singleVersionPage).mockReturnValueOnce(oldSearch.promise).mockResolvedValue({
      data: [],
      meta: { pagination: { 'current-page': 1, 'page-size': 20, 'total-pages': 1, 'total-count': 0 } },
    });
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Delete OpenTofu 1.99.0' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete version' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); });
    expect(adminTerraformVersionsApi.delete).toHaveBeenCalledWith(customVersion.id);
    fireEvent.change(screen.getByRole('textbox', { name: 'Search versions' }), { target: { value: '1.99' } });
    expect(list).toHaveBeenNthCalledWith(2, { page: 1, pageSize: 20, search: '1.99' });

    await act(() => {
      deletion.resolve();
      return deletion.promise;
    });
    await act(() => {
      oldSearch.resolve(singleVersionPage);
      return oldSearch.promise;
    });

    expect(list).toHaveBeenNthCalledWith(3, { page: 1, pageSize: 20, search: '1.99' });
    expect(await screen.findByText('No versions match your search.')).toBeInTheDocument();
    expect(screen.queryByText('1.99.0')).not.toBeInTheDocument();
  });

  it.each([
    ['shows the version recreated locally on page two', 'local'],
    ['stays on page two when its cached count is followed by a read error', 'error'],
    ['refetches page two when another admin recreates the version', 'remote'],
  ] as const)('%s', async (_description, recreation) => {
    const user = userEvent.setup();
    const firstPage = Array.from({ length: 20 }, (_, index) => {
      const version = `1.${119 - index}.0`;
      return { ...customVersion, id: `tv-${version}`, attributes: { ...customVersion.attributes, version } };
    });
    let deleted = false;
    let rejectPageTwo = false;
    vi.mocked(adminTerraformVersionsApi.delete).mockImplementation(() => {
      deleted = true;
      return Promise.resolve(undefined);
    });
    vi.mocked(adminTerraformVersionsApi.create).mockImplementation(() => {
      deleted = false;
      return Promise.resolve(customVersion);
    });
    const list = vi.mocked(adminTerraformVersionsApi.list);
    list.mockImplementation(({ page = 1 } = {}) => {
      if (page === 2 && rejectPageTwo) return Promise.reject(new Error('Version list unavailable'));
      const versions = deleted ? firstPage : [...firstPage, customVersion];
      if (page === 2 && deleted && recreation === 'remote') {
        // The empty page-two response has been captured. Another admin creates the
        // version before this page can read page one again.
        deleted = false;
      }
      return Promise.resolve({
        data: versions.slice((page - 1) * 20, page * 20),
        meta: {
          pagination: {
            'current-page': page,
            'page-size': 20,
            'total-pages': Math.ceil(versions.length / 20),
            'total-count': versions.length,
          },
        },
      });
    });
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Next' }));
    await user.click(await screen.findByRole('button', { name: 'Delete OpenTofu 1.99.0' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Delete version' }));

    expect(await screen.findByText('1.119.0')).toBeInTheDocument();
    expect(screen.queryByText('1.99.0')).not.toBeInTheDocument();
    expect(screen.queryByText('No OpenTofu versions')).not.toBeInTheDocument();
    if (recreation === 'remote') {
      await waitFor(() => {
        expect(list).toHaveBeenNthCalledWith(4, { page: 1, pageSize: 20, search: undefined });
      });
      await user.click(await screen.findByRole('button', { name: 'Next' }));
      expect(list).toHaveBeenNthCalledWith(5, { page: 2, pageSize: 20, search: undefined });
      expect(await screen.findByText('1.99.0')).toBeInTheDocument();
      expect(screen.getByText('Page 2 of 2')).toBeInTheDocument();
      return;
    }

    await waitFor(() => { expect(screen.queryByRole('button', { name: 'Next' })).not.toBeInTheDocument(); });

    await user.click(screen.getByRole('button', { name: 'Add OpenTofu Version' }));
    const addDialog = await screen.findByRole('dialog');
    await user.type(within(addDialog).getByRole('textbox', { name: 'Version' }), '1.99.0');
    await user.click(within(addDialog).getByRole('button', { name: 'Add Version' }));
    rejectPageTwo = recreation === 'error';
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    if (recreation === 'error') {
      const error = await screen.findByRole('alert');
      expect(error).toHaveTextContent('Could not load OpenTofu versions');
      expect(screen.queryByText('1.119.0')).not.toBeInTheDocument();
      expect(screen.queryByText('No OpenTofu versions')).not.toBeInTheDocument();
      rejectPageTwo = false;
      await user.click(within(error).getByRole('button', { name: 'Try again' }));
    }
    expect(await screen.findByText('1.99.0')).toBeInTheDocument();
    expect(screen.getByText('Page 2 of 2')).toBeInTheDocument();
  });

  it('waits for a connection before showing an empty search result', async () => {
    const list = vi.mocked(adminTerraformVersionsApi.list);
    list.mockResolvedValueOnce(singleVersionPage).mockResolvedValue({
      data: [],
      meta: { pagination: { 'current-page': 1, 'page-size': 20, 'total-pages': 1, 'total-count': 0 } },
    });
    const { unmount } = renderPage();

    try {
      expect(await screen.findByText('1.99.0')).toBeInTheDocument();
      act(() => { onlineManager.setOnline(false); });
      fireEvent.change(screen.getByRole('textbox', { name: 'Search versions' }), { target: { value: '1.98' } });

      expect(list).toHaveBeenCalledTimes(1);
      expect(screen.queryByText('No versions match your search.')).not.toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('Waiting for a connection to load OpenTofu versions');

      act(() => { onlineManager.setOnline(true); });
      expect(await screen.findByText('No versions match your search.')).toBeInTheDocument();
      expect(list).toHaveBeenNthCalledWith(2, { page: 1, pageSize: 20, search: '1.98' });
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    } finally {
      unmount();
      onlineManager.setOnline(true);
    }
  });

  // The installation default (#1069, D3, D5): its row carries a badge, its enable switch is
  // disabled with a tooltip naming TOFU_DEFAULT_VERSION, and it offers no delete, because the API
  // refuses both.
  it('marks the installation default and disables its switch with the reason', async () => {
    const user = userEvent.setup();
    const bundled: TerraformVersionResource = {
      ...customVersion,
      id: 'tv-bundled',
      attributes: { ...customVersion.attributes, version: '1.13.1', official: false },
    };
    vi.mocked(adminTerraformVersionsApi.list).mockResolvedValue({
      data: [customVersion, bundled],
      meta: {
        pagination: { 'current-page': 1, 'page-size': 20, 'total-pages': 1, 'total-count': 2 },
        'installation-default-version': '1.13.1',
      },
    });
    renderPage();

    const row = (await screen.findByText('1.13.1')).closest('tr') as HTMLElement;
    expect(within(row).getByText('Installation default')).toBeInTheDocument();
    const toggle = within(row).getByRole('switch');
    expect(toggle).toBeDisabled();
    expect(within(row).queryByRole('button', { name: 'Delete OpenTofu 1.13.1' })).not.toBeInTheDocument();
    await user.hover(within(row).getByTestId('installation-default-switch'));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('TOFU_DEFAULT_VERSION');

    const other = screen.getByText('1.99.0').closest('tr') as HTMLElement;
    expect(within(other).queryByText('Installation default')).not.toBeInTheDocument();
    expect(within(other).getByRole('switch')).toBeEnabled();
  });

  it('shows the install-wide subtitle and no organization default-version control', async () => {
    renderPage();

    expect(await screen.findByText('1.99.0')).toBeInTheDocument();
    expect(
      screen.getByText('Manage the OpenTofu versions available to every workspace on this installation.')
    ).toBeInTheDocument();
    expect(screen.queryByText('Organization Default Version')).not.toBeInTheDocument();
    expect(screen.queryByText('Org Default')).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Settings' })).toHaveAttribute('href', '/settings');
  });

  it('shows the not-found state and no versions when the admin route answers 404', async () => {
    vi.mocked(adminTerraformVersionsApi.list).mockRejectedValue(Object.assign(new Error('not found'), { status: 404 }));
    renderPage();

    expect(await screen.findByText('Page not found')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add OpenTofu Version/ })).not.toBeInTheDocument();
    expect(adminTerraformVersionsApi.list).toHaveBeenCalledTimes(1);
  });
});
