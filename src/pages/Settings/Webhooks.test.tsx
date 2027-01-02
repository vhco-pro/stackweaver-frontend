// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { pagedRoute } from '@/test/jsonapi-fetch';
import Webhooks from './Webhooks';

const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/api/client', () => ({ apiClient: { get } }));

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/settings/webhooks']}>
        <Routes>
          <Route path="/app/:orgName/settings/webhooks" element={<Webhooks />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const event = (repository: string, source?: string) => ({
  id: repository,
  type: 'webhook-events',
  attributes: {
    'event-type': 'push', provider: 'github', repository, branch: 'main', status: 'success',
    message: '', 'delivered-at': '2026-12-22T10:00:00Z', ...(source === undefined ? {} : { source }),
  },
});

describe('Webhooks deliveries', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('says why the deliveries did not load instead of showing none', async () => {
    get.mockRejectedValue(new Error('You do not have permission to manage VCS connections.'));
    renderPage();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not load webhook deliveries');
    expect(alert).toHaveTextContent('You do not have permission to manage VCS connections.');
    expect(screen.queryByText('No recent webhook deliveries')).not.toBeInTheDocument();
  });

  it('shows the empty state when there are none', async () => {
    get.mockResolvedValue({ data: [] });
    renderPage();
    expect(await screen.findByText('No recent webhook deliveries')).toBeInTheDocument();
  });

  it.each([
    { data: [event('acme/infra')], shown: 'acme/infra' },
    { data: [], shown: 'No recent webhook deliveries' },
  ])('keeps $shown visible and reports a failed refresh', async ({ data, shown }) => {
    get.mockResolvedValueOnce({ data });
    renderPage();
    expect(await screen.findByText(shown)).toBeInTheDocument();

    get.mockRejectedValueOnce(new Error('The API is restarting.'));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not refresh webhook deliveries');
    expect(screen.getByRole('alert')).toHaveTextContent('The API is restarting.');
    expect(screen.getByText(shown)).toBeInTheDocument();

    get.mockResolvedValueOnce({ data });
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => { expect(screen.queryByRole('alert')).not.toBeInTheDocument(); });
  });

  it('pages to the 21st delivery and refreshes the selected page', async () => {
    const deliveries = Array.from({ length: 21 }, (_, index) => event(`acme/delivery-${index + 1}`));
    const page = pagedRoute(deliveries, 50);
    get.mockImplementation((path: string) => Promise.resolve(page(undefined, new URL(path, 'https://test.invalid').searchParams).body));
    renderPage();
    expect(await screen.findByText('acme/delivery-1')).toBeVisible();
    expect(screen.queryByText('acme/delivery-21')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('acme/delivery-21')).toBeVisible();
    await waitFor(() => { expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled(); });
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(new URL(String(get.mock.lastCall?.[0]), 'https://test.invalid').searchParams.get('page[number]')).toBe('2');
    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    expect(await screen.findByText('acme/delivery-1')).toBeVisible();
  });

  // #1382, AC-13. A webhook delivery, and an event from an API that does not say, carry no mark.
  it('marks only the events a poll found', async () => {
    get.mockResolvedValue({ data: [event('acme/polled', 'poll'), event('acme/delivered', 'webhook'), event('acme/unsaid')] });
    renderPage();
    const row = async (repository: string) => within((await screen.findByText(repository)).closest('tr')!);
    expect((await row('acme/polled')).getByText('Polled')).toBeInTheDocument();
    expect((await row('acme/delivered')).queryByText('Polled')).not.toBeInTheDocument();
    expect((await row('acme/unsaid')).queryByText('Polled')).not.toBeInTheDocument();
  });
  it('explains unreadable files only on unknown comparisons', async () => {
    const failed = event('acme/failed-comparison', 'poll');
    const unfiltered = event('acme/no-filter', 'poll');
    get.mockResolvedValue({ data: [
      { ...failed, attributes: { ...failed.attributes, provider: 'git', 'comparison-result': 'unknown', 'comparison-reason': 'timeout' } },
      { ...unfiltered, attributes: { ...unfiltered.attributes, provider: 'git', 'comparison-result': 'not_needed' } },
      event('acme/old-api'),
    ] });
    renderPage();
    const row = async (repository: string) => within((await screen.findByText(repository)).closest('tr')!);
    expect((await row('acme/failed-comparison')).getByText('The changed files could not be read (the comparison timed out), so path filters were not applied.')).toBeVisible();
    expect((await row('acme/no-filter')).queryByText(/path filters were not applied/)).toBeNull();
    expect((await row('acme/old-api')).queryByText(/path filters were not applied/)).toBeNull();
  });

});
