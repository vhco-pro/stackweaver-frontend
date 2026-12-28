// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// Pins the first load of a list page: while the list is still loading the page already shows
// its title block, with a skeleton holding the primary action's place, so only the body changes
// when the data arrives.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { organizationsApi, projectsApi, type Organization } from '@/api/client';
import Projects from './Projects';

vi.mock('@/api/client', () => ({
  organizationsApi: { get: vi.fn() },
  projectsApi: {
    list: vi.fn(),
    create: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function renderPage(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/projects']}>
        <Routes>
          <Route path="/app/:orgName/projects" element={<Projects />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Projects first load', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows the header with an action skeleton while the list is loading', () => {
    // A request that never settles keeps the query pending for the whole test.
    vi.mocked(projectsApi.list).mockReturnValue(new Promise(() => {}));
    renderPage();

    expect(screen.getByText('Loading projects...')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Projects' })).toBeInTheDocument();
    expect(screen.getByTestId('page-header-action-skeleton')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New Project' })).not.toBeInTheDocument();
  });

  function mockProjectList() {
    vi.mocked(projectsApi.list).mockResolvedValue({
      data: [{ id: 'prj-1', name: 'Production', organization_id: 'acme', created_at: '', updated_at: '' }],
      meta: { pagination: { 'current-page': 1, 'page-size': 20, 'prev-page': null, 'next-page': null, 'total-pages': 1, 'total-count': 1 } },
    });
  }

  it('explains that the project and its workspaces are deleted and restored together', async () => {
    mockProjectList();
    vi.mocked(organizationsApi.get).mockResolvedValue({ deletion_retention_days: 30 } as Organization);
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Delete project Production' }));

    expect(await screen.findByText(/estimated purge time/)).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toHaveTextContent('Its workspaces will be deleted and restored with it.');
  });

  it('explains that workspaces are deleted while retention is loading', async () => {
    mockProjectList();
    vi.mocked(organizationsApi.get).mockReturnValue(new Promise(() => {}));
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Delete project Production' }));

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Its workspaces will be deleted with it.');
    expect(dialog).not.toHaveTextContent('estimated purge time');
  });

  it('invalidates fresh recovery and workspace lists after deleting a project', async () => {
    mockProjectList();
    vi.mocked(organizationsApi.get).mockResolvedValue({ deletion_retention_days: 30 } as Organization);
    vi.mocked(projectsApi.delete).mockResolvedValue(undefined);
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

    expect(projectsApi.delete).toHaveBeenCalledWith('acme', 'Production');
    expect([deletedProjects, deletedWorkspaces, workspaces].map(key => client.getQueryState(key)?.isInvalidated))
      .toEqual([true, true, true]);
    expect(client.getQueryState(otherOrg)?.isInvalidated).toBe(false);
  });

  it('gives opening and deleting the card separate controls', async () => {
    vi.mocked(projectsApi.list).mockResolvedValue({
      data: [{ id: 'prj-1', organization_id: 'org-1', name: 'payments', created_at: '', updated_at: '' }],
    } as Awaited<ReturnType<typeof projectsApi.list>>);
    renderPage();

    const remove = await screen.findByRole('button', { name: 'Delete project payments' });
    const link = screen.getByRole('link', { name: /payments/ });
    expect(link).toHaveAttribute('href', '/app/acme/projects/payments');
    expect(remove.closest('a')).toBeNull();
  });
});
