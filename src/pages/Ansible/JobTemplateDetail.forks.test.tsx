// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ansibleHostsApi,
  ansibleInventoriesApi,
  ansibleJobTemplatesApi,
  ansibleJobsApi,
  ansiblePlaybooksApi,
  ansibleSchedulesApi,
} from '@/api/ansible';
import { agentPoolsApi } from '@/api/client';
import { effectiveSettingsApi } from '@/api/runPlacement';
import type { JsonApiResource } from '@/utils/jsonapi';
import JobTemplateDetail from './JobTemplateDetail';

vi.mock('@/api/ansible', () => ({
  ansibleJobTemplatesApi: {
    get: vi.fn(),
    listVariables: vi.fn(),
    listCredentials: vi.fn(),
    effectiveVariables: vi.fn(),
    launch: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    createVariable: vi.fn(),
    updateVariable: vi.fn(),
    deleteVariable: vi.fn(),
  },
  ansibleJobsApi: { listByOrganization: vi.fn(), listByProject: vi.fn(), get: vi.fn() },
  ansiblePlaybooksApi: { get: vi.fn(), listByOrganization: vi.fn() },
  ansibleInventoriesApi: { get: vi.fn(), list: vi.fn() },
  ansibleHostsApi: { list: vi.fn() },
  ansibleCredentialsApi: { list: vi.fn().mockResolvedValue({ data: [] }) },
  ansibleSchedulesApi: { list: vi.fn() },
}));

vi.mock('@/api/client', () => ({
  variableSetsApi: { listByJobTemplate: vi.fn().mockResolvedValue([]), get: vi.fn() },
  agentPoolsApi: { list: vi.fn() },
}));

vi.mock('@/api/runPlacement', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/runPlacement')>()),
  effectiveSettingsApi: { get: vi.fn() },
}));

vi.mock('@/hooks/useRunPlacement', () => ({
  useRunImages: () => ({ data: [] }),
  useIdentityBindingOptions: () => ({ data: [] }),
}));

