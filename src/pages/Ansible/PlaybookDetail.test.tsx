// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The playbook detail page, direction E: what it lands on, what the banner and the source card's
// commit line say in each case of the design's table, and how Used by and Recent jobs read the API,
// with and without the API additions the page detects at runtime.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ansibleJobTemplatesApi,
  ansibleJobsApi,
  ansiblePlaybooksApi,
  ansibleSchedulesApi,
} from '@/api/ansible';
import { vcsConnectionsApi, type Repository } from '@/api/client';
import { HOST_STATUS_META } from '@/components/ansible/hostStatus';
import { toast } from '@/lib/toast';
import type { JsonApiResource } from '@/utils/jsonapi';
import JobDetail from './JobDetail';
import PlaybookDetail from './PlaybookDetail';

vi.mock('@/api/ansible', () => ({
  ansiblePlaybooksApi: {
    get: vi.fn(),
    sync: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    listVcsFiles: vi.fn().mockResolvedValue({ data: [] }),
    snapshotFile: vi.fn(),
    sourceStatus: vi.fn(),
  },
  ansibleJobTemplatesApi: { listByOrganization: vi.fn(), get: vi.fn(), launch: vi.fn() },
  ansibleJobsApi: { listByOrganization: vi.fn(), get: vi.fn(), getEvents: vi.fn(), relaunch: vi.fn() },
  ansibleSchedulesApi: { list: vi.fn() },
}));

vi.mock('@/api/client', () => ({
  vcsConnectionsApi: {
    list: vi.fn().mockResolvedValue([{ id: 'vcs-1', provider: 'github', name: 'Example VCS' }]),
    listAllRepositories: vi.fn().mockResolvedValue([]),
    listBranches: vi.fn().mockResolvedValue([]),
    listProjects: vi.fn().mockResolvedValue([]),
    getFileContent: vi.fn(),
  },
}));

vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ currentOrg: null }),
}));

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ session: { id: 'session-1', user: { id: 'user-1', email: 'user@example.com' } } }),
}));

const permissions = vi.hoisted(() => vi.fn(() => ({
  canExecuteJobs: true, canManageJobTemplates: true, canManagePlaybooks: true, canManageAnsible: true,
})));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: permissions }));

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const SHA = '4f2c9e1a7b3d5e8f0a1b2c3d4e5f6a7b8c9d0e1f';
const HOUR_AGO = new Date(Date.now() - 3_600_000).toISOString();

type Attrs = Record<string, unknown>;

function repositoryOption(id: string, fullName: string): Repository {
  const url = `https://github.com/${fullName}`;
  return {
    id, full_name: fullName, name: fullName.split('/')[1], private: false, default_branch: 'main',
    description: '', url, clone_url: `${url}.git`, ssh_url: `git@github.com:${fullName}.git`,
  };
}

function playbookResource(attrs: Attrs = {}, vcs = true): JsonApiResource {
  return {
    id: 'pb-1',
    type: 'ansible-playbooks',
    attributes: {
      name: 'Patch Linux fleet',
      description: 'Monthly patching',
      'playbook-path': 'playbooks/patching/site.yml',
      'source-mode': 'cached',
      'last-sync-status': 'successful',
      'cached-commit': SHA,
      'cached-at': HOUR_AGO,
      'cached-size-bytes': 12_800,
      'created-at': '2026-10-01T12:00:00Z',
      'updated-at': '2026-12-01T12:00:00Z',
      ...(vcs ? { 'vcs-repository': 'acme/infra', 'vcs-branch': 'stable', 'vcs-provider': 'github' } : {}),
      ...attrs,
    },
    relationships: vcs ? { 'vcs-connection': { data: { id: 'vcs-1', type: 'vcs-connections' } } } : {},
  };
}

function template(id: string, name: string, attrs: Attrs = {}, playbookId = 'pb-1'): JsonApiResource {
  return {
    id,
    type: 'ansible-job-templates',
    attributes: { name, enabled: true, 'launch-on-webhook': false, ...attrs },
    relationships: {
      playbook: { data: { id: playbookId, type: 'ansible-playbooks' } },
      inventory: { data: { id: 'inv-1', type: 'ansible-inventories' } },
    },
  };
}

function job(id: string, templateId: string, status: string, attrs: Attrs = {}, minutesAgo = 10): JsonApiResource {
  const at = new Date(Date.now() - minutesAgo * 60_000).toISOString();
  return {
    id,
    type: 'ansible-jobs',
    attributes: { name: `job ${id}`, status, 'created-at': at, 'started-at': at, 'finished-at': at, ...attrs },
    relationships: {
      template: { data: { id: templateId, type: 'ansible-job-templates' } },
      playbook: { data: { id: 'pb-1', type: 'ansible-playbooks' } },
    },
  };
}

function page(data: JsonApiResource[], next: number | null = null) {
  const current = next === null ? 1 : next - 1;
  return {
    data,
    meta: {
      pagination: {
        'current-page': current,
        'page-size': 20,
        'prev-page': null,
        'next-page': next,
        'total-pages': null,
        'total-count': null,
      },
    },
  };
}

let templatePages: JsonApiResource[][];
let jobList: JsonApiResource[];
let schedules: JsonApiResource[];

function serve(pb: JsonApiResource) {
  vi.mocked(ansiblePlaybooksApi.get).mockResolvedValue({ data: pb });
  vi.mocked(ansibleJobTemplatesApi.listByOrganization).mockImplementation((_org, params) => {
    const n = params?.page ?? 1;
    return Promise.resolve(page(templatePages[n - 1] ?? [], n < templatePages.length ? n + 1 : null));
  });
  vi.mocked(ansibleJobsApi.listByOrganization).mockImplementation(() => Promise.resolve(page(jobList)));
  vi.mocked(ansibleSchedulesApi.list).mockImplementation(() => Promise.resolve(page(schedules)));
  vi.mocked(vcsConnectionsApi.getFileContent).mockResolvedValue({ content: '- hosts: all\n', path: 'playbooks/patching/site.yml', ref: 'stable' });
  // An API without the source-status and snapshot-file routes answers 404 for both, with no
  // JSON:API error document.
  vi.mocked(ansiblePlaybooksApi.snapshotFile).mockRejectedValue(
    Object.assign(new Error('HTTP error! status: 404'), { status: 404, errorDocument: false }),
  );
  vi.mocked(ansiblePlaybooksApi.sourceStatus).mockRejectedValue(Object.assign(new Error('Not Found'), { status: 404 }));
}

const missingSnapshot = () => Object.assign(new Error('The playbook snapshot is missing. Sync the playbook.'), {
  status: 409, code: 'playbook-snapshot-missing', errorDocument: true,
});

function JobPage() {
  const navigate = useNavigate();
  return (
    <>
      <JobDetail />
      <button type="button" onClick={() => { void navigate(-1); }}>Back</button>
    </>
  );
}

