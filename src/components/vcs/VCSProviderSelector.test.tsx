// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { vcsConnectionsApi } from '@/api/client';
import { VCSProviderSelector } from './VCSProviderSelector';

it('gives Connect to a different VCS a 44px minimum height on phones', async () => {
  vi.spyOn(vcsConnectionsApi, 'list').mockResolvedValue([]);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <VCSProviderSelector orgName="acme" onConnectionSelect={vi.fn()} />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  expect(await screen.findByRole('button', { name: 'Connect to a different VCS' })).toHaveClass('max-sm:min-h-11');
});
