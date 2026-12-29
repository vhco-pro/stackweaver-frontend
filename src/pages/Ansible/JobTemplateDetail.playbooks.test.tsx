// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The edit dialog offers the playbooks of the template's own project only, since a job runs a
// playbook of its own project. The API layer is real here and only the HTTP client is replaced.

import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type AnsiblePlaybook } from '@/api/ansible';
import { agentPoolsApi } from '@/api/client';
import JobTemplateDetail from './JobTemplateDetail';

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() }));
const offered = vi.hoisted(() => ({ names: [] as string[], only: false }));

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>();
  return {
    ...actual,
    apiClient: http,
    variableSetsApi: { listByJobTemplate: vi.fn().mockResolvedValue([]), get: vi.fn() },
    agentPoolsApi: { list: vi.fn() },
  };
});
vi.mock('@/api/runPlacement', () => ({ effectiveSettingsApi: { get: vi.fn().mockResolvedValue({}) } }));
vi.mock('@/hooks/useRunPlacement', () => ({
  useRunImages: () => ({ data: [] }),
  useIdentityBindingOptions: () => ({ data: [] }),
}));
vi.mock('@/components/settings/RunPlacementFields', () => ({
  RunImageSelect: () => null,
  IdentityBindingSelect: () => null,
  InheritedHint: () => null,
}));
vi.mock('@/components/ansible/TemplateCredentialsCard', () => ({ TemplateCredentialsCard: () => null }));
vi.mock('@/components/ansible/TemplateNotificationsCard', () => ({ TemplateNotificationsCard: () => null }));
vi.mock('@/components/ansible/TemplateAccessCard', () => ({ TemplateAccessCard: () => null }));
vi.mock('@/components/ansible/PlaybookSourcePicker', () => ({
  PlaybookSourcePicker: ({ playbooks, offeredOnly }: { playbooks: AnsiblePlaybook[]; offeredOnly?: boolean }) => {
    offered.names = playbooks.map((pb) => pb.name);
    offered.only = !!offeredOnly;
    return null;
  },
}));
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({ canManageJobTemplates: true, canExecuteJobs: true }),
}));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const playbook = (id: string, name: string, project: string) => ({
  id,
  type: 'ansible-playbooks',
  attributes: { name, 'playbook-path': 'site.yml' },
  relationships: { project: { data: { id: project, type: 'projects' } } },
});
const emptyList = { data: [], meta: { pagination: { 'current-page': 1, 'next-page': null } } };

let storedPlaybook = 'pb-1';

beforeEach(() => {
  storedPlaybook = 'pb-1';
  offered.names = [];
  vi.mocked(agentPoolsApi.list).mockResolvedValue({ data: [], meta: { pagination: { 'current-page': 1, 'page-size': 20, 'total-count': 0, 'prev-page': null, 'next-page': null, 'total-pages': 1 } } });
  http.get.mockImplementation((endpoint: string) => {
    const path = endpoint.split('?')[0];
    if (path === '/ansible/job-templates/tpl-1') {
      return Promise.resolve({
        data: {
          id: 'tpl-1',
          type: 'ansible-job-templates',
          attributes: { name: 'deploy-web', enabled: true, verbosity: 0, forks: 5 },
          relationships: {
            project: { data: { id: 'proj-1', type: 'projects' } },
            playbook: { data: { id: storedPlaybook, type: 'ansible-playbooks' } },
            inventory: { data: { id: 'inv-1', type: 'ansible-inventories' } },
          },
        },
      });
    }
    if (path === '/organizations/acme/ansible/playbooks') {
      return Promise.resolve({
        ...emptyList,
        data: [playbook('pb-1', 'site', 'proj-1'), playbook('pb-2', 'patch', 'proj-1'), playbook('pb-3', 'billing', 'proj-2')],
      });
    }
    if (path === '/ansible/playbooks/pb-1') return Promise.resolve({ data: playbook('pb-1', 'site', 'proj-1') });
    if (path === '/ansible/playbooks/pb-3') return Promise.resolve({ data: playbook('pb-3', 'billing', 'proj-2') });
    if (path === '/ansible/job-templates/tpl-1/vars') return Promise.resolve({ data: [] });
    if (path.startsWith('/organizations/acme/')) return Promise.resolve(emptyList);
    return Promise.reject(Object.assign(new Error('Not Found'), { status: 404 }));
  });
});

async function openEdit() {
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/app/acme/ansible/job-templates/tpl-1']}>
        <Routes>
          <Route path="/app/:orgName/ansible/job-templates/:templateId" element={<JobTemplateDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await user.click(await screen.findByRole('button', { name: /^Edit/ }));
  await waitFor(() => { expect(offered.names).toContain('patch'); });
}

const repair = /current playbook belongs to another project/;

it("offers the playbooks of the template's project only", async () => {
  await openEdit();
  expect(offered.names).toEqual(['site', 'patch']);
  expect(offered.only).toBe(true);
  expect(screen.queryByText(repair)).not.toBeInTheDocument();
});

it('says why the playbook field is empty when the stored playbook is of another project', async () => {
  storedPlaybook = 'pb-3';
  await openEdit();
  expect(await screen.findByText(repair)).toBeInTheDocument();
});
