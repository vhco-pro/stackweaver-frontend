// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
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
