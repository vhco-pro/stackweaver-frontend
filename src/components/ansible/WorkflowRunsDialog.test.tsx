// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// The runs dialog of a workflow (the workflow run control spec, AC-16): Cancel and Relaunch follow the
// run's `permissions`, a run says who launched it and what it was relaunched from, and against an API
// without `permissions` the dialog shows what it showed before.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import { WorkflowRunsDialog } from './WorkflowRunsDialog';

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() }));
vi.mock('@/api/client', () => ({ apiClient: http }));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

type Attributes = Record<string, unknown>;

const ORIGIN = 'aaaaaaaa-1111-4111-8111-111111111111';
const RUN = 'bbbbbbbb-2222-4222-8222-222222222222';
const NEW = 'cccccccc-3333-4333-8333-333333333333';
const may = (cancel: boolean, relaunch: boolean) => ({ 'can-cancel': cancel, 'can-relaunch': relaunch });

function run(id: string, attributes: Attributes = {}, relaunchedFrom?: string) {
  return {
    id, type: 'ansible-workflow-jobs',
    attributes: { name: 'nightly-flow', status: 'running', ...attributes },
    relationships: {
      workflow: { data: { id: 'wf-1', type: 'ansible-workflows' } },
      ...(relaunchedFrom ? { 'relaunched-from': { data: { id: relaunchedFrom, type: 'ansible-workflow-jobs' } } } : {}),
    },
  };
}
const step = (identifier: string, status: string) =>
  ({ id: `step-${identifier}`, type: 'ansible-workflow-node-jobs', attributes: { identifier, 'node-type': 'job_template', status } });

let runs: ReturnType<typeof run>[];
let steps: ReturnType<typeof step>[];

beforeEach(() => {
  vi.clearAllMocks();
  runs = [run(RUN, { 'launched-by': 'avery', 'cancel-requested-at': null, permissions: may(true, false) })];
  steps = [step('build', 'running'), step('deploy', 'pending')];
  http.get.mockImplementation((url: string) => {
    if (url === '/ansible/workflows/wf-1/jobs') return Promise.resolve({ data: runs });
    const found = runs.find((r) => url === `/ansible/workflow-jobs/${r.id}`);
    return found ? Promise.resolve({ data: found, included: steps }) : Promise.reject(new Error('Not Found'));
  });
});

function open(initialRunId?: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <WorkflowRunsDialog open onOpenChange={vi.fn()} workflowId="wf-1" workflowName="nightly-flow" orgName="acme" canExecute initialRunId={initialRunId} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}
const header = async () => within(await screen.findByTestId('workflow-run'));

