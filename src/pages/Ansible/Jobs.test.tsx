// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The Jobs page reads `?playbook=<id>` so the playbook page's "All jobs for this playbook" link lands
// on that playbook's jobs, and a chip shows the filter and clears it.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ansibleJobTemplatesApi, ansibleJobsApi, ansiblePlaybooksApi, ansibleSchedulesApi } from '@/api/ansible';
import type { JsonApiResource } from '@/utils/jsonapi';
import { toast } from '@/lib/toast';
import Jobs from './Jobs';
import { attentionItems } from '../Dashboard/attention';
import { dashboardStats, orgStats } from '../Dashboard/dashboard.fixtures';

vi.mock('@/api/ansible', () => ({
  ansibleJobsApi: { listByOrganization: vi.fn(), cancel: vi.fn(), relaunch: vi.fn(), delete: vi.fn() },
  ansiblePlaybooksApi: { get: vi.fn(), listByOrganization: vi.fn() },
  ansibleJobTemplatesApi: { get: vi.fn() },
  ansibleSchedulesApi: { get: vi.fn() },
}));

vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ currentOrg: { id: 'org-1', name: 'acme' } }),
}));

vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({ canExecuteJobs: true }),
}));

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const job = (id: string, name: string, playbookId: string, status = 'successful', templateId = 'tpl-1'): JsonApiResource => ({
  id,
  type: 'ansible-jobs',
  attributes: { name, status, 'playbook-name': `${playbookId}.yml`, 'created-at': new Date().toISOString() },
  relationships: {
    playbook: { data: { id: playbookId, type: 'ansible-playbooks' } },
    template: { data: { id: templateId, type: 'ansible-job-templates' } },
  },
});

const allJobs = [
  job('job-1', 'Deploy web', 'pb-1'),
  job('job-2', 'Patch db', 'pb-2', 'failed'),
  job('job-3', 'Patch web', 'pb-1', 'failed', 'tpl-2'),
];

type Filter = { playbookId?: string; jobTemplateId?: string; scheduleId?: string } | undefined;
const relId = (j: JsonApiResource, rel: string) => (j.relationships?.[rel]?.data as { id: string } | undefined)?.id;

function Location() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname + location.search}</output>;
}

function renderAt(url: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route
            path="/app/:orgName/ansible/jobs"
            element={
              <>
                <Jobs />
                <Location />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(ansibleJobsApi.listByOrganization).mockReset();
  vi.mocked(ansibleJobsApi.listByOrganization).mockImplementation(
    (_org: string, _params?: unknown, filter?: Filter) =>
      Promise.resolve({
        data: allJobs.filter(
          (j) =>
            (!filter?.playbookId || relId(j, 'playbook') === filter.playbookId) &&
            (!filter?.jobTemplateId || relId(j, 'template') === filter.jobTemplateId) &&
            (!filter?.scheduleId || relId(j, 'schedule') === filter.scheduleId),
        ),
      }),
  );
  vi.mocked(ansibleJobTemplatesApi.get).mockResolvedValue({
    data: { id: 'tpl-2', type: 'ansible-job-templates', attributes: { name: 'patch-web-tier' } },
  });
  vi.mocked(ansibleSchedulesApi.get).mockResolvedValue({
    data: { id: 'sch-1', type: 'schedules', attributes: { name: 'nightly-web-patch' } },
  });
  vi.mocked(ansiblePlaybooksApi.get).mockResolvedValue({
    data: { id: 'pb-1', type: 'ansible-playbooks', attributes: { name: 'site.yml' } },
  });
});

