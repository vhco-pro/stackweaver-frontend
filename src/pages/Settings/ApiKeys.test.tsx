// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The expiry a person types reaches the API: the end of the day they chose, where they are, and no
// key at all when the date cannot be read or has passed (FDC-03, FDC-49).

import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { organizationsApi, projectsApi, settingsApi } from '@/api/client';
import ApiKeys from './ApiKeys';

vi.mock('@/api/client', () => ({
  settingsApi: { listApiKeys: vi.fn(), createApiKey: vi.fn(), deleteApiKey: vi.fn() },
  organizationsApi: { list: vi.fn() },
  projectsApi: { list: vi.fn() },
}));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  vi.mocked(settingsApi.listApiKeys).mockResolvedValue([]);
  vi.mocked(settingsApi.createApiKey).mockRejectedValue(new Error('stop here'));
  vi.mocked(organizationsApi.list).mockResolvedValue({ data: [{ id: 'acme', name: 'acme', external_id: 'org-1' }] } as never);
  vi.mocked(projectsApi.list).mockResolvedValue({ data: [] } as never);
});

async function submit(date: string) {
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/app/acme/settings/api-keys']}>
        <Routes><Route path="/app/:orgName/settings/api-keys" element={<ApiKeys />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await user.click((await screen.findAllByRole('button', { name: /Create.*Key/ }))[0]);
  await user.type(screen.getByLabelText('Key Name'), 'ci');
  await user.click(screen.getAllByRole('checkbox')[0]);
  await user.type(screen.getByLabelText(/Expiry Date/), `${date}{Enter}`);
}

it('sends the end of the typed day', { timeout: 15_000 }, async () => {
  await submit('2099-01-31');
  await waitFor(() => { expect(settingsApi.createApiKey).toHaveBeenCalledTimes(1); });
  expect(vi.mocked(settingsApi.createApiKey).mock.calls[0][0]).toMatchObject({ name: 'ci', expires_at: new Date(2099, 0, 31, 23, 59, 59, 999).toISOString() });
});

it.each(['next friday', '2020-01-31'])('creates no key for %s', { timeout: 15_000 }, async (date) => {
  await submit(date);
  expect(screen.getByLabelText<HTMLInputElement>(/Expiry Date/).validity.valid).toBe(false);
  expect(settingsApi.createApiKey).not.toHaveBeenCalled();
});
