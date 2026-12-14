// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// The Jobs page reads `?playbook=<id>` so the playbook page's "All jobs for this playbook" link lands
// on that playbook's jobs, and a chip shows the filter and clears it.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ansibleJobsApi, ansiblePlaybooksApi } from '@/api/ansible';
import type { JsonApiResource } from '@/utils/jsonapi';
import Jobs from './Jobs';

vi.mock('@/api/ansible', () => ({
  ansibleJobsApi: { listByOrganization: vi.fn(), cancel: vi.fn(), relaunch: vi.fn(), delete: vi.fn() },
  ansiblePlaybooksApi: { get: vi.fn() },
}));

vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ currentOrg: { id: 'org-1', name: 'acme' } }),
}));

vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({ canExecuteJobs: true }),
}));

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const job = (id: string, name: string, playbookId: string, status = 'successful'): JsonApiResource => ({
  id,
  type: 'ansible-jobs',
  attributes: { name, status, 'playbook-name': `${playbookId}.yml`, 'created-at': new Date().toISOString() },
  relationships: { playbook: { data: { id: playbookId, type: 'ansible-playbooks' } } },
});

const allJobs = [job('job-1', 'Deploy web', 'pb-1'), job('job-2', 'Patch db', 'pb-2', 'failed')];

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
    (_org: string, _params?: unknown, filter?: { playbookId?: string }) =>
      Promise.resolve({
        data: allJobs.filter((j) => !filter?.playbookId || (j.relationships?.playbook?.data as { id: string } | undefined)?.id === filter.playbookId),
      }),
  );
  vi.mocked(ansiblePlaybooksApi.get).mockResolvedValue({
    data: { id: 'pb-1', type: 'ansible-playbooks', attributes: { name: 'site.yml' } },
  });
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
