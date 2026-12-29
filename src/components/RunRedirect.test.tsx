// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { organizationsApi, runsApi, workspacesApi } from '@/api/client';
import RunRedirect from './RunRedirect';

vi.mock('@/api/client', () => ({
  organizationsApi: { list: vi.fn().mockResolvedValue({ data: [] }) },
  runsApi: { get: vi.fn() },
  workspacesApi: { list: vi.fn(), search: vi.fn(), getById: vi.fn() },
}));

function Destination() {
  const location = useLocation();
  return <p>{location.pathname}</p>;
}

function show() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/runs/run-120']}>
        <Routes>
          <Route path="/runs/:id" element={<RunRedirect />} />
          <Route path="/app/:org/workspaces/:workspace/runs/:id" element={<Destination />} />
          <Route path="/workspaces" element={<p>Workspace list</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(runsApi.get).mockResolvedValue({
    data: { id: 'run-120', type: 'runs', attributes: {}, relationships: { workspace: { data: { id: 'ws-120', type: 'workspaces' } } } },
  });
  vi.mocked(workspacesApi.getById).mockResolvedValue({
    id: 'ws-120', name: 'late-workspace', project_id: 'prj-1', organization_name: 'acme', created_at: '', updated_at: '',
  });
});

it('redirects using the run and its workspace single read', async () => {
  show();
  expect(await screen.findByText('/app/acme/workspaces/late-workspace/runs/run-120')).toBeVisible();
  expect(vi.mocked(runsApi.get).mock.calls).toEqual([['run-120']]);
  expect(vi.mocked(workspacesApi.getById).mock.calls).toEqual([['ws-120']]);
  expect(vi.mocked(organizationsApi.list).mock.calls).toHaveLength(0);
  expect(vi.mocked(workspacesApi.list).mock.calls).toHaveLength(0);
  expect(vi.mocked(workspacesApi.search).mock.calls).toHaveLength(0);
});

it('shows not found when the workspace cannot be read', async () => {
  vi.mocked(workspacesApi.getById).mockRejectedValue(Object.assign(new Error('Workspace missing'), { status: 404 }));
  show();
  expect(await screen.findByRole('heading', { name: /not found/i })).toBeVisible();
  expect(vi.mocked(organizationsApi.list).mock.calls).toHaveLength(0);
});