function renderPage(client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } })) {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/ansible/playbooks/pb-1']}>
        <Routes>
          <Route path="/app/:orgName/ansible/playbooks/:playbookId" element={<PlaybookDetail />} />
          <Route path="/app/:orgName/ansible/jobs/:jobId" element={<JobPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const loaded = () => screen.findByRole('heading', { name: 'Patch Linux fleet' });
const follows = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

beforeEach(() => {
  vi.clearAllMocks();
  permissions.mockReturnValue({ canExecuteJobs: true, canManageJobTemplates: true, canManagePlaybooks: true, canManageAnsible: true });
  templatePages = [[template('tpl-1', 'Nightly patch', { 'launch-on-webhook': true })]];
  jobList = [job('job-1', 'tpl-1', 'successful', { 'hosts-ok': 12, 'hosts-changed': 9 })];
  schedules = [];
  serve(playbookResource());
});

describe('landing', () => {
  it('keeps the first template disabled while another template is also launching', async () => {
    templatePages = [[template('tpl-1', 'Nightly patch'), template('tpl-2', 'Quick patch')]];
    const launch = vi.mocked(ansibleJobTemplatesApi.launch);
    // Exactly two: clearAllMocks keeps unused once-implementations, and a third
    // would leave a later test's launch pending. A third call still shows in mock.calls.
    launch.mockImplementationOnce(() => new Promise(() => {}))
      .mockImplementationOnce(() => new Promise(() => {}));
    const user = userEvent.setup();
    renderPage();
    const first = await screen.findByRole('button', { name: 'Launch Nightly patch' });
    await user.click(first);
    await user.click(screen.getByRole('button', { name: 'Launch Quick patch' }));
    await user.click(first);
    expect(launch.mock.calls).toEqual([['tpl-1'], ['tpl-2']]);
  });

  it('explains the playbook deletion conflict with only the playbook grant', async () => {
    permissions.mockReturnValue({ canExecuteJobs: false, canManageJobTemplates: false, canManagePlaybooks: true, canManageAnsible: false });
    const detail = 'Cannot delete playbook: it is referenced by 1 job template(s). Remove the playbook from those resources first';
    vi.mocked(ansiblePlaybooksApi.delete).mockRejectedValueOnce(Object.assign(new Error(detail), { status: 409 }));
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Delete playbook' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete Playbook' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Playbook Is Still in Use' }));
    expect(ansiblePlaybooksApi.delete).toHaveBeenCalledWith('pb-1', { force: false });
    expect(dialog.getByText(detail)).toBeVisible();
    expect(dialog.queryByRole('button', { name: 'Force Delete Everything' })).not.toBeInTheDocument();
  });

  it('shows the header, source card, tiles, selector and created line in order', async () => {
    serve(playbookResource());
    renderPage();
    await loaded();
    const card = await screen.findByTestId('source-card');
    const tiles = await screen.findByTestId('status-tiles');
    const tablist = screen.getByRole('tablist');
    const created = screen.getByText(/^Created .* · updated /);
    expect(follows(screen.getByRole('heading', { name: 'Patch Linux fleet' }), card)).toBe(true);
    expect(follows(card, tiles)).toBe(true);
    expect(follows(tiles, tablist)).toBe(true);
    expect(follows(tablist, created)).toBe(true);
    expect(screen.queryByTestId('sync-banner')).toBeNull();
    expect(screen.getByRole('button', { name: /Sync now/ })).toBeEnabled();
    expect(screen.getByRole('button', { name: /^Edit$/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete playbook' })).toBeInTheDocument();
  });

  it('renders a playbook without version control with "No repository" and Sync now disabled', async () => {
    serve(playbookResource({ 'cached-commit': undefined }, false));
    renderPage();
    await loaded();
    expect(screen.getByTestId('source-card')).toHaveTextContent('No repository: this playbook is not connected to version control');
    expect(screen.getByRole('button', { name: /Sync now/ })).toBeDisabled();
  });

  it('shows the renamed repository and opens the current path', async () => {
    serve(playbookResource({ 'vcs-repository-current': 'acme/renamed', 'vcs-status': 'connected' }));
    renderPage();
    await loaded();
    const card = within(screen.getByTestId('source-card'));
    expect(card.getByText('Renamed from acme/infra')).toBeInTheDocument();
    expect(card.getByRole('link', { name: 'acme/renamed' })).toHaveAttribute('href', 'https://github.com/acme/renamed');
  });

  it('opens the repository picker to confirm a name with no stored ID', async () => {
    serve(playbookResource({ 'vcs-status': 'confirm-repository' }));
    renderPage();
    await loaded();
    await userEvent.click(screen.getByRole('button', { name: 'Confirm repository' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it.each(['acme/infra', 'acme/renamed'])('keeps the branch and path when confirming %s', async (repository) => {
    serve(playbookResource({ 'vcs-status': 'confirm-repository', 'vcs-repository-current': 'acme/renamed' }));
    vi.mocked(vcsConnectionsApi.listAllRepositories).mockResolvedValueOnce([repositoryOption('42', repository)]);
    vi.mocked(vcsConnectionsApi.listBranches).mockResolvedValueOnce([{ name: 'stable', protected: false, commit: { sha: SHA, url: '' } }]);
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Confirm repository' }));
    const dialog = within(screen.getByRole('dialog'));
    await userEvent.click(await dialog.findByRole('combobox', { name: 'Repository *' }));
    await userEvent.click(await screen.findByRole('option', { name: repository }));
    await userEvent.click(dialog.getByRole('button', { name: 'Save Changes' }));
    expect(ansiblePlaybooksApi.update).toHaveBeenCalledWith('pb-1', expect.objectContaining({
      vcs_repository: repository,
      vcs_repository_id: '42',
      vcs_branch: 'stable',
      playbook_path: 'playbooks/patching/site.yml',
    }));
  });

  it('requires a branch when changing the repository', async () => {
    serve(playbookResource({ 'vcs-status': 'confirm-repository' }));
    vi.mocked(vcsConnectionsApi.listAllRepositories).mockResolvedValueOnce([repositoryOption('43', 'acme/other')]);
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Confirm repository' }));
    const dialog = within(screen.getByRole('dialog'));
    await userEvent.click(await dialog.findByRole('combobox', { name: 'Repository *' }));
    await userEvent.click(await screen.findByRole('option', { name: 'acme/other' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Save Changes' }));
    expect(toast.error).toHaveBeenCalledWith('Choose a branch');
    expect(ansiblePlaybooksApi.update).not.toHaveBeenCalled();
  });

  it('links the repository and the file at the snapshot commit', async () => {
    serve(playbookResource());
    renderPage();
    await loaded();
    const card = within(screen.getByTestId('source-card'));
    expect(card.getByRole('link', { name: 'acme/infra' })).toHaveAttribute('href', 'https://github.com/acme/infra');
    expect(card.getByTestId('source-file-name').closest('a')).toHaveAttribute(
      'href',
      `https://github.com/acme/infra/blob/${SHA}/playbooks/patching/site.yml`,
    );
  });
});

describe('sync banner and commit line', () => {
  it('shows the image pull reason while the playbook sync waits', async () => {
    const reason = 'Waiting for image registry.example.test/platform/runner:1: access refused';
    serve(playbookResource({ 'last-sync-status': 'syncing', 'sync-image-pull': reason }));
    renderPage();
    expect(await screen.findByTestId('sync-banner')).toHaveTextContent(reason);
  });

  it('a cached playbook with a current snapshot and a failed sync keeps running the snapshot', async () => {
    serve(playbookResource({ 'last-sync-status': 'failed', 'last-sync-error': 'auth failed', 'snapshot-current': true }));
    renderPage();
    const banner = await screen.findByTestId('sync-banner');
    expect(banner).toHaveTextContent(`The last sync failed. Jobs still run ${SHA.slice(0, 7)}, synced 1 hour ago.`);
    expect(banner).toHaveTextContent('auth failed');
    expect(within(banner).getByRole('button', { name: /Retry sync/ })).toBeInTheDocument();
    expect(within(banner).getByRole('link', { name: /Open VCS connection/ })).toBeInTheDocument();
    expect(screen.getByTestId('commit-run-text')).toHaveTextContent('jobs run this, synced 1 hour ago');
  });

  it('a first failed sync says jobs update from Git and omits the commit line', async () => {
    serve(playbookResource({ 'last-sync-status': 'failed', 'cached-commit': undefined, 'snapshot-current': false }));
    renderPage();
    expect(await screen.findByTestId('sync-banner')).toHaveTextContent(
      'The last sync failed. Jobs update from Git at start until a sync succeeds.',
    );
    expect(screen.queryByTestId('commit-line')).toBeNull();
  });

  it('after a source edit the snapshot was synced before the source changed', async () => {
    serve(playbookResource({ 'last-sync-status': 'failed', 'snapshot-current': false }));
    renderPage();
    expect(await screen.findByTestId('sync-banner')).toHaveTextContent(
      'Jobs update from Git at start until a sync succeeds.',
    );
    expect(screen.getByTestId('commit-run-text')).toHaveTextContent('synced before the source changed');
  });

  it('a fresh-mode playbook says jobs update from Git at start', async () => {
    serve(playbookResource({ 'last-sync-status': 'failed', 'source-mode': 'fresh' }));
    renderPage();
    const banner = await screen.findByTestId('sync-banner');
    expect(banner.querySelector('p')).toHaveTextContent(/^The last sync failed\.$/);
    expect(screen.getByTestId('commit-run-text')).toHaveTextContent('jobs update from Git at start; last updated 1 hour ago');
  });

  it('a fresh playbook with a cache timeout says when jobs update from Git', async () => {
    serve(playbookResource({ 'source-mode': 'fresh', 'update-cache-timeout': 300 }));
    renderPage();
    expect(await screen.findByTestId('commit-run-text')).toHaveTextContent(
      'jobs update from Git at start when this is older than 300 seconds; last updated 1 hour ago',
    );
  });

  it('shows the commit subject and author when the API reports them', async () => {
    serve(playbookResource({ 'cached-commit-subject': 'Pin kernel to 6.8', 'cached-commit-author': 'Ada', 'snapshot-current': true }));
    renderPage();
    const line = await screen.findByTestId('commit-line');
    expect(line).toHaveTextContent('Pin kernel to 6.8');
    expect(line).toHaveTextContent('by Ada');
  });
});

describe('sections', () => {
  it('opens on Used by, and on Source when no template uses the playbook', async () => {
    serve(playbookResource());
    const first = renderPage();
    await loaded();
    expect(await screen.findByRole('tab', { name: /Used by/, selected: true })).toBeInTheDocument();
    first.unmount();

    templatePages = [[]];
    jobList = [];
    renderPage();
    await loaded();
    expect(await screen.findByRole('tab', { name: /Source/, selected: true })).toBeInTheDocument();
    expect(screen.queryByTestId('status-tiles')).toBeNull();
  });

  it('each tile opens its section', async () => {
    const user = userEvent.setup();
    serve(playbookResource());
    renderPage();
    await screen.findByTestId('status-tiles');
    await user.click(screen.getAllByRole('button', { name: 'Show recent jobs' })[0]);
    expect(screen.getByRole('tab', { name: /Recent jobs/, selected: true })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show the templates that use this playbook' }));
    expect(screen.getByRole('tab', { name: /Used by/, selected: true })).toBeInTheDocument();
  });

  it('Used by lists a template from a later page, with each kind of next run and no inventory', async () => {
    schedules = [
      {
        id: 'sch-1',
        type: 'ansible-schedules',
        attributes: { name: 's', status: 'enabled', 'next-run-at': new Date(Date.now() + 9_000_000).toISOString(), timezone: 'UTC' },
        relationships: { 'job-template': { data: { id: 'tpl-sched', type: 'ansible-job-templates' } } },
      },
    ];
    templatePages = [
      [template('tpl-other', 'Other playbook template', {}, 'pb-2'), template('tpl-1', 'Nightly patch', { 'launch-on-webhook': true })],
      [template('tpl-sched', 'Scheduled patch'), template('tpl-manual', 'Manual patch')],
    ];
    serve(playbookResource());
    renderPage();
    const table = within(await screen.findByRole('tabpanel'));
    expect(await table.findByText('Scheduled patch')).toBeInTheDocument();
    expect(table.queryByText('Other playbook template')).toBeNull();
    expect(within(table.getByTestId('used-by-tpl-1')).getByText(/On push to/)).toHaveTextContent('On push to stable');
    expect(await within(table.getByTestId('used-by-tpl-sched')).findByText(/^(Today|Tomorrow), \d\d:\d\d$/)).toBeInTheDocument();
    expect(within(table.getByTestId('used-by-tpl-sched')).getByText('UTC')).toBeInTheDocument();
    expect(within(table.getByTestId('used-by-tpl-manual')).getByText('Manual')).toBeInTheDocument();
    expect(table.queryByText('inv-1')).toBeNull();
    expect(vi.mocked(ansibleJobTemplatesApi.listByOrganization).mock.calls[0][2]).toEqual({ playbookId: 'pb-1' });
    expect(screen.getByRole('tab', { name: /Used by/ })).toHaveTextContent('3Used by');
  });

  it('lets Used by launch a check job when the template prompts for job type', async () => {
    const user = userEvent.setup();
    const prompted = template('tpl-1', 'Nightly patch', {
      'job-type': 'run',
      'ask-variables-on-launch': false,
      'ask-job-type-on-launch': true,
    });
    templatePages = [[prompted]];
    vi.mocked(ansibleJobTemplatesApi.get).mockResolvedValue({ data: prompted });
    const launched = job('check-1', 'tpl-1', 'pending', { 'job-type': 'check' });
    vi.mocked(ansibleJobTemplatesApi.launch).mockResolvedValue({ data: launched });
    vi.mocked(ansibleJobsApi.get).mockResolvedValue({ data: launched });
    vi.mocked(ansibleJobsApi.getEvents).mockResolvedValue(page([]));
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Launch Nightly patch' }));
    expect(ansibleJobTemplatesApi.launch).not.toHaveBeenCalled();
    const dialog = within(await screen.findByRole('dialog', { name: 'Launch Job' }));
    const jobType = await dialog.findByRole('combobox', { name: 'Job type' });
    expect(jobType).toHaveTextContent('Run');
    await user.click(jobType);
    await user.click(await screen.findByRole('option', { name: 'Check' }));
    await user.click(dialog.getByRole('button', { name: 'Launch Job' }));
    await waitFor(() => { expect(ansibleJobsApi.get).toHaveBeenCalledWith('check-1'); });
    expect(ansibleJobTemplatesApi.launch).toHaveBeenCalledExactlyOnceWith(
      'tpl-1', expect.objectContaining({ job_type: 'check' }),
    );
  });

  it('Used by shows the API run history and its newest run feeds the red icon', async () => {
    templatePages = [[
      template('tpl-1', 'Nightly patch', {
        'recent-runs': [
          { id: 'job-9', status: 'failed', 'created-at': HOUR_AGO, 'finished-at': HOUR_AGO, 'job-count': 3 },
          { id: 'job-8', status: 'successful', 'created-at': HOUR_AGO, 'finished-at': HOUR_AGO, 'job-count': 1 },
        ],
      }),
      template('tpl-2', 'Hidden runs', { 'recent-runs': null }),
    ]];
    serve(playbookResource());
    renderPage();
    const row = within(await screen.findByTestId('used-by-tpl-1'));
    expect(row.getByRole('img').querySelectorAll('[data-outcome]')).toHaveLength(2);
    expect(row.getByTitle('Open job job-9')).toHaveAttribute('href', '/app/acme/ansible/jobs/job-9');
    expect(within(screen.getByTestId('used-by-tpl-2')).queryByRole('img')).toBeNull();
    expect(screen.getByTestId('recent-jobs-failed-icon')).toBeInTheDocument();
  });
});

describe('Recent jobs', () => {
  it('shows a relaunched job when returning to the playbook', async () => {
    const user = userEvent.setup();
    const original = job('job-1', 'tpl-1', 'successful', { 'job-type': 'run' });
    const relaunched = job('job-2', 'tpl-1', 'pending', { 'job-type': 'run' }, 0);
    jobList = [original];
    vi.mocked(ansibleJobsApi.get).mockImplementation((id) => Promise.resolve({ data: id === 'job-1' ? original : relaunched }));
    vi.mocked(ansibleJobsApi.getEvents).mockResolvedValue({ data: [] });
    vi.mocked(ansibleJobsApi.relaunch).mockImplementation(() => {
      jobList = [relaunched, original];
      return Promise.resolve({ data: relaunched });
    });
    renderPage();

    await user.click(await screen.findByRole('tab', { name: /Recent jobs/ }));
    const row = await screen.findByTestId('recent-job-job-1');
    await user.click(within(row).getByRole('link', { name: 'job-1' }));
    await user.click(await screen.findByRole('button', { name: 'Relaunch' }));
    await screen.findByRole('heading', { name: 'job job-2' });
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await screen.findByRole('heading', { name: 'job job-1' });
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(await screen.findByRole('tab', { name: /Recent jobs/ }));

    expect(await screen.findByTestId('recent-job-job-2')).toBeInTheDocument();
  });

  it('shows only the statuses with hosts, bars in the status colours, and the filtered Jobs link', async () => {
    const user = userEvent.setup();
    jobList = [
      job('job-1', 'tpl-1', 'successful', { 'hosts-ok': 12, 'hosts-changed': 9 }, 5),
      job('job-2', 'tpl-1', 'failed', { 'hosts-ok': 38, 'hosts-changed': 36, 'hosts-unreachable': 2, 'hosts-skipped': 2 }, 30),
      job('job-3', 'tpl-1', 'running', {}, 1),
    ];
    serve(playbookResource());
    renderPage();
    await user.click(await screen.findByRole('tab', { name: /Recent jobs/ }));
    const first = within(screen.getByTestId('recent-job-job-1'));
    expect(first.getAllByTitle(/^\d+ /).map((el) => el.getAttribute('title'))).toEqual(['12 ok', '9 changed']);
    const second = within(screen.getByTestId('recent-job-job-2'));
    expect(second.getAllByTitle(/^\d+ /).map((el) => el.getAttribute('title'))).toEqual(['38 ok', '36 changed', '2 unreachable', '2 skipped']);
    for (const seg of screen.getByTestId('recent-job-job-2').querySelectorAll('[data-status]')) {
      const status = seg.getAttribute('data-status') as keyof typeof HOST_STATUS_META;
      expect(seg.className).toContain(HOST_STATUS_META[status].dot.split(' ')[0]);
    }
    expect(within(screen.getByTestId('recent-job-job-3')).getByText('Hosts appear when it finishes')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /All jobs for this playbook/ })).toHaveAttribute('href', '/app/acme/ansible/jobs?playbook=pb-1');
  });

  it('shows the commit each job ran when the API reports it', async () => {
    const user = userEvent.setup();
    // job-1 ran from the repository the playbook has now; job-2 from one the playbook has since left;
    // job-3 from before jobs recorded their repository.
    jobList = [
      job('job-1', 'tpl-1', 'successful', { 'hosts-ok': 1, 'source-commit': SHA, 'source-vcs-provider': 'github', 'source-repository': 'acme/infra' }),
      job('job-2', 'tpl-1', 'successful', { 'hosts-ok': 1, 'source-commit': SHA, 'source-vcs-provider': 'github', 'source-repository': 'acme/old-infra' }, 20),
      job('job-3', 'tpl-1', 'successful', { 'hosts-ok': 1, 'source-commit': SHA }, 30),
    ];
    serve(playbookResource());
    renderPage();
    await user.click(await screen.findByRole('tab', { name: /Recent jobs/ }));
    expect(screen.getByRole('columnheader', { name: 'Commit' })).toBeInTheDocument();
    // The commit links to its provider (owner direction 2026-12-14), in the repository the job ran.
    const link = (id: string) => within(screen.getByTestId(`recent-job-${id}`)).queryByRole('link', { name: SHA.slice(0, 7) });
    expect(link('job-1')).toHaveAttribute('href', `https://github.com/acme/infra/commit/${SHA}`);
    expect(link('job-2')).toHaveAttribute('href', `https://github.com/acme/old-infra/commit/${SHA}`);
    expect(link('job-3')).toBeNull();
    expect(within(screen.getByTestId('recent-job-job-3')).getByText(SHA.slice(0, 7))).toBeInTheDocument();
  });

  it('gives the duration its own column, not a line under Started', async () => {
    // Owner, 2026-12-13: "keep a dedicated column for the duration instaed of putting it under started".
    const user = userEvent.setup();
    const started = new Date(Date.now() - 10 * 60_000);
    jobList = [
      job('job-1', 'tpl-1', 'successful', {
        'hosts-ok': 1,
        'started-at': started.toISOString(),
        'finished-at': new Date(started.getTime() + 95_000).toISOString(),
      }),
    ];
    serve(playbookResource());
    renderPage();
    await user.click(await screen.findByRole('tab', { name: /Recent jobs/ }));
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers.slice(-2)).toEqual(['Started', 'Duration']);
    const rowEl = screen.getByTestId('recent-job-job-1');
    const duration = within(rowEl).getByTestId('recent-job-duration');
    expect(duration).toHaveTextContent('1m 35s');
    // The Started cell repeats the duration only for the phone layout, hidden from sm up.
    const startedCell = duration.previousElementSibling as HTMLElement;
    expect(within(startedCell).getByText('1m 35s')).toHaveClass('sm:hidden');
  });
});

describe('against an API without the additions', () => {
  it('renders without the subject, the commit column or the run strip', async () => {
    const user = userEvent.setup();
    const errors = vi.spyOn(console, 'error');
    templatePages = [[template('tpl-x', 'Other', {}, 'pb-2')], [template('tpl-1', 'Nightly patch')]];
    jobList = [job('job-1', 'tpl-1', 'failed')];
    serve(playbookResource());
    renderPage();
    expect(await screen.findByText('Nightly patch')).toBeInTheDocument();
    expect(within(screen.getByTestId('commit-line')).queryByTitle(/./, { exact: false })).not.toBeNull();
    expect(screen.queryByText(/^by /)).toBeNull();
    // No P4: Used by has no run strip, even with jobs of the template loaded.
    expect(screen.queryByRole('columnheader', { name: 'Last 8 runs' })).toBeNull();
    expect(within(screen.getByTestId('used-by-tpl-1')).queryByRole('img')).toBeNull();
    // Last status still comes from the loaded jobs.
    expect(within(screen.getByTestId('used-by-tpl-1')).getByTitle('Open job job-1')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Recent jobs/ }));
    expect(screen.queryByRole('columnheader', { name: 'Commit' })).toBeNull();
    // No P5: Source reads the file live at the cached commit, not the branch head.
    await user.click(screen.getByRole('tab', { name: /Source/ }));
    await waitFor(() => { expect(screen.getByTestId('source-origin')).toHaveTextContent(`at ${SHA.slice(0, 7)}`); });
    expect(vcsConnectionsApi.getFileContent).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.anything(), expect.anything(), SHA, undefined);
    expect(errors).not.toHaveBeenCalled();
  });
});

it('retries an unavailable playbook read', async () => {
  serve(playbookResource());
  vi.mocked(ansiblePlaybooksApi.get).mockRejectedValueOnce(Object.assign(new Error('Unavailable'), { status: 403 }));
  renderPage();
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load playbook');
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await loaded();
});

describe('edit dialog', () => {
  it('retries the saved connection when listing repositories is refused', async () => {
    const reason = 'GitHub could not list repositories.';
    vi.mocked(vcsConnectionsApi.listAllRepositories).mockRejectedValueOnce(new Error(reason));
    const user = userEvent.setup();
    serve(playbookResource());
    renderPage();
    await loaded();
    await user.click(screen.getByRole('button', { name: /^Edit$/ }));
    const edit = within(screen.getByRole('dialog', { name: 'Edit Playbook' }));

    expect(await edit.findByRole('alert')).toHaveTextContent(reason);
    expect(edit.queryByText(/No repositories found/)).not.toBeInTheDocument();
    await user.click(edit.getByRole('button', { name: 'Retry' }));
    expect(await edit.findByText('No repositories found for this connection.')).toBeVisible();
  });

  it('clears a description without sending the repository, branch or path', async () => {
    const user = userEvent.setup();
    serve(playbookResource());
    renderPage();
    await loaded();
    await user.click(screen.getByRole('button', { name: /^Edit$/ }));
    const edit = within(screen.getByRole('dialog', { name: 'Edit Playbook' }));
    await user.clear(edit.getByLabelText('Description'));
    await user.click(edit.getByRole('button', { name: 'Save Changes' }));
    expect(ansiblePlaybooksApi.update).toHaveBeenCalledWith('pb-1', { description: '' });
  });

  it.each([
    ['the source changed', { 'snapshot-current': false }],
    ['the last sync failed', { 'last-sync-status': 'failed' }],
  ])('does not promise the cache timeout after %s', async (_, attributes) => {
    serve(playbookResource({ 'source-mode': 'fresh', 'update-cache-timeout': 300, ...attributes }));
    renderPage();
    expect(await screen.findByTestId('commit-run-text')).toHaveTextContent('jobs update from Git at start; last updated 1 hour ago');
  });

  it('switches a cached playbook to fresh with a cache timeout, and sends only those two', async () => {
    const user = userEvent.setup();
    serve(playbookResource({ 'update-cache-timeout': 0 }));
    renderPage();
    await loaded();
    await user.click(screen.getByRole('button', { name: /^Edit$/ }));
    const edit = within(screen.getByRole('dialog', { name: 'Edit Playbook' }));
    const source = edit.getByRole('combobox', { name: 'Source' });
    expect(source).toHaveTextContent('Cached snapshot');
    expect(edit.queryByLabelText('Cache timeout (seconds)')).not.toBeInTheDocument();

    await user.click(source);
    await user.click(await screen.findByRole('option', { name: 'Fresh from remote' }));
    const timeout = edit.getByLabelText('Cache timeout (seconds)');
    expect(timeout).toHaveValue(0);
    await user.clear(timeout);
    await user.type(timeout, '300');
    await user.click(edit.getByRole('button', { name: 'Save Changes' }));
    expect(ansiblePlaybooksApi.update).toHaveBeenCalledWith('pb-1', { source_mode: 'fresh', update_cache_timeout: 300 });
  });

  it('offers the source without a cache timeout to an API that does not report one', async () => {
    const user = userEvent.setup();
    serve(playbookResource({ 'source-mode': 'fresh' }));
    renderPage();
    await loaded();
    await user.click(screen.getByRole('button', { name: /^Edit$/ }));
    const edit = within(screen.getByRole('dialog', { name: 'Edit Playbook' }));
    expect(edit.queryByLabelText('Cache timeout (seconds)')).not.toBeInTheDocument();
    await user.click(edit.getByRole('combobox', { name: 'Source' }));
    await user.click(await screen.findByRole('option', { name: /Cached snapshot/ }));
    await user.click(edit.getByRole('button', { name: 'Save Changes' }));
    expect(ansiblePlaybooksApi.update).toHaveBeenCalledWith('pb-1', { source_mode: 'cached' });
  });

  it('does not ask a connection without file browsing for its files', async () => {
    vi.mocked(vcsConnectionsApi.list).mockResolvedValueOnce([
      { id: 'vcs-1', provider: 'git', name: 'Internal Git', capabilities: ['branch-listing'] } as never,
    ]);
    const user = userEvent.setup();
    serve(playbookResource());
    renderPage();
    await loaded();
    vi.mocked(ansiblePlaybooksApi.listVcsFiles).mockClear();
    await user.click(screen.getByRole('button', { name: /^Edit$/ }));
    const edit = within(screen.getByRole('dialog', { name: 'Edit Playbook' }));
    expect(await edit.findByLabelText('Repository *')).toHaveValue('acme/infra');
    expect(ansiblePlaybooksApi.listVcsFiles).not.toHaveBeenCalled();
  });

  it('offers no source for a playbook without a repository', async () => {
    const user = userEvent.setup();
    serve(playbookResource({}, false));
    renderPage();
    await loaded();
    await user.click(screen.getByRole('button', { name: /^Edit$/ }));
    const edit = within(screen.getByRole('dialog', { name: 'Edit Playbook' }));
    expect(edit.queryByRole('combobox', { name: 'Source' })).not.toBeInTheDocument();
  });

  it('opens with the saved playbook configuration', async () => {
    const user = userEvent.setup();
    serve(playbookResource());
    renderPage();
    await loaded();
    await user.click(screen.getByRole('button', { name: /^Edit$/ }));
    const edit = within(screen.getByRole('dialog', { name: 'Edit Playbook' }));
    expect(edit.getByLabelText('Name')).toHaveValue('Patch Linux fleet');
    expect(edit.getByLabelText('Description')).toHaveValue('Monthly patching');
    expect(await edit.findByDisplayValue('playbooks/patching/site.yml')).toBeInTheDocument();
  });

  it('clears the description without sending the saved repository fields again', async () => {
    const resource = playbookResource();
    serve(resource);
    vi.mocked(ansiblePlaybooksApi.update).mockResolvedValue({ data: resource });
    const user = userEvent.setup();
    renderPage();
    await loaded();
    await user.click(screen.getByRole('button', { name: /^Edit$/ }));
    const edit = within(screen.getByRole('dialog', { name: 'Edit Playbook' }));
    await user.clear(edit.getByLabelText('Description'));
    await user.click(edit.getByRole('button', { name: /save/i }));
    await waitFor(() => {
      expect(ansiblePlaybooksApi.update).toHaveBeenCalledWith('pb-1', { description: '' });
    });
  });

  it('saves a path edit without resending the repository or branch', async () => {
    const user = userEvent.setup();
    vi.mocked(ansiblePlaybooksApi.update).mockResolvedValue({ data: playbookResource() });
    renderPage();
    await user.click(await screen.findByRole('button', { name: /^Edit$/ }));
    const edit = within(screen.getByRole('dialog', { name: 'Edit Playbook' }));
    const path = await edit.findByRole('textbox', { name: 'Playbook Path' });
    await user.clear(path);
    await user.type(path, 'patch.yml');
    await user.click(edit.getByRole('button', { name: 'Save Changes' }));
    expect(ansiblePlaybooksApi.update).toHaveBeenCalledWith('pb-1', { playbook_path: 'patch.yml' });
  });

  it('shows the saved source mode and saves only the other one', async () => {
    const user = userEvent.setup();
    serve(playbookResource({ 'source-mode': 'fresh' }));
    renderPage();
    await user.click(await screen.findByRole('button', { name: /^Edit$/ }));
    const edit = within(screen.getByRole('dialog', { name: 'Edit Playbook' }));
    expect(edit.getByRole('combobox', { name: 'Source' })).toHaveTextContent('Fresh from remote');
    await user.click(edit.getByRole('combobox', { name: 'Source' }));
    await user.click(await screen.findByRole('option', { name: /Cached snapshot/ }));
    await user.click(edit.getByRole('button', { name: 'Save Changes' }));
    expect(ansiblePlaybooksApi.update).toHaveBeenCalledWith('pb-1', { source_mode: 'cached' });
  });

  it('offers no source mode for a playbook without a repository', async () => {
    const user = userEvent.setup();
    serve(playbookResource({}, false));
    renderPage();
    await user.click(await screen.findByRole('button', { name: /^Edit$/ }));
    const edit = within(screen.getByRole('dialog', { name: 'Edit Playbook' }));
    expect(edit.queryByRole('combobox', { name: 'Source' })).not.toBeInTheDocument();
  });

  it('restores the saved repository after cancelling an Azure project change', async () => {
    vi.mocked(vcsConnectionsApi.list).mockResolvedValueOnce([{
      id: 'vcs-1', organization_id: 'acme', provider: 'azure_devops',
      account_name: 'acme', account_type: 'organization', created_at: '', updated_at: '',
    }]);
    vi.mocked(vcsConnectionsApi.listProjects).mockResolvedValueOnce([
      { id: 'ops', name: 'Operations' }, { id: 'other', name: 'Other project' },
    ]);
    const repository = { id: '1', description: '', private: false, default_branch: 'stable', url: '', clone_url: '', ssh_url: '' };
    vi.mocked(vcsConnectionsApi.listAllRepositories)
      .mockResolvedValueOnce([{ ...repository, name: 'infra', full_name: 'acme/infra' }])
      .mockResolvedValueOnce([{ ...repository, id: '2', name: 'other', full_name: 'acme/other' }]);
    const user = userEvent.setup();
    serve(playbookResource());
    renderPage();
    await loaded();
    const openEdit = () => user.click(screen.getByRole('button', { name: /^Edit$/ }));
    await openEdit();
    const edit = within(screen.getByRole('dialog', { name: 'Edit Playbook' }));
    expect(await edit.findByText('acme/infra')).toBeInTheDocument();
    await user.click(await edit.findByRole('combobox', { name: 'Project' }));
    await user.click(await screen.findByRole('option', { name: 'Other project' }));
    expect(edit.getByRole('combobox', { name: 'Project' })).toHaveTextContent('Other project');

    await user.click(edit.getByRole('button', { name: 'Cancel' }));
    await openEdit();
    const reopened = within(screen.getByRole('dialog', { name: 'Edit Playbook' }));
    expect(reopened.getByRole('combobox', { name: 'Project' })).toHaveTextContent('All projects');
    expect(await reopened.findByText('acme/infra')).toBeInTheDocument();
  });
});

const PLAYS = `- name: Patch web servers
  hosts: web
  become: true
  serial: 2
  vars:
    reboot_after: false
    patch_window: "02:00"
  vars_prompt:
    - name: change_ticket
      prompt: Change ticket
  roles:
    - common
  tasks:
    - name: Update
      ansible.builtin.package: { name: "*", state: latest }
- name: Check databases
  hosts: db
  tasks:
    - ansible.builtin.ping:
- name: Report
  hosts: localhost
  tasks: []
`;

/** The snapshot-file route's 404 for a playbook without a published snapshot. */
function notFound(): Error {
  return Object.assign(new Error('The playbook has no published snapshot'), { status: 404, errorDocument: true });
}

describe('Source', () => {
  it('shows the published snapshot jobs run, without reading the provider', async () => {
    const user = userEvent.setup();
    vi.mocked(ansiblePlaybooksApi.snapshotFile).mockResolvedValue({
      meta: { 'snapshot-file': { path: 'playbooks/patching/site.yml', commit: SHA, content: PLAYS, 'size-bytes': PLAYS.length } },
    });
    renderPage();
    await user.click(await screen.findByRole('tab', { name: /Source/ }));
    expect(await screen.findByTestId('source-origin')).toHaveTextContent(`at ${SHA.slice(0, 7)}, the snapshot jobs run`);
    expect(screen.getByText('Check databases', { exact: false })).toBeInTheDocument();
    expect(vcsConnectionsApi.getFileContent).not.toHaveBeenCalled();
  });

  it('falls back to the branch head when there is no snapshot, and names why when that fails too', async () => {
    const user = userEvent.setup();
    vi.mocked(ansiblePlaybooksApi.snapshotFile).mockRejectedValue(notFound());
    const first = renderPage();
    await user.click(await screen.findByRole('tab', { name: /Source/ }));
    expect(await screen.findByTestId('source-origin')).toHaveTextContent('at the head of stable');
    first.unmount();

    vi.mocked(vcsConnectionsApi.getFileContent).mockRejectedValue(new Error('file content retrieval requires a GitHub App installation'));
    renderPage();
    await user.click(await screen.findByRole('tab', { name: /Source/ }));
    expect(await screen.findByTestId('source-unavailable')).toHaveTextContent(
      'The file is not available here: file content retrieval requires a GitHub App installation.',
    );
  });

  it('shows sync guidance above the initial Used by tab when the published snapshot is missing', async () => {
    const user = userEvent.setup();
    vi.mocked(ansiblePlaybooksApi.snapshotFile).mockRejectedValue(missingSnapshot());
    renderPage();
    const guidance = await screen.findByRole('alert');
    expect(guidance).toHaveTextContent('The playbook snapshot is missing. Sync the playbook.');
    expect(follows(guidance, screen.getByRole('tablist'))).toBe(true);
    expect(screen.getByRole('tab', { name: /Used by/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('source-card')).not.toHaveTextContent(/Cached|jobs run this/);
    await user.click(await screen.findByRole('tab', { name: /Source/ }));
    expect(await screen.findByTestId('source-unavailable')).toHaveTextContent(
      'The file is not available here: The playbook snapshot is missing. Sync the playbook.',
    );
    expect(screen.queryByTestId('source-origin')).not.toBeInTheDocument();
    expect(vcsConnectionsApi.getFileContent).not.toHaveBeenCalled();
  });

  it('keeps the failed sync and its connection link beside the missing snapshot warning', async () => {
    serve(playbookResource({ 'last-sync-status': 'failed', 'last-sync-error': 'auth failed', 'snapshot-current': true }));
    vi.mocked(ansiblePlaybooksApi.snapshotFile).mockRejectedValue(missingSnapshot());
    renderPage();
    const banner = await screen.findByRole('alert');
    await waitFor(() => { expect(banner).toHaveTextContent('The playbook snapshot is missing. Sync the playbook.'); });
    expect(banner).toHaveTextContent('The last sync failed.');
    expect(banner).toHaveTextContent('auth failed');
    expect(banner).not.toHaveTextContent('Jobs still run');
    expect(within(banner).getByRole('button', { name: /Retry sync/ })).toBeInTheDocument();
    expect(within(banner).getByRole('link', { name: /Open VCS connection/ })).toBeInTheDocument();
  });

  it('warns on return to the page when the snapshot was deleted after a healthy visit', async () => {
    vi.mocked(ansiblePlaybooksApi.snapshotFile).mockResolvedValue({
      meta: { 'snapshot-file': { path: 'site.yml', commit: SHA, content: '- hosts: all\n', 'size-bytes': 13 } },
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
    const first = renderPage(client);
    await waitFor(() => { expect(screen.getByTestId('source-card')).toHaveTextContent(/jobs run this/); });
    await waitFor(() => { expect(ansiblePlaybooksApi.snapshotFile).toHaveBeenCalledTimes(1); });
    expect(screen.queryByRole('alert')).toBeNull();
    first.unmount();

    vi.mocked(ansiblePlaybooksApi.snapshotFile).mockRejectedValue(missingSnapshot());
    renderPage(client);
    expect(await screen.findByRole('alert')).toHaveTextContent('The playbook snapshot is missing. Sync the playbook.');
    expect(screen.getByTestId('source-card')).not.toHaveTextContent(/Cached|jobs run this/);
  });

  it('keeps the file on return when reading it again fails for another reason', async () => {
    const user = userEvent.setup();
    vi.mocked(ansiblePlaybooksApi.snapshotFile).mockResolvedValue({
      meta: { 'snapshot-file': { path: 'site.yml', commit: SHA, content: '- hosts: all\n', 'size-bytes': 13 } },
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
    const first = renderPage(client);
    await waitFor(() => { expect(ansiblePlaybooksApi.snapshotFile).toHaveBeenCalledTimes(1); });
    await user.click(await screen.findByRole('tab', { name: /Source/ }));
    expect(await screen.findByTestId('source-origin')).toBeInTheDocument();
    first.unmount();

    vi.mocked(ansiblePlaybooksApi.snapshotFile).mockRejectedValue(Object.assign(new Error('storage is down'), { status: 500, errorDocument: true }));
    renderPage(client);
    await user.click(await screen.findByRole('tab', { name: /Source/ }));
    await waitFor(() => { expect(ansiblePlaybooksApi.snapshotFile).toHaveBeenCalledTimes(2); });
    await waitFor(() => { expect(client.isFetching()).toBe(0); });
    expect(screen.getByTestId('source-origin')).toBeInTheDocument();
    expect(screen.queryByTestId('source-unavailable')).toBeNull();
  });

  it('keeps the Outline off by default and lists the plays when switched on', async () => {
    const user = userEvent.setup();
    vi.mocked(ansiblePlaybooksApi.snapshotFile).mockResolvedValue({
      meta: { 'snapshot-file': { path: 'site.yml', commit: SHA, content: PLAYS, 'size-bytes': 1 } },
    });
    renderPage();
    await user.click(await screen.findByRole('tab', { name: /Source/ }));
    expect(screen.getByRole('button', { name: 'Source' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('list', { name: 'Plays' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Outline' }));
    const plays = within(await screen.findByRole('list', { name: 'Plays' }));
    expect(plays.getByText('Patch web servers')).toBeInTheDocument();
    expect(plays.getByText('Check databases')).toBeInTheDocument();
    expect(plays.getByText('Report')).toBeInTheDocument();
    expect(plays.getByText('serial 2')).toBeInTheDocument();
    expect(plays.getByText('role common')).toBeInTheDocument();
  });
});

describe('Variables', () => {
  it('lists the declared keys and setters, and warns about an unset prompt, opened straight from Used by', async () => {
    const user = userEvent.setup();
    templatePages = [[
      template('tpl-1', 'Nightly patch', { 'extra-vars': { change_ticket: 'CHG-1', reboot_after: true } }),
      template('tpl-2', 'Weekly patch', { 'extra-vars': { reboot_after: false } }),
    ]];
    vi.mocked(ansiblePlaybooksApi.snapshotFile).mockResolvedValue({
      meta: { 'snapshot-file': { path: 'site.yml', commit: SHA, content: PLAYS, 'size-bytes': 1 } },
    });
    renderPage();
    expect(await screen.findByRole('tab', { name: /Used by/, selected: true })).toBeInTheDocument();
    expect(await screen.findByTestId('variables-warning-icon')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Variables/ })).toHaveTextContent('3');
    await user.click(screen.getByRole('tab', { name: /Variables/ }));
    expect(within(screen.getByTestId('variable-reboot_after')).getByText('Nightly patch')).toBeInTheDocument();
    expect(within(screen.getByTestId('variable-reboot_after')).getByText('Weekly patch')).toBeInTheDocument();
    expect(within(screen.getByTestId('variable-patch_window')).getByText('default only')).toBeInTheDocument();
    expect(within(screen.getByTestId('variable-change_ticket')).getByText('required, prompted')).toBeInTheDocument();
    const warning = screen.getByRole('status');
    expect(warning).toHaveTextContent('change_ticket has no default and Weekly patch does not set it');
    expect(within(warning).queryByText('Nightly patch')).toBeNull();
  });

  it('shows a skeleton while the file loads, and the reason with Retry when it cannot be read', async () => {
    const user = userEvent.setup();
    let fail: (err: Error) => void = () => undefined;
    vi.mocked(ansiblePlaybooksApi.snapshotFile).mockReturnValue(new Promise((_resolve, reject) => { fail = reject; }));
    vi.mocked(vcsConnectionsApi.getFileContent).mockRejectedValue(new Error('the provider is down'));
    renderPage();
    expect(await screen.findByTestId('variables-count-loading')).toBeInTheDocument();
    expect(screen.queryByTestId('variables-warning-icon')).toBeNull();
    fail(notFound());
    await waitFor(() => { expect(screen.queryByTestId('variables-count-loading')).toBeNull(); });
    expect(screen.getByRole('tab', { name: /Variables/ }).textContent).toBe('Variables');
    await user.click(screen.getByRole('tab', { name: /Variables/ }));
    expect(screen.getByText('The variables are not available: the provider is down.')).toBeInTheDocument();
    vi.mocked(ansiblePlaybooksApi.snapshotFile).mockRejectedValue(notFound());
    vi.mocked(vcsConnectionsApi.getFileContent).mockResolvedValue({ content: PLAYS, path: 'site.yml', ref: 'stable' });
    await user.click(screen.getByRole('button', { name: /Retry/ }));
    expect(await screen.findByTestId('variable-patch_window')).toBeInTheDocument();
  });
});

describe('latest failure notice', () => {
  beforeEach(() => {
    window.localStorage.clear();
    jobList = [
      job('job-new', 'tpl-1', 'failed', { 'hosts-ok': 3, 'hosts-unreachable': 2, 'source-commit': SHA }, 5),
      job('job-old', 'tpl-1', 'successful', { 'hosts-ok': 5 }, 60),
    ];
  });

  it('sits between the bar and the section in every section while a loaded job failed', async () => {
    const user = userEvent.setup();
    renderPage();
    const notice = await screen.findByTestId('latest-failure');
    expect(notice).toHaveTextContent('2 hosts unreachable');
    expect(notice).toHaveTextContent(`ran ${SHA.slice(0, 7)}`);
    expect(within(notice).getByRole('link', { name: 'Open the output of job job-new' })).toHaveAttribute('href', '/app/acme/ansible/jobs/job-new');
    const tablist = screen.getByRole('tablist');
    expect(follows(tablist, notice)).toBe(true);
    expect(follows(notice, screen.getByRole('tabpanel'))).toBe(true);
    for (const name of [/Recent jobs/, /Source/, /Variables/]) {
      await user.click(screen.getByRole('tab', { name }));
      expect(screen.getByTestId('latest-failure')).toBeInTheDocument();
    }
  });

  it('stays dismissed on reload for that user and playbook until a newer job fails; the red icon ignores it', async () => {
    const user = userEvent.setup();
    const first = renderPage();
    await user.click(await screen.findByRole('button', { name: 'Dismiss the failure notice for job job-new' }));
    expect(screen.queryByTestId('latest-failure')).toBeNull();
    expect(screen.getByTestId('recent-jobs-failed-icon')).toBeInTheDocument();
    expect(window.localStorage.getItem('playbook-failure-dismissed:user-1:pb-1')).toBe('job-new');
    first.unmount();

    const second = renderPage();
    await screen.findByTestId('status-tiles');
    expect(screen.queryByTestId('latest-failure')).toBeNull();
    second.unmount();

    jobList = [job('job-newer', 'tpl-1', 'failed', { 'hosts-failed': 1 }, 1), ...jobList];
    renderPage();
    expect(await screen.findByTestId('latest-failure')).toHaveTextContent('1 host failed');
  });

  it('shows and dismisses the notice when the browser refuses storage', async () => {
    const user = userEvent.setup();
    const refuse = () => { throw new DOMException('denied', 'SecurityError'); };
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(refuse);
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse);
    try {
      renderPage();
      await user.click(await screen.findByRole('button', { name: 'Dismiss the failure notice for job job-new' }));
      expect(screen.queryByTestId('latest-failure')).toBeNull();
    } finally {
      get.mockRestore();
      set.mockRestore();
    }
  });
});

describe('branch state banner', () => {
  const status = (state: string, ahead: number, behind: number) => ({
    meta: {
      'source-status': {
        branch: 'stable', 'snapshot-commit': SHA, 'head-commit': 'abc9999', 'ahead-by': ahead, 'behind-by': behind,
        state, 'checked-at': HOUR_AGO,
      },
    },
  });

  it('shows a banner for ahead, rewound and diverged only', async () => {
    for (const [state, ahead, behind, text] of [
      ['ahead', 3, 0, 'stable has 3 commits the synced copy does not.'],
      ['rewound', 0, 2, 'stable history changed since the synced copy. Sync to run its current head.'],
      ['diverged', 1, 4, 'stable history changed since the synced copy. Sync to run its current head.'],
      ['current', 0, 0, null],
      ['unknown', 0, 0, null],
    ] as const) {
      vi.mocked(ansiblePlaybooksApi.sourceStatus).mockResolvedValue(status(state, ahead, behind) as never);
      const view = renderPage();
      await loaded();
      await waitFor(() => { expect(ansiblePlaybooksApi.sourceStatus).toHaveBeenCalled(); });
      if (text) {
        const banner = await screen.findByTestId('sync-banner');
        expect(banner).toHaveTextContent(text);
        expect(within(banner).getByRole('link', { name: /Compare/ })).toHaveAttribute(
          'href', `https://github.com/acme/infra/compare/${SHA}...abc9999`,
        );
      } else {
        await screen.findByTestId('status-tiles');
        expect(screen.queryByTestId('sync-banner')).toBeNull();
      }
      view.unmount();
      vi.mocked(ansiblePlaybooksApi.sourceStatus).mockClear();
    }
  });

  it('reads the state again when a sync has settled by the first read after it', async () => {
    const user = userEvent.setup();
    vi.mocked(ansiblePlaybooksApi.sourceStatus).mockResolvedValue(status('ahead', 1, 0) as never);
    renderPage();
    await screen.findByTestId('sync-banner');
    const before = vi.mocked(ansiblePlaybooksApi.sourceStatus).mock.calls.length;
    vi.mocked(ansiblePlaybooksApi.sync).mockResolvedValue({} as never);
    vi.mocked(ansiblePlaybooksApi.get).mockResolvedValue({
      data: playbookResource({ 'last-sync-status': 'successful', 'snapshot-current': true }),
    });
    vi.mocked(ansiblePlaybooksApi.sourceStatus).mockResolvedValue(status('current', 0, 0) as never);
    await user.click(screen.getAllByRole('button', { name: /^Sync now$/ })[0]);
    await waitFor(() => { expect(vi.mocked(ansiblePlaybooksApi.sourceStatus).mock.calls.length).toBeGreaterThan(before); }, { timeout: 4000 });
    await waitFor(() => { expect(screen.queryByTestId('sync-banner')).toBeNull(); }, { timeout: 4000 });
  });

  it('clears the previous comparison after saving a different playbook path', async () => {
    const user = userEvent.setup();
    serve(playbookResource({ 'snapshot-current': true }));
    vi.mocked(ansiblePlaybooksApi.sourceStatus).mockResolvedValue(status('ahead', 1, 0) as never);
    renderPage();
    await screen.findByTestId('sync-banner');
    const edited = playbookResource({ 'playbook-path': 'patch.yml', 'snapshot-current': false });
    vi.mocked(ansiblePlaybooksApi.update).mockImplementationOnce(() => {
      vi.mocked(ansiblePlaybooksApi.get).mockResolvedValue({ data: edited });
      vi.mocked(ansiblePlaybooksApi.sourceStatus).mockResolvedValue(status('not-applicable', 0, 0) as never);
      return Promise.resolve({ data: edited });
    });

    await user.click(screen.getByRole('button', { name: /^Edit$/ }));
    const edit = within(screen.getByRole('dialog', { name: 'Edit Playbook' }));
    const path = await edit.findByRole('textbox', { name: 'Playbook Path' });
    await user.clear(path);
    await user.type(path, 'patch.yml');
    await user.click(edit.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(screen.getByTestId('source-card')).toHaveTextContent('patch.yml');
    });
    expect(screen.queryByTestId('sync-banner')).toBeNull();
  });

  it('never shows a comparison that was in flight when a sync published a new snapshot', async () => {
    const user = userEvent.setup();
    let answerFirst: (v: unknown) => void = () => undefined;
    vi.mocked(ansiblePlaybooksApi.sourceStatus).mockImplementationOnce(
      () => new Promise((resolve) => { answerFirst = resolve; }) as never,
    );
    renderPage();
    await screen.findByTestId('commit-line');
    await waitFor(() => { expect(ansiblePlaybooksApi.sourceStatus).toHaveBeenCalledTimes(1); });
    vi.mocked(ansiblePlaybooksApi.sync).mockResolvedValue({} as never);
    const NEW = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
    vi.mocked(ansiblePlaybooksApi.get).mockResolvedValue({
      data: playbookResource({ 'last-sync-status': 'successful', 'cached-commit': NEW, 'snapshot-current': true }),
    });
    vi.mocked(ansiblePlaybooksApi.sourceStatus).mockResolvedValue(status('current', 0, 0) as never);
    await user.click(screen.getAllByRole('button', { name: /^Sync now$/ })[0]);
    await waitFor(() => { expect(ansiblePlaybooksApi.sourceStatus).toHaveBeenCalledTimes(2); }, { timeout: 4000 });
    answerFirst(status('ahead', 1, 0));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('sync-banner')).toBeNull();
  });

  it('compares again when a failed sync settles while the first comparison is still pending', async () => {
    const user = userEvent.setup();
    let answerFirst: (v: unknown) => void = () => undefined;
    vi.mocked(ansiblePlaybooksApi.sourceStatus).mockImplementationOnce(
      () => new Promise((resolve) => { answerFirst = resolve; }) as never,
    );
    renderPage();
    await screen.findByTestId('commit-line');
    await waitFor(() => { expect(ansiblePlaybooksApi.sourceStatus).toHaveBeenCalledTimes(1); });
    vi.mocked(ansiblePlaybooksApi.sync).mockResolvedValue({} as never);
    // The sync fails: the snapshot, and so the comparison's key, stay the same.
    vi.mocked(ansiblePlaybooksApi.get).mockResolvedValue({ data: playbookResource({ 'last-sync-status': 'failed' }) });
    vi.mocked(ansiblePlaybooksApi.sourceStatus).mockResolvedValue(status('current', 0, 0) as never);
    await user.click(screen.getAllByRole('button', { name: /^Sync now$/ })[0]);
    await waitFor(() => { expect(ansiblePlaybooksApi.sourceStatus).toHaveBeenCalledTimes(2); }, { timeout: 4000 });
    answerFirst(status('ahead', 1, 0));
    await new Promise((r) => setTimeout(r, 50));
    // The failed sync has its own banner; the stale comparison's "ahead" never shows.
    expect(screen.queryByText(/the synced copy does not/)).toBeNull();
  });

  it('reads the state again when a sync settles', async () => {
    const user = userEvent.setup();
    vi.mocked(ansiblePlaybooksApi.sourceStatus).mockResolvedValue(status('ahead', 1, 0) as never);
    renderPage();
    await screen.findByTestId('sync-banner');
    const before = vi.mocked(ansiblePlaybooksApi.sourceStatus).mock.calls.length;
    vi.mocked(ansiblePlaybooksApi.sync).mockResolvedValue({} as never);
    vi.mocked(ansiblePlaybooksApi.get)
      .mockResolvedValueOnce({ data: playbookResource({ 'last-sync-status': 'syncing' }) })
      .mockResolvedValue({ data: playbookResource({ 'snapshot-current': true }) });
    vi.mocked(ansiblePlaybooksApi.sourceStatus).mockResolvedValue(status('current', 0, 0) as never);
    await user.click(screen.getAllByRole('button', { name: /^Sync now$/ })[0]);
    await waitFor(() => { expect(vi.mocked(ansiblePlaybooksApi.sourceStatus).mock.calls.length).toBeGreaterThan(before); }, { timeout: 4000 });
    await waitFor(() => { expect(screen.queryByTestId('sync-banner')).toBeNull(); }, { timeout: 4000 });
  });
});

describe('source card: what the snapshot holds (#1628, AC-09)', () => {
  const source = (members: Attrs) => ({
    meta: {
      'source-status': {
        branch: 'stable', 'snapshot-commit': SHA, 'head-commit': SHA, 'ahead-by': 0, 'behind-by': 0,
        state: 'current', 'checked-at': HOUR_AGO, ...members,
      },
    },
  });

  it('lists the submodules and says that LFS content is not fetched', async () => {
    vi.mocked(ansiblePlaybooksApi.sourceStatus).mockResolvedValue(source({
      submodules: [
        { path: 'roles/shared', repository: 'github.com/acme/shared', commit: 'a'.repeat(40) },
        { path: 'roles/shared/lib', repository: 'github.com/acme/lib', commit: 'b'.repeat(40) },
      ],
      'lfs-pointer-count': 3,
    }) as never);
    renderPage();
    const card = within(await screen.findByTestId('source-card'));

    await userEvent.setup().click(await card.findByText('Submodules: 2'));
    expect(card.getByText('roles/shared')).toBeInTheDocument();
    expect(card.getByText('github.com/acme/lib')).toBeInTheDocument();
    expect(card.getByText('bbbbbbb')).toBeInTheDocument();
    expect(card.getByText(/^3 files are Git LFS pointers\. LFS content is not fetched/)).toBeInTheDocument();
  });

  it('says that the snapshot comes from a tag, not a branch', async () => {
    vi.mocked(ansiblePlaybooksApi.sourceStatus).mockResolvedValue(source({ 'lfs-pointer-count': 0, 'from-tag': true }) as never);
    renderPage();
    const card = within(await screen.findByTestId('source-card'));

    expect(await card.findByTitle('The last snapshot came from the tag stable')).toHaveTextContent(/tag$/);
    expect(card.queryByTitle(/^Branch /)).toBeNull();
  });

  it('does not say that a fresh job gets the tag of the last snapshot', async () => {
    serve(playbookResource({ 'source-mode': 'fresh' }));
    vi.mocked(ansiblePlaybooksApi.sourceStatus).mockResolvedValue(source({ 'lfs-pointer-count': 0, 'from-tag': true }) as never);
    renderPage();

    await waitFor(() => { expect(screen.getByTestId('commit-run-text')).toHaveTextContent('jobs update from Git at start'); });
    expect(screen.getByTestId('commit-run-text')).not.toHaveTextContent(/tag|stable/);
    expect(screen.getByTitle('Jobs get the latest version from Git before they run')).toBeInTheDocument();
  });

  it.each([
    ['an API that does not report it', {}],
    ['a snapshot without either', { submodules: [], 'lfs-pointer-count': 0 }],
  ])('shows nothing for %s', async (_, members) => {
    vi.mocked(ansiblePlaybooksApi.sourceStatus).mockResolvedValue(source(members) as never);
    renderPage();
    await loaded();
    await waitFor(() => { expect(ansiblePlaybooksApi.sourceStatus).toHaveBeenCalled(); });

    expect(screen.queryByText(/^Submodules/)).toBeNull();
    expect(screen.queryByText(/Git LFS/)).toBeNull();
  });
});
