// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { beforeEach, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { preparationApi, runsApi, type LogChunk, type Preparation } from '@/api/client';
import { toast } from '@/lib/toast';
import { placementFromAttributes } from '@/lib/placement';
import RunDetail from './RunDetail';

vi.mock('@/api/client', () => ({
  preparationApi: { get: vi.fn(), output: vi.fn(), tools: vi.fn() },
  runsApi: { get: vi.fn(), cancel: vi.fn(), getPlanDocument: vi.fn(), getPlanLogs: vi.fn(), getPlacement: vi.fn(), getApply: vi.fn(), getApplyLogs: vi.fn(), getOutputs: vi.fn() },
}));
vi.mock('@/contexts/RunDisplayPreferencesContext', () => ({
  useRunDisplayPreferences: () => ({ preferences: { showTerminalDuringPlanning: false } }),
}));
vi.mock('@/components/runs/RunTaskStages', () => ({ RunTaskStages: () => null }));
vi.mock('@/components/runs/ProviderLockPanel', () => ({ ProviderLockPanel: () => null }));

beforeEach(() => { vi.resetAllMocks(); });

it('offers a retry when the initial run request returns 503', async () => {
  vi.mocked(runsApi.get)
    .mockRejectedValueOnce(Object.assign(new Error('Service unavailable'), { status: 503 }))
    .mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
      status: 'planning', operation: 'plan-only',
    } } });
  vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
  vi.mocked(runsApi.getPlacement).mockResolvedValue(null as never);
  renderRun();

  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('Could not load run');
  expect(screen.queryByText('Run not found')).not.toBeInTheDocument();
  await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('heading', { name: 'Plan Only' })).toBeVisible();
});

it('keeps the run header mounted while a newly finished plan loads', async () => {
  vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
    status: 'planning', operation: 'plan-and-apply',
  } } });
  vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
  vi.mocked(runsApi.getPlacement).mockResolvedValue(null as never);
  let resolvePlan!: (value: Awaited<ReturnType<typeof runsApi.getPlanDocument>>) => void;
  vi.mocked(runsApi.getPlanDocument).mockReturnValueOnce(new Promise(resolve => { resolvePlan = resolve; }));
  const client = renderRun();
  const header = await screen.findByRole('heading', { name: 'Plan and Apply' });

  vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
    status: 'planned', operation: 'plan-and-apply',
    'status-timestamps': { 'planned-at': '2026-12-27T09:00:00Z' },
  } } });
  await act(async () => { await client.refetchQueries({ queryKey: ['polled-run', 'run-1'] }); });
  await waitFor(() => { expect(runsApi.getPlanDocument).toHaveBeenCalledTimes(1); });
  expect(header).toBeInTheDocument();
  expect(screen.getByText('Loading plan output...')).toBeVisible();
  expect(screen.queryByText('No changes detected')).not.toBeInTheDocument();

  resolvePlan({ output: { terraform_version: '1.9.0' }, protectedPlan: false, canReadValues: false });
  expect(await screen.findByText('No changes detected')).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Plan and Apply' })).toBe(header);
});

it('keeps the run header and cancel button mounted during a plan log retry', async () => {
  vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
    status: 'planning', operation: 'plan-and-apply', actions: { 'is-cancelable': true },
  } } });
  vi.mocked(runsApi.getPlacement).mockResolvedValue(null as never);
  let resolveLog!: (value: LogChunk) => void;
  vi.mocked(runsApi.getPlanLogs)
    .mockRejectedValueOnce(new Error('Service unavailable'))
    .mockReturnValueOnce(new Promise(resolve => { resolveLog = resolve; }));
  renderRun();
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('Could not load plan log');
  const header = screen.getByRole('heading', { name: 'Plan and Apply' });
  const cancel = screen.getByRole('button', { name: 'Cancel run' });

  await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
  await waitFor(() => { expect(alert).not.toBeInTheDocument(); });
  expect(runsApi.getPlanLogs).toHaveBeenCalledTimes(2);
  expect(header).toBeInTheDocument();
  expect(cancel).toBeInTheDocument();
  expect(cancel).toBeEnabled();

  resolveLog({ bytes: 0, text: '', done: true });
});

it('shows why the API refused to cancel a run', async () => {
  vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
    status: 'planning', operation: 'plan-and-apply', actions: { 'is-cancelable': true },
  } } });
  vi.mocked(runsApi.getPlacement).mockResolvedValue(null as never);
  vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
  const reason = 'The run has already finished.';
  vi.mocked(runsApi.cancel).mockRejectedValue(Object.assign(new Error(reason), { status: 409 }));
  const error = vi.spyOn(toast, 'error');
  renderRun();

  await userEvent.click(await screen.findByRole('button', { name: 'Cancel run' }));
  await waitFor(() => { expect(error).toHaveBeenCalledWith(reason); });
});

