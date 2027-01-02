// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The runs dialog of a workflow (the workflow run control spec, AC-16): Cancel and Relaunch follow the
// run's `permissions`, a run says who launched it and what it was relaunched from, and against an API
// without `permissions` the dialog shows what it showed before.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import { pagedRoute } from '@/test/jsonapi-fetch';
import { WorkflowRunsDialog } from './WorkflowRunsDialog';

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() }));
vi.mock('@/api/client', () => ({ apiClient: http }));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

type Attributes = Record<string, unknown>;

const ORIGIN = 'aaaaaaaa-1111-4111-8111-111111111111';
const RUN = 'bbbbbbbb-2222-4222-8222-222222222222';
const NEW = 'cccccccc-3333-4333-8333-333333333333';
const may = (cancel: boolean, relaunch: boolean, approve?: boolean) =>
  ({ 'can-cancel': cancel, 'can-relaunch': relaunch, ...(approve === undefined ? {} : { 'can-approve': approve }) });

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
const step = (identifier: string, status: string, attributes: Attributes = {}) =>
  ({ id: `step-${identifier}`, type: 'ansible-workflow-node-jobs', attributes: { identifier, 'node-type': 'job_template', status, ...attributes } });

let runs: ReturnType<typeof run>[];
let steps: ReturnType<typeof step>[];

beforeEach(() => {
  vi.clearAllMocks();
  runs = [run(RUN, { 'launched-by': 'avery', 'cancel-requested-at': null, permissions: may(true, false) })];
  steps = [step('build', 'running'), step('deploy', 'pending')];
  http.get.mockImplementation((url: string) => {
    const request = new URL(url, 'https://test.invalid');
    if (request.pathname === '/ansible/workflows/wf-1/jobs') {
      return Promise.resolve(pagedRoute(runs, 50)(undefined, request.searchParams).body);
    }
    const found = runs.find((r) => url === `/ansible/workflow-jobs/${r.id}`);
    return found ? Promise.resolve({ data: found, included: steps }) : Promise.reject(new Error('Not Found'));
  });
});

function open(initialRunId?: string, client = new QueryClient({ defaultOptions: { queries: { retry: false } } }), canExecute = true) {
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <WorkflowRunsDialog open onOpenChange={vi.fn()} workflowId="wf-1" workflowName="nightly-flow" orgName="acme" canExecute={canExecute} initialRunId={initialRunId} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}
const header = async () => within(await screen.findByTestId('workflow-run'));