vi.mock('@/components/ansible/TemplateCredentialsCard', () => ({ TemplateCredentialsCard: () => <div>credentials card</div> }));
vi.mock('@/components/ansible/TemplateNotificationsCard', () => ({ TemplateNotificationsCard: () => <div>notifications card</div> }));
vi.mock('@/components/ansible/TemplateAccessCard', () => ({ TemplateAccessCard: () => <div>access card</div> }));
vi.mock('@/contexts/OrganizationContext', () => ({ useOrganization: () => ({ currentOrg: null }) }));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ session: { id: 'session-1', user: { id: 'user-1', email: 'user@example.com' } } }),
}));
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({ canExecuteJobs: true, canManageJobTemplates: true }),
}));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function makeTemplate(forks: number): JsonApiResource {
  return {
    id: 'tpl-1',
    type: 'ansible-job-templates',
    attributes: {
      name: 'deploy-web',
      description: 'Deploys web tier',
      enabled: true,
      verbosity: 0,
      forks,
      'become-enabled': false,
      'timeout-seconds': 0,
      'job-slice-count': 1,
      'created-at': '2026-11-01T12:00:00Z',
      'updated-at': '2026-12-10T12:00:00Z',
      'recent-runs': [],
    },
    relationships: {
      playbook: { data: { id: 'pb-1', type: 'ansible-playbooks' } },
      inventory: { data: { id: 'inv-1', type: 'ansible-inventories' } },
      project: { data: { id: 'proj-1', type: 'projects' } },
    },
  };
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/app/acme/ansible/job-templates/tpl-1']}>
        <Routes>
          <Route path="/app/:orgName/ansible/job-templates/:templateId" element={<JobTemplateDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('JobTemplateDetail forks (#1607)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(ansiblePlaybooksApi.get).mockResolvedValue({
      data: { id: 'pb-1', type: 'ansible-playbooks', attributes: { name: 'site.yml', 'playbook-path': 'site.yml' } },
    });
    vi.mocked(ansiblePlaybooksApi.listByOrganization).mockResolvedValue({
      data: [{ id: 'pb-1', type: 'ansible-playbooks', attributes: { name: 'site.yml', 'playbook-path': 'site.yml' } }],
    });
    vi.mocked(ansibleInventoriesApi.get).mockResolvedValue({
      data: { id: 'inv-1', type: 'ansible-inventories', attributes: { name: 'prod' } },
    });
    vi.mocked(ansibleInventoriesApi.list).mockResolvedValue({
      data: [{ id: 'inv-1', type: 'ansible-inventories', attributes: { name: 'prod' } }],
    });
    vi.mocked(ansibleHostsApi.list).mockResolvedValue({
      data: [],
      meta: { pagination: { 'current-page': 1, 'page-size': 20, 'prev-page': null, 'next-page': null, 'total-pages': 1, 'total-count': 0 } },
    });
    vi.mocked(ansibleJobTemplatesApi.listVariables).mockResolvedValue([]);
    vi.mocked(ansibleJobTemplatesApi.listCredentials).mockResolvedValue({ data: [] });
    vi.mocked(ansibleJobTemplatesApi.effectiveVariables).mockResolvedValue({});
    vi.mocked(ansibleJobsApi.listByProject).mockResolvedValue({ data: [] });
    vi.mocked(ansibleSchedulesApi.list).mockResolvedValue({ data: [] });
    vi.mocked(agentPoolsApi.list).mockResolvedValue({
      data: [],
      meta: { pagination: { 'current-page': 1, 'page-size': 20, 'total-count': 0, 'prev-page': null, 'next-page': null, 'total-pages': 1 } },
    });
    vi.mocked(effectiveSettingsApi.get).mockResolvedValue({
      run_timeout: { value: 7200, level: 'deployment' },
      agent_pool_id: { value: null, level: 'deployment' },
      run_image_id: { value: null, level: 'deployment' },
      identity_binding_id: { value: null, level: 'deployment' },
    });
  });

  it('shows ansible.cfg default label and an empty edit field when forks is 0', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleJobTemplatesApi.get).mockResolvedValue({ data: makeTemplate(0) });
    renderPage();

    const card = await screen.findByTestId('identity-card');
    expect(within(card).getByText("set by ansible.cfg, or Ansible's default of 5")).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog');
    const forksInput = within(dialog).getByLabelText(/^Forks/);
    expect(forksInput).toHaveValue('');
  });

  it('shows 5 when stored as 5, and clearing the field saves forks 0', async () => {
    const user = userEvent.setup();
    const tpl = makeTemplate(5);
    vi.mocked(ansibleJobTemplatesApi.get).mockResolvedValue({ data: tpl });
    vi.mocked(ansibleJobTemplatesApi.update).mockResolvedValue({ data: makeTemplate(0) });
    renderPage();

    const card = await screen.findByTestId('identity-card');
    expect(within(card).getByText('5')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog');
    const forksInput = within(dialog).getByLabelText(/^Forks/);
    expect(forksInput).toHaveValue('5');

    await user.clear(forksInput);
    await user.click(within(dialog).getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => { expect(ansibleJobTemplatesApi.update).toHaveBeenCalledTimes(1); });
    expect(vi.mocked(ansibleJobTemplatesApi.update).mock.calls[0][1]).toMatchObject({ forks: 0 });
  });

  it('refuses a negative forks value in the edit dialog without saving', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleJobTemplatesApi.get).mockResolvedValue({ data: makeTemplate(5) });
    renderPage();

    await screen.findByTestId('identity-card');
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog');
    const forksInput = within(dialog).getByLabelText(/^Forks/);

    await user.clear(forksInput);
    await user.type(forksInput, '-2');
    await user.click(within(dialog).getByRole('button', { name: 'Save Changes' }));

    expect(within(dialog).getByTestId('template-forks-error')).toHaveTextContent(/negative/i);
    expect(ansibleJobTemplatesApi.update).not.toHaveBeenCalled();
  });

  it('refuses malformed text like an incomplete exponent without overwriting a stored 5 with 0', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleJobTemplatesApi.get).mockResolvedValue({ data: makeTemplate(5) });
    renderPage();

    await screen.findByTestId('identity-card');
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog');
    const forksInput = within(dialog).getByLabelText(/^Forks/);

    await user.clear(forksInput);
    await user.type(forksInput, '1e');
    await user.click(within(dialog).getByRole('button', { name: 'Save Changes' }));

    expect(forksInput).toHaveValue('1e');
    expect(forksInput).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialog).getByTestId('template-forks-error')).toHaveTextContent(/whole number/i);
    expect(ansibleJobTemplatesApi.update).not.toHaveBeenCalled();
  });

  it('refuses whitespace-only input without overwriting a stored 5 with 0', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleJobTemplatesApi.get).mockResolvedValue({ data: makeTemplate(5) });
    renderPage();

    await screen.findByTestId('identity-card');
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog');
    const forksInput = within(dialog).getByLabelText(/^Forks/);

    await user.clear(forksInput);
    await user.type(forksInput, ' ');
    await user.click(within(dialog).getByRole('button', { name: 'Save Changes' }));

    expect(forksInput).toHaveValue(' ');
    expect(forksInput).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialog).getByTestId('template-forks-error')).toHaveTextContent(/whole number/i);
    expect(ansibleJobTemplatesApi.update).not.toHaveBeenCalled();
  });
});
