// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// The job template page, direction E (#1312): what it lands on, what the banner and the identity
// card say for each playbook state, the effective pool and timeout, the Next scheduled tile across
// schedule pages, and the job read boundary.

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
import { agentPoolsApi, type AgentPool } from '@/api/client';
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

// The credential, notification and access cards fetch their own data and keep their own tests.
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

const SHA = '4f2c9e1a7b3d5e8f0a1b2c3d4e5f6a7b8c9d0e1f';
const LONG = 'nightly-kernel-patching-for-the-production-web-and-database-tiers-with-rolling-reboots';
type Attrs = Record<string, unknown>;

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const ahead = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

function templateResource(attrs: Attrs = {}): JsonApiResource {
  return {
    id: 'tpl-1',
    type: 'ansible-job-templates',
    attributes: {
      name: LONG,
      description: 'Pins the kernel and reboots two hosts at a time.',
      enabled: true,
      'extra-vars': { region: 'eu-west-1' },
      limit: 'web:&eu',
      tags: 'patch,reboot',
      'skip-tags': '',
      verbosity: 1,
      forks: 10,
      'become-enabled': true,
      'timeout-seconds': 0,
      'job-slice-count': 3,
      'created-at': '2026-11-01T12:00:00Z',
      'updated-at': '2026-12-10T12:00:00Z',
      'recent-runs': [
        { id: 'job-3', status: 'failed', 'created-at': ago(60), 'finished-at': ago(55), 'job-count': 3, 'failed-job-id': 'job-3' },
        { id: 'job-1', status: 'successful', 'created-at': ago(600), 'finished-at': ago(590), 'job-count': 1 },
      ],
      ...attrs,
    },
    relationships: {
      playbook: { data: { id: 'pb-1', type: 'ansible-playbooks' } },
      inventory: { data: { id: 'inv-1', type: 'ansible-inventories' } },
      project: { data: { id: 'proj-1', type: 'projects' } },
    },
  };
}

function playbookResource(attrs: Attrs = {}): JsonApiResource {
  return {
    id: 'pb-1',
    type: 'ansible-playbooks',
    attributes: {
      name: 'site-playbook',
      'playbook-path': 'site.yml',
      'source-mode': 'cached',
      'last-sync-status': 'successful',
      'cached-commit': SHA,
      'snapshot-current': true,
      ...attrs,
    },
  };
}

function job(id: string, status: string, minutesAgo: number, attrs: Attrs = {}): JsonApiResource {
  return {
    id,
    type: 'ansible-jobs',
    attributes: {
      name: `nightly patch ${id}`,
      status,
      'created-at': ago(minutesAgo),
      'started-at': ago(minutesAgo),
      'finished-at': ago(minutesAgo - 4),
      'hosts-ok': 3,
      'hosts-failed': status === 'failed' ? 2 : 0,
      'source-commit': SHA,
      'source-vcs-provider': 'github',
      'source-repository': 'acme/infra',
      ...attrs,
    },
    relationships: { template: { data: { id: 'tpl-1', type: 'ansible-job-templates' } } },
  };
}

function schedule(id: string, attrs: Attrs = {}): JsonApiResource {
  return {
    id,
    type: 'ansible-schedules',
    attributes: { name: `Schedule ${id}`, status: 'enabled', 'cron-expression': '0 2 * * *', timezone: 'Europe/Brussels', ...attrs },
    relationships: { 'job-template': { data: { id: 'tpl-1', type: 'ansible-job-templates' } } },
  };
}

function page(data: JsonApiResource[], n = 1, pages = 1, total?: number) {
  return {
    data,
    meta: {
      pagination: {
        'current-page': n,
        'page-size': 20,
        'prev-page': n > 1 ? n - 1 : null,
        'next-page': n < pages ? n + 1 : null,
        'total-pages': pages,
        'total-count': total ?? data.length,
      },
    },
  };
}

let template: JsonApiResource;
let playbook: JsonApiResource;
let jobs: JsonApiResource[];
let schedulePages: JsonApiResource[][] | Error;
let effective: Attrs;

