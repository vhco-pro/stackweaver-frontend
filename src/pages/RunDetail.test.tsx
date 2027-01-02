// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { keptStatesApi, preparationApi, runsApi, type LogChunk, type Preparation } from '@/api/client';
import { toast } from '@/lib/toast';
import { placementFromAttributes } from '@/lib/placement';
import RunDetail from './RunDetail';

vi.mock('@/api/client', () => ({
  keptStatesApi: { list: vi.fn() },
  preparationApi: { get: vi.fn(), output: vi.fn(), tools: vi.fn() },
  runsApi: { get: vi.fn(), cancel: vi.fn(), forceCancel: vi.fn(), apply: vi.fn(), discard: vi.fn(), getPlanDocument: vi.fn(), getPlanLogs: vi.fn(), getPlacement: vi.fn(), getApply: vi.fn(), getApplyLogs: vi.fn(), getOutputs: vi.fn() },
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

it.each([
  { previous: 'planning', ready: 'planned', deadline: null },
  { previous: 'planning', ready: 'planned', deadline: '2026-12-27T11:00:00Z' },
  { previous: 'post_plan_running', ready: 'post_plan_completed', deadline: '2026-12-27T11:00:00Z' },
])('announces approval from $previous to $ready with deadline $deadline without moving focus', async ({ previous, ready, deadline }) => {
  const attributes = {
    status: previous, operation: 'plan-and-apply', 'status-detail': '',
    'plan-expires-at': previous === 'post_plan_running' ? deadline : null,
  };
  vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes } });
  vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
  vi.mocked(runsApi.getPlacement).mockResolvedValue(null as never);
  vi.mocked(runsApi.getPlanDocument).mockResolvedValue({
    output: { 'has-changes': true }, protectedPlan: false, canReadValues: false,
  });
  const client = renderRun();
  const copy = await screen.findByRole('button', { name: 'Copy run ID' });
  copy.focus();
  const existingRegions = screen.queryAllByRole('status');
  const existingDeadline = screen.queryByText(/^Plan expires/);
  if (previous === 'post_plan_running') expect(existingDeadline).toBeVisible();
  expect(screen.queryByText('Plan is ready and waiting for approval.')).not.toBeInTheDocument();

  vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
    ...attributes, status: ready, 'plan-expires-at': deadline,
    'status-timestamps': { 'planned-at': '2026-12-27T09:00:00Z' },
    actions: { 'is-confirmable': true }, permissions: { 'can-apply': true },
  } } });
  await act(async () => { await client.refetchQueries({ queryKey: ['polled-run', 'run-1'] }); });
  expect(await screen.findByRole('button', { name: 'Apply Plan' })).toBeVisible();
  const notice = screen.getByText('Plan is ready and waiting for approval.');
  const region = notice.closest<HTMLElement>('[role="status"]')!;
  expect(existingRegions).toContain(region);
  if (deadline) {
    const expiry = within(region).getByText(/^Plan expires/);
    expect(expiry.querySelector('time')).toHaveAttribute('datetime', deadline);
    if (existingDeadline) expect(expiry).toBe(existingDeadline);
  }
  expect(copy).toHaveFocus();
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

it.each([
  [{ runList: '?tab=runs&status=errored' }, '/app/acme/workspaces/net?tab=runs&status=errored'],
  [undefined, '/app/acme/workspaces/net'],
])('links back to the run list it was opened from: %o', async (state, href) => {
  vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
    status: 'planning', operation: 'plan-only',
  } } });
  vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
  vi.mocked(runsApi.getPlacement).mockResolvedValue(null as never);
  renderRun({ pathname: '/app/acme/workspaces/net/runs/run-1', state });
  expect(await screen.findByRole('link', { name: 'Back to workspace' })).toHaveAttribute('href', href);
  expect(screen.getByRole('link', { name: 'net' })).toHaveAttribute('href', href);
});

function renderRun(path: string | { pathname: string; state: unknown } = '/runs/run-1') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/runs/:runId" element={<RunDetail />} />
        <Route path="/app/:orgName/:workspaceName/runs/:runId" element={<RunDetail />} />
        <Route path="/app/:orgName/workspaces/:workspaceName/runs/:runId" element={<RunDetail />} />
      </Routes>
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

