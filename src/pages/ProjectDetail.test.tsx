// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { projectsApi, teamAccessApi, workspacesApi } from '@/api/client';
import { ansibleCredentialsApi } from '@/api/ansible';
import ProjectDetail from './ProjectDetail';

vi.mock('@/api/client', () => ({
  projectsApi: { get: vi.fn(), getById: vi.fn() },
  teamAccessApi: { list: vi.fn().mockResolvedValue([]) },
  workspacesApi: { search: vi.fn(), list: vi.fn() },
}));
vi.mock('@/api/ansible', () => {
  const list = () => Promise.resolve({ data: [] });
  return {
    ansibleInventoriesApi: { list },
    ansiblePlaybooksApi: { listByOrganization: list },
    ansibleJobTemplatesApi: { listByOrganization: list },
    ansibleWorkflowsApi: { list },
    ansibleCredentialsApi: { list: vi.fn(list) },
  };
});
vi.mock('@/components/workspace/CreateWorkspaceDialog', () => ({ CreateWorkspaceDialog: () => null }));
vi.mock('@/components/project/EditProjectDialog', () => ({ EditProjectDialog: () => null }));
vi.mock('@/components/project/ProjectTags', () => ({ ProjectTags: () => null }));
vi.mock('@/components/workspace/WorkspaceNotifications', () => ({ WorkspaceNotifications: () => null }));

function workspace(name: string, project = 'prj-1') {
  return { id: name, name, project_id: project, created_at: '', updated_at: '' };
}

function pagination(page: number) {
  return {
    'current-page': page, 'page-size': 20, 'prev-page': page === 2 ? 1 : null,
    'next-page': page === 1 ? 2 : null, 'total-pages': 2, 'total-count': 21,
  };
}

function show(path = '/app/acme/projects/core') {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/app/:orgName/projects/by-id/:projectId" element={<ProjectDetail />} />
          <Route path="/app/:orgName/projects/:projectName" element={<ProjectDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(projectsApi.get).mockResolvedValue({ id: 'prj-1', name: 'core', organization_id: 'acme', created_at: '', updated_at: '' });
  vi.mocked(workspacesApi.list).mockResolvedValue({
    data: [workspace('core-local'), workspace('another-project', 'prj-2')],
    meta: { pagination: pagination(1) },
  });
});

it('pages the project filter on the server when fleet search is available', async () => {
  vi.mocked(workspacesApi.search).mockImplementation((_org, options) => {
    const page = options?.page ?? 1;
    return Promise.resolve({
      data: [workspace(page === 1 ? 'core-first' : 'core-later')], projects: [],
      meta: { 'fleet-search': true, pagination: pagination(page) },
    });
  });
  show();
  expect(await screen.findByRole('link', { name: 'core-first' })).toBeVisible();
  expect(screen.queryByText('Some Ansible resources are hidden because of your access.')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Workspaces 21' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Next workspaces page' }));
  expect(await screen.findByRole('link', { name: 'core-later' })).toBeVisible();
  expect(vi.mocked(workspacesApi.search).mock.calls).toEqual([
    ['acme', { q: '', page: 1, projectId: 'prj-1' }],
    ['acme', { q: '', page: 2, projectId: 'prj-1' }],
  ]);
  expect(vi.mocked(workspacesApi.list).mock.calls).toHaveLength(0);
});

it('filters the legacy list locally when the fleet signal is absent', async () => {
  vi.mocked(workspacesApi.search).mockResolvedValue({
    data: [workspace('another-project', 'prj-2')], projects: [], meta: { pagination: pagination(1) },
  });
  show();
  expect(await screen.findByRole('link', { name: 'core-local' })).toBeVisible();
  expect(screen.queryByRole('link', { name: 'another-project' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Next workspaces page' })).not.toBeInTheDocument();
  expect(vi.mocked(workspacesApi.list).mock.calls).toEqual([['acme']]);
});

it('opens and scrolls to the Team access section by project ID', async () => {
  const scroll = vi.fn();
  const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scroll });
  vi.mocked(projectsApi.getById).mockResolvedValue({
    id: 'prj-1', name: 'core', organization_id: 'acme', created_at: '', updated_at: '',
    permissions: { 'can-manage-team-access': true },
  });
  try {
    show('/app/acme/projects/by-id/prj-1#team-access');
    expect(await screen.findByRole('button', { name: 'Add team' })).toBeVisible();
    expect(document.getElementById('team-access')).toContainElement(screen.getByRole('region', { name: 'Team access' }));
    expect(scroll).toHaveBeenCalled();
    expect(vi.mocked(teamAccessApi.list)).toHaveBeenCalledWith('projects', 'prj-1');
  } finally {
    if (original) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', original);
    else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
  }
});

it('does not request team access when the project read is refused', async () => {
  vi.mocked(teamAccessApi.list).mockClear();
  vi.mocked(projectsApi.get).mockRejectedValue(Object.assign(new Error('Forbidden'), { status: 403 }));
  show();
  expect(await screen.findByText('Project not found')).toBeVisible();
  expect(vi.mocked(teamAccessApi.list)).not.toHaveBeenCalled();
});

it('shows Team access to a project reader who cannot list organization Ansible resources', async () => {
  vi.mocked(ansibleCredentialsApi.list).mockRejectedValueOnce(Object.assign(new Error('Forbidden'), { status: 403 }));
  show();
  expect(await screen.findByRole('region', { name: 'Granted here' })).toBeVisible();
  expect(screen.getByText('Some Ansible resources are hidden because of your access.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Add team' })).not.toBeInTheDocument();
});


it('keeps the project available when an Ansible list cannot load', async () => {
  vi.mocked(ansibleCredentialsApi.list).mockRejectedValueOnce(Object.assign(new Error('Unavailable'), { status: 503 }));
  show();
  expect(await screen.findByRole('heading', { name: 'core' })).toBeVisible();
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load project credentials');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => { expect(screen.queryByRole('alert')).not.toBeInTheDocument(); });
});

it('offers a retry when a temporary error prevents reading the project', async () => {
  vi.mocked(projectsApi.get).mockRejectedValueOnce(Object.assign(new Error('Unavailable'), { status: 503 }));
  show();
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load project');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('heading', { name: 'core' })).toBeVisible();
});