describe('WorkflowRunsDialog', () => {
  it('names the launcher and the run it was relaunched from on a row', async () => {
    runs = [
      run(RUN, { status: 'pending', 'launched-by': 'avery', permissions: may(true, false) }, ORIGIN),
      run(ORIGIN, { status: 'canceled', 'launched-by': 'blake', permissions: may(false, true) }),
    ];
    open();
    const rows = await screen.findAllByRole('button', { name: /nightly-flow/ });
    expect(rows[0]).toHaveTextContent('Launched by avery');
    expect(rows[0]).toHaveTextContent('relaunched from aaaaaaaa-111');
    expect(rows[0]).toHaveTextContent('Queued');
    expect(rows[1]).toHaveTextContent('Launched by blake');
    expect(rows[1]).not.toHaveTextContent('relaunched from');
    expect(rows[1]).toHaveTextContent('Canceled');
  });

  it('cancels a running run after a confirmation, and says Canceling until it has stopped', async () => {
    http.post.mockImplementation(() => {
      runs = [run(RUN, { 'launched-by': 'avery', 'cancel-requested-at': '2026-12-26T10:00:00Z', permissions: may(false, false) })];
      steps = [step('build', 'running'), step('deploy', 'canceled')];
      return Promise.resolve({ data: runs[0] });
    });
    const user = open(RUN);
    const run1 = await header();
    expect(run1.queryByRole('button', { name: 'Relaunch' })).toBeNull();
    expect(screen.getByText('Queued')).toBeInTheDocument();
    await user.click(run1.getByRole('button', { name: 'Cancel run' }));
    expect(http.post).not.toHaveBeenCalled();
    const confirm = within(await screen.findByRole('dialog', { name: 'Cancel this run?' }));
    await user.click(confirm.getByRole('button', { name: 'Cancel run' }));
    expect(http.post).toHaveBeenCalledWith(`/ansible/workflow-jobs/${RUN}/actions/cancel`);

    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Cancel this run?' })).toBeNull(); });
    expect(await screen.findByText('Canceling')).toBeInTheDocument();
    expect(screen.getByText('Canceled')).toBeInTheDocument();
    expect((await header()).queryByRole('button', { name: 'Cancel run' })).toBeNull();
  });

  it('takes the keyboard back to the run after a cancel, and to the button when the run is kept', async () => {
    http.post.mockImplementation(() => {
      runs = [run(RUN, { 'launched-by': 'avery', 'cancel-requested-at': '2026-12-26T10:00:00Z', permissions: may(false, false) })];
      return Promise.resolve({ data: runs[0] });
    });
    const user = open(RUN);
    const button = (await header()).getByRole('button', { name: 'Cancel run' });
    button.focus();
    await user.keyboard('{Enter}');
    await screen.findByRole('dialog', { name: 'Cancel this run?' });
    await user.keyboard('{Escape}');
    await waitFor(() => { expect(button).toHaveFocus(); });

    await user.keyboard('{Enter}');
    const confirm = within(await screen.findByRole('dialog', { name: 'Cancel this run?' }));
    confirm.getByRole('button', { name: 'Cancel run' }).focus();
    await user.keyboard('{Enter}');
    await waitFor(() => { expect(screen.queryByRole('button', { name: 'Cancel run' })).toBeNull(); });
    expect(await screen.findByText('Canceling')).toBeInTheDocument();
    await waitFor(() => { expect(screen.getByRole('group', { name: 'Run nightly-flow' })).toHaveFocus(); });
  });

  it('keeps the confirmation open with the reason when the cancel is refused', async () => {
    http.post.mockRejectedValue(new Error('the workflow run has already ended'));
    const user = open(RUN);
    await user.click((await header()).getByRole('button', { name: 'Cancel run' }));
    const confirm = within(await screen.findByRole('dialog', { name: 'Cancel this run?' }));
    await user.click(confirm.getByRole('button', { name: 'Cancel run' }));
    expect(await confirm.findByText('the workflow run has already ended')).toBeInTheDocument();
  });

  it('relaunches an ended run, says it was queued, and opens the new run', async () => {
    runs = [run(RUN, { status: 'failed', 'launched-by': 'avery', permissions: may(false, true) })];
    const relaunched = run(NEW, { status: 'pending', 'launched-by': 'casey', permissions: may(true, false) }, RUN);
    http.post.mockImplementation(() => {
      runs = [relaunched, ...runs];
      return Promise.resolve({ data: relaunched });
    });
    const user = open(RUN);
    await user.click((await header()).getByRole('button', { name: 'Relaunch' }));
    expect(http.post).toHaveBeenCalledWith(`/ansible/workflow-jobs/${RUN}/actions/relaunch`);
    await waitFor(() => { expect(screen.getByTestId('workflow-run')).toHaveAttribute('data-run-id', NEW); });
    expect(toast.info).toHaveBeenCalledWith('Run queued', expect.objectContaining({ description: expect.stringContaining('run in progress') as string }));
    const next = await header();
    expect(next.getByText(/Launched by casey/)).toBeInTheDocument();

    await user.click(next.getByRole('button', { name: RUN.slice(0, 12) }));
    await waitFor(() => { expect(screen.getByTestId('workflow-run')).toHaveAttribute('data-run-id', RUN); });
  });

  it('shows why a relaunch was refused', async () => {
    runs = [run(RUN, { status: 'failed', permissions: may(false, true) })];
    http.post.mockRejectedValue(new Error('the workflow already has 20 runs waiting'));
    const user = open(RUN);
    await user.click((await header()).getByRole('button', { name: 'Relaunch' }));
    await waitFor(() => { expect(toast.error).toHaveBeenCalledWith('the workflow already has 20 runs waiting'); });
  });

  it('offers neither action to a caller who may not execute', async () => {
    for (const status of ['running', 'failed']) {
      runs = [run(RUN, { status, permissions: may(false, false) })];
      open(RUN);
      const run1 = await header();
      expect(run1.queryByRole('button', { name: 'Cancel run' })).toBeNull();
      expect(run1.queryByRole('button', { name: 'Relaunch' })).toBeNull();
      cleanup();
    }
  });

  it('shows what it showed before against an API without permissions', async () => {
    runs = [run(RUN, { status: 'pending' })];
    const user = open();
    const row = await screen.findByRole('button', { name: /nightly-flow/ });
    expect(row.textContent).toBe('nightly-flowpending');
    await user.click(row);
    const run1 = await header();
    expect(run1.getByText('pending')).toBeInTheDocument();
    expect(run1.queryByRole('button')).toBeNull();
    expect(screen.queryByText('Queued')).toBeNull();
  });
});