it('offers a retry when the plan of a finished run cannot be read', async () => {
  vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
    status: 'planned_and_finished', operation: 'plan-only',
    'status-timestamps': { 'planned-at': '2026-12-27T09:00:00Z' },
  } } });
  vi.mocked(runsApi.getPlanDocument)
    .mockRejectedValueOnce(new Error('Unavailable'))
    .mockResolvedValueOnce({ output: { terraform_version: '1.9.0' }, protectedPlan: false, canReadValues: false });
  vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
  vi.mocked(runsApi.getPlacement).mockResolvedValue(null as never);
  renderRun();
  const alert = (await screen.findByText('Could not load plan output')).closest<HTMLElement>('[role="alert"]')!;
  expect(screen.queryByText('No changes detected')).not.toBeInTheDocument();
  await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('No changes detected')).toBeVisible();
});

it.each([
  { operation: 'plan-only', status: 'planned_and_finished', protectedPlan: false },
  { operation: 'plan-and-apply', status: 'discarded', protectedPlan: true },
])('reports drift for a refresh-only run in $status', async ({ operation, status, protectedPlan }) => {
  vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
    status, operation, 'refresh-only': true, actions: { 'is-confirmable': false },
    'status-timestamps': { 'planned-at': '2026-12-27T09:00:00Z' },
  } } });
  vi.mocked(runsApi.getPlanDocument).mockResolvedValue({
    output: { resource_drift_count: 2, resource_changes: [] },
    protectedPlan,
    canReadValues: false,
  });
  vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
  vi.mocked(runsApi.getPlacement).mockResolvedValue(null as never);
  renderRun();

  expect(await screen.findByText('2 resources drifted.')).toBeVisible();
  if (status === 'discarded') {
    await userEvent.click(screen.getByRole('button', { name: /Plan Finished/ }));
    expect(await screen.findByRole('region', { name: 'OpenTofu plan' })).toBeVisible();
  }
  expect(screen.queryByText(/Applying updates the state/)).not.toBeInTheDocument();
});

function renderRun() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>
    <MemoryRouter initialEntries={['/runs/run-1']}>
      <Routes><Route path="/runs/:runId" element={<RunDetail />} /></Routes>
    </MemoryRouter>
  </QueryClientProvider>);
  return client;
}

it('shows why a preparation failed before a plan that never started', async () => {
  vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
    status: 'errored', operation: 'plan-and-apply', 'error-message': 'The command ended with exit code 1',
  }, relationships: { preparation: { data: { type: 'preparations', id: 'prep-1' } } } } });
  vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
  vi.mocked(runsApi.getPlacement).mockResolvedValue(null as never);
  vi.mocked(preparationApi.tools).mockResolvedValue([{ id: 'cdk-terrain', name: 'CDK Terrain', needsOwnSettings: false }]);
  vi.mocked(preparationApi.get).mockResolvedValue({
    id: 'prep-1', tool: 'cdk-terrain', command: 'npm ci && npx cdktn synth', image: 'node:26-alpine', status: 'failed',
    errorMessage: 'The command ended with exit code 1', startedAt: '2026-12-29T10:00:00Z', finishedAt: '2026-12-29T10:00:12Z',
  } satisfies Preparation);
  vi.mocked(preparationApi.output).mockResolvedValue('main.ts:42:18 - error TS2339');
  renderRun();

  const prepare = await screen.findByRole('heading', { name: 'Prepare failed' });
  const plan = screen.getByRole('heading', { name: 'Plan Phase' });
  expect(prepare.compareDocumentPosition(plan) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(await screen.findByText('main.ts:42:18 - error TS2339')).toBeInTheDocument();
  expect(screen.getByText('The command ended with exit code 1. No plan ran, and nothing changed.')).toHaveAttribute('role', 'alert');
  expect(screen.getAllByText('CDK Terrain').length).toBeGreaterThan(0);

  await userEvent.click(plan);
  expect(screen.getByText('Not started.')).toBeInTheDocument();
});