it('keeps the apply finished when the run was canceled during its post-apply tasks', async () => {
  const detail = 'Canceled during the post-apply tasks. The apply had finished.';
  vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
    status: 'canceled', operation: 'plan-and-apply', 'status-detail': detail,
    'status-timestamps': { 'planned-at': '2026-12-27T09:00:00Z', 'applying-at': '2026-12-27T09:05:00Z', 'canceled-at': '2026-12-27T09:09:00Z' },
  } } });
  vi.mocked(runsApi.getPlanDocument).mockResolvedValue({ output: {}, protectedPlan: false, canReadValues: false });
  vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
  vi.mocked(runsApi.getApply).mockResolvedValue({ 'apply-resources': [] });
  vi.mocked(runsApi.getApplyLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
  vi.mocked(runsApi.getPlacement).mockResolvedValue(null as never);
  renderRun();

  expect(await screen.findByText(detail)).toBeVisible();
  expect(screen.getByRole('button', { name: /Applied/ })).toBeInTheDocument();
  expect(screen.queryByText('Apply Cancelled')).not.toBeInTheDocument();
});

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

it('takes a missing run back to its own organization', async () => {
  vi.mocked(runsApi.get).mockRejectedValue(Object.assign(new Error('Missing'), { status: 404 }));
  renderRun('/app/acme/network/runs/run-1');
  expect(await screen.findByRole('link', { name: 'Back to Workspaces' })).toHaveAttribute('href', '/app/acme/workspaces');
});

it.each([
  { operation: 'plan-and-apply', name: 'Apply Plan', dismissal: 'Escape' },
  { operation: 'plan-and-apply', name: 'Discard Plan', dismissal: 'Cancel' },
  { operation: 'destroy', name: 'Confirm Destroy', dismissal: 'Escape' },
])('returns focus to $name after dismissal with $dismissal', async ({ operation, name, dismissal }) => {
  vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
    status: 'planned', operation,
    actions: { 'is-confirmable': true, 'is-discardable': true },
    permissions: { 'can-apply': true, 'can-discard': true },
  } } });
  vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
  vi.mocked(runsApi.getPlacement).mockResolvedValue(null as never);
  renderRun();
  const user = userEvent.setup();
  const opener = await screen.findByRole('button', { name });
  opener.focus();
  await user.keyboard('{Enter}');
  const dialog = screen.getByRole('dialog', { name });
  if (dismissal === 'Escape') {
    await user.keyboard('{Escape}');
  } else {
    const cancel = within(dialog).getByRole('button', { name: 'Cancel' });
    expect(cancel).toHaveFocus();
    await user.keyboard('{Enter}');
  }
  await waitFor(() => {
    expect(dialog).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });
});

it('returns focus to Delete kept state after Escape', async () => {
  vi.mocked(runsApi.get).mockResolvedValue({ data: {
    id: 'run-1', type: 'runs', attributes: { status: 'errored', operation: 'plan-and-apply' },
    relationships: { workspace: { data: { type: 'workspaces', id: 'ws-1' } } },
  } });
  vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
  vi.mocked(runsApi.getPlacement).mockResolvedValue(null as never);
  vi.mocked(runsApi.getPlanDocument).mockResolvedValue({
    output: { 'has-changes': true }, protectedPlan: false, canReadValues: false,
  });
  vi.mocked(keptStatesApi.list).mockResolvedValue([{
    id: 'kept-1', run_id: 'run-1', attempt: 1, sequence: null, final: true,
    size: 1024, kept_at: '2026-12-27T09:00:00Z', reason: 'job-terminal',
  }]);
  renderRun();

  const user = userEvent.setup();
  const opener = await screen.findByRole('button', { name: 'Delete kept state kept-1' });
  opener.focus();
  await user.keyboard('{Enter}');
  const dialog = screen.getByRole('dialog', { name: 'Delete kept state?' });
  await user.keyboard('{Escape}');
  await waitFor(() => {
    expect(dialog).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });
});