function serve() {
  vi.mocked(ansibleJobTemplatesApi.get).mockImplementation(() => Promise.resolve({ data: template }));
  vi.mocked(ansibleJobTemplatesApi.listVariables).mockResolvedValue([]);
  vi.mocked(ansibleJobTemplatesApi.listCredentials).mockResolvedValue({
    data: [{ id: 'cred-1', type: 'ansible-credentials', attributes: { name: 'prod-ssh-key', 'credential-type': 'machine' } }],
  });
  vi.mocked(ansibleJobTemplatesApi.effectiveVariables).mockRejectedValue(Object.assign(new Error('Not Found'), { status: 404 }));
  vi.mocked(ansiblePlaybooksApi.get).mockImplementation(() => Promise.resolve({ data: playbook }));
  vi.mocked(ansibleInventoriesApi.get).mockResolvedValue({
    data: { id: 'inv-1', type: 'ansible-inventories', attributes: { name: 'production-inventory' } },
  });
  vi.mocked(ansibleInventoriesApi.list).mockResolvedValue({ data: [] });
  vi.mocked(ansibleHostsApi.list).mockResolvedValue(page([], 1, 42, 42));
  // The page reads the template's jobs from its project; the organization list would refuse a
  // reader with only project access, so it answers 403 here to prove the page never asks it.
  vi.mocked(ansibleJobsApi.listByProject).mockImplementation(() => Promise.resolve(page(jobs)));
  vi.mocked(ansibleJobsApi.listByOrganization).mockRejectedValue(Object.assign(new Error('Forbidden'), { status: 403 }));
  vi.mocked(ansibleSchedulesApi.list).mockImplementation((_org, params) => {
    if (schedulePages instanceof Error) return Promise.reject(schedulePages);
    const n = params?.page ?? 1;
    return Promise.resolve(page(schedulePages[n - 1] ?? [], n, schedulePages.length));
  });
  vi.mocked(agentPoolsApi.list).mockResolvedValue({
    data: [{ id: 'pool-eu', name: 'eu-west-workers' } as AgentPool],
    meta: { pagination: { 'current-page': 1, 'page-size': 20, 'total-count': 1 } },
  });
  vi.mocked(effectiveSettingsApi.get).mockImplementation(() => Promise.resolve(effective));
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/ansible/job-templates/tpl-1']}>
        <Routes>
          <Route path="/app/:orgName/ansible/job-templates/:templateId" element={<JobTemplateDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const loaded = () => screen.findByRole('heading', { name: LONG });
const follows = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  template = templateResource();
  playbook = playbookResource();
  jobs = [job('job-3', 'failed', 60, { 'slice-group-id': 'g1', 'slice-number': 2, 'slice-count': 3 }), job('job-1', 'successful', 600)];
  schedulePages = [[schedule('s-1', { 'next-run-at': ahead(600) })]];
  effective = {
    agent_pool_id: { value: 'pool-eu', level: 'project' },
    run_timeout: { value: 3600, level: 'organization' },
  };
  serve();
});

