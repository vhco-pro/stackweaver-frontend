// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { dashboardApi } from '@/api/client';
import { dashboardStats, orgStats } from './dashboard.fixtures';
import { dashboardStatsQuery, useDashboardStats } from './useDashboardData';

afterEach(() => { vi.restoreAllMocks(); });

// A deletion, launch, decision or sync on another page changes the counts without telling the
// dashboard, so opening it reads them again even when the cached counts are still fresh.
it('reads the counts again when the dashboard opens with fresh counts cached', async () => {
  let pending = 1;
  const getStats = vi.spyOn(dashboardApi, 'getStats').mockImplementation(() => Promise.resolve({
    data: dashboardStats({ organizations: [orgStats({ awaiting_approval: pending })] }),
  }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;

  await client.fetchQuery(dashboardStatsQuery);
  expect(getStats).toHaveBeenCalledTimes(1);
  pending = 0;

  const { result } = renderHook(() => useDashboardStats(), { wrapper });
  await waitFor(() => { expect(result.current.data?.organizations?.[0]?.awaiting_approval).toBe(0); });
  expect(getStats).toHaveBeenCalledTimes(2);
});
