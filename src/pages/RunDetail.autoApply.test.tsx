// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { apiClient } from '@/api/client';
import { RunDisplayPreferencesProvider } from '@/contexts/RunDisplayPreferencesContext';
import { useRunPolling } from '@/hooks/useRunPolling';
import { toast } from '@/lib/toast';
import { getRunFromJsonApi } from '@/utils/jsonapi';
import RunDetail from './RunDetail';

vi.mock('@/hooks/useRunPolling', () => ({ useRunPolling: vi.fn() }));

const idle = { isError: false, isLoading: false, isFetching: false, refetch: vi.fn() } as never;

afterEach(() => { vi.restoreAllMocks(); });

function showRun(attributes: Record<string, unknown>, refetch = vi.fn()) {
  vi.spyOn(apiClient, 'get').mockResolvedValue({ data: { id: 'ws-one', type: 'workspaces', attributes: { name: 'sample' } } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const setRun = (override: Record<string, unknown>) => {
    vi.mocked(useRunPolling).mockReturnValue({
      run: getRunFromJsonApi({
        id: 'run-one', type: 'runs',
        attributes: { status: 'planned', operation: 'plan-and-apply', actions: { 'is-confirmable': true }, ...override },
      }),
      planOutput: null,
      protectedPlan: false,
      canReadPlanValues: false,
      logs: null,
      planLogs: null,
      applyState: null,
      applyLogComplete: false,
      applyDrainExpired: false,
      runQuery: idle, plan: idle, planLog: idle, apply: idle, applyLog: idle,
      loading: false,
      refetch,
    });
  };
  const page = () => (
    <QueryClientProvider client={client}>
      <RunDisplayPreferencesProvider>
        <MemoryRouter initialEntries={['/acme/sample/run-one']}>
          <Routes><Route path="/:orgName/:workspaceName/:runId" element={<RunDetail />} /></Routes>
        </MemoryRouter>
      </RunDisplayPreferencesProvider>
    </QueryClientProvider>
  );
  setRun(attributes);
  const view = render(page());
  return Object.assign((next: Record<string, unknown>) => {
    setRun(next);
    view.rerender(page());
  }, { client });
}

it('marks the workspace page stale when the run changes status', () => {
  const { client } = showRun({});
  const key = ['workspace-detail', 'acme', 'sample'];
  client.setQueryData(key, { runs: [{ id: 'run-one', status: 'planned' }] });
  expect(client.getQueryState(key)?.isInvalidated).toBe(false);
  const options = vi.mocked(useRunPolling).mock.lastCall?.[0];
  options?.onStatusChange?.(getRunFromJsonApi({ id: 'run-one', type: 'runs', attributes: { status: 'discarded', operation: 'plan-and-apply' } }));
  expect(client.getQueryState(key)?.isInvalidated).toBe(true);
});

it('renders a plan from an API that omits policy attributes', () => {
  showRun({});
  expect(screen.queryByText(/Held for confirmation|Plan expires|Discarded:/)).toBeNull();
});

it('shows a held plan and its deadline, then removes both notices when it applies', () => {
  const detail = 'Held for confirmation: the plan destroys 1.';
  const deadline = '2026-12-29T12:00:00Z';
  const refresh = showRun({ 'status-detail': detail, 'plan-expires-at': deadline });
  expect(screen.getByText(detail)).toBeInTheDocument();
  expect(screen.getByText(/Plan expires/)).toBeInTheDocument();
  refresh({ status: 'applying', actions: { 'is-confirmable': false }, 'status-detail': detail, 'plan-expires-at': deadline });
  expect(screen.queryByText(detail)).toBeNull();
  expect(screen.queryByText(/Plan expires/)).toBeNull();
});

it('shows why a plan was discarded', () => {
  const detail = 'Discarded: the workspace state changed after this plan was made.';
  showRun({ status: 'discarded', 'status-detail': detail, actions: { 'is-confirmable': false } });
  expect(screen.getByText(detail)).toBeInTheDocument();
});

const savedPlan = {
  status: 'planned_and_saved',
  'plan-expires-at': '2026-12-29T12:00:00Z',
  actions: { 'is-confirmable': true, 'is-discardable': true },
  permissions: { 'can-apply': true, 'can-discard': true },
};

it('shows a saved plan, its deadline and its actions', () => {
  showRun(savedPlan);
  expect(screen.getByText('Saved plan')).toBeInTheDocument();
  expect(screen.getByText('This saved plan leaves the workspace free until you confirm it.')).toBeInTheDocument();
  expect(screen.getByText(/Plan expires/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Confirm & apply' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Discard Plan' })).toBeVisible();
});

it('shows the deadline and Discard for a saved plan the API does not let you confirm', () => {
  showRun({ ...savedPlan, actions: { 'is-confirmable': false, 'is-discardable': true } });
  expect.soft(screen.queryByText(/Plan expires/)).toBeInTheDocument();
  expect.soft(screen.queryByRole('button', { name: 'Discard Plan' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Confirm & apply' })).not.toBeInTheDocument();
});

it('links to the run blocking confirmation of a saved plan', async () => {
  vi.spyOn(apiClient, 'post').mockRejectedValue(Object.assign(new Error('Another run has started.'), {
    status: 409, errorMeta: { 'blocking-run-id': 'run-blocker' },
  }));
  vi.spyOn(toast, 'error').mockReturnValue('confirmation-refused');
  const user = userEvent.setup();
  showRun(savedPlan);

  await user.click(screen.getByRole('button', { name: 'Confirm & apply' }));
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm & apply' }));
  expect(await screen.findByRole('link', { name: 'run-blocker' })).toHaveAttribute('href', '/app/acme/workspaces/sample/runs/run-blocker');
});

it('shows why confirmation was refused and refreshes the run', async () => {
  const detail = 'Discarded: the workspace state changed after this plan was made.';
  const apply = vi.spyOn(apiClient, 'post').mockRejectedValue(Object.assign(new Error(detail), { status: 409 }));
  const toastError = vi.spyOn(toast, 'error').mockReturnValue('confirmation-refused');
  const refetch = vi.fn();
  const user = userEvent.setup();
  showRun({ permissions: { 'can-apply': true } }, refetch);

  await user.click(screen.getByRole('button', { name: 'Apply Plan' }));
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Apply Plan' }));

  expect(apply).toHaveBeenCalledWith('/runs/run-one/actions/apply', {});
  expect.soft(toastError).toHaveBeenCalledWith(detail);
  expect(refetch).toHaveBeenCalledOnce();
});