describe('landing', () => {
  it('shows the header, identity card, tiles, section bar, notice, Recent jobs and the dates in order', async () => {
    renderPage();
    await loaded();
    expect(screen.getByRole('button', { name: /^Launch/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Edit/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete job template' })).toBeInTheDocument();
    expect(screen.queryByTestId('template-banner')).not.toBeInTheDocument();

    const card = await screen.findByTestId('identity-card');
    const tiles = screen.getByTestId('status-tiles');
    const bar = screen.getByRole('tab', { name: /Recent jobs/, selected: true });
    const notice = await screen.findByTestId('latest-failure');
    const rows = await screen.findByTestId('recent-job-job-3');
    const dates = screen.getByTestId('template-dates');
    for (const [a, b] of [[card, tiles], [tiles, bar], [bar, notice], [notice, rows], [rows, dates]] as const) {
      expect(follows(a, b)).toBe(true);
    }
  });

  it('names the playbook and the inventory once each, with what a launch runs and the host count', async () => {
    renderPage();
    await loaded();
    const card = within(await screen.findByTestId('identity-card'));
    expect(card.getByRole('link', { name: 'site-playbook' })).toHaveAttribute('href', '/app/acme/ansible/playbooks/pb-1');
    expect(screen.getByTestId('identity-card')).toHaveTextContent(`jobs run ${SHA.slice(0, 7)}`);
    expect(card.getByRole('link', { name: 'production-inventory' })).toBeInTheDocument();
    expect(await card.findByText(/42 hosts/)).toBeInTheDocument();
    expect(await card.findByText('prod-ssh-key')).toBeInTheDocument();
    expect(screen.getAllByText('site-playbook')).toHaveLength(1);
    expect(screen.getAllByText('production-inventory')).toHaveLength(1);
  });

  it('shows the effective pool and timeout with the level each is inherited from', async () => {
    template = templateResource({ 'agent-pool-id': undefined });
    serve();
    renderPage();
    await loaded();
    const card = within(await screen.findByTestId('identity-card'));
    expect(await card.findByText('eu-west-workers')).toBeInTheDocument();
    expect(card.getByText('from the project')).toBeInTheDocument();
    expect(card.getByText(/1h/)).toBeInTheDocument();
    expect(card.getByText('from the organization')).toBeInTheDocument();
  });

  it('says hosted capacity when no pool applies', async () => {
    effective = { agent_pool_id: { value: null, level: 'deployment' }, run_timeout: { value: 0, level: 'deployment' } };
    serve();
    renderPage();
    await loaded();
    expect(await within(await screen.findByTestId('identity-card')).findByText(/hosted capacity/i)).toBeInTheDocument();
  });

  it('lists the launch options that are set', async () => {
    renderPage();
    await loaded();
    const card = within(await screen.findByTestId('identity-card'));
    expect(card.getByText('web:&eu')).toBeInTheDocument();
    expect(card.getByText('patch,reboot')).toBeInTheDocument();
    expect(card.queryByText('Skip tags')).not.toBeInTheDocument();
  });
});

describe('banner', () => {
  it('says a disabled template starts no jobs and disables Launch', async () => {
    template = templateResource({ enabled: false });
    serve();
    renderPage();
    await loaded();
    expect(await screen.findByTestId('template-banner')).toHaveTextContent(
      'Launch, schedules and push launches start no jobs until it is enabled',
    );
    expect(screen.getByRole('button', { name: /^Launch/ })).toBeDisabled();
  });

  it('says jobs still run the snapshot when a cached playbook with a current snapshot failed to sync', async () => {
    playbook = playbookResource({ 'last-sync-status': 'failed' });
    serve();
    renderPage();
    await loaded();
    const banner = await screen.findByTestId('template-banner');
    expect(banner).toHaveTextContent(`Jobs from this template still run ${SHA.slice(0, 7)}`);
    expect(within(banner).getByRole('link')).toHaveAttribute('href', '/app/acme/ansible/playbooks/pb-1');
  });

  it('says launches capture the branch until a sync succeeds when no snapshot is current', async () => {
    playbook = playbookResource({ 'last-sync-status': 'failed', 'snapshot-current': false });
    serve();
    renderPage();
    await loaded();
    expect(await screen.findByTestId('template-banner')).toHaveTextContent('Launches capture the branch until a sync succeeds');
    expect(within(await screen.findByTestId('identity-card')).getByText(/captures the branch at launch/)).toBeInTheDocument();
  });

  it('says launches capture the branch for a fresh-mode playbook', async () => {
    playbook = playbookResource({ 'last-sync-status': 'failed', 'source-mode': 'fresh' });
    serve();
    renderPage();
    await loaded();
    const banner = await screen.findByTestId('template-banner');
    expect(banner).toHaveTextContent('Launches capture the branch');
    expect(banner).not.toHaveTextContent('until a sync succeeds');
  });
});

describe('Next scheduled', () => {
  it('finds the earliest run on a later page of the filtered schedule list', async () => {
    const soon = ahead(30);
    schedulePages = [[schedule('s-1', { 'next-run-at': ahead(6000) })], [schedule('s-2', { 'next-run-at': soon })]];
    serve();
    renderPage();
    await loaded();
    const tile = within(screen.getByTestId('status-tiles')).getByRole('button', { name: /schedules/i });
    expect(await within(tile).findByText(/Schedule s-2/)).toBeInTheDocument();
  });

  it('says Template disabled for an enabled schedule on a disabled template', async () => {
    template = templateResource({ enabled: false });
    serve();
    renderPage();
    await loaded();
    expect(await within(screen.getByTestId('status-tiles')).findByText('Template disabled')).toBeInTheDocument();
  });

  it('says Not scheduled without a future run', async () => {
    schedulePages = [[schedule('s-1', { status: 'disabled' })]];
    serve();
    renderPage();
    await loaded();
    expect(await within(screen.getByTestId('status-tiles')).findByText('Not scheduled')).toBeInTheDocument();
  });

  it('says Not available when the schedule read is refused', async () => {
    schedulePages = Object.assign(new Error('Forbidden'), { status: 403 });
    serve();
    renderPage();
    await loaded();
    expect(await within(screen.getByTestId('status-tiles')).findByText('Not available')).toBeInTheDocument();
  });
});

describe('job read boundary and sliced launches', () => {
  it("reads the template's ten newest jobs from its project's list", async () => {
    renderPage();
    await loaded();
    expect(await screen.findByTestId('recent-job-job-3')).toBeInTheDocument();
    expect(ansibleJobsApi.listByProject).toHaveBeenCalledWith('proj-1', { page: 1, pageSize: 10 }, { jobTemplateId: 'tpl-1' });
    expect(ansibleJobsApi.listByOrganization).not.toHaveBeenCalled();
  });

  it('renders the template when every job read is refused', async () => {
    vi.mocked(ansibleJobsApi.listByProject).mockRejectedValue(Object.assign(new Error('Forbidden'), { status: 403 }));
    renderPage();
    await loaded();
    expect(await screen.findByText("You cannot see this template's jobs")).toBeInTheDocument();
    expect(screen.getByText('production-inventory')).toBeInTheDocument();
    expect(screen.queryByTestId('latest-failure')).not.toBeInTheDocument();
  });

  it('sends no job request when the caller may not read the jobs', async () => {
    template = templateResource({ 'recent-runs': null });
    serve();
    renderPage();
    await loaded();
    expect(await screen.findByText("You cannot see this template's jobs")).toBeInTheDocument();
    expect(ansibleJobsApi.listByProject).not.toHaveBeenCalled();
    expect(ansibleJobsApi.listByOrganization).not.toHaveBeenCalled();
  });

  it('names the failed slice in the notice when it is not among the ten newest jobs', async () => {
    template = templateResource({
      'recent-runs': [{ id: 'job-a', status: 'failed', 'created-at': ago(30), 'finished-at': ago(20), 'job-count': 12, 'failed-job-id': 'job-x' }],
    });
    jobs = Array.from({ length: 10 }, (_, i) => job(`job-s${i}`, 'successful', 25 + i, { 'slice-group-id': 'g2' }));
    vi.mocked(ansibleJobsApi.get).mockResolvedValue({ data: job('job-x', 'failed', 30, { 'slice-group-id': 'g2', 'slice-number': 12 }) });
    serve();
    renderPage();
    await loaded();
    const notice = within(await screen.findByTestId('latest-failure'));
    expect(notice.getByRole('link', { name: 'job-x' })).toBeInTheDocument();
    expect(ansibleJobsApi.get).toHaveBeenCalledWith('job-x');
  });

  it('hides every job cue from a caller who may not read the template\'s jobs', async () => {
    template = templateResource({ 'recent-runs': null });
    serve();
    renderPage();
    await loaded();
    expect(await screen.findByText("You cannot see this template's jobs")).toBeInTheDocument();
    expect(screen.queryByText('Last job')).not.toBeInTheDocument();
    expect(screen.queryByText('Recent statuses')).not.toBeInTheDocument();
    expect(screen.queryByTestId('recent-jobs-failed-icon')).not.toBeInTheDocument();
    expect(screen.queryByTestId('latest-failure')).not.toBeInTheDocument();
    expect(screen.queryByTestId('recent-job-job-3')).not.toBeInTheDocument();
  });

  it('counts a sliced launch with one failed slice as one failed run, and shows the failed slice', async () => {
    renderPage();
    await loaded();
    const tiles = within(screen.getByTestId('status-tiles'));
    expect(await tiles.findByText('1 of 2 successful, 1 failed')).toBeInTheDocument();
    expect(screen.getByTestId('recent-jobs-failed-icon')).toBeInTheDocument();
    expect(within(await screen.findByTestId('latest-failure')).getByRole('link', { name: 'job-3' })).toBeInTheDocument();
    expect(within(await screen.findByTestId('recent-job-job-3')).getByText('job-3')).toHaveClass('font-mono');
  });

  it("links each Recent jobs commit to the repository its job recorded, not the template's playbook", async () => {
    // The template now uses a playbook in another repository; the jobs keep their own.
    playbook = playbookResource({ 'vcs-provider': 'github', 'vcs-repository': 'acme/new-home' });
    serve();
    renderPage();
    await loaded();
    const row = within(await screen.findByTestId('recent-job-job-1'));
    expect(row.getByRole('link', { name: SHA.slice(0, 7) })).toHaveAttribute('href', `https://github.com/acme/infra/commit/${SHA}`);
  });
});

describe('schedules against an API that ignores the filter (AC-09)', () => {
  it('shows only the template\'s schedules from every page', async () => {
    const user = userEvent.setup();
    const foreign = (id: string): JsonApiResource => ({
      ...schedule(id),
      relationships: { 'job-template': { data: { id: 'tpl-other', type: 'ansible-job-templates' } } },
    });
    schedulePages = [[schedule('s-1', { 'next-run-at': ahead(60) })], [foreign('s-9'), schedule('s-2', { 'next-run-at': ahead(90) })]];
    serve();
    renderPage();
    await loaded();
    await user.click(screen.getByRole('tab', { name: /Schedules/ }));
    expect(await screen.findByText('Schedule s-1')).toBeInTheDocument();
    expect(await screen.findByText('Schedule s-2')).toBeInTheDocument();
    expect(screen.queryByText('Schedule s-9')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Schedule s-1' })).toHaveAttribute('href', '/app/acme/ansible/schedules/s-1');
    expect(screen.getByRole('link', { name: /New schedule/ })).toHaveAttribute(
      'href',
      '/app/acme/ansible/schedules/new?type=job_template&target=tpl-1',
    );
    expect(vi.mocked(ansibleSchedulesApi.list).mock.calls.length).toBeGreaterThanOrEqual(2);
  });
});

describe('variables management (AC-03)', () => {
  it('refetches the preview after a template variable is deleted', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleJobTemplatesApi.effectiveVariables).mockResolvedValue({
      meta: { 'effective-variables': { complete: true, reason: null, withheld: false, entries: [] } },
    });
    vi.mocked(ansibleJobTemplatesApi.listVariables).mockResolvedValue([
      {
        id: 'var-1', job_template_id: 'tpl-1', key: 'reboot_timeout', value: '900', description: '', category: 'env',
        sensitive: false, hcl: false, encrypted: false, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
      },
    ]);
    vi.mocked(ansibleJobTemplatesApi.deleteVariable).mockResolvedValue(undefined);
    renderPage();
    await loaded();
    await user.click(screen.getByRole('tab', { name: /Variables/ }));
    await user.click(await screen.findByRole('button', { name: /Template variables/ }));
    const before = vi.mocked(ansibleJobTemplatesApi.effectiveVariables).mock.calls.length;
    await user.click(await screen.findByRole('button', { name: 'Delete reboot_timeout' }));
    await user.click(await screen.findByRole('button', { name: /^Delete Variable$/ }));
    await waitFor(() => {
      expect(vi.mocked(ansibleJobTemplatesApi.effectiveVariables).mock.calls.length).toBeGreaterThan(before);
    });
  });
});
