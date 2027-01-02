// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The job template page, direction E (#1312): what it lands on, what the banner and the identity
// card say for each playbook state, the effective pool and timeout, the Next scheduled tile across
// schedule pages, and the job read boundary.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ansibleHostsApi,
  ansibleInventoriesApi,
  ansibleJobTemplatesApi,
  ansibleJobsApi,
  ansibleLaunchPoolsApi,
  ansiblePlaybooksApi,
  ansibleSchedulesApi,
} from '@/api/ansible';
import { agentPoolsApi, variableSetsApi, type AgentPool } from '@/api/client';
import { effectiveSettingsApi } from '@/api/runPlacement';
import type { JsonApiResource } from '@/utils/jsonapi';
import { identityBindingOptions } from '@/test/identityBindings';
import { toast } from '@/lib/toast';
import JobDetail from './JobDetail';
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
  ansibleJobsApi: { listByOrganization: vi.fn(), listByProject: vi.fn(), get: vi.fn(), getEvents: vi.fn(), cancel: vi.fn(), relaunch: vi.fn() },
  ansibleLaunchPoolsApi: { forProject: vi.fn() },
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
  useIdentityBindingOptions: () => ({ data: identityBindingOptions }),
}));

// The credential, notification and access cards fetch their own data and keep their own tests.
vi.mock('@/components/ansible/TemplateCredentialsCard', () => ({ TemplateCredentialsCard: () => <div>credentials card</div> }));
const notificationsCard = vi.hoisted(() => vi.fn<(props: { canManage: boolean }) => null>(() => null));
vi.mock('@/components/ansible/TemplateNotificationsCard', () => ({ TemplateNotificationsCard: notificationsCard }));
vi.mock('@/components/ansible/TemplateAccessCard', () => ({ TemplateAccessCard: () => <div>access card</div> }));

vi.mock('@/contexts/OrganizationContext', () => ({ useOrganization: () => ({ currentOrg: null }) }));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ session: { id: 'session-1', user: { id: 'user-1', email: 'user@example.com' } } }),
}));
const permissions = vi.hoisted(() => vi.fn(() => ({ canExecuteJobs: true, canManageJobTemplates: true, canManageAnsible: true })));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: permissions }));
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
  vi.mocked(ansibleLaunchPoolsApi.forProject).mockRejectedValue(Object.assign(new Error('Not Found'), { status: 404 }));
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
    meta: { pagination: { 'current-page': 1, 'page-size': 20, 'total-count': 1, 'prev-page': null, 'next-page': null, 'total-pages': 1 } },
  });
  vi.mocked(effectiveSettingsApi.get).mockImplementation(() => Promise.resolve(effective));
}

function BrowserBack() {
  const navigate = useNavigate();
  return <button onClick={() => { void navigate(-1); }}>Browser Back</button>;
}

