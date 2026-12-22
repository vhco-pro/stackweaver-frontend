// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Webhooks from './Webhooks';

const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/api/client', () => ({ apiClient: { get } }));

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/settings/webhooks']}>
        <Routes>
          <Route path="/app/:orgName/settings/webhooks" element={<Webhooks />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Webhooks deliveries', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('says why the deliveries did not load instead of showing none', async () => {
    get.mockRejectedValue(new Error('You do not have permission to manage VCS connections.'));
    renderPage();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not load webhook deliveries');
    expect(alert).toHaveTextContent('You do not have permission to manage VCS connections.');
    expect(screen.queryByText('No recent webhook deliveries')).not.toBeInTheDocument();
  });

  it('shows the empty state when there are none', async () => {
    get.mockResolvedValue({ data: [] });
    renderPage();
    expect(await screen.findByText('No recent webhook deliveries')).toBeInTheDocument();
  });
});
