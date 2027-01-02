// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { pagedRoute, stubJsonApiFetch } from '@/test/jsonapi-fetch';
import { WorkspaceRunTasks } from './WorkspaceRunTasks';

afterEach(() => { vi.unstubAllGlobals(); });

function openTab() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <WorkspaceRunTasks workspaceId="ws-1" orgName="acme" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

function task(index: number, global = false) {
  return {
    type: 'tasks', id: `task-${index}`,
    attributes: { name: `Check ${index}`, enabled: true, 'global-configuration': { enabled: global } },
  };
}

it.each([21, 101])('shows attachment %i and excludes it from the attach picker', async count => {
  const tasks = Array.from({ length: count + 1 }, (_, index) => task(index + 1));
  const attachments = tasks.slice(0, count).map(definition => ({
    type: 'workspace-tasks', id: `attachment-${definition.id}`,
    attributes: { stages: ['post_plan'], 'enforcement-level': 'advisory' },
    relationships: { task: { data: { type: 'tasks', id: definition.id } } },
  }));
  stubJsonApiFetch({
    'GET /organizations/acme/tasks': pagedRoute(tasks),
    'GET /workspaces/ws-1/tasks': pagedRoute(attachments),
  });
  const user = openTab();
  expect(await screen.findByRole('button', { name: `Detach Check ${count}` })).toBeVisible();

  await user.click(screen.getByRole('button', { name: 'Attach task' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Attach run task' }));
  expect(dialog.getByRole('combobox', { name: 'Task' })).toHaveTextContent(`Check ${count + 1}`);
  await user.click(dialog.getByRole('combobox', { name: 'Task' }));
  expect(await screen.findByRole('option', { name: `Check ${count + 1}` })).toBeVisible();
  expect(screen.queryByRole('option', { name: `Check ${count}` })).not.toBeInTheDocument();
});

it('offers a later global task in the attach picker and shows its inherited plan access', async () => {
  stubJsonApiFetch({
    'GET /organizations/acme/tasks': pagedRoute(Array.from({ length: 101 }, (_, index) => task(index + 1, index === 100))),
    'GET /workspaces/ws-1/tasks': pagedRoute([]),
  });
  const user = openTab();
  const inherited = within(await screen.findByRole('region', { name: 'Inherited run tasks' }));
  expect(inherited.getByText('Check 101')).toBeVisible();
  expect(inherited.getByRole('button', { name: 'Plan access' })).toBeVisible();

  await user.click(screen.getByRole('button', { name: 'Attach task' }));
  await user.click(screen.getByRole('combobox', { name: 'Task' }));
  expect(await screen.findByRole('option', { name: 'Check 101' })).toBeVisible();
});

it.each([
  [true, /replaces this workspace's settings.*Pre-apply.*mandatory/i],
  [false, /will stop gating new runs/],
])('says before detaching what applies next when the task is global: %s', async (global, text) => {
  stubJsonApiFetch({
    'GET /organizations/acme/tasks': pagedRoute([{
      type: 'tasks', id: 'task-1',
      attributes: { name: 'Budget', enabled: true, 'global-configuration': { enabled: global, stages: ['pre_apply'], 'enforcement-level': 'mandatory' } },
    }]),
    'GET /workspaces/ws-1/tasks': pagedRoute([{
      type: 'workspace-tasks', id: 'attachment-1', attributes: { stages: ['post_plan'], 'enforcement-level': 'advisory' },
      relationships: { task: { data: { type: 'tasks', id: 'task-1' } } },
    }]),
  });
  const user = openTab();
  await user.click(await screen.findByRole('button', { name: 'Detach Budget' }));
  expect(screen.getByRole('dialog', { name: 'Detach run task' })).toHaveTextContent(text);
});