it.each([
  { action: 'discard', button: 'Discard Plan', conflict: false },
  { action: 'discard', button: 'Discard Plan', conflict: true },
  { action: 'apply', button: 'Apply Plan', conflict: true },
] as const)('reads the run again or names the refusal after $action with conflict=$conflict', async ({ action, button, conflict }) => {
  vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
    status: 'planned', operation: 'plan-and-apply',
    actions: { 'is-confirmable': true, 'is-discardable': true },
    permissions: { 'can-apply': true, 'can-discard': true },
  } } });
  vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
  vi.mocked(runsApi.getPlacement).mockResolvedValue(null as never);
  const reason = action === 'apply'
    ? 'Run was not paused for confirmation; apply not allowed.'
    : 'Run was not paused for confirmation or priority; discard not allowed.';
  const error = vi.spyOn(toast, 'error');
  vi.mocked(runsApi[action]).mockImplementation(() => {
    if (conflict) return Promise.reject(Object.assign(new Error(reason), { status: 409 }));
    return Promise.resolve({ data: { id: 'run-1', type: 'runs', attributes: { status: 'discarded' } } });
  });
  renderRun();

  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: button }));
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: button }));
  if (conflict) {
    await waitFor(() => expect(error).toHaveBeenCalledWith(reason));
  } else {
    await waitFor(() => { expect(runsApi.get).toHaveBeenCalledTimes(2); });
  }
});

it('shows Planned while a run whose plan changes only an output waits for confirmation', async () => {
  vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
    status: 'planned', operation: 'plan-and-apply', 'has-changes': true,
    'status-timestamps': { 'planned-at': '2026-12-27T09:00:00Z' },
    actions: { 'is-confirmable': true }, permissions: { 'can-apply': true },
  } } });
  vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
  vi.mocked(runsApi.getPlacement).mockResolvedValue(null as never);
  vi.mocked(runsApi.getPlanDocument).mockResolvedValue({
    output: { output_changes: { region: { actions: ['update'] } } }, protectedPlan: false, canReadValues: true,
  });
  renderRun();
  await screen.findByRole('button', { name: 'Apply Plan' });
  await waitFor(() => { expect(runsApi.getPlanDocument).toHaveBeenCalled(); });
  await act(async () => { await Promise.resolve(); });
  expect(screen.getAllByText('Planned')).not.toHaveLength(0);
  expect(screen.queryByText('Finished')).not.toBeInTheDocument();
});

it('offers a Plan user no Apply or Discard on a planned run that waits for confirmation', async () => {
  vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
    status: 'planned', operation: 'plan-and-apply',
    actions: { 'is-confirmable': true, 'is-discardable': true },
    permissions: { 'can-apply': false, 'can-discard': false },
  } } });
  vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
  vi.mocked(runsApi.getPlacement).mockResolvedValue(null as never);
  renderRun();
  expect(await screen.findAllByText('Planned')).not.toHaveLength(0);
  expect(screen.queryByRole('button', { name: 'Apply Plan' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Discard Plan' })).toBeNull();
});

it.each([
  { canApply: true, offered: true },
  { canApply: false, offered: false },
])('offers the re-queue of a lost apply only to a caller who can apply (can-apply $canApply)', async ({ canApply, offered }) => {
  vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
    status: 'errored', operation: 'plan-and-apply',
    'error-message': 'launcher lost during apply: the apply was not retried, because running it twice could change infrastructure twice; re-queue the apply to apply the saved plan as a new attempt',
    'status-timestamps': { 'planned-at': '2026-12-01T10:00:00Z', 'applying-at': '2026-12-01T10:01:00Z', 'errored-at': '2026-12-01T10:05:00Z' },
    permissions: { 'can-apply': canApply },
  } } });
  vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
  vi.mocked(runsApi.getPlacement).mockResolvedValue(null as never);
  renderRun();
  expect(await screen.findByTestId('lost-apply-requeue')).toHaveTextContent('The launcher running this apply was lost');
  if (offered) {
    expect(screen.getByRole('button', { name: 'Re-queue apply' })).toBeVisible();
  } else {
    expect(screen.queryByRole('button', { name: 'Re-queue apply' })).toBeNull();
    expect(screen.getByTestId('lost-apply-requeue')).not.toHaveTextContent('Re-queue it');
  }
});

