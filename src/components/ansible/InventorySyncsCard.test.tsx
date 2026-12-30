// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The Syncs card shows a canceled history row and names the rows of a deleted source by the name the
// row recorded (#1166, AC-12).

import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ansibleInventorySyncsApi } from '@/api/ansible';
import { InventorySyncsCard } from './InventorySyncsCard';

vi.mock('@/api/ansible', () => ({
  ansibleInventorySyncsApi: {
    list: vi.fn(() =>
      Promise.resolve({
        data: [
          {
            id: 'run-1',
            attributes: {
              status: 'canceled', 'triggered-by': 'manual', 'hosts-discovered': 0, 'groups-discovered': 0,
              'source-name': 'deleted-cloud', error: 'canceled: the inventory source was deleted',
              'created-at': '2026-12-05T10:00:00Z',
            },
          },
          {
            id: 'run-2',
            attributes: { status: 'successful', commit: '4f2c9e1a7b3d5e8f0a1b2c3d4e5f6a7b8c9d0e1f', 'triggered-by': 'schedule', 'hosts-discovered': 3, 'groups-discovered': 1, 'created-at': '2026-12-05T09:00:00Z' },
          },
        ],
      }),
    ),
    get: vi.fn(() =>
      Promise.resolve({
        data: {
          id: 'run-2',
          attributes: {
            status: 'successful', output: 'Discovered 3 hosts',
            submodules: [{ path: 'group_vars', repository: 'github.com/acme/vars', commit: '4f2c9e1a7b3d5e8f0a1b2c3d4e5f6a7b8c9d0e1f' }],
            'lfs-pointer-count': 1,
          },
        },
      }),
    ),
  },
}));

describe('InventorySyncsCard', () => {
  it('shows a canceled row under the deleted source name', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <InventorySyncsCard inventoryId="inv-1" />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Canceled')).toBeInTheDocument();
    expect(screen.getByText('deleted-cloud')).toBeInTheDocument();
    expect(screen.getByText('Inventory file')).toBeInTheDocument();
  });

  it('counts one host in the singular', async () => {
    vi.mocked(ansibleInventorySyncsApi.list).mockResolvedValueOnce({
      data: [{ id: 'run-3', type: 'inventory-syncs', attributes: { status: 'successful', 'hosts-discovered': 1, 'created-at': '2026-12-05T10:00:00Z' } }],
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <InventorySyncsCard inventoryId="inv-1" />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('1 host')).toBeInTheDocument();
  });

  it('shows the commit an applied file sync brought, and none on a row without one', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <InventorySyncsCard inventoryId="inv-1" />
      </QueryClientProvider>,
    );
    const row = await screen.findByTestId('inventory-sync-run-2');
    expect(within(row).getByText('4f2c9e1')).toHaveAttribute('title', '4f2c9e1a7b3d5e8f0a1b2c3d4e5f6a7b8c9d0e1f');
    expect(screen.getByText('deleted-cloud').closest('button')?.querySelector('[title]')).toBeNull();
  });

  it("shows the submodules and Git LFS pointers of the sync's own clone (#1628, AC-09)", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <InventorySyncsCard inventoryId="inv-1" />
      </QueryClientProvider>,
    );
    await userEvent.setup().click(await screen.findByText('Inventory file'));
    expect(await screen.findByText('Submodules: 1')).toBeInTheDocument();
    expect(screen.getByText('group_vars')).toBeInTheDocument();
    expect(screen.getByText('github.com/acme/vars')).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).getByText('4f2c9e1')).toHaveAttribute('title', '4f2c9e1a7b3d5e8f0a1b2c3d4e5f6a7b8c9d0e1f');
    expect(screen.getByText(/^1 file is a Git LFS pointer\./)).toBeInTheDocument();
  });
});

it('shows the queued image pull beside the attempt that ended', async () => {
  const wait = 'Waiting for image registry.example.test/platform/runner:1: registry not reachable';
  const response = {
    data: [{
      id: 'previous-attempt',
      type: 'inventory-syncs',
      attributes: { status: 'failed', 'source-name': 'Cloud inventory' },
    }],
    meta: { 'image-pull-waits': [wait] },
  };
  vi.mocked(ansibleInventorySyncsApi.list).mockResolvedValueOnce(response);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <InventorySyncsCard inventoryId="inventory-1" />
    </QueryClientProvider>,
  );

  expect(await screen.findByText('Failed')).toBeVisible();
  expect(screen.getByText(wait)).toBeVisible();
});