it('keeps a cleared dashboard status filter after reopening the current URL', async () => {
  const user = userEvent.setup();
  const { unmount } = renderAt('/app/acme/ansible/jobs?status=failed&playbook=pb-1');
  expect(await screen.findByText('Patch web')).toBeVisible();
  expect(screen.queryByText('Deploy web')).not.toBeInTheDocument();
  await user.click(screen.getByRole('combobox'));
  await user.click(await screen.findByRole('option', { name: 'All Statuses' }));
  expect(await screen.findByText('Deploy web')).toBeVisible();

  const currentUrl = screen.getByTestId('location').textContent ?? '';
  unmount();
  renderAt(currentUrl);
  expect(await screen.findByText('Patch web')).toBeVisible();
  expect(screen.getByText('Deploy web')).toBeVisible();
  expect(currentUrl).toBe('/app/acme/ansible/jobs?playbook=pb-1');

  await user.click(screen.getByRole('combobox'));
  await user.click(await screen.findByRole('option', { name: 'Error' }));
  expect(screen.getByTestId('location').textContent).toBe('/app/acme/ansible/jobs?playbook=pb-1&status=error');
  await user.click(await screen.findByRole('button', { name: 'Clear filters' }));
  expect(await screen.findByText('Patch db')).toBeVisible();
  expect(screen.getByTestId('location').textContent).toBe('/app/acme/ansible/jobs');
});

it('shows the jobs counted by the dashboard failure link', async () => {
  vi.mocked(ansibleJobsApi.listByOrganization).mockResolvedValue({
    data: [...allJobs, job('job-4', 'Launcher lost', 'pb-1', 'error')],
  });
  const failure = attentionItems(dashboardStats({
    organizations: [orgStats({ name: 'acme', recent_job_failures: 3 })],
  })).find(item => item.kind === 'recent_job_failures');
  if (!failure) throw new Error('Missing Ansible failure link');

  renderAt(failure.href);

  expect(await screen.findByText('Patch db')).toBeVisible();
  expect(screen.getByText('Launcher lost')).toBeVisible();
  expect(screen.queryByText('Deploy web')).not.toBeInTheDocument();
});

describe('Jobs playbook filter', () => {
  it('passes ?playbook= to the jobs list and shows a removable chip', async () => {
    renderAt('/app/acme/ansible/jobs?playbook=pb-1');
    expect(await screen.findByText('Deploy web')).toBeTruthy();
    expect(screen.queryByText('Patch db')).toBeNull();
    expect(vi.mocked(ansibleJobsApi.listByOrganization).mock.calls[0][2]).toEqual({ playbookId: 'pb-1' });
    expect(await screen.findByText('Playbook: site.yml')).toBeTruthy();
  });

  it('clears the filter and lists every job when the chip is removed', async () => {
    const user = userEvent.setup();
    renderAt('/app/acme/ansible/jobs?playbook=pb-1&status=successful');
    await screen.findByText('Playbook: site.yml');
    await user.click(screen.getByRole('button', { name: 'Remove playbook filter' }));
    await waitFor(() => { expect(screen.queryByText('Playbook: site.yml')).toBeNull(); });
    expect(screen.getByTestId('location').textContent).toBe('/app/acme/ansible/jobs?status=successful');
    expect(vi.mocked(ansibleJobsApi.listByOrganization).mock.calls.at(-1)?.[2]).toBeUndefined();
  });

  it('keeps the status filter working beside the playbook filter', async () => {
    renderAt('/app/acme/ansible/jobs?playbook=pb-2&status=successful');
    await screen.findByText('Playbook: site.yml');
    await waitFor(() => { expect(screen.getByText('No jobs found')).toBeTruthy(); });
  });

  it('shows no chip and sends no filter without ?playbook=', async () => {
    renderAt('/app/acme/ansible/jobs');
    expect(await screen.findByText('Patch db')).toBeTruthy();
    expect(screen.queryByText(/^Playbook:/)).toBeNull();
    expect(vi.mocked(ansibleJobsApi.listByOrganization).mock.calls[0][2]).toBeUndefined();
    expect(ansiblePlaybooksApi.get).not.toHaveBeenCalled();
  });
});