it('shows why the API refused to discard a plan', async () => {
  vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
    status: 'planned', operation: 'plan-and-apply',
    actions: { 'is-confirmable': true, 'is-discardable': true },
    permissions: { 'can-apply': true, 'can-discard': true },
  } } });
  vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
  vi.mocked(runsApi.getPlacement).mockResolvedValue(null as never);
  const reason = 'The workspace is locked.';
  vi.mocked(runsApi.discard).mockRejectedValue(new Error(reason));
  const error = vi.spyOn(toast, 'error');
  renderRun();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Discard Plan' }));
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /discard/i }));
  await waitFor(() => expect(error).toHaveBeenCalledWith(reason));
});

it('shows the failed apply counts and opens raw output from the collapsed error', async () => {
  localStorage.removeItem('run-run-1-apply-ui-state');
  const log = [
    'terraform_data.first: Creation complete after 0s [id=first]',
    'terraform_data.second: Creating...',
    '╷',
    '│ Error: local-exec provisioner error',
    '│   with terraform_data.second,',
    '│   on main.tf line 2, in resource "terraform_data" "second":',
    '│ Error running command: exit status 1.',
    '╵',
  ].join('\n');
  vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
    status: 'errored', operation: 'plan-and-apply',
    'status-timestamps': { 'planned-at': '2026-12-27T09:00:00Z', 'applying-at': '2026-12-27T09:05:00Z' },
  } } });
  vi.mocked(runsApi.getPlanDocument).mockResolvedValue({ output: {
    resource_changes: ['first', 'second', 'third'].map(name => ({
      address: `terraform_data.${name}`, change: { actions: ['create'] },
    })),
  }, protectedPlan: false, canReadValues: false });
  vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
  vi.mocked(runsApi.getApplyLogs).mockResolvedValue({ bytes: log.length, text: log, done: true });
  vi.mocked(runsApi.getApply).mockResolvedValue({});
  vi.mocked(runsApi.getPlacement).mockResolvedValue(null as never);
  const user = userEvent.setup();
  renderRun();
  expect(await screen.findByText('Not started')).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Apply Error' })).not.toBeInTheDocument();
  const header = screen.getByRole('button', { name: /Apply Phase/ });
  await user.click(header);
  expect(header).toHaveTextContent('1 added');
  expect(header).toHaveTextContent('1 failed');
  expect(header).toHaveTextContent('1 not started');
  expect(screen.getByRole('heading', { name: 'Apply Error' })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'View raw output' }));
  expect(header).toHaveAttribute('aria-expanded', 'true');
  const rawOutput = screen.getByRole('log', { name: 'Run output log' });
  expect(rawOutput).toBeVisible();
  expect(rawOutput.textContent?.split('\n')).toContain('terraform_data.first: Creation complete after 0s [id=first]');
  await user.click(header);
  await user.click(header);
  expect.soft(screen.queryByRole('button', { name: 'Terminal' })).not.toBeInTheDocument();

  await user.click(header);
  await user.click(screen.getByRole('button', { name: 'View raw output' }));
  await user.click(screen.getByRole('button', { name: 'JSON' }));
  await user.click(header);
  await user.click(header);
  expect(screen.getByRole('button', { name: 'JSON' })).toHaveClass('bg-primary');
  localStorage.removeItem('run-run-1-apply-ui-state');
});