function renderPage(search = '') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/app/acme/ansible/job-templates/tpl-1${search}`]}>
        <Routes>
          <Route path="/app/:orgName/ansible/job-templates/:templateId" element={<JobTemplateDetail />} />
          <Route path="/app/:orgName/ansible/jobs/:jobId" element={<><BrowserBack /><JobDetail /></>} />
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

it.each([
  { action: 'Cancel job', initialStatus: 'pending', changedId: 'job-1', changedStatus: 'canceled', toastMessage: 'Job canceled successfully' },
  { action: 'Relaunch', initialStatus: 'successful', changedId: 'job-2', changedStatus: 'pending', toastMessage: 'Job relaunched successfully' },
])('refreshes recent template jobs after $action from the job detail', async ({ action, initialStatus, changedId, changedStatus, toastMessage }) => {
  template = templateResource({ 'recent-runs': [] });
  const original = {
    ...job('job-1', initialStatus, 10, { 'job-type': 'run' }),
    relationships: {
      template: { data: { id: 'tpl-1', type: 'ansible-job-templates' } },
      playbook: { data: { id: 'pb-1', type: 'ansible-playbooks' } },
      project: { data: { id: 'proj-1', type: 'projects' } },
    },
  };
  const changed = { ...original, id: changedId, attributes: { ...original.attributes, status: changedStatus } };
  jobs = [original];
  vi.mocked(ansibleJobsApi.get).mockImplementation((id) => Promise.resolve({ data: jobs.find((entry) => entry.id === id)! }));
  vi.mocked(ansibleJobsApi.getEvents).mockResolvedValue({ data: [] });
  vi.mocked(ansibleJobsApi.cancel).mockImplementation(() => {
    jobs = [changed];
    return Promise.resolve({ data: changed });
  });
  vi.mocked(ansibleJobsApi.relaunch).mockImplementation(() => {
    jobs = [changed, original];
    return Promise.resolve({ data: changed });
  });

  renderPage();
  const user = userEvent.setup();
  const row = await screen.findByTestId('recent-job-job-1');
  expect(within(row).getByText(initialStatus, { exact: false })).toBeInTheDocument();
  await user.click(within(row).getByRole('link', { name: 'nightly patch job-1' }));
  await user.click(await screen.findByRole('button', { name: action }));
  await waitFor(() => { expect(toast.success).toHaveBeenCalledWith(toastMessage); });
  await screen.findByRole('link', { name: 'Back to jobs' });
  await user.click(screen.getByRole('button', { name: 'Browser Back' }));
  if (action === 'Relaunch') {
    await user.click(screen.getByRole('button', { name: 'Browser Back' }));
  }
  await waitFor(() => {
    const returnedRow = screen.getByTestId(`recent-job-${changedId}`);
    expect(within(returnedRow).getByText(changedStatus, { exact: false })).toBeInTheDocument();
  });
});

describe('job template identity binding options', () => {
  it.each([
    { pool: 'pool-deploy', level: 'project', expected: 'deploy (build-pool)' },
    { pool: null, level: 'deployment', expected: 'hosted (hosted capacity)' },
  ])('offers $expected when the template inherits its pool', async ({ pool, level, expected }) => {
    effective.agent_pool_id = { value: pool, level };
    const user = userEvent.setup();
    renderPage();

    await loaded();
    await user.click(screen.getByRole('button', { name: /^Edit$/ }));
    const edit = within(await screen.findByRole('dialog'));
    const binding = edit.getByRole('combobox', { name: 'Identity binding' });
    await waitFor(() => { expect(binding).toBeEnabled(); });
    await user.click(binding);
    await screen.findByRole('option', { name: expected });
    expect(screen.getAllByRole('option').map(option => option.textContent)).toEqual(['Inherit', expected]);
  });

  it('offers the project default pool binding after clearing the template pool', async () => {
    template.relationships!['agent-pool'] = { data: { id: 'pool-other', type: 'agent-pools' } };
    effective.agent_pool_id = { value: 'pool-other', level: 'job-template' };
    vi.mocked(ansibleLaunchPoolsApi.forProject).mockResolvedValue(page([
      { id: 'pool-deploy', type: 'ansible-launch-pools', attributes: { name: 'build-pool', kind: 'customer', default: true } },
      { id: 'pool-other', type: 'ansible-launch-pools', attributes: { name: 'other-pool', kind: 'customer', default: false } },
    ]));
    const user = userEvent.setup();
    renderPage();

    await loaded();
    await user.click(screen.getByRole('button', { name: /^Edit$/ }));
    const edit = within(await screen.findByRole('dialog'));
    const pool = await edit.findByRole('combobox', { name: 'Agent pool (optional)' });
    expect(pool).toHaveTextContent('other-pool');
    await user.click(pool);
    await user.click(await screen.findByRole('option', { name: 'Project default (build-pool)' }));
    await user.click(edit.getByRole('combobox', { name: 'Identity binding' }));
    await screen.findByRole('option', { name: 'deploy (build-pool)' });
    expect(screen.getAllByRole('option').map(option => option.textContent)).toEqual(['Inherit', 'deploy (build-pool)']);
  });
});

describe('landing', () => {
  it('names an unreadable credentials list and retries it without hiding the template', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleJobTemplatesApi.listCredentials).mockRejectedValueOnce(new Error('Unavailable'));
    renderPage();
    await loaded();
    const card = within(screen.getByTestId('identity-card'));
    expect(card.queryByText('None')).not.toBeInTheDocument();
    const alert = await screen.findByText('Could not load credentials');
    await user.click(within(alert.closest('[role="alert"]') as HTMLElement).getByRole('button', { name: 'Try again' }));
    expect(await card.findByText('prod-ssh-key')).toBeVisible();
    expect(screen.queryByText('Could not load credentials')).not.toBeInTheDocument();
    expect(ansibleJobTemplatesApi.get).toHaveBeenCalledTimes(1);
  });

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

  it('says jobs update from Git until a sync succeeds when no snapshot is current', async () => {
    playbook = playbookResource({ 'last-sync-status': 'failed', 'snapshot-current': false });
    serve();
    renderPage();
    await loaded();
    expect(await screen.findByTestId('template-banner')).toHaveTextContent('Jobs update from Git at start until a sync succeeds');
    expect(within(await screen.findByTestId('identity-card')).getByText('jobs update from Git at start')).toBeInTheDocument();
  });

  it('says jobs update from Git for a fresh-mode playbook', async () => {
    playbook = playbookResource({ 'last-sync-status': 'failed', 'source-mode': 'fresh' });
    serve();
    renderPage();
    await loaded();
    const banner = await screen.findByTestId('template-banner');
    expect(banner).toHaveTextContent('Jobs update from Git at start');
    expect(banner).not.toHaveTextContent('until a sync succeeds');
  });

  it('says how old the last sync of a fresh playbook may be', async () => {
    playbook = playbookResource({ 'source-mode': 'fresh', 'update-cache-timeout': 3600, 'snapshot-current': true });
    serve();
    renderPage();
    await loaded();
    expect(within(await screen.findByTestId('identity-card')).getByText('jobs update from Git at start when the last sync is older than 3600 seconds')).toBeInTheDocument();
  });
});

describe('Launch on push', () => {
  it('says that every push to the branch launches the template and what the job runs', async () => {
    vi.mocked(ansiblePlaybooksApi.listByOrganization).mockResolvedValue(page([playbook]));
    renderPage();
    await loaded();
    await userEvent.click(screen.getByRole('button', { name: /^Edit/ }));
    const setting = await screen.findByRole('switch', { name: /Launch on push/ });
    expect(setting.parentElement).toHaveTextContent(
      "Launches this template on every push to its playbook's repository and branch. The job waits for a new snapshot of the branch, which can be newer than the push.",
    );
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

  it('retries unreadable detail sections and keeps the listed variable sets and recent jobs', async () => {
    vi.mocked(ansibleInventoriesApi.get).mockRejectedValueOnce(new Error('Unavailable'));
    vi.mocked(ansibleJobTemplatesApi.effectiveVariables).mockRejectedValueOnce(Object.assign(new Error('Not found'), { status: 404 }));
    const listedSet = {
      id: 'vs-shared', name: 'Shared variables', organization_id: '', description: '',
      scope: 'workspace' as const, priority: false, variables: [], projects: [], workspaces: [],
      created_at: '', updated_at: '',
    };
    vi.mocked(variableSetsApi.listByJobTemplate).mockResolvedValueOnce([listedSet]);
    vi.mocked(variableSetsApi.get).mockRejectedValueOnce(new Error('Unavailable')).mockResolvedValueOnce({
      ...listedSet,
      variables: [{
        id: 'v1', variable_set_id: listedSet.id, key: 'REGION', value: 'eu',
        sensitive: false, encrypted: false, created_at: '', updated_at: '',
      }],
    });
    const user = userEvent.setup();
    renderPage();
    await loaded();
    const inventoryError = (await screen.findByText('Could not load inventory')).closest('[role="alert"]')!;
    expect(await screen.findByTestId('recent-job-job-3')).toBeInTheDocument();
    await user.click(within(inventoryError as HTMLElement).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('production-inventory')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Variables' }));
    const setError = (await screen.findByText('Could not load details for variable set Shared variables')).closest('[role="alert"]')!;
    expect(await screen.findByText('Shared variables')).toBeVisible();
    await user.click(within(setError as HTMLElement).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('REGION')).toBeVisible();
  });

  it('renders the template when every job read is refused', async () => {
    vi.mocked(ansibleJobsApi.listByProject).mockRejectedValue(Object.assign(new Error('Forbidden'), { status: 403 }));
    renderPage();
    await loaded();
    expect(await screen.findByText("Could not load recent jobs")).toBeInTheDocument();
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

it('keeps notifications read-only with only template management', async () => {
  permissions.mockReturnValue({ canExecuteJobs: false, canManageJobTemplates: true, canManageAnsible: false });
  try {
    renderPage();
    await loaded();
    await userEvent.click(screen.getByRole('tab', { name: /Notifications/ }));
    expect.soft(screen.queryByRole('button', { name: 'Attach' })).not.toBeInTheDocument();
    expect(notificationsCard.mock.lastCall?.[0].canManage).toBe(false);
  } finally {
    permissions.mockReturnValue({ canExecuteJobs: true, canManageJobTemplates: true, canManageAnsible: true });
  }
});

it('hides the schedule shortcut with only template management', async () => {
  permissions.mockReturnValue({ canExecuteJobs: true, canManageJobTemplates: true, canManageAnsible: false });
  try {
    renderPage();
    await loaded();
    await userEvent.click(screen.getByRole('tab', { name: /Schedules/ }));
    expect(screen.queryByRole('link', { name: 'New schedule' })).not.toBeInTheDocument();
  } finally {
    permissions.mockReturnValue({ canExecuteJobs: true, canManageJobTemplates: true, canManageAnsible: true });
  }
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
  it('saves a sensitive template variable with its pasted line breaks', async () => {
    const user = userEvent.setup();
    const certificate = 'certificate header\ncertificate data\n';
    vi.mocked(ansibleJobTemplatesApi.createVariable).mockResolvedValue({} as never);
    renderPage();
    await loaded();
    await user.click(screen.getByRole('tab', { name: /Variables/ }));
    await user.click(await screen.findByRole('button', { name: /^Add variable$/i }));
    const dialog = within(screen.getByRole('dialog', { name: 'Add Template Variable' }));
    await user.type(dialog.getByLabelText('Key'), 'CERT');
    await user.click(dialog.getByRole('checkbox', { name: /^Sensitive/ }));
    await user.click(dialog.getByLabelText('Value'));
    await user.paste(certificate);
    expect(dialog.getByLabelText('Value')).toHaveAttribute('type', 'password');
    await user.click(dialog.getByRole('button', { name: 'Create' }));
    await waitFor(() => {
      expect(ansibleJobTemplatesApi.createVariable).toHaveBeenCalledWith('tpl-1', expect.objectContaining({
        key: 'CERT', value: certificate, sensitive: true,
      }));
    });
  });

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

describe('launch when the inventory changes', () => {
  const ON = { 'launch-on-inventory-change': true, 'inventory-change-launch-error': null };
  const inventory = (id: string, name: string, type: string): JsonApiResource => ({
    id, type: 'ansible-inventories', attributes: { name, 'inventory-type': type },
  });

  async function openEdit() {
    const user = userEvent.setup();
    renderPage();
    await loaded();
    await user.click(screen.getByRole('button', { name: /^Edit/ }));
    return { user, dialog: within(await screen.findByRole('dialog')) };
  }
  const save = async (user: ReturnType<typeof userEvent.setup>, dialog: ReturnType<typeof within>) => {
    await user.click(dialog.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => { expect(ansibleJobTemplatesApi.update).toHaveBeenCalled(); });
    return vi.mocked(ansibleJobTemplatesApi.update).mock.calls[0][1];
  };

  it('shows the setting, and the switch turns it on for a VCS inventory', async () => {
    template = templateResource({ ...ON, 'launch-on-inventory-change': false });
    vi.mocked(ansibleInventoriesApi.list).mockResolvedValue({ data: [inventory('inv-1', 'production-inventory', 'vcs')] });
    const { user, dialog } = await openEdit();
    const toggle = dialog.getByRole('switch', { name: 'Launch when the inventory changes' });
    expect(toggle).not.toBeChecked();
    expect(toggle).toHaveAccessibleDescription("Runs this template after a commit changes its repository inventory's hosts or variables.");
    await user.click(toggle);
    expect(await save(user, dialog)).toMatchObject({ launch_on_inventory_change: true });
  });

  it('disables the switch with its reason when the inventory is not synced from a repository', async () => {
    template = templateResource(ON);
    vi.mocked(ansibleInventoriesApi.list).mockResolvedValue({ data: [inventory('inv-1', 'production-inventory', 'static')] });
    const { user, dialog } = await openEdit();
    const toggle = dialog.getByRole('switch', { name: 'Launch when the inventory changes' });
    expect(toggle).toBeDisabled();
    expect(toggle).not.toBeChecked();
    expect(toggle).toHaveAccessibleDescription('Needs an inventory synced from a repository.');
    expect(await save(user, dialog)).toMatchObject({ launch_on_inventory_change: false });
  });

  it.each([[true, 'on'], [false, 'off']])('summarizes the setting %s as %s', async (value, text) => {
    template = templateResource({ ...ON, 'launch-on-inventory-change': value });
    renderPage();
    await loaded();
    await userEvent.setup().click(screen.getByRole('tab', { name: /Settings/ }));
    expect(screen.getByRole('row', { name: `Launch on inventory change ${text}` })).toBeInTheDocument();
  });

  it('shows why the last launch was refused, and nothing without a refusal', async () => {
    template = templateResource({ ...ON, 'inventory-change-launch-error': { message: 'playbook does not belong to this project', at: '2026-12-22T09:30:00Z' } });
    const { unmount } = renderPage();
    const block = await screen.findByTestId('inventory-launch-error');
    expect(block).toHaveTextContent('playbook does not belong to this project');
    expect(block.querySelector('time')).toHaveAttribute('datetime', '2026-12-22T09:30:00Z');
    unmount();
    template = templateResource(ON);
    renderPage();
    await loaded();
    expect(screen.queryByTestId('inventory-launch-error')).not.toBeInTheDocument();
  });

  it('shows and sends nothing about it to an API that does not know the setting', async () => {
    vi.mocked(ansibleInventoriesApi.list).mockResolvedValue({ data: [inventory('inv-1', 'production-inventory', 'vcs')] });
    const { user, dialog } = await openEdit();
    expect(dialog.getByRole('switch', { name: 'Launch on push (webhook)' })).toBeInTheDocument();
    expect(dialog.queryByRole('switch', { name: 'Launch when the inventory changes' })).not.toBeInTheDocument();
    expect(await save(user, dialog)).not.toHaveProperty('launch_on_inventory_change');
    await user.click(await screen.findByRole('tab', { name: /Settings/ }));
    expect(screen.getByRole('row', { name: /^Launch on push/ })).toBeInTheDocument();
    expect(screen.queryByRole('row', { name: /^Launch on inventory change/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId('inventory-launch-error')).not.toBeInTheDocument();
  });
});

describe('the timeout field (#1618, AC-11)', () => {
  it('saves a timeout above 24 hours, shows the API\'s refusal at the field and refuses text itself', async () => {
    const user = userEvent.setup();
    const refusal = 'the largest value is 86400 (24 hours)';
    template = templateResource({ 'timeout-seconds': 5400 });
    serve();
    vi.mocked(ansibleJobTemplatesApi.update)
      .mockRejectedValueOnce(Object.assign(new Error(refusal), { status: 422, pointer: '/data/attributes/timeout-seconds' }))
      .mockResolvedValueOnce({ data: template });
    renderPage();
    await loaded();
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = within(await screen.findByRole('dialog'));
    const field = dialog.getByLabelText('Timeout (minutes)');
    expect(field).toHaveValue('90');
    expect(dialog.getByText(/Empty uses the next level's limit\. There is no unlimited\./)).toBeInTheDocument();
    for (const bad of ['-10', 'abc']) {
      await user.clear(field);
      await user.type(field, bad);
      expect(dialog.getByTestId('template-timeout-error')).toBeInTheDocument();
      expect(dialog.getByRole('button', { name: 'Save Changes' })).toBeDisabled();
    }
    await user.clear(field);
    await user.type(field, '2880');
    await user.click(dialog.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => { expect(ansibleJobTemplatesApi.update).toHaveBeenCalledWith('tpl-1', expect.objectContaining({ timeout_seconds: 172800 })); });
    expect(await dialog.findByTestId('template-timeout-error')).toHaveTextContent(refusal);
    await user.type(field, '{Backspace}');
    expect(dialog.queryByTestId('template-timeout-error')).not.toBeInTheDocument();

    await user.type(field, '0');
    await user.click(dialog.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); });
    expect(ansibleJobTemplatesApi.update).toHaveBeenCalledTimes(2);
    expect(vi.mocked(ansibleJobTemplatesApi.update).mock.calls[1]).toEqual(['tpl-1', { timeout_seconds: 172800 }]);
  });
});

// #1118, AC-13 and AC-22: the edit dialog sets which launch values a template prompts for, and the
// launch dialog lets a person change only those. An API without the prompts keeps the earlier page.
describe('edit dialog', () => {
  it('opens the edit link with the stored values after a failed read and retry', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleJobTemplatesApi.get).mockRejectedValueOnce(new Error('Unavailable'));
    vi.mocked(ansibleJobTemplatesApi.update).mockResolvedValue({ data: template });
    renderPage('?edit=true');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not load job template');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));

    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByLabelText('Limit')).toHaveValue('web:&eu');
    expect(dialog.getByLabelText('Tags')).toHaveValue('patch,reboot');
    await user.clear(dialog.getByLabelText('Description'));
    await user.type(dialog.getByLabelText('Description'), 'New description');
    await user.click(dialog.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => {
      expect(ansibleJobTemplatesApi.update).toHaveBeenCalledWith('tpl-1', { description: 'New description' });
    });
  });

  // An attribute left out of a PATCH keeps what is stored, so an emptied field has to be sent.
  it('clears an emptied description, limit, tags and skip tags', async () => {
    const user = userEvent.setup();
    template = templateResource({ description: 'nightly', limit: 'web', tags: 'patch', 'skip-tags': 'slow' });
    vi.mocked(ansibleJobTemplatesApi.update).mockResolvedValue({ data: template });
    renderPage();
    await loaded();
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const dialog = within(await screen.findByRole('dialog'));
    for (const label of ['Description', 'Limit', 'Tags', 'Skip Tags']) await user.clear(dialog.getByLabelText(label));
    await user.click(dialog.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => { expect(ansibleJobTemplatesApi.update).toHaveBeenCalledTimes(1); });
    expect(vi.mocked(ansibleJobTemplatesApi.update).mock.calls[0][1])
      .toEqual({ description: '', limit: '', tags: '', skip_tags: '' });
  });

  it('turns privilege escalation on and off', async () => {
    const user = userEvent.setup();
    template = templateResource({ 'become-enabled': true });
    vi.mocked(ansibleJobTemplatesApi.update).mockResolvedValue({ data: template });
    renderPage();
    await loaded();
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const dialog = within(await screen.findByRole('dialog'));
    const become = dialog.getByRole('switch', { name: 'Privilege escalation (become)' });
    expect(become).toBeChecked();
    await user.click(become);
    await user.click(dialog.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => { expect(ansibleJobTemplatesApi.update).toHaveBeenCalledTimes(1); });
    expect(vi.mocked(ansibleJobTemplatesApi.update).mock.calls[0][1]).toEqual({ become: false });
  });

  // Two people can have the dialog open: what one leaves alone must not undo what the other saved.
  it('sends only what was changed since the dialog opened', async () => {
    const user = userEvent.setup();
    template = templateResource({ description: 'nightly', limit: '', 'timeout-seconds': 100 });
    vi.mocked(ansibleJobTemplatesApi.update).mockResolvedValue({ data: template });
    renderPage();
    await loaded();
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.type(dialog.getByLabelText('Description'), ' patching');
    await user.click(dialog.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => { expect(ansibleJobTemplatesApi.update).toHaveBeenCalledTimes(1); });
    expect(vi.mocked(ansibleJobTemplatesApi.update).mock.calls[0][1]).toEqual({ description: 'nightly patching' });
  });
});

/** A refusal as the API client throws it: one error for each refused value, with its pointer. */
const refusedAt = (...refusals: [attribute: string, detail: string][]) => Object.assign(new Error(refusals[0][1]), {
  status: 400,
  refusals: refusals.map(([attribute, detail]) => ({ pointer: `/data/attributes/${attribute}`, detail })),
});

describe('launch prompts', () => {
  const prompts = (variables: boolean, limit: boolean, tags: boolean, skipTags: boolean): Attrs => ({
    'ask-variables-on-launch': variables,
    'ask-limit-on-launch': limit,
    'ask-tags-on-launch': tags,
    'ask-skip-tags-on-launch': skipTags,
  });
  const PROMPTS = ['variables', 'limit', 'tags', 'skip tags'].map((field) => `Prompt for ${field} on launch`);

  async function openDialog(user: ReturnType<typeof userEvent.setup>, button: string) {
    await loaded();
    await user.click(screen.getByRole('button', { name: button }));
    const dialog = within(await screen.findByRole('dialog'));
    if (button === 'Launch') await dialog.findByRole('button', { name: 'Launch Job' });
    return dialog;
  }

  // The page's copy of the template may be older than what a launch runs (#725).
  it('reads the template again for each launch dialog, and offers a retry when that fails', async () => {
    const user = userEvent.setup();
    const source = (own: string) => templateResource({
      ...prompts(false, true, false, false), limit: own === 'fresh' ? 'db' : 'web', 'ask-source-mode-on-launch': true, 'playbook-source-mode': own,
    });
    template = source('cached');
    renderPage();
    await loaded();
    let answer: (response: { data: JsonApiResource }) => void = () => undefined;
    vi.mocked(ansibleJobTemplatesApi.get).mockReturnValue(new Promise((resolve) => { answer = resolve; }));

    await user.click(screen.getByRole('button', { name: 'Launch' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByRole('status')).toHaveTextContent('Loading the template');
    expect(dialog.queryByRole('button', { name: 'Launch Job' })).toBeNull();
    answer({ data: source('fresh') });
    expect(await dialog.findByRole('combobox', { name: 'Playbook source' })).toHaveTextContent(/^Use the playbook setting at launch$/);
    expect(dialog.getByLabelText(/^Limit/)).toHaveValue('db');

    await user.click(dialog.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    vi.mocked(ansibleJobTemplatesApi.get).mockRejectedValue(new Error('the database is busy'));
    await user.click(screen.getByRole('button', { name: 'Launch' }));
    const again = within(await screen.findByRole('dialog'));
    expect(await again.findByRole('alert')).toHaveTextContent('the database is busy');
    expect(again.queryByRole('button', { name: 'Launch Job' })).toBeNull();
    vi.mocked(ansibleJobTemplatesApi.get).mockResolvedValue({ data: source('cached') });
    await user.click(again.getByRole('button', { name: 'Try again' }));
    expect(await again.findByRole('combobox', { name: 'Playbook source' })).toHaveTextContent(/^Use the playbook setting at launch$/);
  });

  it('offers a launch without values to a caller who may not read the template', async () => {
    const user = userEvent.setup();
    template = templateResource({
      ...prompts(true, true, true, true), limit: 'web-secret', tags: 'tag-secret', 'extra-vars': { region: 'region-secret' },
      'ask-source-mode-on-launch': true, 'playbook-source-mode': 'cached',
    });
    renderPage();
    await loaded();
    vi.mocked(ansibleJobTemplatesApi.get).mockRejectedValue(Object.assign(new Error('No read access'), { status: 403 }));
    vi.mocked(ansibleJobTemplatesApi.launch)
      .mockRejectedValueOnce(new Error('Job template is disabled'))
      .mockResolvedValue({ data: job('job-new', 'pending', 0) });

    await user.click(screen.getByRole('button', { name: 'Launch' }));
    const dialog = within(await screen.findByRole('dialog'));
    const launch = await dialog.findByRole('button', { name: 'Launch Job' });
    expect(dialog.getByText(/cannot view this template's settings/)).toBeInTheDocument();
    expect(screen.getByRole('dialog')).not.toHaveTextContent(/secret/);
    for (const role of ['textbox', 'combobox', 'switch']) expect(dialog.queryAllByRole(role)).toEqual([]);
    expect(dialog.queryByRole('button', { name: 'Try again' })).toBeNull();

    await user.click(launch);
    expect(await dialog.findByText('Job template is disabled')).toBeInTheDocument();
    await user.click(launch);
    await waitFor(() => { expect(ansibleJobTemplatesApi.launch).toHaveBeenCalledTimes(2); });
    expect(vi.mocked(ansibleJobTemplatesApi.launch).mock.calls).toEqual([['tpl-1'], ['tpl-1']]);
  });

  it('edits the four prompts and says what a prompt that is off refuses', async () => {
    const user = userEvent.setup();
    template = templateResource(prompts(false, true, false, true));
    vi.mocked(ansibleJobTemplatesApi.update).mockResolvedValue({ data: template });
    renderPage();

    const dialog = await openDialog(user, 'Edit');
    expect(PROMPTS.map((name) => dialog.getByRole('checkbox', { name }).getAttribute('aria-checked')))
      .toEqual(['false', 'true', 'false', 'true']);
    const hint = /schedules and workflow nodes that change .* fail/i;
    expect(dialog.getByText(hint)).toBeInTheDocument();
    for (const name of PROMPTS) expect(dialog.getByRole('checkbox', { name })).toHaveAccessibleDescription(hint);

    await user.click(dialog.getByRole('checkbox', { name: 'Prompt for variables on launch' }));
    await user.click(dialog.getByRole('checkbox', { name: 'Prompt for limit on launch' }));
    await user.click(dialog.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => { expect(ansibleJobTemplatesApi.update).toHaveBeenCalledTimes(1); });
    expect(vi.mocked(ansibleJobTemplatesApi.update).mock.calls[0][1]).toEqual({
      ask_variables_on_launch: true,
      ask_limit_on_launch: false,
    });
  });

  // The playbook source of one launch (#725). An API without it reports no ask-source-mode-on-launch.
  describe('playbook source', () => {
    const withSource = (asks: boolean, own: string | null = 'cached') => templateResource({
      ...prompts(false, false, false, false), 'ask-source-mode-on-launch': asks, 'playbook-source-mode': own,
    });
    const sourceOf = (dialog: Awaited<ReturnType<typeof openDialog>>) => dialog.getByRole('combobox', { name: 'Playbook source' });

    it('launches with the chosen source, and without one when the playbook setting is kept', async () => {
      const user = userEvent.setup();
      template = withSource(true);
      vi.mocked(ansibleJobTemplatesApi.launch).mockRejectedValue(refusedAt(['source-mode', 'needs permission to sync the playbook']));
      renderPage();

      const dialog = await openDialog(user, 'Launch');
      const source = sourceOf(dialog);
      expect(source).toHaveTextContent(/^Use the playbook setting at launch$/);
      // The playbook can change while the dialog is open, so the inherited setting names no mode.
      expect(source).toHaveAccessibleDescription("This job runs with the playbook's own source setting at the time of the launch.");
      await user.click(dialog.getByRole('button', { name: 'Launch Job' }));
      await waitFor(() => { expect(ansibleJobTemplatesApi.launch).toHaveBeenCalledTimes(1); });
      expect(vi.mocked(ansibleJobTemplatesApi.launch).mock.calls[0][1]).not.toHaveProperty('source_mode');

      await user.click(source);
      await user.click(await screen.findByRole('option', { name: 'Fresh from remote' }));
      expect(source).toHaveAccessibleDescription(/joins an update that is already in progress\. When the update succeeds and no newer one replaced it, it becomes the snapshot/);
      await user.click(dialog.getByRole('button', { name: 'Launch Job' }));
      await waitFor(() => { expect(ansibleJobTemplatesApi.launch).toHaveBeenCalledTimes(2); });
      expect(vi.mocked(ansibleJobTemplatesApi.launch).mock.calls[1][1]).toHaveProperty('source_mode', 'fresh');
      await waitFor(() => { expect(source).toHaveAccessibleDescription(/needs permission to sync the playbook/); });
      expect(source).toHaveTextContent('Fresh from remote');
    });

    it('offers the choice to a caller who may not read the playbook', async () => {
      const user = userEvent.setup();
      template = withSource(true, 'fresh');
      vi.mocked(ansiblePlaybooksApi.get).mockRejectedValue(Object.assign(new Error('Playbook not found'), { status: 404 }));
      vi.mocked(ansibleJobTemplatesApi.launch).mockResolvedValue({ data: job('job-new', 'pending', 0) });
      renderPage();

      const dialog = await openDialog(user, 'Launch');
      const source = sourceOf(dialog);
      expect(source).toHaveTextContent(/^Use the playbook setting at launch$/);
      await user.click(source);
      await user.click(await screen.findByRole('option', { name: 'Cached snapshot' }));
      await user.click(dialog.getByRole('button', { name: 'Launch Job' }));
      await waitFor(() => { expect(ansibleJobTemplatesApi.launch).toHaveBeenCalledTimes(1); });
      expect(vi.mocked(ansibleJobTemplatesApi.launch).mock.calls[0][1]).toHaveProperty('source_mode', 'cached');
    });

    it('shows the playbook setting read-only when the template does not prompt for it', async () => {
      const user = userEvent.setup();
      template = withSource(false, 'fresh');
      renderPage();

      const source = sourceOf(await openDialog(user, 'Launch'));
      expect(source).toBeDisabled();
      expect(source).toHaveTextContent(/^Use the playbook setting at launch$/);
      expect(source).toHaveAccessibleDescription(/does not prompt for it/);
    });

    it.each([
      // A playbook whose connection was detached still names its repository, which the page reads.
      ['a playbook that is not from a repository', () => withSource(true, null)],
      ['an API without it', () => templateResource(prompts(true, true, true, true))],
    ])('offers no choice, asks for nothing more and sends none for %s', async (_name, resource) => {
      const user = userEvent.setup();
      template = resource();
      vi.mocked(ansiblePlaybooksApi.get).mockResolvedValue({ data: playbookResource({ 'vcs-repository': 'acme/playbooks' }) });
      vi.mocked(ansibleJobTemplatesApi.launch).mockResolvedValue({ data: job('job-new', 'pending', 0) });
      renderPage();
      await loaded();
      await waitFor(() => { expect(ansiblePlaybooksApi.get).toHaveBeenCalled(); });
      const reads = vi.mocked(ansiblePlaybooksApi.get).mock.calls.length;

      const dialog = await openDialog(user, 'Launch');
      expect(dialog.queryByRole('combobox', { name: 'Playbook source' })).toBeNull();
      expect(vi.mocked(ansiblePlaybooksApi.get).mock.calls.length).toBe(reads);
      await user.click(dialog.getByRole('button', { name: 'Launch Job' }));
      await waitFor(() => { expect(ansibleJobTemplatesApi.launch).toHaveBeenCalledTimes(1); });
      expect(vi.mocked(ansibleJobTemplatesApi.launch).mock.calls[0][1]).not.toHaveProperty('source_mode');
    });

    it('sets the prompt in the edit dialog', async () => {
      const user = userEvent.setup();
      template = withSource(false);
      vi.mocked(ansibleJobTemplatesApi.update).mockResolvedValue({ data: template });
      renderPage();

      const dialog = await openDialog(user, 'Edit');
      const prompt = dialog.getByRole('checkbox', { name: 'Prompt for playbook source on launch' });
      expect(prompt).toHaveAccessibleDescription(/workflow nodes always use the playbook's own/);
      await user.click(prompt);
      await user.click(dialog.getByRole('button', { name: 'Save Changes' }));
      await waitFor(() => { expect(ansibleJobTemplatesApi.update).toHaveBeenCalledTimes(1); });
      expect(vi.mocked(ansibleJobTemplatesApi.update).mock.calls[0][1]).toEqual({ ask_source_mode_on_launch: true });
    });

    it('offers no such prompt against an API without it', async () => {
      const user = userEvent.setup();
      template = templateResource(prompts(true, true, true, true));
      renderPage();
      const dialog = await openDialog(user, 'Edit');
      expect(dialog.queryByRole('checkbox', { name: 'Prompt for playbook source on launch' })).toBeNull();
    });
  });

  it('shows the four prompts in the settings', async () => {
    const user = userEvent.setup();
    template = templateResource(prompts(false, true, false, true));
    renderPage();
    await loaded();
    await user.click(screen.getByRole('tab', { name: /Settings/ }));
    const settings = within(await screen.findByTestId('settings-section'));
    expect(PROMPTS.map((name) => settings.getByText(name).parentElement?.textContent?.replace(name, '').trim()))
      .toEqual(['no', 'yes', 'no', 'yes']);
  });

  it('marks a 503-character host list at Limit without launching', async () => {
    const user = userEvent.setup();
    template = templateResource(prompts(false, true, false, false));
    renderPage();

    const dialog = await openDialog(user, 'Launch');
    const limit = dialog.getByLabelText(/^Limit/);
    const hosts = Array.from({ length: 63 }, (_, i) => `web${String(i + 1).padStart(4, '0')}`);
    fireEvent.change(limit, { target: { value: hosts.join(',') } });
    await user.click(dialog.getByRole('button', { name: 'Launch Job' }));

    expect(limit).toHaveAccessibleDescription('Limit must be at most 500 characters.');
    expect(ansibleJobTemplatesApi.launch).not.toHaveBeenCalled();
  });

  it.each(['Tags', 'Skip Tags'])('marks a 501-character value at %s without launching', async (field) => {
    const user = userEvent.setup();
    template = templateResource(prompts(false, false, true, true));
    renderPage();

    const dialog = await openDialog(user, 'Launch');
    const input = dialog.getByLabelText(new RegExp(`^${field}`));
    fireEvent.change(input, { target: { value: 'x'.repeat(501) } });
    await user.click(dialog.getByRole('button', { name: 'Launch Job' }));

    expect(input).toHaveAccessibleDescription(`${field} must be at most 500 characters.`);
    expect(ansibleJobTemplatesApi.launch).not.toHaveBeenCalled();
  });

  it('launches with the prompted fields only, and shows the others read-only', async () => {
    const user = userEvent.setup();
    template = templateResource(prompts(true, false, true, false));
    vi.mocked(ansibleJobTemplatesApi.launch).mockResolvedValue({ data: job('job-9', 'pending', 0) });
    renderPage();

    const dialog = await openDialog(user, 'Launch');
    const limit = dialog.getByLabelText(/^Limit/);
    expect(limit).toHaveValue('web:&eu');
    expect(limit).toHaveAttribute('readonly');
    expect(dialog.getByLabelText(/^Skip Tags/)).toHaveAttribute('readonly');
    const tags = dialog.getByLabelText(/^Tags/);
    expect(tags).not.toHaveAttribute('readonly');
    const variables = dialog.getByLabelText(/^Extra Variables/);
    expect(variables).not.toHaveAttribute('readonly');

    await user.clear(tags);
    await user.type(tags, 'reboot');
    await user.clear(variables);
    await user.type(variables, '{{"region": "eu-west-3"}');
    await user.click(dialog.getByRole('button', { name: 'Launch Job' }));

    await waitFor(() => { expect(ansibleJobTemplatesApi.launch).toHaveBeenCalledTimes(1); });
    const [id, overrides] = vi.mocked(ansibleJobTemplatesApi.launch).mock.calls[0];
    expect(id).toBe('tpl-1');
    expect(overrides).toEqual(expect.objectContaining({ tags: 'reboot', extra_vars: { region: 'eu-west-3' } }));
    expect(overrides?.limit).toBeUndefined();
    expect(overrides?.skip_tags).toBeUndefined();
  });

  // The API checks every variable a launch sends, also one equal to the template's own, against
  // what someone who may only launch may set.
  it('sends only the variables that were changed', async () => {
    const user = userEvent.setup();
    template = templateResource({ ...prompts(true, false, false, false), 'extra-vars': { region: 'eu-west-1', tier: 'web' } });
    vi.mocked(ansibleJobTemplatesApi.launch).mockRejectedValue(new Error('refused'));
    renderPage();

    const dialog = await openDialog(user, 'Launch');
    await user.click(dialog.getByRole('button', { name: 'Launch Job' }));
    await waitFor(() => { expect(ansibleJobTemplatesApi.launch).toHaveBeenCalledTimes(1); });
    expect(vi.mocked(ansibleJobTemplatesApi.launch).mock.calls[0][1]?.extra_vars).toBeUndefined();

    const variables = dialog.getByLabelText(/^Extra Variables/);
    await user.clear(variables);
    await user.type(variables, '{{"region": "eu-west-1", "tier": "db"}');
    await user.click(dialog.getByRole('button', { name: 'Launch Job' }));
    await waitFor(() => { expect(ansibleJobTemplatesApi.launch).toHaveBeenCalledTimes(2); });
    expect(vi.mocked(ansibleJobTemplatesApi.launch).mock.calls[1][1]?.extra_vars).toEqual({ tier: 'db' });
  });

  it('shows a refusal in the dialog and keeps what was typed', async () => {
    const user = userEvent.setup();
    template = templateResource(prompts(false, true, false, false));
    const refusal = 'limit needs ask-limit-on-launch on the job template';
    vi.mocked(ansibleJobTemplatesApi.launch).mockRejectedValue(new Error(refusal));
    renderPage();

    const dialog = await openDialog(user, 'Launch');
    const limit = dialog.getByLabelText(/^Limit/);
    await user.clear(limit);
    await user.type(limit, 'db');
    await user.click(dialog.getByRole('button', { name: 'Launch Job' }));

    expect(await dialog.findByRole('alert')).toHaveTextContent(refusal);
    expect(dialog.getByLabelText(/^Limit/)).toHaveValue('db');
    expect(dialog.getByRole('button', { name: 'Launch Job' })).toBeEnabled();
  });

  it('shows each refused value at its field, and only the rest below the form', async () => {
    const user = userEvent.setup();
    template = templateResource(prompts(true, true, true, false));
    const limitRefusal = 'limit needs ask-limit-on-launch on the job template';
    const variablesRefusal = 'extra-vars ("color") needs ask-variables-on-launch on the job template';
    vi.mocked(ansibleJobTemplatesApi.launch)
      .mockRejectedValueOnce(refusedAt(['extra-vars', variablesRefusal], ['limit', limitRefusal]))
      .mockRejectedValueOnce(new Error('Job template is disabled'));
    renderPage();

    const dialog = await openDialog(user, 'Launch');
    await user.click(dialog.getByRole('button', { name: 'Launch Job' }));
    expect(await dialog.findAllByRole('alert')).toHaveLength(2);
    expect(dialog.getByLabelText(/^Limit/)).toBeInvalid();
    expect(dialog.getByLabelText(/^Limit/)).toHaveAccessibleDescription(limitRefusal);
    expect(dialog.getByLabelText(/^Extra Variables/)).toBeInvalid();
    expect(dialog.getByLabelText(/^Extra Variables/)).toHaveAccessibleDescription(expect.stringContaining(variablesRefusal) as string);
    expect(dialog.getByLabelText(/^Tags/)).toBeValid();
    // A value the template does not prompt for says so to a screen reader as well.
    expect(dialog.getByLabelText(/^Skip Tags/)).toHaveAccessibleDescription('Set by the template, which does not prompt for it.');

    await user.click(dialog.getByRole('button', { name: 'Launch Job' }));
    await waitFor(() => { expect(dialog.getByRole('alert')).toHaveTextContent('Job template is disabled'); });
    expect(dialog.getByLabelText(/^Limit/)).toBeValid();
  });

  it('shows a refused job type and diff mode at their controls', async () => {
    const user = userEvent.setup();
    template = templateResource({ ...prompts(true, false, false, false), 'job-type': 'run', 'diff-mode': false, 'ask-diff-mode-on-launch': true });
    vi.mocked(ansibleJobTemplatesApi.launch).mockRejectedValue(refusedAt(['job-type', 'no job type'], ['diff-mode', 'no diff mode']));
    renderPage();

    const dialog = await openDialog(user, 'Launch');
    await user.click(dialog.getByRole('button', { name: 'Launch Job' }));
    expect(await dialog.findAllByRole('alert')).toHaveLength(2);
    expect(dialog.getByRole('combobox', { name: 'Job type' })).toHaveAccessibleDescription('Set by the template, which does not prompt for it. no job type');
    expect(dialog.getByRole('switch', { name: 'Diff mode' })).toHaveAccessibleDescription('no diff mode');
  });

  it('says in the dialog that the variables are not a JSON object, and sends nothing', async () => {
    const user = userEvent.setup();
    template = templateResource(prompts(true, false, false, false));
    renderPage();

    const dialog = await openDialog(user, 'Launch');
    const variables = dialog.getByLabelText(/^Extra Variables/);
    await user.clear(variables);
    await user.type(variables, 'region=eu');
    await user.click(dialog.getByRole('button', { name: 'Launch Job' }));

    expect(await dialog.findByRole('alert')).toHaveTextContent('Invalid JSON in extra variables');
    expect(variables).toBeInvalid();
    expect(variables).toHaveAccessibleDescription(/Invalid JSON in extra variables/);
    expect(variables).toHaveValue('region=eu');
    expect(ansibleJobTemplatesApi.launch).not.toHaveBeenCalled();
  });

  it('keeps the earlier dialogs for a template without the prompts', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleJobTemplatesApi.update).mockResolvedValue({ data: template });
    vi.mocked(ansibleJobTemplatesApi.launch).mockResolvedValue({ data: job('job-9', 'pending', 0) });
    renderPage();

    const edit = await openDialog(user, 'Edit');
    expect(edit.queryByText('Prompt on launch')).toBeNull();
    await user.click(edit.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => { expect(ansibleJobTemplatesApi.update).toHaveBeenCalledTimes(1); });
    expect(Object.keys(vi.mocked(ansibleJobTemplatesApi.update).mock.calls[0][1]).filter((key) => key.startsWith('ask_')))
      .toEqual([]);
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });

    const launch = await openDialog(user, 'Launch');
    for (const label of [/^Limit/, /^Tags/, /^Skip Tags/, /^Extra Variables/]) {
      expect(launch.getByLabelText(label)).not.toHaveAttribute('readonly');
    }
    await user.clear(launch.getByLabelText(/^Limit/));
    await user.click(launch.getByRole('button', { name: 'Launch Job' }));
    await waitFor(() => { expect(ansibleJobTemplatesApi.launch).toHaveBeenCalledTimes(1); });
    expect(vi.mocked(ansibleJobTemplatesApi.launch).mock.calls[0][1]).toEqual({
      extra_vars: { region: 'eu-west-1' }, limit: '', tags: 'patch,reboot', skip_tags: '',
    });
  });
});
