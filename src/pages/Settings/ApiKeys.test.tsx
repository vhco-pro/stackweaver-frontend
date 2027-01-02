// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The expiry a person types reaches the API: the end of the day they chose, where they are, and no
// key at all when the date cannot be read or has passed (FDC-03, FDC-49).

import { beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { organizationsApi, projectsApi, settingsApi, type ApiKey } from '@/api/client';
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

function renderSettings() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000, refetchOnWindowFocus: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/app/acme/settings/api-keys']}>
        <Routes><Route path="/app/:orgName/settings/api-keys" element={<ApiKeys />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return queryClient;
}

async function submit(date: string) {
  const user = userEvent.setup();
  renderSettings();
  await user.click((await screen.findAllByRole('button', { name: /Create.*Key/ }))[0]);
  await user.type(screen.getByLabelText('Key Name'), 'ci');
  await user.click(screen.getAllByRole('checkbox')[0]);
  await user.type(screen.getByLabelText(/Expiry Date/), `${date}{Enter}`);
}

it('sends the end of the typed day in a time zone west of UTC', { timeout: 15_000 }, async () => {
  vi.stubEnv('TZ', 'America/New_York');
  onTestFinished(() => { vi.unstubAllEnvs(); });
  await submit('2099-01-31');
  await waitFor(() => { expect(settingsApi.createApiKey).toHaveBeenCalledTimes(1); });
  expect(vi.mocked(settingsApi.createApiKey).mock.calls[0][0]).toMatchObject({ name: 'ci', expires_at: '2099-02-01T04:59:59.999Z' });
});

it.each(['next friday', '2020-01-31'])('creates no key for %s', { timeout: 15_000 }, async (date) => {
  await submit(date);
  expect(screen.getByLabelText<HTMLInputElement>(/Expiry Date/).validity.valid).toBe(false);
  expect(settingsApi.createApiKey).not.toHaveBeenCalled();
});

// The API answers the keys of every organization the person is in (FDC-51).
it('lists the keys of this organization only', async () => {
  const key = (name: string, organization_id?: string) => ({ id: name, name, organization_id, scopes: [], created_at: '2026-01-01T00:00:00Z' });
  vi.mocked(settingsApi.listApiKeys).mockResolvedValue([key('ours', 'org-1'), key('theirs', 'org-2'), key('unbound')] as never);
  renderSettings();
  expect(await screen.findByText('ours')).toBeInTheDocument();
  expect(screen.getByText('unbound')).toBeInTheDocument();
  expect(screen.queryByText('theirs')).not.toBeInTheDocument();
});

it.each([500, 403])('handles an API key refresh answered with %i', { timeout: 15_000 }, async (status) => {
  const key: ApiKey = {
    id: 'key-1', name: 'release key', key_prefix: 'sw-example', organization_id: 'org-1',
    scopes: [], created_at: '2026-01-01T00:00:00Z',
  };
  vi.mocked(settingsApi.listApiKeys).mockResolvedValue([key]);
  const queryClient = renderSettings();
  const user = userEvent.setup();
  expect(await screen.findByRole('heading', { name: key.name })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Create API Key' }));
  await user.type(screen.getByLabelText('Key Name'), 'draft');

  vi.mocked(settingsApi.listApiKeys).mockRejectedValueOnce(Object.assign(new Error('read refused'), { status }));
  await act(() => queryClient.invalidateQueries({ queryKey: ['apiKeys'] }));
  const error = await screen.findByRole('alert');
  if (status === 403) {
    expect(error).toHaveTextContent('Could not load API keys');
    expect(screen.queryByRole('heading', { name: key.name })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Key Name')).not.toBeInTheDocument();
  } else {
    expect(screen.getByRole('heading', { name: key.name })).toBeVisible();
    expect(screen.getByLabelText('Key Name')).toHaveValue('draft');
    expect(error).toHaveTextContent('Could not refresh API keys');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => { expect(screen.queryByRole('alert')).not.toBeInTheDocument(); });
    expect(screen.getByLabelText('Key Name')).toHaveValue('draft');
  }
});

const ciKey: ApiKey = {
  id: 'key-1', name: 'ci', key_prefix: 'example', organization_id: 'org-1',
  scopes: [], created_at: '2026-01-01T00:00:00Z',
};

it('refreshes last used when the API Keys window regains focus', async () => {
  vi.mocked(settingsApi.listApiKeys).mockResolvedValue([ciKey]);
  renderSettings();
  expect(await screen.findByText('Last used: Never')).toBeVisible();

  vi.mocked(settingsApi.listApiKeys).mockResolvedValue([{ ...ciKey, last_used_at: new Date().toISOString() }]);
  act(() => { window.dispatchEvent(new Event('focus')); });
  expect(await screen.findByText('Last used: just now')).toBeVisible();
});

it('clears the revealed API key after deleting it', async () => {
  vi.mocked(settingsApi.createApiKey).mockImplementation(() => {
    vi.mocked(settingsApi.listApiKeys).mockResolvedValue([ciKey]);
    return Promise.resolve({ ...ciKey, key: 'tfe-new-api-key' });
  });
  vi.mocked(settingsApi.deleteApiKey).mockImplementation(() => {
    vi.mocked(settingsApi.listApiKeys).mockResolvedValue([]);
    return Promise.resolve();
  });
  await submit('2099-01-31');
  const user = userEvent.setup();
  expect(await screen.findByText('tfe-new-api-key')).toBeVisible();
  await user.click(await screen.findByRole('button', { name: 'Delete API key ci' }));
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
  await waitFor(() => { expect(screen.queryByRole('button', { name: 'Delete API key ci' })).not.toBeInTheDocument(); });
  expect(screen.queryByRole('button', { name: 'Copy' })).not.toBeInTheDocument();
  expect(screen.queryByText('tfe-new-api-key')).not.toBeInTheDocument();
});