it('waits for apply output and counts completed log rows when stored rows are absent', async () => {
  vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
    status: 'applied', operation: 'plan-and-apply',
    'status-timestamps': { 'planned-at': '2026-12-27T09:00:00Z', 'applying-at': '2026-12-27T09:05:00Z' },
  } } });
  vi.mocked(runsApi.getPlanDocument).mockResolvedValue({ output: {}, protectedPlan: false, canReadValues: false });
  vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
  vi.mocked(runsApi.getApply).mockResolvedValue({
    'resource-additions': 0, 'resource-changes': 0, 'resource-destructions': 0,
  });
  vi.mocked(runsApi.getOutputs).mockResolvedValue([]);
  vi.mocked(runsApi.getPlacement).mockResolvedValue(null as never);
  let resolveLog!: (value: LogChunk) => void;
  vi.mocked(runsApi.getApplyLogs).mockReturnValue(new Promise(resolve => { resolveLog = resolve; }));
  const user = userEvent.setup();
  const client = renderRun();
  const header = await screen.findByRole('button', { name: /Applied/ });
  await waitFor(() => {
    expect(client.getQueryState(['run-apply-state', 'run-1', '2026-12-27T09:05:00Z', true])?.status).toBe('success');
  });
  if (header.getAttribute('aria-expanded') === 'false') await user.click(header);
  expect.soft(screen.queryByText('Loading apply output...')).toBeVisible();
  expect.soft(screen.queryByText('No resources were modified')).not.toBeInTheDocument();

  const log = 'terraform_data.first: Creation complete after 0s [id=first]\n';
  resolveLog({ bytes: log.length, text: log, done: true });
  await screen.findByText('Added');
  await user.click(header);
  expect(header).toHaveTextContent('1 added');
});

describe('lost apply logs', () => {
  const applyingAt = '2026-12-27T09:05:00Z';

  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
      status: 'errored', operation: 'plan-and-apply', 'error-message': 'launcher lost during apply',
      'status-timestamps': { 'planned-at': '2026-12-27T09:00:00Z', 'applying-at': applyingAt },
    } } });
    vi.mocked(runsApi.getPlanDocument).mockResolvedValue({ output: {}, protectedPlan: false, canReadValues: false });
    vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
    vi.mocked(runsApi.getApply).mockResolvedValue({});
    vi.mocked(runsApi.getPlacement).mockResolvedValue(null as never);
  });

  afterEach(() => { vi.useRealTimers(); });

  it.each([
    { log: '', message: 'No apply output was recorded.' },
    { log: 'Opening message\n', message: 'The apply log may remain incomplete.' },
  ])('describes an unsealed log after polling and retry as "$message"', async ({ log, message }) => {
    vi.mocked(runsApi.getApplyLogs)
      .mockResolvedValueOnce({ bytes: log.length, text: log, done: false })
      .mockResolvedValue({ bytes: 0, text: '', done: false });
    renderRun();
    await act(() => vi.advanceTimersByTimeAsync(242_000));

    const notice = screen.getByText(message).closest<HTMLElement>('[role="alert"]')!;
    const reads = vi.mocked(runsApi.getApplyLogs).mock.calls.length;
    fireEvent.click(within(notice).getByRole('button', { name: 'Try again' }));
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(runsApi.getApplyLogs).toHaveBeenCalledTimes(reads + 1);
    expect(runsApi.getApplyLogs).toHaveBeenLastCalledWith('run-1', { offset: log.length, signal: expect.any(AbortSignal) });
    expect(screen.getByText(message)).toBeVisible();
  });

  it.each(['', 'Opening message\n'])('keeps waiting for resource rows when the initial log is %j', async (head) => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    vi.mocked(runsApi.getApplyLogs)
      .mockResolvedValueOnce({ bytes: head.length, text: head, done: false })
      .mockResolvedValue({ bytes: 0, text: '', done: false });
    renderRun();
    await act(() => vi.advanceTimersByTimeAsync(10));
    const header = screen.getByRole('button', { name: /Apply Phase/ });
    if (header.getAttribute('aria-expanded') === 'false') await user.click(header);
    await act(() => vi.advanceTimersByTimeAsync(32_000));
    expect.soft(screen.queryByText('Loading apply output...')).toBeVisible();
    expect.soft(screen.queryByText('Apply resource results are unavailable.')).not.toBeInTheDocument();
    expect.soft(screen.queryByText('No resources were modified')).not.toBeInTheDocument();

    const tail = 'terraform_data.first: Creation complete after 0s [id=first]\n';
    vi.mocked(runsApi.getApplyLogs).mockResolvedValueOnce({ bytes: tail.length, text: tail, done: true });
    await act(() => vi.advanceTimersByTimeAsync(3_000));
    expect(screen.getByText('terraform_data.first')).toBeVisible();
  });
});