describe('WorkflowRunsDialog', () => {
  it.each([
    { decision: 'Approve', conflict: false },
    { decision: 'Deny', conflict: false },
    { decision: 'Approve', conflict: true },
  ])('settles the gate or names the refusal after choosing $decision with conflict=$conflict', async ({ decision, conflict }) => {
    steps = [step('gate', 'running', { 'node-type': 'approval' })];
    const reason = 'node is not awaiting approval';
    http.post.mockImplementation(() => {
      steps = [step('gate', decision === 'Approve' ? 'successful' : 'failed', { 'node-type': 'approval' })];
      if (conflict) return Promise.reject(Object.assign(new Error(reason), { status: 409 }));
      return Promise.resolve({});
    });
    const user = open(RUN);
    await user.click(await screen.findByRole('button', { name: decision }));
    if (conflict) {
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith(reason));
    } else {
      await waitFor(() => { expect(screen.queryByRole('button', { name: decision })).not.toBeInTheDocument(); });
    }
  });

  it('opens the steps and relaunch control of the 51st run', async () => {
    runs = Array.from({ length: 51 }, (_, index) => run(`run-${index + 1}`, {
      name: `Nightly flow ${index + 1}`, status: 'completed', permissions: may(false, true),
    }));
    const user = open();
    expect(await screen.findByRole('button', { name: /^Nightly flow 1\b/ })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(await screen.findByRole('button', { name: /^Nightly flow 51\b/ }));
    expect(await screen.findByText('build')).toBeVisible();
    expect((await header()).getByRole('button', { name: 'Relaunch' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Runs of nightly-flow' }));
    expect(await screen.findByRole('button', { name: /^Nightly flow 51\b/ })).toBeVisible();
  });

  it.each([
    { case: 'a project grant alone', canExecute: false, approve: true, offered: true },
    { case: 'no right on this workflow', canExecute: true, approve: false, offered: false },
    { case: 'an API that does not say', canExecute: true, approve: undefined, offered: true },
  ])('offers the decision by what the run allows: $case', async ({ canExecute, approve, offered }) => {
    runs = [run(RUN, { permissions: may(true, false, approve) })];
    steps = [step('gate', 'running', { 'node-type': 'approval', 'approval-message': 'Confirm the rollback is ready.' })];
    open(RUN, undefined, canExecute);
    const gate = within(await screen.findByTestId('workflow-step-gate'));
    expect(gate.getByText('Confirm the rollback is ready.')).toBeInTheDocument();
    expect(gate.getByText('Awaiting approval')).toBeInTheDocument();
    for (const name of ['Approve', 'Deny']) {
      expect(gate.queryAllByRole('button', { name })).toHaveLength(offered ? 1 : 0);
    }
  });

  it('shows a sync that waits for a launcher as queued, and links its output', async () => {
    const sync = (identifier: string, status: string, syncStatus: string) => ({
      ...step(identifier, status, { 'node-type': 'inventory_sync', 'sync-status': syncStatus }),
      relationships: { inventory: { data: { id: 'inv-1', type: 'ansible-inventories' } } },
    });
    steps = [sync('waits', 'running', 'pending'), sync('syncs', 'running', 'running'), sync('broke', 'failed', 'failed')];
    open(RUN);
    for (const [identifier, label] of [['waits', 'Queued'], ['syncs', 'Running'], ['broke', 'Failed']]) {
      const row = within(await screen.findByTestId(`workflow-step-${identifier}`));
      expect(row.getByText(label)).toBeInTheDocument();
      expect(row.getByRole('link', { name: 'sync history' })).toHaveAttribute('href', '/app/acme/ansible/inventories/inv-1?tab=syncs');
    }
  });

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

  it('returns to the newest page after relaunching the 51st run', async () => {
    runs = Array.from({ length: 50 }, (_, index) => run(`run-${index + 1}`, { name: `Nightly flow ${index + 1}` }));
    runs.push(run(RUN, { name: 'Old run', status: 'failed', permissions: may(false, true) }));
    const relaunched = run(NEW, { name: 'Relaunched run', status: 'pending' }, RUN);
    http.post.mockImplementation(() => {
      runs.unshift(relaunched);
      return Promise.resolve({ data: relaunched });
    });

    const user = open();
    expect(await screen.findByRole('button', { name: /^Nightly flow 1\b/ })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(await screen.findByRole('button', { name: /^Old run\b/ }));
    await user.click((await header()).getByRole('button', { name: 'Relaunch' }));
    await waitFor(() => { expect(screen.getByTestId('workflow-run')).toHaveAttribute('data-run-id', NEW); });
    await user.click(screen.getByRole('button', { name: 'Runs of nightly-flow' }));

    expect(await screen.findByRole('button', { name: /^Relaunched run\b/ })).toBeVisible();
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

  it('shows the API reason under the failed step that reported it', async () => {
    const reason = "the node's verbosity differs from the job template's. Set the node's verbosity to 0 to inherit the template's verbosity";
    steps = [step('build', 'failed', { 'status-reason': reason }), step('deploy', 'failed')];
    open(RUN);

    const build = within(await screen.findByTestId('workflow-step-build'));
    expect(build.getByText('Failed')).toBeInTheDocument();
    expect(build.getByText(reason)).toBeInTheDocument();
    expect(screen.getByTestId('workflow-step-deploy')).toHaveTextContent(/^deployjob_templateFailed$/);
  });

  it.each(['canceled', 'skipped'])('shows the API reason under a %s step', async (status) => {
    steps = [step('build', status, { 'status-reason': 'the launcher did not confirm the stop' })];
    open(RUN);
    expect(within(await screen.findByTestId('workflow-step-build')).getByText('the launcher did not confirm the stop')).toBeInTheDocument();
  });

  // The published job values spec (#1629, AC-14).
  describe('values from earlier nodes', () => {
    const names = (received: string[], withheld: { name: string; reason: string }[] = [], hidden = 0, omitted = 0) =>
      ({ 'received-artifact-names': received, 'withheld-artifact-names': withheld, 'hidden-artifact-count': hidden, 'omitted-artifact-count': omitted });
    const node = async (identifier: string) => {
      await header();
      return screen.getByTestId(`workflow-step-${identifier}`);
    };

    it('lists what a node received, and what it was not given with the reasons', async () => {
      steps = [step('deploy', 'successful', names(['build', 'region'], [
        { name: 'theirs', reason: 'other-project' },
        { name: 'ansible_user', reason: 'launch-rule' },
        { name: 'other', reason: 'other-project' },
        { name: 'late', reason: 'not-prompted' },
        { name: 'big', reason: 'too-large' },
        { name: 'new', reason: 'something-newer' },
      ], 2, 7))];
      open(RUN);
      const deploy = await node('deploy');
      expect(deploy).toHaveTextContent('Accepted from earlier nodes: build, region');
      expect(deploy).toHaveTextContent('Not passed: theirs, other (published in another project)');
      expect(deploy).toHaveTextContent('Not passed: ansible_user (a launch may not set it)');
      expect(deploy).toHaveTextContent('Not passed: late (the template does not prompt for variables)');
      expect(deploy).toHaveTextContent('Not passed: big (together over 256 KiB)');
      expect(deploy).toHaveTextContent('Not passed: new (something-newer)');
      expect(deploy).toHaveTextContent('Not passed: 7 more values');
      expect(deploy).toHaveTextContent('2 values that are not to be logged are not named here.');
    });

    it('says that there are values it does not name, alone', async () => {
      steps = [step('deploy', 'successful', names([], [], 1))];
      open(RUN);
      const deploy = await node('deploy');
      expect(deploy).toHaveTextContent('1 value that is not to be logged is not named here.');
      expect(deploy).not.toHaveTextContent('Accepted');
      expect(deploy).not.toHaveTextContent('Not passed');
    });

    it('says nothing for a node that was handed nothing, nor against an API without the members', async () => {
      steps = [step('build', 'successful', names([])), step('deploy', 'successful')];
      open(RUN);
      expect((await node('build')).textContent).toBe('buildjob_templateSuccessful');
      expect((await node('deploy')).textContent).toBe('deployjob_templateSuccessful');
    });
  });
});
