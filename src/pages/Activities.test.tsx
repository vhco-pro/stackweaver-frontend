// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { activitiesApi } from '@/api/client';
import Activities from './Activities';

vi.mock('@/api/client', () => ({ activitiesApi: { list: vi.fn() } }));

it('retries the first and next activity pages and keeps the first page visible', async () => {
  function page(number: number, name: string, next: number | null) {
    return {
      data: [{ id: String(number), type: 'activities', attributes: {
        action: 'create', resource_type: 'workspace', created_at: '2026-12-27T09:00:00Z',
        details: { resource_name: name },
      } }],
      meta: { pagination: {
        'current-page': number, 'page-size': 50, 'prev-page': number > 1 ? number - 1 : null,
        'next-page': next, 'total-pages': 2, 'total-count': 2,
      } },
    };
  }
  vi.mocked(activitiesApi.list)
    .mockRejectedValueOnce(new Error('Unavailable'))
    .mockResolvedValueOnce(page(1, 'first workspace', 2))
    .mockRejectedValueOnce(new Error('Unavailable'))
    .mockResolvedValueOnce(page(2, 'second workspace', null));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  render(<QueryClientProvider client={client}><Activities /></QueryClientProvider>);
  const firstError = await screen.findByRole('alert');
  expect(screen.queryByText('No activities found')).not.toBeInTheDocument();
  await user.click(within(firstError).getByRole('button', { name: 'Try again' }));
  const first = await screen.findByText(/first workspace/);

  await user.click(screen.getByRole('button', { name: 'Load More' }));
  const nextError = await screen.findByRole('alert');
  expect(first).toBeVisible();
  await user.click(within(nextError).getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText(/second workspace/)).toBeVisible();
  expect(first).toBeVisible();
  expect(activitiesApi.list).toHaveBeenLastCalledWith({ page: 2, pageSize: 50 });
});
