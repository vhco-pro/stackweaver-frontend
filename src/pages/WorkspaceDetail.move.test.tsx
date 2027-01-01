// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { apiClient, projectsApi, workspacesApi, type Project, type Workspace, type WorkspaceProjectMovePreview } from '@/api/client';
import { queryClient } from '@/lib/queryClient';
import ProjectDetail from './ProjectDetail';
import WorkspaceDetail from './WorkspaceDetail';

afterEach(() => {
  vi.restoreAllMocks();
});

it('opens a slash-named project from the workspace header', async () => {
  const project = {
    id: 'prj-1', type: 'projects',
    attributes: { name: 'Platform/QA', description: 'Shared QA infrastructure' },
    relationships: { organization: { data: { id: 'org', type: 'organizations' } } },
  };
  vi.spyOn(apiClient, 'get').mockImplementation(path => {
    if (path === '/projects/prj-1') return Promise.resolve({ data: project });
    if (path === '/organizations/org/projects/Platform%2FQA') {
      return Promise.reject(Object.assign(new Error('Project not found'), { status: 404 }));
    }
    return Promise.resolve({ data: [] });
  });
  vi.spyOn(workspacesApi, 'get').mockResolvedValue({
    id: 'ws-1', name: 'network', project_id: project.id, created_at: '', updated_at: '', permissions: {},
  });

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([
    { path: '/app/:orgName/projects/:projectName', element: <ProjectDetail /> },
    { path: '/app/:orgName/projects/by-id/:projectId', element: <ProjectDetail /> },
    { path: '/app/:orgName/workspaces/:workspaceName', element: <WorkspaceDetail /> },
  ], { initialEntries: ['/app/org/workspaces/network'] });
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);

  await userEvent.click(await screen.findByRole('link', { name: 'Platform/QA' }));
  expect(router.state.location.pathname).toBe('/app/org/projects/by-id/prj-1');
  expect(await screen.findByRole('heading', { name: 'Platform/QA', level: 1 })).toBeVisible();
  expect(screen.getByText('Shared QA infrastructure')).toBeVisible();
});

it('refreshes both project pages when returning after a workspace move', async () => {
  const source: Project = { id: 'source', name: 'Source', organization_id: 'org', created_at: '', updated_at: '' };
  const target: Project = { ...source, id: 'target', name: 'Target' };
  let workspace: Workspace = {
    id: 'ws-1', name: 'network', project_id: source.id, created_at: '', updated_at: '',
    permissions: { 'can-move': true },
  };
  const noChanges = { lost: [], gained: [] };
  const preview: WorkspaceProjectMovePreview = {
    'source-project-id': source.id,
    'destination-project-id': target.id,
    'workspace-version': 'source/2026-12-27T00:00:00Z',
    teams: [],
    'project-keys': { before: {}, after: {} },
    'variable-sets': noChanges,
    'detached-variable-sets': [],
    variables: [],
    'git-credentials': noChanges,
    'git-credential-routes': [],
    settings: [],
    identity: { 'subject-prefix': { before: 'Source', after: 'Target' }, 'project-claims': {}, 'platform-variables': {} },
    'inbound-triggers': [],
    'outbound-triggers': [],
    tags: noChanges,
    notifications: noChanges,
    'change-request-recipients': noChanges,
    blockers: [],
  };

  vi.spyOn(apiClient, 'get').mockResolvedValue({ data: [] });
  vi.spyOn(projectsApi, 'get').mockImplementation((_org, name) => Promise.resolve(name === source.name ? source : target));
  vi.spyOn(projectsApi, 'getById').mockImplementation((id) => Promise.resolve(id === source.id ? source : target));
  vi.spyOn(projectsApi, 'listAdministered').mockResolvedValue([source, target]);
  vi.spyOn(workspacesApi, 'get').mockImplementation(() => Promise.resolve(workspace));
  vi.spyOn(workspacesApi, 'search').mockImplementation((_org, options) => {
    const data = [workspace].filter(item => item.project_id === options?.projectId);
    return Promise.resolve({
      data, projects: [],
      meta: {
        'fleet-search': true as const,
        pagination: {
          'current-page': 1, 'page-size': 20, 'prev-page': null, 'next-page': null, 'total-pages': 1, 'total-count': data.length,
        },
      },
    });
  });
  vi.spyOn(workspacesApi, 'previewProjectMove').mockResolvedValue(preview);
  vi.spyOn(workspacesApi, 'moveToProject').mockImplementation((_id, confirmed) => {
    workspace = { ...workspace, project_id: confirmed['destination-project-id'] };
    return Promise.resolve(workspace);
  });

  const client = new QueryClient({ defaultOptions: queryClient.getDefaultOptions() });
  const planAccessKey = ['workspace-task-plan-access', workspace.id, 'task-1'];
  client.setQueryData(planAccessKey, { fullPlanAccess: true });
  const router = createMemoryRouter([
    { path: '/app/:orgName/projects/:projectName', element: <ProjectDetail /> },
    { path: '/app/:orgName/workspaces/:workspaceName', element: <WorkspaceDetail /> },
  ], { initialEntries: ['/app/org/projects/Target'] });
  const user = userEvent.setup();
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);

  expect(await screen.findByRole('heading', { name: 'Target' })).toBeVisible();
  expect(screen.queryByRole('link', { name: 'network' })).not.toBeInTheDocument();
  await act(() => router.navigate('/app/org/projects/Source'));
  await user.click(await screen.findByRole('link', { name: 'network' }));
  await user.click(await screen.findByRole('button', { name: 'Workspace actions' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Move to project' }));
  const picker = await screen.findByRole('combobox', { name: 'Destination project' });
  await waitFor(() => { expect(picker).toBeEnabled(); });
  await user.click(picker);
  await user.click(await screen.findByRole('option', { name: 'Target' }));
  const confirm = screen.getByRole('button', { name: 'Confirm move' });
  await waitFor(() => { expect(confirm).toBeEnabled(); });
  await user.click(confirm);
  expect(await screen.findByRole('link', { name: 'Target' })).toBeVisible();
  expect(client.getQueryState(planAccessKey)?.isInvalidated).toBe(true);

  await act(() => router.navigate(-1));
  expect(await screen.findByRole('heading', { name: 'Source' })).toBeVisible();
  await waitFor(() => { expect(screen.queryByRole('link', { name: 'network' })).not.toBeInTheDocument(); });
  await act(() => router.navigate(-1));
  expect(await screen.findByRole('heading', { name: 'Target' })).toBeVisible();
  expect(await screen.findByRole('link', { name: 'network' })).toBeVisible();
});
