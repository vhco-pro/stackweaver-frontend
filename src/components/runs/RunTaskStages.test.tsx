// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { runTasksApi } from '@/api/client';
import { RunTaskStages } from './RunTaskStages';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function renderStage() {
  const stage = {
    id: 'stage-1',
    type: 'task-stages',
    attributes: { stage: 'pre_plan', status: 'running' },
    relationships: { 'task-results': { data: [{ id: 'result-1', type: 'task-results' }] } },
  };
  const result = {
    id: 'result-1',
    type: 'task-results',
    attributes: { status: 'running', 'task-name': 'Policy check', 'updated-at': '2026-12-29T10:00:00Z' },
  };
  const outcome = {
    id: 'outcome-1',
    type: 'task-result-outcomes',
    attributes: { description: 'Policy finding', tags: {} as Record<string, unknown> },
  };
  let findingsReported = false;
  let findingsFailure = 0;
  const fetch = vi.fn<typeof globalThis.fetch>(input => {
    const path = input instanceof Request ? input.url : input.toString();
    if (path.endsWith('/runs/run-1/task-stages')) return Promise.resolve(Response.json({ data: [stage] }));
    if (path.endsWith('/task-stages/stage-1?include=task_results')) {
      return Promise.resolve(Response.json({ data: stage, included: [result] }));
    }
    if (path.includes('/task-results/result-1/outcomes?')) {
      if (findingsFailure) {
        return Promise.resolve(Response.json({ errors: [{ status: String(findingsFailure), title: 'Refused' }] }, { status: findingsFailure }));
      }
      return Promise.resolve(Response.json({ data: findingsReported ? [outcome] : [] }));
    }
    throw new Error(`Unexpected request ${path}`);
  });
  vi.stubGlobal('fetch', fetch);

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RunTaskStages runId="run-1" runStatus="planning" />
    </QueryClientProvider>,
  );
  return {
    reportFinding(status: string, updatedAt: string, tags: Record<string, unknown> = {}) {
      stage.attributes.status = status;
      result.attributes.status = status;
      result.attributes['updated-at'] = updatedAt;
      outcome.attributes.tags = tags;
      findingsReported = true;
    },
    failFindings(status: number) {
      findingsFailure = status;
    },
    findingsReads: () => fetch.mock.calls.filter(([input]) => (input instanceof Request ? input.url : input.toString()).includes('/outcomes?')).length,
    async refreshFindings() {
      await act(async () => { await client.refetchQueries({ queryKey: ['taskResultOutcomes', 'result-1'] }); });
    },
    async refreshStage() {
      await act(async () => { await client.refetchQueries({ queryKey: ['taskStages', 'run-1'] }); });
    },
  };
}

it.each([
  ['a progress update', 'running', '2026-12-29T10:00:01Z'],
  ['a final verdict in the same second', 'passed', '2026-12-29T10:00:00Z'],
])('refreshes expanded findings after %s', async (_label, status, updatedAt) => {
  const view = renderStage();
  await userEvent.click(await screen.findByRole('button', { name: 'Expand Policy check details' }));
  expect(await screen.findByText('No detailed findings reported.')).toBeVisible();

  view.reportFinding(status, updatedAt);
  await view.refreshStage();
  expect(await screen.findByText('Policy finding')).toBeVisible();
});

it('polls expanded findings after a running update with the same timestamp', async () => {
  vi.useFakeTimers();
  const view = renderStage();
  await act(() => vi.advanceTimersByTimeAsync(1));
  fireEvent.click(screen.getByRole('button', { name: 'Expand Policy check details' }));
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(screen.getByText('No detailed findings reported.')).toBeVisible();

  view.reportFinding('running', '2026-12-29T10:00:00Z');
  await act(() => vi.advanceTimersByTimeAsync(3000));
  expect(screen.getByText('Policy finding')).toBeVisible();
});

