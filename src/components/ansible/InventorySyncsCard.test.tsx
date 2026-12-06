// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// The Syncs card shows a canceled history row and names the rows of a deleted source by the name the
// row recorded (#1166, AC-12).

import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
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
            attributes: { status: 'successful', 'triggered-by': 'schedule', 'hosts-discovered': 3, 'groups-discovered': 1, 'created-at': '2026-12-05T09:00:00Z' },
          },
        ],
      }),
    ),
    get: vi.fn(),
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
    expect(await screen.findByText('canceled')).toBeInTheDocument();
    expect(screen.getByText('deleted-cloud')).toBeInTheDocument();
    expect(screen.getByText('Inventory file')).toBeInTheDocument();
  });
});
