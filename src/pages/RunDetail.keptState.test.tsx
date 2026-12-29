// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// A run whose apply left a state that did not become the workspace's current one says so on its page,
// with the reason and a download and a delete action. An API without the route, or a caller without
// access to the state, gets no notice at all.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiClient } from '@/api/client';
import { toast } from '@/lib/toast';
import { useRunPolling } from '@/hooks/useRunPolling';
import { RunDisplayPreferencesProvider } from '@/contexts/RunDisplayPreferencesContext';
import RunDetail from './RunDetail';

vi.mock('@/hooks/useRunPolling', () => ({ useRunPolling: vi.fn() }));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const idle = { isError: false, isLoading: false, isFetching: false, refetch: vi.fn() } as never;

const LIST = '/workspaces/ws-one/kept-states';

function kept(id: string, runId: string, reason = 'state-superseded') {
  return {
    id, type: 'kept-states',
    attributes: {
      reason, size: 1536, 'run-id': runId, attempt: 1, 'workspace-id': 'ws-one', sequence: 4, final: true, 'kept-at': '2026-12-27T10:00:00Z',
    },
  };
}

/** Answers the list with rows, or refuses it, and every other request with nothing. */
function answerList(answer: () => Promise<unknown>) {
  return vi.spyOn(apiClient, 'get').mockImplementation(path => (
    path === LIST ? answer() : Promise.reject(Object.assign(new Error('Not found'), { status: 404 }))
  ));
}

function renderRun(operation = 'plan-and-apply') {
  vi.mocked(useRunPolling).mockReturnValue({
    run: {
      id: 'run-one', workspace_id: 'ws-one', status: 'errored', operation, plan_only: operation === 'plan-only',
      created_at: '2026-12-27T09:00:00Z', updated_at: '2026-12-27T10:00:00Z',
      'status-timestamps': { 'planned-at': '2026-12-27T09:10:00Z', 'applying-at': '2026-12-27T09:20:00Z', 'errored-at': '2026-12-27T10:00:00Z' },
    },
    planOutput: null, protectedPlan: false, canReadPlanValues: false, logs: 'apply log', planLogs: '', applyState: null,
    runQuery: idle, plan: idle, planLog: idle, apply: idle, applyLog: idle,
    loading: false, refetch: vi.fn(),
  } as unknown as ReturnType<typeof useRunPolling>);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RunDisplayPreferencesProvider>
        <MemoryRouter initialEntries={['/app/acme/workspaces/sample/runs/run-one']}>
          <Routes><Route path="/app/:orgName/workspaces/:workspaceName/runs/:runId" element={<RunDetail />} /></Routes>
        </MemoryRouter>
      </RunDisplayPreferencesProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  Element.prototype.scrollIntoView = () => undefined;
  URL.createObjectURL = vi.fn(() => 'blob:kept');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); });

it('shows the kept state of this run with its reason, and downloads it', async () => {
  answerList(() => Promise.resolve({ data: [kept('kept-one', 'run-one'), kept('kept-other', 'run-other')] }));
  const blob = vi.spyOn(apiClient, 'getBlob').mockResolvedValue(new Blob(['{}']));
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  renderRun();
  const notice = await screen.findByTestId('kept-state-notice');
  expect(notice).toHaveTextContent('did not become the current state');
  expect(notice).toHaveTextContent('The state of the workspace changed while this apply was running');
  expect(within(notice).getAllByRole('button', { name: /^Download/ })).toHaveLength(1);
  await userEvent.click(within(notice).getByRole('button', { name: /^Download/ }));
  expect(blob).toHaveBeenCalledWith('/kept-states/kept-one/download');
});

it('deletes the kept state only after a confirmation', async () => {
  let rows = [kept('kept-one', 'run-one')];
  answerList(() => Promise.resolve({ data: rows }));
  const remove = vi.spyOn(apiClient, 'delete').mockImplementation(() => { rows = []; return Promise.resolve({} as never); });
  renderRun();
  await userEvent.click(within(await screen.findByTestId('kept-state-notice')).getByRole('button', { name: /^Delete/ }));
  expect(remove).not.toHaveBeenCalled();
  await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete kept state' }));
  expect(remove).toHaveBeenCalledWith('/kept-states/kept-one');
  await waitFor(() => { expect(screen.queryByTestId('kept-state-notice')).not.toBeInTheDocument(); });
});

it('says why a refused delete did nothing and keeps the notice', async () => {
  answerList(() => Promise.resolve({ data: [kept('kept-one', 'run-one')] }));
  vi.spyOn(apiClient, 'delete').mockRejectedValue(Object.assign(new Error('Kept state not found'), { status: 404 }));
  renderRun();
  await userEvent.click(within(await screen.findByTestId('kept-state-notice')).getByRole('button', { name: /^Delete/ }));
  await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete kept state' }));
  expect(await screen.findByText(/may not delete it, or it is already gone/)).toBeInTheDocument();
  expect(toast.success).not.toHaveBeenCalled();
  expect(screen.getByTestId('kept-state-notice')).toBeInTheDocument();
});

it.each([
  ['an API without the route', { status: 404 }],
  ['a caller without access', { status: 403, errorDocument: true }],
])('shows nothing for %s', async (_, refusal) => {
  const get = answerList(() => Promise.reject(Object.assign(new Error('refused'), refusal)));
  renderRun();
  await waitFor(() => { expect(get).toHaveBeenCalledWith(LIST); });
  expect(await screen.findByText('Plan and Apply')).toBeInTheDocument();
  expect(screen.queryByTestId('kept-state-notice')).not.toBeInTheDocument();
  expect(screen.queryByText(/kept state/i)).not.toBeInTheDocument();
});

it('says that the list could not be read and reads it again', async () => {
  let fail = true;
  answerList(() => fail ? Promise.reject(Object.assign(new Error('Unavailable'), { status: 500, errorDocument: true })) : Promise.resolve({ data: [kept('kept-one', 'run-one')] }));
  renderRun();
  const retry = await screen.findByRole('button', { name: 'Retry kept states' });
  fail = false;
  await userEvent.click(retry);
  expect(await screen.findByTestId('kept-state-notice')).toBeInTheDocument();
});

it('does not ask for kept states of a run that never applies', async () => {
  const get = answerList(() => Promise.resolve({ data: [] }));
  renderRun('plan-only');
  expect(await screen.findByText('Plan Only')).toBeInTheDocument();
  expect(get).not.toHaveBeenCalledWith(LIST);
});