it('keeps the findings and offers a retry when refreshing them for the final verdict fails', async () => {
  const view = renderStage();
  view.reportFinding('running', '2026-12-29T10:00:00Z');
  await userEvent.click(await screen.findByRole('button', { name: 'Expand Policy check details' }));
  expect(await screen.findByText('Policy finding')).toBeVisible();

  view.failFindings(503);
  view.reportFinding('passed', '2026-12-29T10:00:00Z');
  await view.refreshStage();
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('Could not load detailed findings');
  expect(screen.getByText('Policy finding')).toBeVisible();

  view.failFindings(0);
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Policy finding')).toBeVisible();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('removes the findings when the reader loses access to them', async () => {
  const view = renderStage();
  view.reportFinding('running', '2026-12-29T10:00:00Z');
  await userEvent.click(await screen.findByRole('button', { name: 'Expand Policy check details' }));
  expect(await screen.findByText('Policy finding')).toBeVisible();

  view.failFindings(403);
  view.reportFinding('passed', '2026-12-29T10:00:00Z');
  await view.refreshStage();
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load detailed findings');
  expect(screen.queryByText('Policy finding')).not.toBeInTheDocument();
});

it('keeps refused findings away when a later read fails', async () => {
  const view = renderStage();
  view.reportFinding('running', '2026-12-29T10:00:00Z');
  await userEvent.click(await screen.findByRole('button', { name: 'Expand Policy check details' }));
  expect(await screen.findByText('Policy finding')).toBeVisible();

  view.failFindings(403);
  view.reportFinding('running', '2026-12-29T10:00:01Z');
  await view.refreshStage();
  expect(await screen.findByRole('alert')).toBeVisible();

  const reads = view.findingsReads();
  view.failFindings(503);
  view.reportFinding('passed', '2026-12-29T10:00:02Z');
  await view.refreshStage();
  await waitFor(() => { expect(view.findingsReads()).toBeGreaterThan(reads); });
  expect(await screen.findByRole('alert')).toBeVisible();
  expect(screen.queryByText('Policy finding')).not.toBeInTheDocument();

  view.failFindings(0);
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Policy finding')).toBeVisible();
});

it('keeps refused findings away when reading the same version again fails', async () => {
  const view = renderStage();
  view.reportFinding('passed', '2026-12-29T10:00:00Z');
  const toggle = await screen.findByRole('button', { name: 'Expand Policy check details' });
  await userEvent.click(toggle);
  expect(await screen.findByText('Policy finding')).toBeVisible();

  for (const status of [403, 503]) {
    const reads = view.findingsReads();
    view.failFindings(status);
    await view.refreshFindings();
    expect(view.findingsReads()).toBeGreaterThan(reads);
  }
  expect(await screen.findByRole('alert')).toBeVisible();
  expect(screen.queryByText('Policy finding')).not.toBeInTheDocument();
});

it('shows stored findings with valid labels when an older callback sent malformed tags', async () => {
  const view = renderStage();
  view.reportFinding('passed', '2026-12-29T10:00:01Z', {
    Status: [{ label: 'Denied', level: 'error' }, null],
    Severity: 'High',
  });
  await userEvent.click(await screen.findByRole('button', { name: 'Expand Policy check details' }));
  expect(await screen.findByText('Policy finding')).toBeVisible();
  expect(screen.getByText('Denied')).toBeVisible();
});

it('returns focus to the task override button when dismissed with Escape', async () => {
  vi.spyOn(runTasksApi, 'listStagesForRun').mockResolvedValue([{
    id: 'stage-1', stage: 'post_plan', status: 'awaiting_override', is_overridable: true,
    can_override: true, created_at: '', results: [],
  }]);
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RunTaskStages runId="run-1" runStatus="post_plan_running" />
    </QueryClientProvider>,
  );
  const opener = await screen.findByRole('button', { name: 'Override and continue' });
  opener.focus();
  await user.keyboard('{Enter}');
  const dialog = screen.getByRole('dialog', { name: 'Override failed tasks' });
  await user.keyboard('{Escape}');
  await waitFor(() => {
    expect(dialog).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });
});
