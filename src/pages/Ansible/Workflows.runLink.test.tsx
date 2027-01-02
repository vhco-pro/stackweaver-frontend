// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// ?workflow=<id>&run=<id> opens the run history of a workflow on that exact run, which says the
// schedule that started it and when it was due, and the browser's back action returns to the page
// the link was on.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, Link, RouterProvider } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Workflows from './Workflows';

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() }));

vi.mock('@/api/client', () => ({ apiClient: http }));
vi.mock('@/contexts/OrganizationContext', () => ({ useOrganization: () => ({ currentOrg: null }) }));
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({ canManageJobTemplates: true, canExecuteJobs: true }),
}));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const notFound = () => Promise.reject(Object.assign(new Error('Not Found'), { status: 404 }));

function run(id: string, attributes: Record<string, unknown> = {}, relationships: Record<string, unknown> = {}) {
  return {
    id, type: 'ansible-workflow-jobs',
    attributes: { name: `nightly-flow ${id}`, status: 'failed', 'started-at': '2027-03-27T01:00:00Z', 'finished-at': '2027-03-27T01:02:00Z', ...attributes },
    relationships: { workflow: { data: { id: 'wf-1', type: 'ansible-workflows' } }, ...relationships },
  };
}
const bySchedule = { schedule: { data: { id: 'sched-1', type: 'schedules' } } };

let runs: Record<string, ReturnType<typeof run>>;
let schedule: () => Promise<unknown>;

beforeEach(() => {
  vi.clearAllMocks();
  runs = { 'run-1': run('run-1', { 'scheduled-for': '2027-03-27T01:00:00Z' }, bySchedule), 'run-2': run('run-2', { status: 'successful' }) };
  schedule = () => Promise.resolve({ data: { id: 'sched-1', type: 'schedules', attributes: { name: 'nightly', timezone: 'Europe/Brussels' } } });
  http.get.mockImplementation((url: string) => {
    if (url.startsWith('/organizations/acme/ansible/workflows')) return Promise.resolve({ data: [{ id: 'wf-1', type: 'ansible-workflows', attributes: { name: 'nightly-flow' } }] });
    if (/^\/ansible\/workflows\/wf-1\/jobs(\?|$)/.test(url)) return Promise.resolve({ data: Object.values(runs) });
    if (url === '/ansible/schedules/sched-1') return schedule();
    const id = /^\/ansible\/workflow-jobs\/(.+)$/.exec(url)?.[1];
    if (id && id in runs) {
      return Promise.resolve({
        data: runs[id],
        included: [{ id: `node-${id}`, type: 'ansible-workflow-node-jobs', attributes: { identifier: `patch-${id}`, 'node-type': 'job_template', status: 'failed' } }],
      });
    }
    return notFound();
  });
});

function open(runId: string) {
  const router = createMemoryRouter([
    { path: '/app/:orgName/ansible/schedules/:id', element: <Link to={`/app/acme/ansible/workflows?workflow=wf-1&run=${runId}`}>the run</Link> },
    { path: '/app/:orgName/ansible/workflows', element: <Workflows /> },
  ], { initialEntries: ['/app/acme/ansible/schedules/sched-1'] });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

async function follow(runId: string) {
  const user = userEvent.setup();
  const router = open(runId);
  await user.click(screen.getByRole('link', { name: 'the run' }));
  return { user, router, dialog: within(await screen.findByRole('dialog')) };
}

describe('Workflows: a link to one run', () => {
  it('opens on that run, names its schedule and due time, and goes back to the schedule', async () => {
    const { router, dialog } = await follow('run-1');
    expect(await dialog.findByText('patch-run-1')).toBeInTheDocument();
    expect(await dialog.findByRole('button', { name: 'Runs of nightly-flow' })).toBeInTheDocument();
    expect(await dialog.findByRole('link', { name: 'nightly' })).toHaveAttribute('href', '/app/acme/ansible/schedules/sched-1');
    expect(dialog.getByText(/^Started by schedule/)).toHaveTextContent('Started by schedule nightly · due Sat 27 Mar 2027, 02:00 CET');

    await router.navigate(-1);
    expect(await screen.findByRole('link', { name: 'the run' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('drops the link when the dialog is closed, and still goes back to the schedule', async () => {
    const { user, router, dialog } = await follow('run-1');
    await dialog.findByText('patch-run-1');
    await user.click(dialog.getByRole('button', { name: 'Close' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(router.state.location.search).toBe('');
    await router.navigate(-1);
    expect(await screen.findByRole('link', { name: 'the run' })).toBeInTheDocument();
  });

  it('says Run now for a run no due time started', async () => {
    runs['run-1'] = run('run-1', { 'scheduled-for': null }, bySchedule);
    const { dialog } = await follow('run-1');
    await dialog.findByRole('link', { name: 'nightly' });
    expect(dialog.getByText(/^Started by schedule/)).toHaveTextContent('Started by schedule nightly · Run now');
  });

  it('still opens the run list when returning from a linked run', async () => {
    const { user, dialog } = await follow('run-1');
    await dialog.findByText('patch-run-1');
    await user.click(dialog.getByRole('button', { name: 'Runs of nightly-flow' }));
    expect(await dialog.findByRole('button', { name: /^nightly-flow run-2\b/ })).toBeVisible();
  });

  it('names no schedule for a direct launch', async () => {
    const { dialog } = await follow('run-2');
    expect(await dialog.findByText('patch-run-2')).toBeInTheDocument();
    expect(dialog.queryByText(/Started by schedule/)).toBeNull();
  });

  it('keeps a run whose schedule was deleted, without a link', async () => {
    schedule = notFound;
    const { dialog } = await follow('run-1');
    expect(await dialog.findByText(/^Started by schedule \(deleted\)/)).toBeInTheDocument();
    expect(dialog.queryByRole('link')).toBeNull();
  });

  it('says a schedule started the run to a caller who may not read schedules', async () => {
    runs['run-1'] = run('run-1', { 'scheduled-for': null });
    const { dialog } = await follow('run-1');
    expect(await dialog.findByText('Started by schedule · Run now')).toBeInTheDocument();
    expect(dialog.queryByRole('link')).toBeNull();
  });

  it('says that a run which no longer exists could not be loaded', async () => {
    const { dialog } = await follow('run-9');
    expect(await dialog.findByText('This run could not be loaded. It may have been deleted.')).toBeInTheDocument();
  });
});