it('keeps waiting for resource results after a protected status log finishes', async () => {
  vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
    status: 'applied', operation: 'plan-and-apply',
    'status-timestamps': { 'planned-at': '2026-12-27T09:00:00Z', 'applying-at': '2026-12-27T09:05:00Z' },
  } } });
  let resolvePlan!: (value: Awaited<ReturnType<typeof runsApi.getPlanDocument>>) => void;
  vi.mocked(runsApi.getPlanDocument).mockReturnValue(new Promise(resolve => { resolvePlan = resolve; }));
  vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
  const log = 'OpenTofu apply started.\nProtected plan delivery\n\nExecution finished.\n';
  vi.mocked(runsApi.getApplyLogs).mockResolvedValue({ bytes: log.length, text: log, done: true });
  vi.mocked(runsApi.getApply).mockResolvedValue({
    'resource-additions': 0, 'resource-changes': 0, 'resource-destructions': 0,
  });
  vi.mocked(runsApi.getOutputs).mockResolvedValue([]);
  vi.mocked(runsApi.getPlacement).mockResolvedValue(null as never);
  const client = renderRun();
  const header = await screen.findByRole('button', { name: /Applied/ });
  await waitFor(() => {
    expect(client.getQueryState(['run-apply-log', 'run-1', '2026-12-27T09:05:00Z'])?.status).toBe('success');
  });
  if (header.getAttribute('aria-expanded') === 'false') await userEvent.click(header);
  expect.soft(screen.queryByText('No resources were modified')).not.toBeInTheDocument();
  expect(screen.getByText('Loading apply output...')).toBeVisible();

  resolvePlan({ output: { resource_changes: [] }, protectedPlan: true, canReadValues: false });
  expect(await screen.findByText('No resources were modified')).toBeVisible();
});

it('counts a completed protected replacement from GetApply rows', async () => {
  vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
    status: 'applied', operation: 'plan-and-apply',
    'status-timestamps': { 'planned-at': '2026-12-27T09:00:00Z', 'applying-at': '2026-12-27T09:05:00Z' },
  } } });
  vi.mocked(runsApi.getPlanDocument).mockResolvedValue({ output: {
    resource_changes: [{ address: 'terraform_data.fixture', resource_index: 0, change: { actions: ['delete', 'create'] } }],
  }, protectedPlan: true, canReadValues: false });
  vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
  vi.mocked(runsApi.getApplyLogs).mockResolvedValue({ bytes: 20, text: 'Execution finished.\n', done: true });
  vi.mocked(runsApi.getApply).mockResolvedValue({
    'resource-additions': 0, 'resource-changes': 0, 'resource-destructions': 0,
    'apply-resources': [{ address: 'terraform_data.fixture', status: 'completed', action: 'replace' }],
  });
  vi.mocked(runsApi.getOutputs).mockResolvedValue([]);
  vi.mocked(runsApi.getPlacement).mockResolvedValue(null as never);
  renderRun();
  const header = await screen.findByRole('button', { name: /Applied/ });
  if (header.getAttribute('aria-expanded') === 'false') await userEvent.click(header);
  expect(await screen.findByText('Replaced')).toBeVisible();
  await userEvent.click(header);
  expect(within(header).getByText('1 added')).toBeVisible();
  expect(within(header).getByText('1 destroyed')).toBeVisible();
});

