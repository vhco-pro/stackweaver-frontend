// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { analyticsApi } from '@/api/client';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { DayExecutionsSheet } from './DayExecutionsSheet';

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