describe('Jobs template filter and shared rows (#1312)', () => {
  it('sends both URL filters with the status filter and shows both chips', async () => {
    renderAt('/app/acme/ansible/jobs?template=tpl-2&playbook=pb-1&status=failed');
    expect(await screen.findByText('Template: patch-web-tier')).toBeTruthy();
    expect(await screen.findByText('Playbook: site.yml')).toBeTruthy();
    expect(vi.mocked(ansibleJobsApi.listByOrganization).mock.calls[0][2]).toEqual({ playbookId: 'pb-1', jobTemplateId: 'tpl-2' });
    expect(await screen.findByTestId('recent-job-job-3')).toBeTruthy();
    expect(screen.queryByTestId('recent-job-job-1')).toBeNull();
  });

  it('removing the template chip keeps the playbook chip and the status', async () => {
    const user = userEvent.setup();
    renderAt('/app/acme/ansible/jobs?template=tpl-2&playbook=pb-1&status=failed');
    await screen.findByText('Template: patch-web-tier');
    await user.click(screen.getByRole('button', { name: 'Remove template filter' }));
    await waitFor(() => { expect(screen.queryByText('Template: patch-web-tier')).toBeNull(); });
    expect(screen.getByText('Playbook: site.yml')).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('/app/acme/ansible/jobs?playbook=pb-1&status=failed');
    expect(vi.mocked(ansibleJobsApi.listByOrganization).mock.calls.at(-1)?.[2]).toEqual({ playbookId: 'pb-1' });
  });

  it('removing the playbook chip keeps the template chip and the status', async () => {
    const user = userEvent.setup();
    renderAt('/app/acme/ansible/jobs?template=tpl-2&playbook=pb-1&status=failed');
    await screen.findByText('Playbook: site.yml');
    await user.click(screen.getByRole('button', { name: 'Remove playbook filter' }));
    await waitFor(() => { expect(screen.queryByText('Playbook: site.yml')).toBeNull(); });
    expect(screen.getByText('Template: patch-web-tier')).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('/app/acme/ansible/jobs?template=tpl-2&status=failed');
    expect(vi.mocked(ansibleJobsApi.listByOrganization).mock.calls.at(-1)?.[2]).toEqual({ jobTemplateId: 'tpl-2' });
  });

  it('renders rows through the shared Recent jobs rows, with Duration in its own column and actions on every row', async () => {
    renderAt('/app/acme/ansible/jobs');
    const row = await screen.findByTestId('recent-job-job-1');
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers.slice(0, 3)).toEqual(['Job', 'Status', 'Hosts']);
    expect(headers).toContain('Duration');
    expect(within(row).getByRole('link', { name: 'Deploy web' })).toBeTruthy();
    expect(within(row).getByText(/job-1/)).toBeTruthy();
    expect(within(row).getByText(/pb-1\.yml/)).toBeTruthy();
    const actions = within(row).getByRole('button', { name: /actions/i });
    // Reachable without hover, so a touch device can open it.
    expect(actions.className).not.toMatch(/opacity-0/);
  });

  it('says why a job cannot be relaunched', async () => {
    const reason = 'Cannot relaunch job: the run image it was launched with no longer exists.';
    vi.mocked(ansibleJobsApi.relaunch).mockRejectedValue(Object.assign(new Error(reason), { status: 409 }));
    const user = userEvent.setup();
    renderAt('/app/acme/ansible/jobs');
    const row = await screen.findByTestId('recent-job-job-1');
    await user.click(within(row).getByRole('button', { name: /actions/i }));
    await user.click(await screen.findByRole('menuitem', { name: /relaunch/i }));
    await waitFor(() => { expect(toast.error).toHaveBeenCalledWith('Failed to relaunch job', { description: reason }); });
  });

  it('keeps the first job disabled while another job is also relaunching', async () => {
    const relaunch = vi.mocked(ansibleJobsApi.relaunch);
    relaunch.mockClear();
    relaunch.mockImplementation(() => new Promise(() => {}));
    const user = userEvent.setup();
    renderAt('/app/acme/ansible/jobs');
    const openRelaunch = async (id: string) => {
      const row = await screen.findByTestId(`recent-job-${id}`);
      await user.click(within(row).getByRole('button', { name: /actions/i }));
      return screen.findByRole('menuitem', { name: /relaunch/i });
    };
    await user.click(await openRelaunch('job-1'));
    await user.click(await openRelaunch('job-2'));
    await user.click(await openRelaunch('job-1'));
    expect(relaunch.mock.calls).toEqual([['job-1'], ['job-2']]);
  });

  it('offers Delete only for a finished job, since the API refuses to delete an unfinished one', async () => {
    vi.mocked(ansibleJobsApi.listByOrganization).mockImplementation(() =>
      Promise.resolve({ data: [job('job-1', 'Done', 'pb-1'), job('job-2', 'Busy', 'pb-1', 'running')] }));
    renderAt('/app/acme/ansible/jobs');
    const user = userEvent.setup();
    await user.click(within(await screen.findByTestId('recent-job-job-1')).getByRole('button', { name: /actions/i }));
    expect(await screen.findByRole('menuitem', { name: 'Delete' })).toBeTruthy();
    await user.keyboard('{Escape}');
    await user.click(within(screen.getByTestId('recent-job-job-2')).getByRole('button', { name: /actions/i }));
    expect(await screen.findByRole('menuitem', { name: 'Cancel' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Delete' })).toBeNull();
  });

  it('links each commit to the repository its job recorded, and leaves it plain without one', async () => {
    const sha = '9c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d';
    const withAttrs = (r: ReturnType<typeof job>, attrs: Record<string, unknown>) => ({ ...r, attributes: { ...r.attributes, ...attrs } });
    vi.mocked(ansibleJobsApi.listByOrganization).mockResolvedValue({
      data: [
        withAttrs(job('job-1', 'Deploy web', 'pb-1'), { 'source-commit': sha, 'source-vcs-provider': 'gitlab', 'source-repository': 'acme/infra' }),
        withAttrs(job('job-2', 'Patch db', 'pb-2'), { 'source-commit': sha }),
      ],
    });
    renderAt('/app/acme/ansible/jobs');
    const linked = await screen.findByTestId('recent-job-job-1');
    expect(await within(linked).findByRole('link', { name: sha.slice(0, 7) })).toHaveAttribute('href', `https://gitlab.com/acme/infra/-/commit/${sha}`);
    expect(within(screen.getByTestId('recent-job-job-2')).getByText(sha.slice(0, 7)).closest('a')).toBeNull();
  });
});

// The schedule detail links here with `?schedule=` (the Schedules spec, AC-16): a third chip that
// combines with the template, playbook and status filters, and keeps only the schedule's jobs even
// against an API that ignores filter[schedule-id] (AC-18).
describe('Jobs schedule filter', () => {
  const scheduled = (id: string, name: string, playbookId: string, status: string, templateId: string, scheduleId?: string): JsonApiResource => {
    const j = job(id, name, playbookId, status, templateId);
    if (scheduleId) j.relationships = { ...j.relationships, schedule: { data: { id: scheduleId, type: 'schedules' } } };
    return j;
  };
  const rows = [
    scheduled('job-4', 'Nightly web 1', 'pb-1', 'failed', 'tpl-2', 'sch-1'),
    scheduled('job-5', 'Nightly web 2', 'pb-1', 'successful', 'tpl-2', 'sch-1'),
    scheduled('job-6', 'Manual web', 'pb-1', 'failed', 'tpl-2'),
  ];

  beforeEach(() => {
    vi.mocked(ansibleJobsApi.listByOrganization).mockImplementation((_org: string, _params?: unknown, filter?: Filter) =>
      Promise.resolve({
        data: rows.filter(
          (j) =>
            (!filter?.playbookId || relId(j, 'playbook') === filter.playbookId) &&
            (!filter?.jobTemplateId || relId(j, 'template') === filter.jobTemplateId) &&
            (!filter?.scheduleId || relId(j, 'schedule') === filter.scheduleId),
        ),
      }));
  });

  it('sends the schedule with the template, playbook and status filters and shows its chip', async () => {
    renderAt('/app/acme/ansible/jobs?schedule=sch-1&template=tpl-2&playbook=pb-1&status=failed');
    expect(await screen.findByText('Schedule: nightly-web-patch')).toBeTruthy();
    expect(screen.getByText('Template: patch-web-tier')).toBeTruthy();
    expect(screen.getByText('Playbook: site.yml')).toBeTruthy();
    expect(vi.mocked(ansibleJobsApi.listByOrganization).mock.calls[0][2]).toEqual({ playbookId: 'pb-1', jobTemplateId: 'tpl-2', scheduleId: 'sch-1' });
    expect(await screen.findByTestId('recent-job-job-4')).toBeTruthy();
    expect(screen.queryByTestId('recent-job-job-5')).toBeNull();
    expect(screen.queryByTestId('recent-job-job-6')).toBeNull();
  });

  it('removing the schedule chip keeps the other filters and the status', async () => {
    const user = userEvent.setup();
    renderAt('/app/acme/ansible/jobs?schedule=sch-1&template=tpl-2&status=failed');
    await screen.findByText('Schedule: nightly-web-patch');
    await user.click(screen.getByRole('button', { name: 'Remove schedule filter' }));
    await waitFor(() => { expect(screen.queryByText('Schedule: nightly-web-patch')).toBeNull(); });
    expect(screen.getByText('Template: patch-web-tier')).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('/app/acme/ansible/jobs?template=tpl-2&status=failed');
    expect(vi.mocked(ansibleJobsApi.listByOrganization).mock.calls.at(-1)?.[2]).toEqual({ jobTemplateId: 'tpl-2' });
    expect(await screen.findByTestId('recent-job-job-6')).toBeTruthy();
  });

  it('keeps only the schedule\'s jobs when the API ignores the filter', async () => {
    vi.mocked(ansibleJobsApi.listByOrganization).mockResolvedValue({ data: rows });
    renderAt('/app/acme/ansible/jobs?schedule=sch-1');
    expect(await screen.findByTestId('recent-job-job-4')).toBeTruthy();
    expect(screen.getByTestId('recent-job-job-5')).toBeTruthy();
    expect(screen.queryByTestId('recent-job-job-6')).toBeNull();
  });
});

// #1376, AC-12: the list marks check and syntax jobs, and no other.
describe('Jobs job type', () => {
  it('marks check and syntax jobs in the list', async () => {
    const typed = (id: string, name: string, jobType: string): JsonApiResource => {
      const resource = job(id, name, 'pb-1');
      return { ...resource, attributes: { ...resource.attributes, 'job-type': jobType } };
    };
    vi.mocked(ansibleJobsApi.listByOrganization).mockResolvedValue({
      data: [
        typed('job-1', 'Dry run web', 'check'),
        typed('job-2', 'Lint web', 'syntax'),
        typed('job-3', 'Deploy web', 'run'),
        typed('job-4', 'Ping all', 'adhoc'),
      ],
    });
    renderAt('/app/acme/ansible/jobs');

    const badgeOf = async (name: string) =>
      (await screen.findByText(name)).closest('tr')?.querySelector('[data-slot="job-type-badge"]')?.textContent ?? null;
    expect(await badgeOf('Dry run web')).toBe('Check');
    expect(await badgeOf('Lint web')).toBe('Syntax');
    expect(await badgeOf('Deploy web')).toBeNull();
    expect(await badgeOf('Ping all')).toBeNull();
  });
});

it('shows the latest outcome when a job finishes before cancel is confirmed', async () => {
  const refusal = 'job cannot be canceled in status: successful';
  let status = 'running';
  vi.mocked(ansibleJobsApi.listByOrganization).mockImplementation(() =>
    Promise.resolve({ data: [job('job-1', 'Deploy web', 'pb-1', status)] }));
  vi.mocked(ansibleJobsApi.cancel).mockRejectedValueOnce(Object.assign(new Error(refusal), { status: 400 }));
  renderAt('/app/acme/ansible/jobs');
  const user = userEvent.setup();
  const row = await screen.findByTestId('recent-job-job-1');
  await user.click(within(row).getByRole('button', { name: /actions/i }));
  await user.click(await screen.findByRole('menuitem', { name: 'Cancel' }));
  const dialog = await screen.findByRole('dialog', { name: 'Cancel Job' });

  status = 'successful';
  await user.click(within(dialog).getByRole('button', { name: 'Cancel Job' }));

  expect(ansibleJobsApi.cancel).toHaveBeenCalledWith('job-1');
  await waitFor(() => {
    expect(toast.error).toHaveBeenCalledWith(refusal);
    expect(screen.queryByRole('dialog', { name: 'Cancel Job' })).not.toBeInTheDocument();
    expect(within(screen.getByTestId('recent-job-job-1')).getByText(/^successful$/i)).toBeVisible();
  });
});
