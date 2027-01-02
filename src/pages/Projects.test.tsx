// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Pins the first load of a list page: while the list is still loading the page already shows
// its title block, with a skeleton holding the primary action's place, so only the body changes
// when the data arrives.

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { organizationsApi, projectsApi, type Organization } from '@/api/client';
import ProjectDetail from './ProjectDetail';
import Projects from './Projects';

vi.mock('@/config', async (importOriginal) => {
  const { config } = await importOriginal<typeof import('@/config')>();
  return { config: { ...config, apiUrl: 'http://127.0.0.1:1/api/v2' } };
});
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/components/workspace/CreateWorkspaceDialog', () => ({ CreateWorkspaceDialog: () => null }));
vi.mock('@/components/workspace/WorkspaceNotifications', () => ({ WorkspaceNotifications: () => null }));
vi.mock('@/components/access/TeamAccessSection', () => ({ TeamAccessSection: () => null }));

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Unexpected request')));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function renderPage(client = new QueryClient({ defaultOptions: { queries: { retry: false } } }), path = '/app/acme/projects') {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/app/:orgName/projects" element={<Projects />} />
          <Route path="/app/:orgName/projects/:projectName" element={<ProjectDetail />} />
          <Route path="/app/:orgName/projects/by-id/:projectId" element={<ProjectDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function projectResponse(id: string, name: string) {
  return {
    id, type: 'projects',
    attributes: { name, description: `Details for ${id}` },
    relationships: { organization: { data: { id: 'acme', type: 'organizations' } } },
  };
}

function mockProjectRequests(projects: ReturnType<typeof projectResponse>[], defaultProjectId = 'prj-default') {
  const collection = '/api/v2/organizations/acme/projects';
  const fetchMock = vi.fn((url: string, options: RequestInit) => {
    const path = decodeURIComponent(new URL(url).pathname);
    const method = options.method ?? 'GET';
    if (path === '/api/v2/organizations/acme') {
      return Response.json({
        data: {
          id: 'acme', type: 'organizations', attributes: {},
          relationships: defaultProjectId ? { 'default-project': { data: { id: defaultProjectId, type: 'projects' } } } : {},
        },
      });
    }
    if (path === collection) {
      if (method === 'POST') {
        const { data } = JSON.parse(typeof options.body === 'string' ? options.body : '') as { data: { attributes: { name: string } } };
        const project = projectResponse('prj-new', data.attributes.name);
        projects.push(project);
        return Response.json({ data: project }, { status: 201 });
      }
      return Response.json({ data: projects });
    }
    const byId = /^\/api\/v2\/projects\/([^/]+)$/.exec(path);
    const byName = path.startsWith(collection + '/') ? path.slice(collection.length + 1) : undefined;
    if (byId || byName !== undefined) {
      // Gin matches against the decoded path. A slash in a name is a second segment.
      const project = projects.find(p => byId ? p.id === byId[1] : p.attributes.name === byName && !byName.includes('/'));
      if (!project) return Response.json({ errors: [{ detail: 'Project not found' }] }, { status: 404 });
      if (method === 'DELETE') {
        projects.splice(projects.indexOf(project), 1);
        return new Response(null, { status: 204 });
      }
      if (method === 'PATCH') {
        const { data } = JSON.parse(typeof options.body === 'string' ? options.body : '') as {
          data: { attributes?: Partial<typeof project.attributes> };
        };
        Object.assign(project.attributes, data.attributes);
      }
      return Response.json({ data: project });
    }
    return Response.json({ data: [] });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

async function createProject(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await screen.findByRole('button', { name: 'New Project' }));
  await user.type(screen.getByRole('textbox', { name: /Name/ }), name);
  await user.click(screen.getByRole('button', { name: 'Create' }));
}

async function renameProject(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(screen.getByRole('button', { name: 'Edit project' }));
  const input = screen.getByRole('textbox', { name: 'Name' });
  await user.clear(input);
  await user.type(input, name);
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('heading', { name, level: 1 })).toBeVisible();
}

describe('Project navigation', () => {
  it.each(['Platform#QA', 'Platform/QA'])('loads the project from its %s card', async (name) => {
    mockProjectRequests([projectResponse('prj-1', name)]);
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('link', { name: new RegExp(name) }));
    expect(await screen.findByRole('heading', { name, level: 1 })).toBeVisible();
    expect(screen.getByText('Details for prj-1')).toBeVisible();
  });

  it.each(['Platform#QA', 'Platform/QA'])('loads the project after creating %s', async (name) => {
    mockProjectRequests([]);
    const user = userEvent.setup();
    renderPage();

    await createProject(user, name);
    expect(await screen.findByRole('heading', { name, level: 1 })).toBeVisible();
    expect(screen.getByText('Details for prj-new')).toBeVisible();
  });

  it('clears a cached detail for a name that becomes available before creation', async () => {
    mockProjectRequests([]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
    const formerName = ['projectDetail', 'acme', 'platform'];
    client.setQueryData(formerName, { project: { id: 'prj-removed', organization_id: 'acme', name: 'platform' } });
    const user = userEvent.setup();
    renderPage(client);

    await createProject(user, 'platform');
    expect(await screen.findByRole('heading', { name: 'platform', level: 1 })).toBeVisible();
    expect(screen.getByText('Details for prj-new')).toBeVisible();
    expect(client.getQueryData(formerName)).toBeUndefined();
  });

  it('edits and deletes a project containing a slash', async () => {
    const fetchMock = mockProjectRequests([projectResponse('prj-1', 'Platform/QA')]);
    const user = userEvent.setup();
    renderPage(undefined, '/app/acme/projects/by-id/prj-1');

    expect(await screen.findByRole('heading', { name: 'Platform/QA' })).toBeVisible();
    await renameProject(user, 'Platform/Test');
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/api\/v2\/projects\/prj-1$/), expect.objectContaining({ method: 'PATCH' }));
    await user.click(screen.getByRole('link', { name: 'Projects' }));
    await user.click(await screen.findByRole('button', { name: 'Delete project Platform/Test' }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('No Projects Found')).toBeVisible();
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/api\/v2\/projects\/prj-1$/), expect.objectContaining({ method: 'DELETE' }));
  });

  it('shows the saved name on returning to a cached project by ID', async () => {
    mockProjectRequests([projectResponse('prj-1', 'platform')]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
    const user = userEvent.setup();
    const canonical = renderPage(client, '/app/acme/projects/by-id/prj-1');
    expect(await screen.findByRole('heading', { name: 'platform', level: 1 })).toBeVisible();
    canonical.unmount();
    renderPage(client, '/app/acme/projects/platform');

    expect(await screen.findByRole('heading', { name: 'platform', level: 1 })).toBeVisible();
    await renameProject(user, 'payments');
    const byId = ['projectDetail', 'acme', 'by-id', 'prj-1'];
    expect(client.getQueryData(byId)).toMatchObject({ project: { name: 'payments' } });
    await user.click(screen.getByRole('button', { name: 'Edit project' }));
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('payments');
  });

  it.each([
    ['name', '/app/acme/projects/platform', '/app/acme/projects/by-id/prj-1'],
    ['ID', '/app/acme/projects/by-id/prj-1', '/app/acme/projects/platform'],
  ])('prefills the saved description on returning to a cached project by %s', async (_route, returnPath, editPath) => {
    mockProjectRequests([projectResponse('prj-1', 'platform')]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    const user = userEvent.setup({ delay: null });
    const firstVisit = renderPage(client, returnPath);
    expect(await screen.findByText('Details for prj-1')).toBeVisible();
    firstVisit.unmount();

    const editVisit = renderPage(client, editPath);
    await user.click(await screen.findByRole('button', { name: 'Edit project' }));
    const description = screen.getByRole('textbox', { name: 'Description' });
    await user.clear(description);
    await user.type(description, 'Saved description');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved description')).toBeVisible();
    editVisit.unmount();

    renderPage(client, returnPath);
    await user.click(await screen.findByRole('button', { name: 'Edit project' }));
    expect(screen.getByRole('textbox', { name: 'Description' })).toHaveValue('Saved description');
  });

  it('uses the new project ID for the first tag write after reusing a name', async () => {
    const fetchMock = mockProjectRequests([projectResponse('prj-1', 'platform')]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
    const user = userEvent.setup();
    renderPage(client, '/app/acme/projects/platform');

    expect(await screen.findByRole('heading', { name: 'platform', level: 1 })).toBeVisible();
    await renameProject(user, 'payments');
    expect.soft(client.getQueryData(['projectDetail', 'acme', 'platform'])).toBeUndefined();
    await user.click(screen.getByRole('link', { name: 'Projects' }));
    await createProject(user, 'platform');

    await user.type(await screen.findByRole('textbox', { name: 'Tag key' }), 'region');
    await user.click(screen.getByRole('button', { name: 'Add tag' }));
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/api\/v2\/projects\/prj-new$/), expect.objectContaining({ method: 'PATCH' }));
    const tagWrites = fetchMock.mock.calls.filter(([, options]) => options.method === 'PATCH' &&
      typeof options.body === 'string' && options.body.includes('tag-bindings'));
    expect(tagWrites.map(([url]) => new URL(url).pathname)).toEqual(['/api/v2/projects/prj-new']);
  });
});

