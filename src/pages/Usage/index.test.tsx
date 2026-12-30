// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import type { Analytics } from '@/api/client';
import { ThemeProvider } from '@/contexts/ThemeContext';
import Usage from './index';

vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ organizations: [], loading: false }),
}));

function analyticsResponse(total: number) {
  const outcome = {
    total, succeeded: 0, failed: 0, running: 0, pending: total, canceled: 0,
    success_rate: null, avg_duration_seconds: 0, p95_duration_seconds: 0, duration_samples: 0,
    previous: { total: 0, succeeded: 0, failed: 0, success_rate: null, avg_duration_seconds: 0 },
  };
  const attributes: Analytics = {
    window: { since: '', until: '', days: 7 },
    runs: outcome,
    ansible_jobs: { ...outcome, total: 0, pending: 0 },
    daily: [],
    top_workspaces: [],
    top_templates: [],
    activity: { total: 0, by_action: [], by_resource_type: [] },
    resources: { projects: 0, workspaces: 0, playbooks: 0, job_templates: 0, inventories: 0 },
    recent_failures: [],
    running_now: { runs: 0, jobs: 0, total: 0 },
  };
  return Response.json({ data: { type: 'analytics', attributes } });
}

it('waits for a connection before showing counts for an uncached window', async () => {
  const user = userEvent.setup();
  const fetchAnalytics = vi.fn()
    .mockResolvedValueOnce(analyticsResponse(13))
    .mockResolvedValueOnce(analyticsResponse(0));
  vi.stubGlobal('fetch', fetchAnalytics);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { unmount } = render(
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <MemoryRouter initialEntries={['/app/acme/usage']}>
          <Routes>
            <Route path="/app/:orgName/usage" element={<Usage />} />
          </Routes>
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );

  try {
    expect(await screen.findByText('13')).toBeInTheDocument();
    act(() => { onlineManager.setOnline(false); });
    await user.click(screen.getByRole('button', { name: '7d' }));

    expect(fetchAnalytics).toHaveBeenCalledTimes(1);
    expect(screen.queryAllByText('0')).toHaveLength(0);
    expect(screen.getByRole('status')).toHaveTextContent('Waiting for a connection to load usage analytics');

    act(() => { onlineManager.setOnline(true); });
    expect(await screen.findByText('No executions in this period.')).toBeInTheDocument();
    expect(screen.getAllByText('0')).toHaveLength(3);
    expect(fetchAnalytics).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  } finally {
    unmount();
    onlineManager.setOnline(true);
    vi.unstubAllGlobals();
  }
});
