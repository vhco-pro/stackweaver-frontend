// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Usage from './Usage';

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const page = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/settings/usage']}>
        <Routes>
          <Route path="/app/:orgName/settings/usage" element={<Usage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...page, client };
}

function summary(month: string, hostedMinutes: number) {
  return Response.json({
    data: {
      type: 'usage-summaries',
      id: 'acme-id',
      attributes: {
        month,
        'organization-name': 'acme',
        'member-count': 14,
        hosted: { runs: 2, jobs: 3, syncs: 4, seconds: 200, minutes: hostedMinutes },
        own: { runs: 6, jobs: 7, syncs: 8, seconds: 500, minutes: 9 },
      },
    },
  });
}

describe('Organization usage', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows both capacities and members and reads the selected UTC month', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(summary('2026-01', 5))
      .mockResolvedValueOnce(summary('2025-12', 12));
    vi.stubGlobal('fetch', fetch);
    const user = userEvent.setup();
    renderPage();

    const hosted = await screen.findByRole('row', { name: /^Hosted/ });
    expect(screen.getByRole('heading', { name: 'Usage' })).toBeInTheDocument();
    const own = screen.getByRole('row', { name: /^Own launchers/ });
    expect(within(hosted).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['2', '3', '4', '5']);
    expect(within(own).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['6', '7', '8', '9']);
    expect(screen.getByText('Current members', { exact: true }).parentElement).toHaveTextContent('14');
    expect(fetch).toHaveBeenNthCalledWith(1, expect.stringMatching(/\/organizations\/acme\/usage$/), expect.anything());

    await user.click(screen.getByRole('combobox', { name: 'Month (UTC)' }));
    // The page names months in the reader's language, and a test runs in that of its host.
    const december = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date('2025-12-01T00:00:00Z'));
    await user.click(await screen.findByRole('option', { name: december }));

    await waitFor(() => {
      expect(fetch).toHaveBeenNthCalledWith(2, expect.stringMatching(/\/organizations\/acme\/usage\?month=2025-12$/), expect.anything());
    });
    expect(within(await screen.findByRole('row', { name: /^Hosted/ })).getByText('12')).toBeInTheDocument();
  });

  it('renders nothing after an older API answers 404', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('404 page not found', { status: 404 }));
    vi.stubGlobal('fetch', fetch);
    const { client, container } = renderPage();

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(client.isFetching()).toBe(0);
      expect(container).toBeEmptyDOMElement();
    });
  });
});
