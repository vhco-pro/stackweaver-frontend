// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { AnsibleJob } from '@/api/ansible';
import { RecentJobsTable } from './RecentJobsTable';

const SHA = '4f2c9e1a7b3d5e8f0a1b2c3d4e5f6a7b8c9d0e1f';

function job(id: string, attrs: Partial<AnsibleJob> = {}): AnsibleJob {
  return {
    id,
    project_id: 'p-1',
    playbook_id: 'pb-1',
    playbook_name: 'site',
    inventory_id: 'inv-1',
    job_template_id: 'tpl-1',
    name: 'nightly-patch',
    status: 'successful',
    verbosity: 0,
    forks: 5,
    become: false,
    hosts_ok: 3,
    hosts_changed: 1,
    hosts_failed: 0,
    hosts_skipped: 0,
    hosts_unreachable: 0,
    started_at: '2026-12-13T10:00:00Z',
    finished_at: '2026-12-13T10:04:12Z',
    created_at: '2026-12-13T10:00:00Z',
    updated_at: '2026-12-13T10:04:12Z',
    source_commit: SHA,
    ...attrs,
  };
}

function renderTable(props: Partial<Parameters<typeof RecentJobsTable>[0]> = {}) {
  return render(
    <MemoryRouter>
      <RecentJobsTable
        orgName="acme"
        jobs={[
          job('job-1', { has_warnings: true, warnings_count: 2 }),
          job('job-2', { status: 'running', finished_at: undefined, hosts_ok: 0, hosts_changed: 0 }),
        ]}
        secondLine={(j) => `second ${j.id}`}
        {...props}
      />
    </MemoryRouter>,
  );
}

describe('RecentJobsTable', () => {
  it('heads the columns Job, Status, Hosts, Commit, Started and Duration, Duration in its own column', () => {
    renderTable();
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers).toEqual(['Job', 'Status', 'Hosts', 'Commit', 'Started', 'Duration']);
  });

  it('adds an actions column, and each row its actions, when given row actions', () => {
    renderTable({ rowActions: (j) => <button type="button">Actions for {j.id}</button> });
    expect(screen.getAllByRole('columnheader')).toHaveLength(7);
    expect(within(screen.getByTestId('recent-job-job-1')).getByRole('button', { name: 'Actions for job-1' })).toBeInTheDocument();
  });

  it('links the job, shows the second line, the status, warnings, the host row, the commit and the duration', () => {
    renderTable({ name: (j) => j.name });
    const row = within(screen.getByTestId('recent-job-job-1'));
    expect(row.getByRole('link', { name: 'nightly-patch' })).toHaveAttribute('href', '/app/acme/ansible/jobs/job-1');
    expect(row.getByText('second job-1')).toBeInTheDocument();
    expect(row.getByText('Successful')).toBeInTheDocument();
    expect(row.getByTitle('2 warnings')).toBeInTheDocument();
    expect(screen.getByTestId('recent-job-job-1').querySelectorAll('[data-status]').length).toBeGreaterThan(0);
    expect(row.getByText(SHA.slice(0, 7))).toBeInTheDocument();
    expect(row.getByTestId('recent-job-duration')).toHaveTextContent('4m 12s');
  });

  it('shows the short job id as the link when no name is given', () => {
    renderTable();
    expect(within(screen.getByTestId('recent-job-job-1')).getByRole('link', { name: 'job-1' })).toBeInTheDocument();
  });

  it('says hosts appear when a running job finishes', () => {
    renderTable();
    const row = within(screen.getByTestId('recent-job-job-2'));
    expect(row.getByText('Running')).toBeInTheDocument();
    expect(row.getByText('Hosts appear when it finishes')).toBeInTheDocument();
  });


  it('omits the commit column when the API reports no commits', () => {
    renderTable({ jobs: [job('job-9', { source_commit: undefined })] });
    expect(screen.queryByRole('columnheader', { name: 'Commit' })).not.toBeInTheDocument();
  });

  it('links the commit to the repository the job recorded, with no external-link icon', () => {
    renderTable({ jobs: [job('job-1', { source_vcs_provider: 'github', source_repository: 'acme/infra' })] });
    const link = within(screen.getByTestId('recent-job-job-1')).getByRole('link', { name: SHA.slice(0, 7) });
    expect(link).toHaveAttribute('href', `https://github.com/acme/infra/commit/${SHA}`);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link.querySelector('svg')).toBeNull();
  });

  it('keeps the commit as plain text when the job recorded no repository', () => {
    renderTable({ jobs: [job('job-1')] });
    const row = within(screen.getByTestId('recent-job-job-1'));
    expect(row.getByText(SHA.slice(0, 7)).closest('a')).toBeNull();
  });

  it('keeps the lab sizes under Classic and takes the type scale under Modern', () => {
    renderTable();
    const row = screen.getByTestId('recent-job-job-1');
    const classic = '[[data-control-style=classic]_&]:';
    const link = within(row).getByRole('link', { name: 'job-1' });
    expect(link.className).toContain('text-[13.5px]');
    expect(link.className).toContain(`${classic}text-[12.5px]`);
    for (const id of ['recent-job-started', 'recent-job-duration']) {
      const cell = within(row).getByTestId(id);
      expect(cell.className).toContain('text-[12.5px]');
      expect(cell.className).toContain(`${classic}text-xs`);
    }
    const commit = within(row).getByText(SHA.slice(0, 7)).closest('td');
    expect(commit?.className).toContain(`${classic}text-xs`);
  });
});
