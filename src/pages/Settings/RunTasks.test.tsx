// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { toast } from '@/lib/toast';
import { pagedRoute, requestsTo, stubJsonApiFetch } from '@/test/jsonapi-fetch';
import { WorkspaceRunTasks } from '@/components/workspace/WorkspaceRunTasks';
import RunTasks from './RunTasks';

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

afterEach(() => { vi.unstubAllGlobals(); });

function renderRunTasks(element = <RunTasks />) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/settings/run-tasks']}>
        <Routes>
          <Route path="/app/:orgName/settings/run-tasks" element={element} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const runTask = (number: number) => ({
  id: `task-${number}`, type: 'tasks', attributes: {
    name: `Check ${number}`, url: 'https://example.test/hook', enabled: true,
  },
});

it('shows task 101 after creating it and after reopening settings', async () => {
  const tasks = Array.from({ length: 100 }, (_, index) => runTask(index + 1));
  stubJsonApiFetch({
    'GET /organizations/acme/tasks': pagedRoute(tasks),
    'POST /organizations/acme/tasks': () => {
      const task = runTask(101);
      tasks.push(task);
      return { status: 201, body: { data: task } };
    },
  });
  const user = userEvent.setup();
  const { unmount } = renderRunTasks();
  expect(await screen.findByRole('button', { name: 'Edit Check 100' })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'New run task' }));
  const dialog = within(screen.getByRole('dialog'));
  await user.type(dialog.getByLabelText('Name'), 'Check 101');
  await user.type(dialog.getByLabelText('Endpoint URL'), 'https://example.test/hook');
  await user.click(dialog.getByRole('button', { name: 'Create' }));
  expect(await screen.findByRole('button', { name: 'Edit Check 101' })).toBeVisible();

  unmount();
  renderRunTasks();
  expect(await screen.findByRole('button', { name: 'Edit Check 101' })).toBeVisible();
});

it('offers task 101 in the workspace attach picker', async () => {
  stubJsonApiFetch({
    'GET /organizations/acme/tasks': pagedRoute(Array.from({ length: 101 }, (_, index) => runTask(index + 1))),
    'GET /workspaces/ws-1/tasks': pagedRoute([]),
  });
  const user = userEvent.setup();
  renderRunTasks(<WorkspaceRunTasks orgName="acme" workspaceId="ws-1" />);
  const attach = await screen.findByRole('button', { name: 'Attach task' });
  await waitFor(() => { expect(attach).toBeEnabled(); });
  await user.click(attach);
  await user.click(screen.getByRole('combobox', { name: 'Task' }));
  expect(await screen.findByRole('option', { name: 'Check 101' })).toBeVisible();
});

it.each([21, 101])('shows all %i workspace attachments and excludes them from the picker', async (count) => {
  const attached = Array.from({ length: count }, (_, index) => runTask(index + 1));
  const last = attached[count - 1];
  stubJsonApiFetch({
    'GET /organizations/acme/tasks': pagedRoute([
      ...attached.slice(0, -1),
      { ...last, attributes: { ...last.attributes, 'global-configuration': { enabled: true } } },
      runTask(count + 1),
    ]),
    'GET /workspaces/ws-1/tasks': pagedRoute(attached.map((task) => ({
      id: `attachment-${task.id}`,
      type: 'workspace-tasks',
      attributes: { 'enforcement-level': 'mandatory', stages: ['post_plan'] },
      relationships: { task: { data: { id: task.id, type: 'tasks' } } },
    }))),
  });
  const user = userEvent.setup();
  renderRunTasks(<WorkspaceRunTasks orgName="acme" workspaceId="ws-1" />);

  expect(await screen.findByRole('button', { name: `Detach Check ${count}` })).toBeVisible();
  expect(screen.queryByRole('region', { name: 'Inherited run tasks' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Attach task' }));
  await user.click(screen.getByRole('combobox', { name: 'Task' }));
  expect(await screen.findByRole('option', { name: `Check ${count + 1}` })).toBeVisible();
  expect(screen.queryByRole('option', { name: `Check ${count}` })).not.toBeInTheDocument();
});

it.each([
  { name: 'omits global settings for a description edit on an unconfigured task', global: { enabled: false }, toggle: false, sendsGlobal: false },
  { name: 'enables global execution', global: { enabled: false }, toggle: true, sendsGlobal: true },
  { name: 'saves the displayed stage when global execution has no stages', global: { enabled: true }, toggle: false, sendsGlobal: true },
  { name: 'omits unchanged global settings for a configured task', global: { enabled: true, stages: ['post_plan'], 'enforcement-level': 'advisory' }, toggle: false, sendsGlobal: false },
])('$name', async ({ global, toggle, sendsGlobal }) => {
  const task = {
    id: 'task-1', type: 'tasks',
    attributes: {
      name: 'Check', url: 'https://example.test/hook', enabled: true,
      'global-configuration': global,
    },
  };
  const fetchMock = vi.fn((input: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') return Promise.resolve(Response.json({ data: task }));
    if (input.endsWith('/plan-data')) return Promise.resolve(Response.json({ data: { attributes: { 'plan-data': 'structure' } } }));
    return Promise.resolve(Response.json({ data: [task] }));
  });
  vi.stubGlobal('fetch', fetchMock);
  const user = userEvent.setup();
  renderRunTasks();

  await user.click(await screen.findByRole('button', { name: 'Edit Check' }));
  const dialog = within(screen.getByRole('dialog'));
  await user.type(dialog.getByLabelText('Description'), 'Edited description');
  if (toggle) await user.click(dialog.getByRole('switch', { name: 'Apply globally' }));
  await user.click(dialog.getByRole('button', { name: 'Save' }));

  await waitFor(() => { expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); });
  const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH');
  expect(patch?.[0]).toMatch(/\/tasks\/task-1$/);
  const body = patch?.[1]?.body;
  if (typeof body !== 'string') throw new Error('Expected a JSON request body');
  const { data: { attributes } } = JSON.parse(body) as { data: { attributes: Record<string, unknown> } };
  expect(attributes.description).toBe('Edited description');
  if (sendsGlobal) {
    expect(attributes['global-configuration']).toEqual({ enabled: true, stages: ['post_plan'], 'enforcement-level': 'advisory' });
  } else {
    expect(attributes).not.toHaveProperty('global-configuration');
  }
});

it('closes the conflicted edit and reopens it with the current endpoint', async () => {
  const previousURL = 'https://example.test/old';
  const currentURL = 'https://example.test/new';
  const detail = 'Another request changed these settings at the same moment. This request saved no changes. Read the current settings before retrying.';
  const taskList = (url: string) => Response.json({ data: [{
    id: 'task-1', type: 'tasks', attributes: { name: 'Check', url, enabled: false },
  }] });
  let conflicted = false;
  let finishRefresh!: (response: Response) => void;
  const refreshedList = new Promise<Response>(resolve => { finishRefresh = resolve; });
  vi.stubGlobal('fetch', vi.fn((input: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      conflicted = true;
      return Promise.resolve(Response.json({ errors: [{ code: 'edit_conflict', detail }] }, { status: 409 }));
    }
    if (input.endsWith('/plan-data')) return Promise.resolve(Response.json({ data: { attributes: { 'plan-data': 'structure' } } }));
    return conflicted ? refreshedList : Promise.resolve(taskList(previousURL));
  }));
  const user = userEvent.setup();
  renderRunTasks();

  await user.click(await screen.findByRole('button', { name: 'Edit Check' }));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByLabelText('Endpoint URL')).toHaveValue(previousURL);
  await user.click(dialog.getByRole('switch', { name: 'Enabled' }));
  await user.click(dialog.getByRole('button', { name: 'Save' }));

  await waitFor(() => { expect(toast.error).toHaveBeenCalledWith(detail); });
  await waitFor(() => { expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); });
  expect(screen.getByRole('button', { name: 'Edit Check' })).toBeDisabled();
  finishRefresh(taskList(currentURL));
  expect(await screen.findByText(currentURL)).toBeInTheDocument();
  const edit = screen.getByRole('button', { name: 'Edit Check' });
  await waitFor(() => { expect(edit).toBeEnabled(); });
  await user.click(edit);
  expect(within(screen.getByRole('dialog')).getByLabelText('Endpoint URL')).toHaveValue(currentURL);
});

