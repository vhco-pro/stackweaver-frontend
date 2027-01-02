// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { analyticsApi, type Analytics } from '@/api/client';
import { useAnalytics } from './useAnalytics';

it('fetches month-to-date analytics when returning with a later window end', async () => {
  const firstEnd = '2026-12-29T10:00:00.000Z';
  const secondEnd = '2026-12-29T10:01:00.000Z';
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    const params = new URL(url, 'https://stackweaver.example').searchParams;
    return Promise.resolve(Response.json({
      data: {
        type: 'analytics',
        attributes: { window: { since: params.get('since'), until: params.get('until'), days: 28 } },
      },
    }));
  }));
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(new Date('2026-12-29T10:00:55Z'));
    const first = renderHook(() => useAnalytics('acme', 'mtd'), { wrapper });
    await waitFor(() => { expect(first.result.current.data?.window.until).toBe(firstEnd); });
    first.unmount();

    vi.setSystemTime(new Date('2026-12-29T10:01:05Z'));
    const second = renderHook(() => useAnalytics('acme', 'mtd'), { wrapper });
    await waitFor(() => { expect(second.result.current.data?.window.until).toBe(secondEnd); });
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    client.clear();
  }
});

it.each([
  ['2027-01-01T00:00:00.000Z', '2027-01-01T00:00:00.001Z'],
  ['2027-01-01T00:00:30.000Z', '2027-01-01T00:00:30.000Z'],
])('sends a positive month-to-date window at %s', async (now, until) => {
  const since = '2027-01-01T00:00:00.000Z';
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const fetchAnalytics = vi.fn<(url: string) => Promise<Response>>(() => Promise.resolve(Response.json({
    data: { type: 'analytics', attributes: { window: { since, until, days: 0 }, runs: { total: 0 } } },
  })));
  vi.stubGlobal('fetch', fetchAnalytics);
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(new Date(now));
    const { result } = renderHook(() => useAnalytics('acme', 'mtd'), { wrapper });
    await waitFor(() => { expect(result.current.data?.runs.total).toBe(0); });
    const [url] = fetchAnalytics.mock.calls[0];
    const params = new URL(url, 'https://stackweaver.example').searchParams;
    expect(params.get('since')).toBe(since);
    expect(params.get('until')).toBe(until);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    client.clear();
  }
});

it('refreshes month-to-date results with the new UTC month while the page stays mounted', async () => {
  const firstLoad = new Date('2026-12-31T23:59:00Z');
  const refresh = new Date('2027-01-01T00:02:00Z');
  const newRunAt = new Date('2027-01-01T00:01:00Z');

  const get = vi.spyOn(analyticsApi, 'getForOrganization').mockImplementation((_org, since, until) => {
    const total = since <= newRunAt && newRunAt < until ? 1 : 0;
    const empty: Analytics['runs'] = {
      total: 0, succeeded: 0, failed: 0, running: 0, pending: 0, canceled: 0,
      success_rate: null, avg_duration_seconds: 0, p95_duration_seconds: 0, duration_samples: 0,
      previous: { total: 0, succeeded: 0, failed: 0, success_rate: null, avg_duration_seconds: 0 },
    };
    return Promise.resolve({
      window: { since: since.toISOString(), until: until.toISOString(), days: 0 },
      runs: { ...empty, total, pending: total },
      ansible_jobs: empty,
      daily: [],
      top_workspaces: [],
      top_templates: [],
      activity: { total: 0, by_action: [], by_resource_type: [] },
      resources: { projects: 1, workspaces: 1, playbooks: 0, job_templates: 0, inventories: 0 },
      recent_failures: [],
      running_now: { runs: 0, jobs: 0, total: 0 },
    });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(firstLoad);
  const { result, unmount } = renderHook(() => useAnalytics('acme', 'mtd'), { wrapper });
  try {
    await waitFor(() => {
      expect(result.current.data?.runs.total).toBe(0);
    });

    vi.setSystemTime(refresh);
    await act(async () => {
      await result.current.refetch();
    });
    expect(get).toHaveBeenLastCalledWith('acme', new Date('2027-01-01T00:00:00Z'), refresh);
    await waitFor(() => {
      expect(result.current.data?.runs.total).toBe(1);
      expect(result.current.window?.until).toEqual(refresh);
    });
  } finally {
    unmount();
    vi.useRealTimers();
    get.mockRestore();
    client.clear();
  }
});
