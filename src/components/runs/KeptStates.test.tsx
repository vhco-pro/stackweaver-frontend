// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { keptStatesApi, type KeptState } from '@/api/client';
import { KeptStateRow } from './KeptStates';

vi.mock('@/api/client', () => ({ keptStatesApi: { list: vi.fn(), download: vi.fn(), delete: vi.fn() } }));

const kept: KeptState = { id: 'kst-1', run_id: 'run-1', attempt: 1, sequence: 2, final: true, reason: 'late', size: 1024, kept_at: '2027-01-01T10:00:00Z' };

const renderRow = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><KeptStateRow workspaceId="ws-1" runsPath="/runs" /></MemoryRouter>
  </QueryClientProvider>,
);

it('shows kept states on the workspace page as one closed row with the run they come from', async () => {
  vi.mocked(keptStatesApi.list).mockResolvedValue([kept]);
  renderRow();
  const row = await screen.findByTestId('kept-state-row');
  expect(row).not.toHaveAttribute('open');
  expect(row).toHaveTextContent('An apply left a state that did not become current');
  expect(row.querySelector('a')).toHaveAttribute('href', '/runs/run-1');
});

it('shows nothing without a kept state', async () => {
  vi.mocked(keptStatesApi.list).mockResolvedValue([]);
  renderRow();
  await waitFor(() => { expect(keptStatesApi.list).toHaveBeenCalled(); });
  expect(screen.queryByTestId('kept-state-row')).not.toBeInTheDocument();
});
