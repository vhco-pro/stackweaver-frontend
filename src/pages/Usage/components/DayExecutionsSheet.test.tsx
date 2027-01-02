// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { analyticsApi } from '@/api/client';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { DayExecutionsSheet } from './DayExecutionsSheet';

afterEach(() => {
  vi.restoreAllMocks();
});

it('gives both execution group toggles a 44px minimum height on phones', async () => {
  const date = '2026-12-27';
  const created_at = `${date}T12:00:00Z`;
  vi.spyOn(analyticsApi, 'getExecutions').mockResolvedValue({
    executions: [
      { id: 'run-1', platform: 'terraform', name: 'Plan', detail: '', status: 'applied', outcome: 'succeeded', created_at },
      { id: 'job-1', platform: 'ansible', name: 'Deploy', detail: '', status: 'successful', outcome: 'succeeded', created_at },
    ],
    count: 2,
    truncated: false,
  });

  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <ThemeProvider>
          <DayExecutionsSheet
            selection={{ date, counts: { succeeded: 2, failed: 0, other: 0 } }}
            orgName="acme"
            window={{ since: new Date(date), until: new Date('2026-12-28') }}
            onOpenChange={vi.fn()}
          />
        </ThemeProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );

  expect(await screen.findByRole('button', { name: /OpenTofu/ })).toHaveClass('max-sm:min-h-11');
  expect(screen.getByRole('button', { name: /Ansible/ })).toHaveClass('max-sm:min-h-11');
});

it('reloads a day when the chart window changes its boundary', async () => {
  const date = '2026-12-27';
  const executions = vi.spyOn(analyticsApi, 'getExecutions')
    .mockResolvedValueOnce({ executions: [], count: 0, truncated: false })
    .mockResolvedValueOnce({
      executions: [{
        id: 'job-1', platform: 'ansible', name: 'Morning deploy', detail: '', status: 'successful',
        outcome: 'succeeded', created_at: `${date}T08:00:00Z`,
      }],
      count: 1,
      truncated: false,
    });
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } });
  const view = (since: string) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ThemeProvider>
          <DayExecutionsSheet
            selection={{ date, counts: { succeeded: 1, failed: 0, other: 0 } }}
            orgName="acme"
            window={{ since: new Date(since), until: new Date('2026-12-28') }}
            onOpenChange={vi.fn()}
          />
        </ThemeProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
  const rendered = render(view(`${date}T12:00:00Z`));
  await waitFor(() => { expect(executions).toHaveBeenCalledTimes(1); });
  rendered.rerender(view(date));
  await waitFor(() => { expect(executions).toHaveBeenCalledTimes(2); });
});

it('loads the executions for the refreshed bounds when reopening the same day', async () => {
  const date = '2026-12-27';
  const since = new Date(`${date}T00:00:00Z`);
  const firstUntil = new Date(`${date}T12:00:00Z`);
  const nextUntil = new Date(`${date}T12:05:00Z`);
  const firstRun = {
    id: 'run-1', platform: 'terraform', name: 'First plan', detail: '', status: 'applied', outcome: 'succeeded',
    created_at: `${date}T11:00:00Z`,
  } as const;
  const nextRun = { ...firstRun, id: 'run-2', name: 'New plan', created_at: `${date}T12:01:00Z` };
  vi.spyOn(analyticsApi, 'getExecutions').mockImplementation((_org, bounds) => {
    const executions = [firstRun, nextRun].filter(run => new Date(run.created_at) < bounds.until);
    return Promise.resolve({ executions, count: executions.length, truncated: false });
  });

  const client = new QueryClient();
  const onOpenChange = vi.fn();
  const sheet = (count: number | null, until: Date) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ThemeProvider>
          <DayExecutionsSheet
            selection={count === null ? null : { date, counts: { succeeded: count, failed: 0, other: 0 } }}
            orgName="acme"
            window={{ since, until }}
            onOpenChange={onOpenChange}
          />
        </ThemeProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );

  const { rerender } = render(sheet(1, firstUntil));
  expect(await screen.findByText('1 execution')).toBeInTheDocument();
  rerender(sheet(null, nextUntil));
  rerender(sheet(2, nextUntil));

  expect(await screen.findByText('2 executions')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /New plan/ })).toBeInTheDocument();
});

it('shows UTC execution times across the local date boundary', async () => {
  vi.spyOn(Date.prototype, 'toLocaleTimeString').mockImplementation(function (this: Date, _locale, options) {
    return new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Los_Angeles', ...options }).format(this);
  });
  const date = '2027-01-03';
  const earlyRun = {
    id: 'early', platform: 'terraform', name: 'Early plan', detail: '', status: 'applied',
    outcome: 'succeeded', created_at: `${date}T00:30:00Z`,
  } as const;
  const lateRun = { ...earlyRun, id: 'late', name: 'Late plan', created_at: `${date}T23:30:00Z` };
  vi.spyOn(analyticsApi, 'getExecutions').mockResolvedValue({
    executions: [lateRun, earlyRun], count: 2, truncated: false,
  });

  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <ThemeProvider>
          <DayExecutionsSheet
            selection={{ date, counts: { succeeded: 2, failed: 0, other: 0 } }}
            orgName="acme"
            window={{ since: new Date(date), until: new Date('2027-01-04') }}
            onOpenChange={vi.fn()}
          />
        </ThemeProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );

  expect(await screen.findByRole('link', { name: /Late plan/ })).toHaveTextContent('23:30 UTC');
  expect(screen.getByRole('link', { name: /Early plan/ })).toHaveTextContent('00:30 UTC');
});