it.each(['applying', 'errored', 'canceled', 'post_apply_running'])(
  'omits the refresh-only apply result in %s',
  async status => {
    vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
      status, operation: 'plan-and-apply', 'refresh-only': true,
      'status-timestamps': {
        'planned-at': '2026-12-27T09:00:00Z',
        'applying-at': '2026-12-27T09:05:00Z',
      },
    } } });
    vi.mocked(runsApi.getPlanDocument).mockResolvedValue({
      output: { resource_drift_count: 2, resource_changes: [] },
      protectedPlan: false,
      canReadValues: false,
    });
    vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
    vi.mocked(runsApi.getApply).mockResolvedValue({ 'apply-resources': [] });
    vi.mocked(runsApi.getApplyLogs).mockResolvedValue({ bytes: 10, text: 'apply tail', done: true });
    vi.mocked(runsApi.getPlacement).mockResolvedValue(null as never);
    renderRun();

    expect(await screen.findByText('2 resources drifted.')).toBeVisible();
    if (status === 'post_apply_running') {
      await userEvent.click(screen.getByRole('button', { name: /Applied/ }));
    }
    expect(await screen.findByText('View Raw Output')).toBeVisible();
    expect(screen.queryByText('No resources were modified')).not.toBeInTheDocument();
    expect(screen.queryByText(/Updated the state for/)).not.toBeInTheDocument();
  },
);

it('shows the state error detail when run outputs are unreadable', async () => {
  const detail = "The state cannot be opened with this installation's encryption key. Ask your administrator to check ENCRYPTION_KEY.";
  vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
    status: 'applied', operation: 'plan-and-apply',
  } } });
  vi.mocked(runsApi.getPlanDocument).mockResolvedValue({ output: {}, protectedPlan: false, canReadValues: false });
  vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
  vi.mocked(runsApi.getApply).mockResolvedValue({ 'apply-resources': [] });
  vi.mocked(runsApi.getApplyLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
  vi.mocked(runsApi.getPlacement).mockResolvedValue(null as never);
  vi.mocked(runsApi.getOutputs).mockRejectedValue(Object.assign(new Error(detail), { status: 409 }));
  renderRun();

  expect(await screen.findByRole('alert')).toHaveTextContent(detail);
});

it('retries both apply reads without saying a finished apply changed nothing', async () => {
  vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
    status: 'applied', operation: 'plan-and-apply',
    'status-timestamps': {
      'planned-at': '2026-12-27T09:00:00Z',
      'applying-at': '2026-12-27T09:05:00Z',
      'applied-at': '2026-12-27T09:06:00Z',
    },
  } } });
  vi.mocked(runsApi.getPlanDocument).mockResolvedValue({ output: { terraform_version: '1.9.0' }, protectedPlan: false, canReadValues: false });
  vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
  vi.mocked(runsApi.getOutputs).mockResolvedValue([]);
  vi.mocked(runsApi.getApply)
    .mockRejectedValueOnce(new Error('Unavailable'))
    .mockResolvedValueOnce({ 'apply-resources': [] });
  vi.mocked(runsApi.getApplyLogs)
    .mockRejectedValueOnce(new Error('Unavailable'))
    .mockResolvedValueOnce({ bytes: 10, text: 'apply tail', done: true });
  vi.mocked(runsApi.getPlacement).mockResolvedValue(null as never);
  const user = userEvent.setup();
  renderRun();

  const stateError = (await screen.findByText('Could not load apply state')).closest<HTMLElement>('[role="alert"]')!;
  const logError = (await screen.findByText('Could not load apply log')).closest<HTMLElement>('[role="alert"]')!;
  expect(screen.queryByText('No resources were modified')).not.toBeInTheDocument();
  expect(screen.queryByText('View Raw Output')).not.toBeInTheDocument();
  await user.click(within(stateError).getByRole('button', { name: 'Try again' }));
  await user.click(within(logError).getByRole('button', { name: 'Try again' }));
  await user.click(await screen.findByText('View Raw Output'));
  expect(await screen.findByText('apply tail')).toBeVisible();
});

it('shows the native image pull reason while planning and clears it after recovery', async () => {
  const waiting = 'Waiting for image registry.example.test/team/runner:1: registry not reachable';
  vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
    status: 'planning', operation: 'plan-only',
  } } });
  vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
  vi.mocked(runsApi.getPlacement).mockResolvedValue(placementFromAttributes({ 'image-pull': waiting }));
  const client = renderRun();
  expect(await screen.findByText(waiting)).toBeVisible();

  vi.mocked(runsApi.getPlacement).mockResolvedValue(placementFromAttributes({}));
  await act(async () => { await client.refetchQueries({ queryKey: ['run-placement', 'run-1'] }); });
  await waitFor(() => { expect(screen.queryByText(waiting)).not.toBeInTheDocument(); });

  const failure = 'Pulling image registry.example.test/team/runner:1: access refused';
  vi.mocked(runsApi.getPlacement).mockResolvedValue(placementFromAttributes({ 'image-pull': failure }));
  vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
    status: 'errored', operation: 'plan-only', 'error-message': 'Execution failed.',
  } } });
  await act(async () => { await client.refetchQueries({ queryKey: ['polled-run', 'run-1'] }); });
  expect(await screen.findByText(failure)).toBeVisible();
});
