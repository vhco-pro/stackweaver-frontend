// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { runsApi } from '@/api/client';
import { ProviderLockPanel } from './ProviderLockPanel';

vi.mock('@/api/client', () => ({ platformSettingsApi: { get: vi.fn() }, runsApi: { getProviderLock: vi.fn() } }));

async function mount(enabled = true) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(['platformSettings'], { deployment: enabled ? { provider_lock_mode_default: 'readonly' } : {} });
  render(<QueryClientProvider client={client}><ProviderLockPanel runId="run-1" /></QueryClientProvider>);
  if (enabled) await userEvent.click(screen.getByRole('button', { name: 'Providers' }));
}

beforeEach(() => { vi.clearAllMocks(); });

it('does not request a record on an older API', async () => {
  await mount(false);
  expect(screen.queryByText('Providers')).toBeNull();
  expect(runsApi.getProviderLock).not.toHaveBeenCalled();
});

it('shows loading and an empty record', async () => {
  let resolve!: (value: null) => void;
  vi.mocked(runsApi.getProviderLock).mockReturnValue(new Promise(done => { resolve = done; }));
  await mount();
  expect(screen.getByText('Loading providers')).toBeInTheDocument();
  resolve(null);
  expect(await screen.findByText('No provider lock record for this run.')).toBeInTheDocument();
});

it('retries and shows the reported provider and its hashes', async () => {
  vi.mocked(runsApi.getProviderLock).mockRejectedValueOnce(new Error('unavailable')).mockResolvedValueOnce({
    mode: 'readonly', level: 'organization', plan: {
      covered: false, providers: [{ 'source-address': 'example/test', version: '1.0.0', 'configured-source': 'cache', hashes: ['zh:abcd'], installed: false, 'in-committed-lock': false }],
    }, apply: null,
  });
  await mount();
  await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('example/test')).toBeInTheDocument();
  expect(screen.getByText('Not in the committed lock file')).toBeInTheDocument();
  expect(screen.getByText('Not installed')).toBeInTheDocument();
  await userEvent.click(screen.getByText('Hashes'));
  await waitFor(() => { expect(screen.getByText('zh:abcd')).toBeVisible(); });
});

it('shows unknown coverage when initialization fails before reporting providers', async () => {
  vi.mocked(runsApi.getProviderLock).mockResolvedValueOnce({
    mode: 'readonly', level: 'organization', plan: { covered: null, providers: [] }, apply: null,
  });
  await mount();
  expect(await screen.findByText('Provider lock coverage is unknown.')).toBeInTheDocument();
});
