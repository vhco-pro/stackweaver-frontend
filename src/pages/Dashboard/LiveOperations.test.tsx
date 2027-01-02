// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { afterEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { dashboardApi, type DashboardOperation } from '@/api/client';
import { LiveOperations } from './LiveOperations';

afterEach(() => { vi.restoreAllMocks(); });

it('says that a confirmed apply waits for a launcher, as the totals count it', async () => {
  const apply = (name: string, queued: boolean): DashboardOperation => ({
    id: name, platform: 'terraform', organization_id: 'org-1', organization_name: 'acme', name,
    detail: 'plan-and-apply', status: 'applying', started_at: '2026-12-27T14:00:00Z', queued,
  });
  vi.spyOn(dashboardApi, 'getOperations').mockResolvedValue({ executions: [apply('waiting', true), apply('working', false)], truncated: false });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><LiveOperations /></MemoryRouter>
    </QueryClientProvider>,
  );

  const waiting = await screen.findByRole('link', { name: /waiting/ });
  expect(waiting).toHaveTextContent('waiting for a launcher');
  expect(waiting).toHaveTextContent(/pending/i);
  expect(waiting).not.toHaveTextContent(/applying/i);
  const working = screen.getByRole('link', { name: /working/ });
  expect(working).toHaveTextContent(/for \d+/);
  expect(working).toHaveTextContent(/applying/i);
});
