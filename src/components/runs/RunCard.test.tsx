// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it } from 'vitest';
import type { Run } from '@/api/client';
import { getRunFromJsonApi } from '@/utils/jsonapi';
import { RunCard } from './RunCard';

it('shows a queued badge only before the run starts', () => {
  const run = getRunFromJsonApi({
    id: 'run-second', type: 'runs',
    attributes: { status: 'pending', operation: 'plan-and-apply', 'position-in-queue': 1 },
  });
  const client = new QueryClient();
  const view = (value: Run) => (
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <RunCard run={value} formatTimeAgo={() => 'now'} getRunStatusBadge={() => value.status}
          orgName="test" workspaceName="infra" listSearch="" />
      </QueryClientProvider>
    </MemoryRouter>
  );

  const { rerender } = render(view(run));
  expect(screen.getByText('Queued (1)')).toBeVisible();
  expect(screen.queryByText('pending')).toBeNull();

  rerender(view({ ...run, status: 'planning' }));
  expect(screen.queryByText('Queued (1)')).toBeNull();
  expect(screen.getByText('planning')).toBeVisible();
});