it.each([
  {
    label: 'a platform message while the trace is unavailable',
    errorMessage: 'The runner lost its connection.',
    log: '',
    message: 'The runner lost its connection.',
  },
  {
    label: 'a short notice for an unparsed trace',
    errorMessage: '',
    log: '\x1b[31mRunner exited\x1b[0m\nUnstructured output from the runner\n',
    message: 'Open the raw output to see the error details.',
  },
  {
    label: 'the first diagnostic and a count of the rest',
    errorMessage: '',
    log: '╷\n│ Error: Input is missing\n╵\n╷\n│ Error: Provider refused the request\n╵\n',
    message: '1 more error in the trace',
  },
  {
    label: 'a public log download before the protected plan loads',
    errorMessage: '',
    log: 'OpenTofu apply started.\nProtected plan delivery\n\nExecution failed. Private diagnostics are available to authorized readers.\n',
    message: 'Open the raw output to see the error details.',
    publicLog: true,
  },
  {
    label: 'a partial trace while a lost apply is being archived',
    partialLog: true,
    errorMessage: 'launcher lost during apply',
    log: 'Opening message\n',
    message: 'launcher lost during apply',
  },
  {
    label: 'a partial public log download',
    partialLog: true,
    errorMessage: 'The runner lost its connection.',
    log: 'OpenTofu apply started.\nProtected',
    message: 'The runner lost its connection.',
    publicLog: true,
  },
])('shows $label when apply is collapsed', async ({ errorMessage, log, message, publicLog, partialLog }) => {
  vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
    status: 'errored', operation: 'plan-and-apply', 'error-message': errorMessage,
    'status-timestamps': { 'planned-at': '2026-12-27T09:00:00Z', 'applying-at': '2026-12-27T09:05:00Z' },
  } } });
  if (publicLog) vi.mocked(runsApi.getPlanDocument).mockReturnValue(new Promise(() => {}));
  else vi.mocked(runsApi.getPlanDocument).mockResolvedValue({ output: {}, protectedPlan: false, canReadValues: false });
  vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
  vi.mocked(runsApi.getApply).mockResolvedValue({
    'resource-additions': 0, 'resource-changes': 0, 'resource-destructions': 0,
  });
  vi.mocked(runsApi.getApplyLogs).mockResolvedValue({ bytes: log.length, text: log, done: !partialLog });
  vi.mocked(runsApi.getPlacement).mockResolvedValue(null as never);
  const user = userEvent.setup();
  renderRun();

  await screen.findByRole('heading', { name: /Apply Error/ });
  const header = screen.getByRole('button', { name: /Apply Phase/ });
  await user.click(header);
  const notice = screen.getByRole('heading', { name: 'Apply Error' }).parentElement!;
  expect.soft(notice).toHaveAttribute('role', 'alert');
  expect.soft(notice).toHaveTextContent(message);
  expect(notice.textContent).not.toContain('Unstructured output from the runner');
  const download = within(notice).queryByRole('button', { name: 'Download full trace' });
  const rawOutput = within(notice).queryByRole('button', { name: 'View raw output' });
  if (publicLog) {
    expect(download).not.toBeInTheDocument();
    expect(within(notice).getByRole('button', { name: 'Download public log' })).toBeVisible();
    expect(rawOutput).toBeVisible();
  } else if (partialLog) {
    expect(download).not.toBeInTheDocument();
    expect(within(notice).getByRole('button', { name: 'Download partial trace' })).toBeVisible();
  } else if (log) {
    expect(download).toBeVisible();
    expect(rawOutput).toBeVisible();
  } else {
    expect(download).not.toBeInTheDocument();
    expect(rawOutput).not.toBeInTheDocument();
  }
});

it('shows a queued run with the same Queued badge as the Runs tab', async () => {
  vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
    status: 'pending', operation: 'plan-and-apply', 'position-in-queue': 2,
  } } });
  vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
  vi.mocked(runsApi.getPlacement).mockResolvedValue(null as never);
  renderRun();

  expect(await screen.findByText('Queued (2)')).toBeVisible();
  expect(screen.queryByText('Pending')).not.toBeInTheDocument();
});

it('keeps the Pending badge for a pending run with nothing ahead', async () => {
  vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
    status: 'pending', operation: 'plan-and-apply', 'position-in-queue': 0,
  } } });
  vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
  vi.mocked(runsApi.getPlacement).mockResolvedValue(null as never);
  renderRun();

  expect(await screen.findByText('Pending')).toBeVisible();
  expect(screen.queryByText(/Queued/)).not.toBeInTheDocument();
});