describe('Projects first load', () => {
  it('shows the header with an action skeleton while the list is loading', () => {
    // A request that never settles keeps the query pending for the whole test.
    vi.spyOn(projectsApi, 'list').mockReturnValue(new Promise(() => {}));
    renderPage();

    expect(screen.getByText('Loading projects...')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Projects' })).toBeInTheDocument();
    expect(screen.getByTestId('page-header-action-skeleton')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New Project' })).not.toBeInTheDocument();
  });

  function mockProjectList(name = 'Production') {
    vi.spyOn(projectsApi, 'list').mockResolvedValue({
      data: [{ id: 'prj-1', name, organization_id: 'acme', created_at: '', updated_at: '' }],
      meta: { pagination: { 'current-page': 1, 'page-size': 20, 'prev-page': null, 'next-page': null, 'total-pages': 1, 'total-count': 1 } },
    });
  }

  it('explains why the renamed default cannot be deleted', async () => {
    mockProjectRequests([projectResponse('prj-1', 'renamed'), projectResponse('prj-2', 'default')], 'prj-1');
    renderPage();

    expect(await screen.findByText("The organization's default project cannot be deleted.")).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Delete project renamed' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete project default' })).toBeVisible();
  });

  it('explains that the project and its workspaces are deleted and restored together', async () => {
    mockProjectList();
    vi.spyOn(organizationsApi, 'get').mockResolvedValue({ default_project_id: 'prj-default', deletion_retention_days: 30 } as Organization);
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Delete project Production' }));

    expect(await screen.findByText(/estimated purge time/)).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toHaveTextContent('Its workspaces will be deleted and restored with it.');
  });

  it('waits for the organization before offering delete', async () => {
    mockProjectList();
    vi.spyOn(organizationsApi, 'get').mockReturnValue(new Promise(() => {}));
    renderPage();

    expect(await screen.findByRole('link', { name: /Production/ })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Delete project Production' })).not.toBeInTheDocument();
  });

  it('invalidates fresh recovery and workspace lists after deleting a project', async () => {
    mockProjectList();
    vi.spyOn(organizationsApi, 'get').mockResolvedValue({ default_project_id: 'prj-default', deletion_retention_days: 30 } as Organization);
    vi.spyOn(projectsApi, 'delete').mockResolvedValue(undefined);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
    const deletedProjects = ['deleted-resources', 'acme', 'deleted-projects'];
    const deletedWorkspaces = ['deleted-resources', 'acme', 'deleted-workspaces'];
    const workspaces = ['workspaces', 'acme'];
    const otherOrg = ['deleted-resources', 'other', 'deleted-projects'];
    client.setQueryData(deletedProjects, []);
    client.setQueryData(deletedWorkspaces, []);
    client.setQueryData(workspaces, [{ id: 'ws-1', project_id: 'prj-1' }]);
    client.setQueryData(otherOrg, []);
    const user = userEvent.setup();
    renderPage(client);

    await user.click(await screen.findByRole('button', { name: 'Delete project Production' }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));

    expect(projectsApi.delete).toHaveBeenCalledWith('prj-1');
    expect([deletedProjects, deletedWorkspaces, workspaces].map(key => client.getQueryState(key)?.isInvalidated))
      .toEqual([true, true, true]);
    expect(client.getQueryState(otherOrg)?.isInvalidated).toBe(false);
  });

  it('gives opening and deleting the card separate controls', async () => {
    vi.spyOn(projectsApi, 'list').mockResolvedValue({
      data: [{ id: 'prj-1', organization_id: 'org-1', name: 'payments', created_at: '', updated_at: '' }],
    } as Awaited<ReturnType<typeof projectsApi.list>>);
    vi.spyOn(organizationsApi, 'get').mockResolvedValue({ id: 'acme', default_project_id: 'prj-default' } as Organization);
    renderPage();

    const remove = await screen.findByRole('button', { name: 'Delete project payments' });
    const link = screen.getByRole('link', { name: /payments/ });
    expect(link).toHaveAttribute('href', '/app/acme/projects/by-id/prj-1');
    expect(remove.closest('a')).toBeNull();
  });
});