it('marks a long run task name without submitting', async () => {
  const sent = stubJsonApiFetch({ 'GET /organizations/acme/tasks': { body: { data: [] } } });
  const user = userEvent.setup();
  renderRunTasks();
  await user.click(await screen.findByRole('button', { name: 'New run task' }));
  const dialog = within(screen.getByRole('dialog'));
  const name = dialog.getByLabelText('Name');
  fireEvent.change(name, { target: { value: 'a'.repeat(256) } });
  await user.type(dialog.getByLabelText('Endpoint URL'), 'https://example.test/hook');
  await user.click(dialog.getByRole('button', { name: 'Create' }));

  expect(name).toHaveAccessibleDescription('Name must be at most 255 characters.');
  expect(requestsTo(sent(), 'POST /organizations/acme/tasks')).toHaveLength(0);
});

it('creates a global run task in one request', async () => {
  const task = { id: 'task-1', type: 'tasks', attributes: { name: 'Check', enabled: true } };
  const sent = stubJsonApiFetch({
    'GET /organizations/acme/tasks': { body: { data: [] } },
    'POST /organizations/acme/tasks': { status: 201, body: { data: task } },
    'PATCH /tasks/task-1': { status: 422, body: { errors: [{ detail: 'The task must be configured at creation' }] } },
  });
  const user = userEvent.setup();
  renderRunTasks();
  await user.click(await screen.findByRole('button', { name: 'New run task' }));
  const dialog = within(screen.getByRole('dialog'));
  await user.type(dialog.getByLabelText('Name'), 'Check');
  await user.type(dialog.getByLabelText('Endpoint URL'), 'https://example.test/hook');
  await user.click(dialog.getByRole('switch', { name: 'Apply globally' }));
  await user.click(dialog.getByRole('button', { name: 'Create' }));

  await waitFor(() => {
    expect(requestsTo(sent(), 'POST /organizations/acme/tasks')[0]?.body).toMatchObject({
      data: { attributes: { 'global-configuration': { enabled: true, stages: ['post_plan'], 'enforcement-level': 'advisory' } } },
    });
  });
  await waitFor(() => { expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); });
  expect(requestsTo(sent(), 'PATCH /tasks/task-1')).toHaveLength(0);
});

it('shows the 101st organization task in settings', async () => {
  const tasks = Array.from({ length: 101 }, (_, index) => ({
    type: 'tasks', id: `task-${index + 1}`, attributes: { name: `Check ${index + 1}`, enabled: true },
  }));
  stubJsonApiFetch({ 'GET /organizations/acme/tasks': pagedRoute(tasks) });
  renderRunTasks();
  expect(await screen.findByRole('button', { name: 'Edit Check 101' })).toBeVisible();
});