it('offers the force-cancel of a lost apply that still holds its workspace, and its re-queue only after that', async () => {
  const run = (forceable: boolean) => ({ data: { id: 'run-1', type: 'runs', attributes: {
    status: 'errored', operation: 'plan-and-apply', 'error-message': 'launcher lost during apply: the apply was not retried, because running it twice could change infrastructure twice; re-queue the apply to apply the saved plan as a new attempt',
    'status-timestamps': { 'planned-at': '2027-01-01T10:00:00Z', 'applying-at': '2027-01-01T10:01:00Z' },
    actions: { 'is-force-cancelable': forceable }, permissions: { 'can-force-cancel': true },
  } } });
  vi.mocked(runsApi.get).mockResolvedValue(run(true));
  vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
  vi.mocked(runsApi.getPlacement).mockResolvedValue({ queue_reason: 'workspace_apply_ending', blocked_by_run: 'run-1', driver: '' } as never);
  vi.mocked(runsApi.forceCancel).mockImplementation(() => {
    vi.mocked(runsApi.get).mockResolvedValue(run(false));
    vi.mocked(runsApi.getPlacement).mockResolvedValue({ queue_reason: '', driver: '' } as never);
    return Promise.resolve(undefined);
  });
  renderRun();

  await userEvent.click(await screen.findByRole('button', { name: 'Force-cancel' }));
  expect(screen.queryByTestId('lost-apply-requeue')).not.toBeInTheDocument();
  expect(screen.getByText(/could change infrastructure twice/)).toBeInTheDocument();
  expect(screen.queryByText(/re-queue the apply/)).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'It has stopped, force-cancel' }));
  expect(runsApi.forceCancel).toHaveBeenCalledWith('run-1');
  expect(await screen.findByTestId('lost-apply-requeue')).toBeInTheDocument();
  expect(screen.queryByTestId('ending-apply')).not.toBeInTheDocument();
});

it('offers no re-queue of a lost apply before it knows whether the workspace is free, and asks again until it does', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
      status: 'errored', operation: 'plan-and-apply', 'error-message': 'launcher lost during apply: the apply was not retried, because running it twice could change infrastructure twice; re-queue the apply to apply the saved plan as a new attempt',
      'status-timestamps': { 'planned-at': '2026-12-30T10:00:00Z', 'applying-at': '2026-12-30T10:01:00Z' },
    } } });
    vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
    vi.mocked(runsApi.getPlacement).mockRejectedValue(new Error('unavailable'));
    renderRun();

    expect(await screen.findByText('Could not load run placement')).toBeInTheDocument();
    expect(screen.queryByTestId('lost-apply-requeue')).not.toBeInTheDocument();
    expect(screen.queryByText(/re-queue the apply/)).not.toBeInTheDocument();

    vi.mocked(runsApi.getPlacement).mockResolvedValue({ queue_reason: '', driver: '' } as never);
    await act(async () => { await vi.advanceTimersByTimeAsync(11_000); });
    expect(await screen.findByTestId('lost-apply-requeue')).toBeInTheDocument();
    expect(screen.getByText(/re-queue the apply/)).toBeInTheDocument();
    expect(screen.queryByText('Could not load run placement')).not.toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

it('warns on a plan that can miss what the apply before it did', async () => {
  const detail = 'An apply before this one may have made changes that the state does not show. Compare this plan with your infrastructure before you apply it.';
  vi.mocked(runsApi.get).mockResolvedValue({ data: { id: 'run-1', type: 'runs', attributes: {
    status: 'planned', operation: 'plan-and-apply', 'status-detail': detail, actions: { 'is-confirmable': true },
  } } });
  vi.mocked(runsApi.getPlanLogs).mockResolvedValue({ bytes: 0, text: '', done: true });
  vi.mocked(runsApi.getPlacement).mockResolvedValue({ queue_reason: '', driver: '' } as never);
  renderRun();
  expect(await screen.findByTestId('undelivered-apply')).toHaveTextContent(detail);
  expect(screen.getAllByText(detail)).toHaveLength(1);
});
