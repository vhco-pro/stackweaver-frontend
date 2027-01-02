// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Pins where the job templates page keeps what it fetched (#896).
//
// The page used to fill component state from inside its `queryFn` and return null, so the query
// cache held null and the data lived only in the instance that ran the fetch. The application
// keeps a query fresh for 30 seconds, so a second mount inside that window did not fetch, and
// rendered the initial empty arrays: "No job templates found" for an organization that has
// templates. Launch followed by the browser's Back button is the common way to get there, since
// it is a client-side move that keeps the cache.
//
// Every test below mounts the page, does something, and mounts it again on the same query
// client: what the first mount fetched or changed must be what the second one shows.

import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { toast } from '@/lib/toast';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  ansibleJobTemplatesApi,
  ansiblePlaybooksApi,
  ansibleInventoriesApi,
  ansibleCredentialsApi,
  ansibleJobsApi,
  type AnsiblePlaybook,
} from '@/api/ansible';
import { agentPoolsApi, organizationsApi } from '@/api/client';
import type { PlaybookSelection } from '@/components/ansible/playbook-selection';
import type { JsonApiResource } from '@/utils/jsonapi';
import JobDetail from './JobDetail';
import JobTemplates from './JobTemplates';

const launchPools = vi.hoisted(() => ({ forProject: vi.fn(), forInventory: vi.fn() }));

vi.mock('@/api/ansible', () => ({
  ansibleLaunchPoolsApi: launchPools,
  ansibleJobTemplatesApi: {
    listByOrganization: vi.fn(),
    get: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    launch: vi.fn(),
  },
  ansiblePlaybooksApi: { get: vi.fn(), findOrCreate: vi.fn(), listByOrganization: vi.fn() },
  ansibleInventoriesApi: { list: vi.fn() },
  ansibleCredentialsApi: { list: vi.fn() },
  ansibleJobsApi: { listByOrganization: vi.fn(), get: vi.fn(), getEvents: vi.fn(), cancel: vi.fn(), relaunch: vi.fn() },
}));

vi.mock('@/api/client', () => ({
  agentPoolsApi: { list: vi.fn() },
  organizationsApi: { get: vi.fn() },
  projectsApi: { getById: vi.fn((id: string) => Promise.resolve({ id })) },
}));

vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ currentOrg: { id: 'org-1', name: 'acme' } }),
}));

const permissions = vi.hoisted(() => ({ canManageJobTemplates: true, canManageAnsible: true, canExecuteJobs: true }));

vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => permissions,
}));

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

// The real picker walks VCS connections and repositories. Here it only has to show which
// playbooks the page handed it, and let one be chosen.
vi.mock('@/components/ansible/PlaybookSourcePicker', () => ({
  PlaybookSourcePicker: ({
    playbooks,
    onChange,
  }: {
    playbooks: AnsiblePlaybook[];
    onChange: (selection: PlaybookSelection) => void;
  }) => (
    <div data-testid="playbook-picker">
      {playbooks.map((playbook) => (
        <button
          key={playbook.id}
          type="button"
          onClick={() => { onChange({ kind: 'registered', playbookId: playbook.id }); }}
        >
          {playbook.name}
        </button>
      ))}
      <button
        type="button"
        onClick={() => { onChange({ kind: 'file', connectionId: 'vcs-1', repository: 'acme/web', branch: 'main', path: 'new.yml' }); }}
      >
        a repository file
      </button>
    </div>
  ),
}));

const template = (id: string, name: string, enabled = true): JsonApiResource => ({
  id,
  type: 'ansible-job-templates',
  attributes: { name, enabled, verbosity: 0, forks: 5 },
  relationships: {
    playbook: { data: { id: 'pb-1', type: 'ansible-playbooks' } },
    inventory: { data: { id: 'inv-1', type: 'ansible-inventories' } },
  },
});

const job = (id: string, templateId: string, status: string): JsonApiResource => ({
  id,
  type: 'ansible-jobs',
  attributes: { status, 'created-at': new Date().toISOString() },
  relationships: { template: { data: { id: templateId, type: 'ansible-job-templates' } } },
});

const named = (id: string, type: string, name: string): JsonApiResource => ({ id, type, attributes: { name } });

/** A template as an API with job types reads it (#1376). */
const checkTemplate = (id: string, name: string): JsonApiResource => {
  const resource = template(id, name);
  return {
    ...resource,
    attributes: {
      ...resource.attributes,
      'job-type': 'check',
      'diff-mode': false,
      'ask-job-type-on-launch': false,
      'ask-diff-mode-on-launch': false,
    },
  };
};

/** What an API without the launch-pools read answers for it. */
const notFound = () => Object.assign(new Error('Not Found'), { status: 404 });

/** A launch-pools document as the API answers it. */
function launchPoolsDoc(pools: { id: string; name: string; kind: 'hosted' | 'customer'; default: boolean }[], source: string) {
  return {
    data: pools.map(({ id, ...attributes }) => ({ id, type: 'ansible-launch-pools', attributes })),
    meta: {
      'default-source': source,
      pagination: {
        'current-page': 1, 'next-page': null, 'prev-page': null,
        'page-size': pools.length, 'total-count': pools.length, 'total-pages': 1,
      },
    },
  };
}

// What the server holds. The list mocks read these, so a test that changes the server's state
// (a launch adds a job) sees it in the next request and in none before it.
/** The list features the API names (`meta.supports`); undefined for an API without the member. */
let serverSupports: string[] | undefined;
let serverTemplates: JsonApiResource[];
let serverJobs: JsonApiResource[];

// The application keeps query results fresh for 30 seconds (see the QueryClient in App.tsx), so
// within that window a query that already ran answers from the cache without a new request.
const cachingClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });

function JobPage({ detail = false }: { detail?: boolean }) {
  const navigate = useNavigate();
  return (
    <div>
      {detail ? <JobDetail /> : <h1>Job page</h1>}
      <button type="button" onClick={() => { void navigate(-1); }}>Back</button>
    </div>
  );
}

function renderPage(client: QueryClient, detail = false) {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/ansible/job-templates']}>
        <Routes>
          <Route path="/app/:orgName/ansible/job-templates" element={<JobTemplates />} />
          <Route path="/app/:orgName/ansible/jobs/:jobId" element={<JobPage detail={detail} />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Unmounts the page and mounts it again on the same client: a return inside the stale window. */
async function remount(view: ReturnType<typeof render>, client: QueryClient) {
  view.unmount();
  const next = renderPage(client);
  // Whatever the page shows, it has settled once the header is there and the spinner is not.
  await screen.findByRole('heading', { name: 'Job Templates' });
  return next;
}

/** The card of one template: the element that holds its name and its buttons. */
async function card(name: string) {
  const title = await screen.findByText(name);
  const element = title.closest('[class*="cursor-pointer"]');
  if (!(element instanceof HTMLElement)) throw new Error(`no card around "${name}"`);
  return within(element);
}

/**
 * The trigger of the select that currently shows the given text. The dialog's selects carry no
 * accessible name (their labels point at ids no element has), so the shown value finds them.
 */
function selectShowing(scope: { getAllByRole: (role: string) => HTMLElement[] }, text: string) {
  const trigger = scope.getAllByRole('combobox').find((element) => element.textContent?.trim() === text);
  if (!trigger) throw new Error(`no select showing "${text}"`);
  return trigger;
}

async function chooseAction(user: ReturnType<typeof userEvent.setup>, templateName: string, action: string) {
  await user.click((await card(templateName)).getByRole('button', { name: 'Job template actions' }));
  await user.click(await screen.findByRole('menuitem', { name: action }));
}

// Radix Select drives its listbox with pointer capture and scrolls the chosen option into view;
// the test DOM implements neither.
beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
});

beforeEach(() => {
  serverTemplates = [template('tpl-1', 'deploy-web'), template('tpl-2', 'patch-fleet')];
  serverSupports = undefined;
  serverJobs = [job('job-1', 'tpl-1', 'successful')];
  // The earlier list also reads individual jobs. Both queries must be able to render the template.
  vi.mocked(ansibleJobsApi.listByOrganization).mockImplementation(() => Promise.resolve({ data: serverJobs }));
  vi.mocked(ansibleJobTemplatesApi.listByOrganization).mockImplementation(() =>
    Promise.resolve({ data: [...serverTemplates], meta: serverSupports && { supports: serverSupports } }));
  vi.mocked(ansibleJobTemplatesApi.get).mockImplementation((id) => {
    const found = serverTemplates.find((entry) => entry.id === id);
    return found ? Promise.resolve({ data: found }) : Promise.reject(new Error('not found'));
  });
  vi.mocked(ansibleJobsApi.listByOrganization).mockImplementation(() =>
    Promise.resolve({ data: [...serverJobs] }));
  vi.mocked(ansiblePlaybooksApi.listByOrganization).mockResolvedValue({
    data: [{
      ...named('pb-1', 'ansible-playbooks', 'site.yml'),
      relationships: { project: { data: { id: 'proj-1', type: 'projects' } } },
    }],
  });
  vi.mocked(ansibleInventoriesApi.list).mockResolvedValue({
    data: [named('inv-1', 'ansible-inventories', 'production')],
  });
  // An API without the launch-pools read, unless a test says otherwise.
  launchPools.forProject.mockReset();
  launchPools.forProject.mockRejectedValue(notFound());
  vi.mocked(ansibleCredentialsApi.list).mockResolvedValue({
    data: [named('cred-1', 'ansible-credentials', 'deploy-key')],
  });
  vi.mocked(organizationsApi.get).mockResolvedValue({ id: 'acme', name: 'acme', default_project_id: 'prj-default', created_at: '', updated_at: '' });
  vi.mocked(agentPoolsApi.list).mockResolvedValue({
    data: [{
      id: 'pool-1', name: 'edge-pool', organization_scoped: true, agent_count: 1, created_at: '',
      allowed_workspace_ids: [], allowed_project_ids: [], excluded_workspace_ids: [],
      kind: 'customer', keep_failed_jobs_for: 0, cpu_limit: '', memory_limit: '', limits_required: false, local_readthrough: true,
    }],
    meta: { pagination: { 'current-page': 1, 'page-size': 20, 'total-count': 1, 'prev-page': null, 'next-page': null, 'total-pages': 1 } },
  });
});

describe('JobTemplates: a return inside the stale window', () => {
  it.each([
    { action: 'Cancel job', before: 'pending', after: 'canceled', lastId: 'job-1' },
    { action: 'Relaunch', before: 'successful', after: 'pending', lastId: 'job-2' },
  ])('shows the current last run after $action from the job detail', async ({ action, before, after, lastId }) => {
    const user = userEvent.setup();
    const original = job('job-1', 'tpl-1', before);
    original.relationships = {
      ...original.relationships,
      playbook: { data: { id: 'pb-1', type: 'ansible-playbooks' } },
    };
    original.attributes = { ...original.attributes, name: 'Deploy web job', 'job-type': 'run' };
    const changed = { ...original, id: lastId, attributes: { ...original.attributes, status: after } };
    serverJobs = [original];
    vi.mocked(ansibleJobTemplatesApi.listByOrganization).mockImplementation(() => Promise.resolve({
      data: serverTemplates.map((entry) => ({
        ...entry,
        attributes: {
          ...entry.attributes,
          'recent-runs': entry.id === 'tpl-1' ? serverJobs.map(({ id, attributes }) => ({ id, ...attributes })) : [],
        },
      })),
    }));
    vi.mocked(ansiblePlaybooksApi.get).mockResolvedValue({ data: named('pb-1', 'ansible-playbooks', 'site.yml') });
    vi.mocked(ansibleJobsApi.get).mockImplementation((id) => Promise.resolve({ data: id === 'job-2' ? changed : original }));
    vi.mocked(ansibleJobsApi.getEvents).mockResolvedValue({ data: [] });
    vi.mocked(ansibleJobsApi.cancel).mockImplementation(() => {
      serverJobs = [changed];
      return Promise.resolve({ data: changed });
    });
    vi.mocked(ansibleJobsApi.relaunch).mockImplementation(() => {
      serverJobs = [changed, original];
      return Promise.resolve({ data: changed });
    });
    renderPage(cachingClient(), true);

    await user.click((await card('deploy-web')).getByRole('link', { name: new RegExp(before) }));
    await user.click(await screen.findByRole('button', { name: action }));
    if (lastId === 'job-2') {
      await waitFor(() => { expect(ansibleJobsApi.get).toHaveBeenCalledWith('job-2'); });
      await user.click(screen.getByRole('button', { name: 'Back' }));
      await screen.findByRole('heading', { name: 'Deploy web job' });
    }
    await user.click(screen.getByRole('button', { name: 'Back' }));

    expect(await screen.findByRole('link', { name: new RegExp(after) }))
      .toHaveAttribute('href', `/app/acme/ansible/jobs/${lastId}`);
  });

  it('links the template title to its details', async () => {
    renderPage(cachingClient());
    expect(await screen.findByRole('link', { name: 'deploy-web' }))
      .toHaveAttribute('href', '/app/acme/ansible/job-templates/tpl-1');
  });

  it('still lists the templates and their last run, without asking for them again', async () => {
    const client = cachingClient();
    const view = renderPage(client);
    expect((await card('deploy-web')).getByText('successful')).toBeInTheDocument();

    await remount(view, client);

    expect(screen.queryByText('No job templates found')).toBeNull();
    expect(screen.getByText('deploy-web')).toBeInTheDocument();
    expect(screen.getByText('patch-fleet')).toBeInTheDocument();
    expect((await card('deploy-web')).getByText('successful')).toBeInTheDocument();
    expect((await card('patch-fleet')).getByText('Never run')).toBeInTheDocument();
    expect(ansibleJobTemplatesApi.listByOrganization).toHaveBeenCalledTimes(1);
    expect(ansibleJobsApi.listByOrganization).toHaveBeenCalledTimes(1);
  });

  it('lists the templates after a launch and the Back button, with the launched job as the last run', async () => {
    const user = userEvent.setup();
    const client = cachingClient();
    // The template's own page is cached too, and a launch makes its "Recent Jobs" out of date.
    client.setQueryData(['jobTemplateDetail', 'tpl-2', 'acme'], { relatedJobs: [] });
    client.setQueryData(['jobTemplateDetail', 'tpl-1', 'acme'], { relatedJobs: [] });
    vi.mocked(ansibleJobTemplatesApi.launch).mockImplementation(() => {
      serverJobs = [job('job-2', 'tpl-2', 'pending'), ...serverJobs];
      return Promise.resolve({ data: serverJobs[0] });
    });
    renderPage(client);

    await user.click((await card('patch-fleet')).getByRole('button', { name: 'Launch' }));
    await screen.findByRole('heading', { name: 'Job page' });
    expect(ansibleJobTemplatesApi.launch).toHaveBeenCalledWith('tpl-2');

    await user.click(screen.getByRole('button', { name: 'Back' }));

    expect((await card('patch-fleet')).getByText('pending')).toBeInTheDocument();
    expect(screen.getByText('deploy-web')).toBeInTheDocument();
    expect(screen.queryByText('No job templates found')).toBeNull();
    // The launched template's page must fetch again when it is next opened; the other one is
    // none of this launch's business.
    expect(client.getQueryState(['jobTemplateDetail', 'tpl-2', 'acme'])?.isInvalidated).toBe(true);
    expect(client.getQueryState(['jobTemplateDetail', 'tpl-1', 'acme'])?.isInvalidated).toBe(false);
  });

  it('shows the job of a background launch, and still shows it after a return', async () => {
    const user = userEvent.setup();
    const client = cachingClient();
    client.setQueryData(['jobTemplateDetail', 'tpl-2', 'acme'], { relatedJobs: [] });
    vi.mocked(ansibleJobTemplatesApi.launch).mockImplementation(() => {
      serverJobs = [job('job-2', 'tpl-2', 'running'), ...serverJobs];
      return Promise.resolve({ data: serverJobs[0] });
    });
    const view = renderPage(client);

    await chooseAction(user, 'patch-fleet', 'Background Launch');

    await waitFor(async () => {
      expect((await card('patch-fleet')).getByText('running')).toBeInTheDocument();
    });
    expect(client.getQueryState(['jobTemplateDetail', 'tpl-2', 'acme'])?.isInvalidated).toBe(true);

    await remount(view, client);

    expect((await card('patch-fleet')).getByText('running')).toBeInTheDocument();
    expect((await card('deploy-web')).getByText('successful')).toBeInTheDocument();
  });

  it('keeps a template disabled from its menu disabled', async () => {
    const user = userEvent.setup();
    const client = cachingClient();
    vi.mocked(ansibleJobTemplatesApi.update).mockResolvedValue({ data: template('tpl-1', 'deploy-web', false) });
    const view = renderPage(client);

    await chooseAction(user, 'deploy-web', 'Disable');

    await waitFor(async () => {
      expect((await card('deploy-web')).getByText('Disabled')).toBeInTheDocument();
    });
    expect(ansibleJobTemplatesApi.update).toHaveBeenCalledWith('tpl-1', { enabled: false });

    await remount(view, client);

    expect((await card('deploy-web')).getByText('Disabled')).toBeInTheDocument();
    expect((await card('patch-fleet')).queryByText('Disabled')).toBeNull();
    expect(ansibleJobTemplatesApi.listByOrganization).toHaveBeenCalledTimes(1);
  });

  it('keeps a deleted failing template out of the list', async () => {
    const user = userEvent.setup();
    const client = cachingClient();
    serverJobs = [job('job-1', 'tpl-1', 'failed')];
    vi.mocked(ansibleJobTemplatesApi.delete).mockImplementation((id) => {
      serverTemplates = serverTemplates.filter((entry) => entry.id !== id);
      serverJobs = [];
      return Promise.resolve();
    });
    const view = renderPage(client);

    await chooseAction(user, 'deploy-web', 'Delete');
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      expect(screen.queryByText('deploy-web')).toBeNull();
    });
    expect(ansibleJobTemplatesApi.delete).toHaveBeenCalledWith('tpl-1');
    expect(screen.getByText('patch-fleet')).toBeInTheDocument();

    await remount(view, client);

    expect(screen.getByText('patch-fleet')).toBeInTheDocument();
    expect(screen.queryByText('deploy-web')).toBeNull();
    expect(ansibleJobTemplatesApi.listByOrganization).toHaveBeenCalledTimes(1);
  });

  it('keeps a created template listed', async () => {
    const user = userEvent.setup();
    const client = cachingClient();
    vi.mocked(ansibleJobTemplatesApi.create).mockResolvedValue({ data: template('tpl-3', 'rotate-certs') });
    const view = renderPage(client);

    await user.click(await screen.findByRole('button', { name: 'New Job Template' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.type(dialog.getByLabelText('Name *'), 'rotate-certs');
    await user.click(await dialog.findByRole('button', { name: 'site.yml' }));
    await user.click(selectShowing(dialog, 'Select an inventory'));
    await user.click(await screen.findByRole('option', { name: 'production' }));
    await user.click(dialog.getByRole('switch', { name: 'Privilege escalation (become)' }));
    await user.click(dialog.getByRole('button', { name: 'Create Template' }));

    await waitFor(() => {
      expect(ansibleJobTemplatesApi.create).toHaveBeenCalledTimes(1);
    });
    expect(vi.mocked(ansibleJobTemplatesApi.create).mock.calls[0]).toEqual([
      'acme',
      expect.objectContaining({ name: 'rotate-certs', playbook_id: 'pb-1', inventory_id: 'inv-1', become: true }),
    ]);
    expect(await screen.findByText('rotate-certs')).toBeInTheDocument();

    await remount(view, client);

    expect(screen.getByText('rotate-certs')).toBeInTheDocument();
    expect(screen.getByText('deploy-web')).toBeInTheDocument();
    expect(screen.getByText('patch-fleet')).toBeInTheDocument();
    expect(ansibleJobTemplatesApi.listByOrganization).toHaveBeenCalledTimes(1);
  });

  it('clears a credential the newly picked playbook\'s project may not use, and says so', async () => {
    const user = userEvent.setup();
    const inProject = (id: string, type: string, name: string, projectId: string) => ({
      ...named(id, type, name), relationships: { project: { data: { id: projectId, type: 'projects' } } },
    });
    vi.mocked(ansiblePlaybooksApi.listByOrganization).mockResolvedValue({
      data: [inProject('pb-1', 'ansible-playbooks', 'site.yml', 'prj-1'), inProject('pb-2', 'ansible-playbooks', 'other.yml', 'prj-2')],
    });
    vi.mocked(ansibleCredentialsApi.list).mockResolvedValue({
      data: [inProject('cred-1', 'ansible-credentials', 'deploy-key', 'prj-1')],
    });
    renderPage(cachingClient());

    await user.click(await screen.findByRole('button', { name: 'New Job Template' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.click(await dialog.findByRole('button', { name: 'site.yml' }));
    await user.click(selectShowing(dialog, 'None'));
    await user.click(await screen.findByRole('option', { name: 'deploy-key' }));
    expect(selectShowing(dialog, 'deploy-key')).toBeInTheDocument();
    await user.click(dialog.getByRole('button', { name: 'other.yml' }));

    expect(selectShowing(dialog, 'None')).toBeInTheDocument();
    expect(toast.info).toHaveBeenCalledWith(expect.stringContaining('credential was cleared'));
  });

  it('creates the template in the playbook\'s project, with its credentials and pools, for an inventory of another project', async () => {
    const user = userEvent.setup();
    const inProject = (id: string, type: string, name: string, projectId: string) => ({
      ...named(id, type, name), relationships: { project: { data: { id: projectId, type: 'projects' } } },
    });
    vi.mocked(ansiblePlaybooksApi.listByOrganization).mockResolvedValue({
      data: [inProject('pb-1', 'ansible-playbooks', 'site.yml', 'prj-1')],
    });
    vi.mocked(ansibleInventoriesApi.list).mockResolvedValue({
      data: [inProject('inv-2', 'ansible-inventories', 'staging', 'prj-2')],
    });
    vi.mocked(ansibleCredentialsApi.list).mockResolvedValue({
      data: [inProject('cred-1', 'ansible-credentials', 'deploy-key', 'prj-1'), inProject('cred-2', 'ansible-credentials', 'staging-key', 'prj-2')],
    });
    launchPools.forProject.mockResolvedValue(launchPoolsDoc([
      { id: 'pool-hosted', name: 'Hosted capacity', kind: 'hosted', default: true },
    ], 'hosted'));
    vi.mocked(ansibleJobTemplatesApi.create).mockResolvedValue({ data: template('tpl-3', 'rotate-certs') });
    renderPage(cachingClient());

    await user.click(await screen.findByRole('button', { name: 'New Job Template' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.type(dialog.getByLabelText('Name *'), 'rotate-certs');
    await user.click(await dialog.findByRole('button', { name: 'site.yml' }));
    await user.click(selectShowing(dialog, 'Select an inventory'));
    await user.click(await screen.findByRole('option', { name: 'staging' }));
    await waitFor(() => { expect(launchPools.forProject).toHaveBeenCalledWith('prj-1'); });
    expect(launchPools.forProject).not.toHaveBeenCalledWith('prj-2');

    // A job runs a playbook of its own project only, so the inventory's project decides nothing.
    await user.click(selectShowing(dialog, 'None'));
    expect(screen.queryByRole('option', { name: 'staging-key' })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('option', { name: 'deploy-key' }));
    await user.click(dialog.getByRole('button', { name: 'Create Template' }));
    await waitFor(() => {
      expect(ansibleJobTemplatesApi.create).toHaveBeenCalledWith('acme', expect.objectContaining({
        project_id: 'prj-1', inventory_id: 'inv-2', credential_ids: ['cred-1'],
      }));
    });
  });

  it('registers a repository file in the project whose credentials it offers', async () => {
    const user = userEvent.setup();
    const inProject = (id: string, type: string, name: string, projectId: string) => ({
      ...named(id, type, name), relationships: { project: { data: { id: projectId, type: 'projects' } } },
    });
    vi.mocked(ansiblePlaybooksApi.listByOrganization).mockResolvedValue({
      data: [inProject('pb-1', 'ansible-playbooks', 'site.yml', 'prj-1')],
    });
    vi.mocked(ansiblePlaybooksApi.findOrCreate).mockResolvedValue({ data: named('pb-9', 'ansible-playbooks', 'new.yml') });
    vi.mocked(ansibleCredentialsApi.list).mockResolvedValue({
      data: [inProject('cred-1', 'ansible-credentials', 'web-key', 'prj-1'), inProject('cred-2', 'ansible-credentials', 'default-key', 'prj-default')],
    });
    vi.mocked(ansibleJobTemplatesApi.create).mockResolvedValue({ data: template('tpl-3', 'rotate-certs') });
    renderPage(cachingClient());

    await user.click(await screen.findByRole('button', { name: 'New Job Template' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.type(dialog.getByLabelText('Name *'), 'rotate-certs');
    await user.click(await dialog.findByRole('button', { name: 'site.yml' }));
    await user.click(selectShowing(dialog, 'None'));
    await user.click(await screen.findByRole('option', { name: 'web-key' }));
    await user.click(dialog.getByRole('button', { name: 'a repository file' }));

    await user.click(selectShowing(dialog, 'None'));
    expect(screen.queryByRole('option', { name: 'web-key' })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('option', { name: 'default-key' }));
    await user.click(selectShowing(dialog, 'Select an inventory'));
    await user.click(await screen.findByRole('option', { name: 'production' }));
    await user.click(dialog.getByRole('button', { name: 'Create Template' }));

    await waitFor(() => {
      expect(ansibleJobTemplatesApi.create).toHaveBeenCalledWith('acme', expect.objectContaining({
        project_id: 'prj-default', playbook_id: 'pb-9', credential_ids: ['cred-2'],
      }));
    });
    expect(ansiblePlaybooksApi.findOrCreate).toHaveBeenCalledWith('acme', expect.objectContaining({ project_id: 'prj-default' }));
  });

  it('uses the project the API registered a repository file in when there is no default project', async () => {
    const user = userEvent.setup();
    vi.mocked(organizationsApi.get).mockRejectedValue(Object.assign(new Error('not found'), { status: 404 }));
    vi.mocked(ansiblePlaybooksApi.findOrCreate).mockResolvedValue({
      data: { ...named('pb-9', 'ansible-playbooks', 'new.yml'), relationships: { project: { data: { id: 'prj-first', type: 'projects' } } } },
    });
    vi.mocked(ansibleJobTemplatesApi.create).mockResolvedValue({ data: template('tpl-3', 'rotate-certs') });
    renderPage(cachingClient());

    await user.click(await screen.findByRole('button', { name: 'New Job Template' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.type(dialog.getByLabelText('Name *'), 'rotate-certs');
    await user.click(await dialog.findByRole('button', { name: 'a repository file' }));
    await user.click(selectShowing(dialog, 'Select an inventory'));
    await user.click(await screen.findByRole('option', { name: 'production' }));
    await user.click(dialog.getByRole('button', { name: 'Create Template' }));

    await waitFor(() => {
      expect(ansibleJobTemplatesApi.create).toHaveBeenCalledWith('acme', expect.objectContaining({ project_id: 'prj-first', playbook_id: 'pb-9' }));
    });
  });

  it('offers a retry when the form\'s options cannot be loaded', async () => {
    const user = userEvent.setup();
    vi.mocked(ansiblePlaybooksApi.listByOrganization).mockRejectedValueOnce(Object.assign(new Error('unavailable'), { status: 500 }));
    renderPage(cachingClient());

    await user.click(await screen.findByRole('button', { name: 'New Job Template' }));
    const dialog = within(await screen.findByRole('dialog'));
    const retry = await dialog.findByRole('button', { name: 'Try again' });
    expect(dialog.getByRole('button', { name: 'Create Template' })).toBeDisabled();
    await user.click(retry);

    expect(await dialog.findByRole('button', { name: 'site.yml' })).toBeInTheDocument();
    expect(dialog.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('does not register a repository file on options that could not be refreshed', async () => {
    const user = userEvent.setup();
    const client = cachingClient();
    renderPage(client);
    await user.click(await screen.findByRole('button', { name: 'New Job Template' }));
    const dialog = within(await screen.findByRole('dialog'));
    await dialog.findByRole('button', { name: 'site.yml' });
    const save = dialog.getByRole('button', { name: 'Create Template' });

    vi.mocked(organizationsApi.get).mockRejectedValueOnce(Object.assign(new Error('unavailable'), { status: 500 }));
    await client.invalidateQueries({ queryKey: ['jobTemplateDefaultProject'] });
    expect(await dialog.findByRole('alert')).toHaveTextContent('could not be loaded');
    await user.click(dialog.getByRole('button', { name: 'site.yml' }));
    expect(save).toBeEnabled();
    await user.click(dialog.getByRole('button', { name: 'a repository file' }));
    expect(save).toBeDisabled();

    await user.click(dialog.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(save).toBeEnabled());
    expect(dialog.queryByRole('alert')).toBeNull();
  });

  it('looks the default project up again when the dialog reopens', async () => {
    const user = userEvent.setup();
    renderPage(cachingClient());
    await user.click(await screen.findByRole('button', { name: 'New Job Template' }));
    await within(await screen.findByRole('dialog')).findByRole('button', { name: 'site.yml' });
    const lookups = vi.mocked(organizationsApi.get).mock.calls.length;
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await user.click(screen.getByRole('button', { name: 'New Job Template' }));
    await waitFor(() => expect(vi.mocked(organizationsApi.get).mock.calls.length).toBeGreaterThan(lookups));
  });

  // A repository-file draft with the default project's credential, reopened once that project is another.
  const reopenDraft = async (user: ReturnType<typeof userEvent.setup>) => {
    vi.mocked(ansibleCredentialsApi.list).mockResolvedValue({
      data: [{ ...named('cred-1', 'ansible-credentials', 'default-key'), relationships: { project: { data: { id: 'prj-default', type: 'projects' } } } }],
    });
    renderPage(cachingClient());
    await user.click(await screen.findByRole('button', { name: 'New Job Template' }));
    let dialog = within(await screen.findByRole('dialog'));
    await user.type(dialog.getByLabelText('Name *'), 'rotate-certs');
    await dialog.findByRole('button', { name: 'site.yml' });
    await user.click(dialog.getByRole('button', { name: 'a repository file' }));
    await user.click(selectShowing(dialog, 'None'));
    await user.click(await screen.findByRole('option', { name: 'default-key' }));
    await user.click(selectShowing(dialog, 'Select an inventory'));
    await user.click(await screen.findByRole('option', { name: 'production' }));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    vi.mocked(organizationsApi.get).mockResolvedValue({ id: 'acme', name: 'acme', default_project_id: 'prj-new', created_at: '', updated_at: '' });
    vi.mocked(ansiblePlaybooksApi.findOrCreate).mockClear().mockResolvedValue({ data: named('pb-9', 'ansible-playbooks', 'new.yml') });
    vi.mocked(ansibleJobTemplatesApi.create).mockClear().mockResolvedValue({ data: template('tpl-3', 'rotate-certs') });
    await user.click(screen.getByRole('button', { name: 'New Job Template' }));
    dialog = within(await screen.findByRole('dialog'));
    const save = dialog.getByRole('button', { name: 'Create Template' });
    await waitFor(() => expect(save).toBeEnabled());
    return { dialog, save };
  };

  it('does not save a draft with a credential its project may no longer use', async () => {
    const user = userEvent.setup();
    const { dialog, save } = await reopenDraft(user);
    await user.click(save);

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('credential was cleared')));
    expect(ansiblePlaybooksApi.findOrCreate).not.toHaveBeenCalled();
    expect(selectShowing(dialog, 'None')).toBeInTheDocument();
  });

  it('keeps the credential of a draft that has been made organization-wide meanwhile', async () => {
    const user = userEvent.setup();
    const { save } = await reopenDraft(user);
    vi.mocked(ansibleCredentialsApi.list).mockResolvedValue({ data: [named('cred-1', 'ansible-credentials', 'default-key')] });
    await user.click(save);

    await waitFor(() => expect(ansibleJobTemplatesApi.create).toHaveBeenCalledWith('acme', expect.objectContaining({ credential_ids: ['cred-1'] })));
  });

  it('takes no edits to a draft while it is being saved', async () => {
    const user = userEvent.setup();
    const { dialog, save } = await reopenDraft(user);
    let answer: (list: Awaited<ReturnType<typeof ansibleCredentialsApi.list>>) => void = () => {};
    vi.mocked(ansibleCredentialsApi.list).mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    await user.click(save);
    expect(dialog.getByLabelText('Name *')).toBeDisabled();
    expect(selectShowing(dialog, 'production')).toBeDisabled();

    answer({ data: [] });
    await waitFor(() => expect(dialog.getByLabelText('Name *')).toBeEnabled());
    expect(dialog.getByLabelText('Name *')).toHaveValue('rotate-certs');
  });

  it('keeps a draft whose credential could not be looked up again', async () => {
    const user = userEvent.setup();
    const { dialog, save } = await reopenDraft(user);
    vi.mocked(ansibleCredentialsApi.list).mockRejectedValueOnce(Object.assign(new Error('unavailable'), { status: 500 }));
    vi.mocked(toast.error).mockClear();
    await user.click(save);

    expect(await dialog.findByRole('alert')).toHaveTextContent('could not be loaded');
    expect(ansiblePlaybooksApi.findOrCreate).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalledWith(expect.stringContaining('credential was cleared'));
    expect(dialog.getByLabelText('Name *')).toHaveValue('rotate-certs');
  });

  // #914: each select of the create dialog is named by its label.
  it('names the create dialog selects by their labels', async () => {
    const user = userEvent.setup();
    renderPage(cachingClient());

    await user.click(await screen.findByRole('button', { name: 'New Job Template' }));
    const dialog = within(await screen.findByRole('dialog'));

    for (const name of ['Inventory *', 'Credential (Optional)', 'Verbosity']) {
      expect(dialog.getByRole('combobox', { name })).toBeInTheDocument();
    }
  });

  // #914: a repository-file selection registers a playbook, which the Playbooks page lists.
  it('refreshes the Playbooks page after a template is created', async () => {
    const user = userEvent.setup();
    const client = cachingClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    vi.mocked(ansibleJobTemplatesApi.create).mockResolvedValue({ data: template('tpl-3', 'rotate-certs') });
    renderPage(client);

    await user.click(await screen.findByRole('button', { name: 'New Job Template' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.type(dialog.getByLabelText('Name *'), 'rotate-certs');
    await user.click(await dialog.findByRole('button', { name: 'site.yml' }));
    await user.click(selectShowing(dialog, 'Select an inventory'));
    await user.click(await screen.findByRole('option', { name: 'production' }));
    await user.click(dialog.getByRole('button', { name: 'Create Template' }));

    await waitFor(() => {
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ['playbooks', 'acme'] });
    });
  });

  it('fills the create dialog pickers again, without asking for their options again', async () => {
    const user = userEvent.setup();
    const client = cachingClient();
    const view = renderPage(client);

    await user.click(await screen.findByRole('button', { name: 'New Job Template' }));
    await user.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: 'site.yml' }));
    await waitFor(() => { expect(agentPoolsApi.list).toHaveBeenCalledTimes(1); });

    await remount(view, client);
    await user.click(await screen.findByRole('button', { name: 'New Job Template' }));
    const dialog = within(await screen.findByRole('dialog'));

    await user.click(await dialog.findByRole('button', { name: 'site.yml' }));
    // Each select is opened and its option chosen, which also closes it for the next one. The
    // credential and agent pool selects start on their "none" entry, so that is what they show.
    await user.click(selectShowing(dialog, 'Select an inventory'));
    await user.click(await screen.findByRole('option', { name: 'production' }));
    await user.click(selectShowing(dialog, 'None'));
    await user.click(await screen.findByRole('option', { name: 'deploy-key' }));
    // Leaving the pool unset runs on Hosted capacity (one-launcher spec, AC28).
    await user.click(selectShowing(dialog, 'Hosted capacity'));
    expect(await screen.findByRole('option', { name: 'edge-pool' })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/built-in runner|runner pool/i);

    expect(ansiblePlaybooksApi.listByOrganization).toHaveBeenCalledTimes(1);
    expect(ansibleInventoriesApi.list).toHaveBeenCalledTimes(1);
    expect(ansibleCredentialsApi.list).toHaveBeenCalledTimes(1);
    expect(agentPoolsApi.list).toHaveBeenCalledTimes(1);
  });
});

// #1376, AC-12 and AC-13: the create dialog offers the template's job type, diff mode and their
// launch prompts, and names the project default pool, against an API that has them; against an
// older API it is the dialog it was.
describe('JobTemplates: job type and launch pools in the create dialog', () => {
  it('retries a refused pool read on an empty template list', async () => {
    const user = userEvent.setup();
    serverTemplates = [];
    const reason = "You don't have permission to launch Ansible jobs in this project";
    launchPools.forProject.mockRejectedValueOnce(Object.assign(new Error(reason), { status: 403 }))
      .mockResolvedValue(launchPoolsDoc([
        { id: 'pool-prod', name: 'production-agents', kind: 'customer', default: true },
      ], 'project'));
    renderPage(cachingClient());

    await user.click(await screen.findByRole('button', { name: 'New Job Template' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.click(await dialog.findByRole('button', { name: 'site.yml' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent(reason);
    expect(dialog.queryByRole('combobox', { name: 'Agent pool (optional)' })).toBeNull();
    expect(dialog.getByRole('button', { name: 'Create Template' })).toBeDisabled();
    expect(agentPoolsApi.list).not.toHaveBeenCalled();

    await user.click(dialog.getByRole('button', { name: 'Try again' }));
    expect(await dialog.findByRole('combobox', { name: 'Agent pool (optional)' })).toHaveTextContent('Project default (production-agents)');
  });

  it('keeps the pool picker and Create Template available after a failed refresh', async () => {
    const user = userEvent.setup();
    const client = cachingClient();
    launchPools.forProject.mockResolvedValueOnce(launchPoolsDoc([
      { id: 'pool-prod', name: 'production-agents', kind: 'customer', default: true },
    ], 'project')).mockRejectedValue(new Error('Connection lost'));
    renderPage(client);

    await user.click(await screen.findByRole('button', { name: 'New Job Template' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.click(await dialog.findByRole('button', { name: 'site.yml' }));
    expect(await dialog.findByRole('combobox', { name: 'Agent pool (optional)' })).toHaveTextContent('Project default (production-agents)');
    const refresh = client.refetchQueries({ queryKey: ['ansibleLaunchPools', 'project', 'proj-1'] }, { throwOnError: true });
    await waitFor(() => expect(refresh).rejects.toThrow('Connection lost'));

    expect(dialog.getByRole('combobox', { name: 'Agent pool (optional)' })).toHaveTextContent('Project default (production-agents)');
    expect(dialog.getByRole('button', { name: 'Create Template' })).toBeEnabled();
    expect(agentPoolsApi.list).not.toHaveBeenCalled();
  });

  it('sets job type, diff mode and both prompts, and names the project default pool', async () => {
    const user = userEvent.setup();
    serverTemplates = [checkTemplate('tpl-1', 'deploy-web')];
    launchPools.forProject.mockResolvedValue(launchPoolsDoc([
      { id: 'pool-prod', name: 'production-agents', kind: 'customer', default: true },
      { id: 'pool-build', name: 'build-agents', kind: 'customer', default: false },
      { id: 'pool-hosted', name: 'Hosted capacity', kind: 'hosted', default: false },
    ], 'project'));
    vi.mocked(ansibleJobTemplatesApi.create).mockResolvedValue({ data: checkTemplate('tpl-3', 'rotate-certs') });
    renderPage(cachingClient());

    await user.click(await screen.findByRole('button', { name: 'New Job Template' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.type(dialog.getByLabelText('Name *'), 'rotate-certs');
    await user.click(await dialog.findByRole('button', { name: 'site.yml' }));
    await user.click(selectShowing(dialog, 'Select an inventory'));
    await user.click(await screen.findByRole('option', { name: 'production' }));
    // The organization's pool list needs pool management, so an API with launch pools is not asked.
    expect(agentPoolsApi.list).not.toHaveBeenCalled();

    // Job type: Run and Check, Run by default, with its own launch prompt.
    const jobType = dialog.getByRole('combobox', { name: 'Job type' });
    expect(jobType).toHaveTextContent('Run');
    await user.click(jobType);
    expect((await screen.findAllByRole('option')).map((option) => option.textContent?.trim())).toEqual(['Run', 'Check']);
    await user.click(screen.getByRole('option', { name: 'Check' }));
    await user.click(dialog.getByRole('checkbox', { name: 'Prompt for job type on launch' }));

    // Diff mode: a switch, off by default, with its own launch prompt.
    const diffMode = dialog.getByRole('switch', { name: 'Diff mode' });
    expect(diffMode).not.toBeChecked();
    await user.click(diffMode);
    expect(dialog.getByRole('checkbox', { name: 'Prompt for diff mode on launch' })).not.toBeChecked();
    expect(dialog.getAllByText('Prompt on launch')).toHaveLength(2);

    // The pool: the project's default, named, and only the pools the project may use.
    const pool = dialog.getByRole('combobox', { name: 'Agent pool (optional)' });
    await waitFor(() => { expect(pool).toHaveTextContent('Project default (production-agents)'); });
    expect(launchPools.forProject).toHaveBeenCalledWith('proj-1');
    await user.click(pool);
    expect((await screen.findAllByRole('option')).map((option) => option.textContent?.trim())).toEqual([
      'Project default (production-agents)', 'Hosted capacity', 'build-agents',
    ]);
    expect(screen.queryByRole('option', { name: 'edge-pool' })).toBeNull();
    await user.click(screen.getByRole('option', { name: 'Project default (production-agents)' }));

    await user.click(dialog.getByRole('button', { name: 'Create Template' }));
    await waitFor(() => { expect(ansibleJobTemplatesApi.create).toHaveBeenCalledTimes(1); });
    expect(vi.mocked(ansibleJobTemplatesApi.create).mock.calls[0]).toEqual([
      'acme',
      expect.objectContaining({
        name: 'rotate-certs',
        // The pools shown are the project's, so the template is created in that project.
        project_id: 'proj-1',
        job_type: 'check',
        ask_job_type_on_launch: true,
        diff_mode: true,
        ask_diff_mode_on_launch: false,
      }),
    ]);
    expect(vi.mocked(ansibleJobTemplatesApi.create).mock.calls[0][1].agent_pool_id).toBeUndefined();
  });

  it('names hosted capacity as the project default when the project runs there', async () => {
    const user = userEvent.setup();
    serverTemplates = [checkTemplate('tpl-1', 'deploy-web')];
    launchPools.forProject.mockResolvedValue(launchPoolsDoc([
      { id: 'pool-hosted', name: 'Hosted capacity', kind: 'hosted', default: true },
    ], 'hosted'));
    renderPage(cachingClient());

    await user.click(await screen.findByRole('button', { name: 'New Job Template' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.click(await dialog.findByRole('button', { name: 'site.yml' }));

    const pool = dialog.getByRole('combobox', { name: 'Agent pool (optional)' });
    await waitFor(() => { expect(pool).toHaveTextContent('Project default (hosted capacity)'); });
    await user.click(pool);
    expect((await screen.findAllByRole('option')).map((option) => option.textContent?.trim())).toEqual([
      'Project default (hosted capacity)',
    ]);
  });

  it('shows the earlier dialog against an API without job types or launch pools', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleJobTemplatesApi.create).mockResolvedValue({ data: template('tpl-3', 'rotate-certs') });
    renderPage(cachingClient());

    await user.click(await screen.findByRole('button', { name: 'New Job Template' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.type(dialog.getByLabelText('Name *'), 'rotate-certs');
    await user.click(await dialog.findByRole('button', { name: 'site.yml' }));
    await user.click(selectShowing(dialog, 'Select an inventory'));
    await user.click(await screen.findByRole('option', { name: 'production' }));

    expect(dialog.getByRole('combobox', { name: 'Agent pool (optional)' })).toHaveTextContent('Hosted capacity');
    expect(dialog.queryByRole('combobox', { name: 'Job type' })).toBeNull();
    expect(dialog.queryByRole('switch', { name: 'Diff mode' })).toBeNull();
    expect(dialog.queryByText('Prompt on launch')).toBeNull();
    expect(document.body.textContent).not.toMatch(/project default/i);

    await user.click(dialog.getByRole('button', { name: 'Create Template' }));
    await waitFor(() => { expect(ansibleJobTemplatesApi.create).toHaveBeenCalledTimes(1); });
    const input = vi.mocked(ansibleJobTemplatesApi.create).mock.calls[0][1];
    for (const key of ['job_type', 'diff_mode', 'ask_job_type_on_launch', 'ask_diff_mode_on_launch']) {
      expect(input).not.toHaveProperty(key);
    }
    // The credentials the dialog offered are that project's.
    expect(input.project_id).toBe('proj-1');
  });
});

// #1118, AC-13 and AC-22: Launch asks for values exactly when the template prompts for one, and
// Background Launch never does. A template without the prompts launches as it did.
describe('JobTemplates: launch prompts', () => {
  const prompting = (attributes: Record<string, unknown> = {}): JsonApiResource => {
    const resource = checkTemplate('tpl-2', 'patch-fleet');
    return {
      ...resource,
      attributes: {
        ...resource.attributes,
        limit: 'web',
        tags: 'patch',
        'skip-tags': '',
        'ask-variables-on-launch': false,
        'ask-limit-on-launch': false,
        'ask-tags-on-launch': false,
        'ask-skip-tags-on-launch': false,
        ...attributes,
      },
    };
  };

  beforeEach(() => {
    vi.mocked(ansibleJobTemplatesApi.launch).mockReset();
    vi.mocked(ansibleJobTemplatesApi.launch).mockResolvedValue({ data: job('job-2', 'tpl-2', 'pending') });
    vi.mocked(ansibleJobTemplatesApi.create).mockReset();
  });

  it('launches at once when the template prompts for nothing', async () => {
    const user = userEvent.setup();
    serverTemplates = [prompting()];
    renderPage(cachingClient());

    await user.click((await card('patch-fleet')).getByRole('button', { name: 'Launch' }));

    await screen.findByRole('heading', { name: 'Job page' });
    expect(ansibleJobTemplatesApi.launch).toHaveBeenCalledWith('tpl-2');
  });

  it('keeps both launch controls disabled for a template with a pending background launch', async () => {
    const launch = vi.mocked(ansibleJobTemplatesApi.launch);
    launch.mockImplementation(() => new Promise(() => {}));
    const user = userEvent.setup();
    renderPage(cachingClient());
    await chooseAction(user, 'deploy-web', 'Background Launch');
    await chooseAction(user, 'patch-fleet', 'Background Launch');
    await chooseAction(user, 'deploy-web', 'Background Launch');
    expect(launch.mock.calls).toEqual([['tpl-1'], ['tpl-2']]);
    await user.keyboard('{Escape}');
    expect((await card('deploy-web')).getByRole('button', { name: 'Launch' })).toBeDisabled();
  });

  it.each([
    'ask-variables-on-launch', 'ask-limit-on-launch', 'ask-tags-on-launch', 'ask-skip-tags-on-launch',
    'ask-job-type-on-launch', 'ask-diff-mode-on-launch',
  ])('opens the launch dialog when the template has %s', async (flag) => {
    const user = userEvent.setup();
    serverTemplates = [prompting({ [flag]: true })];
    renderPage(cachingClient());

    await user.click((await card('patch-fleet')).getByRole('button', { name: 'Launch' }));

    expect(await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Launch Job' })).toBeEnabled();
    expect(ansibleJobTemplatesApi.launch).not.toHaveBeenCalled();
  });

  it('launches from the dialog with the prompted value and moves to the job', async () => {
    const user = userEvent.setup();
    serverTemplates = [prompting({ 'ask-tags-on-launch': true })];
    renderPage(cachingClient());

    await user.click((await card('patch-fleet')).getByRole('button', { name: 'Launch' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByLabelText(/^Limit/)).toHaveAttribute('readonly');
    const tags = dialog.getByLabelText(/^Tags/);
    await user.clear(tags);
    await user.type(tags, 'reboot');
    await user.click(dialog.getByRole('button', { name: 'Launch Job' }));

    await screen.findByRole('heading', { name: 'Job page' });
    const [id, overrides] = vi.mocked(ansibleJobTemplatesApi.launch).mock.calls[0];
    expect(id).toBe('tpl-2');
    expect(overrides?.tags).toBe('reboot');
    expect(overrides?.limit).toBeUndefined();
  });

  it('launches in the background with the template\'s values, whatever it prompts for', async () => {
    const user = userEvent.setup();
    serverTemplates = [prompting({ 'ask-limit-on-launch': true })];
    renderPage(cachingClient());

    await chooseAction(user, 'patch-fleet', 'Background Launch');

    await waitFor(() => { expect(ansibleJobTemplatesApi.launch).toHaveBeenCalledWith('tpl-2'); });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('launches a template without the prompts at once, also one that prompts for the job type', async () => {
    const user = userEvent.setup();
    const earlier = checkTemplate('tpl-2', 'patch-fleet');
    serverTemplates = [{ ...earlier, attributes: { ...earlier.attributes, 'ask-job-type-on-launch': true } }];
    renderPage(cachingClient());

    await user.click((await card('patch-fleet')).getByRole('button', { name: 'Launch' }));

    await screen.findByRole('heading', { name: 'Job page' });
    expect(ansibleJobTemplatesApi.launch).toHaveBeenCalledWith('tpl-2');
  });

  it.each([
    ['sets the four prompts of a new template', () => [prompting()], ['launch-prompts'], true],
    ['sets the prompts of the first template', () => [], ['launch-prompts'], true],
    ['offers no prompts against an API without them', () => [checkTemplate('tpl-2', 'patch-fleet')], undefined, false],
    ['offers no prompts for the first template against an API without them', () => [], undefined, false],
    ['offers no prompts against an API that names only other features', () => [], ['something-else'], false],
  ])('%s', async (_name, existing, supports, supported) => {
    const user = userEvent.setup();
    serverTemplates = existing();
    serverSupports = supports;
    vi.mocked(ansibleJobTemplatesApi.create).mockResolvedValue({ data: template('tpl-3', 'rotate-certs') });
    renderPage(cachingClient());

    await user.click(await screen.findByRole('button', { name: 'New Job Template' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.type(dialog.getByLabelText('Name *'), 'rotate-certs');
    await user.click(await dialog.findByRole('button', { name: 'site.yml' }));
    await user.click(selectShowing(dialog, 'Select an inventory'));
    await user.click(await screen.findByRole('option', { name: 'production' }));
    if (supported) {
      for (const field of ['variables', 'limit', 'tags', 'skip tags']) {
        expect(dialog.getByRole('checkbox', { name: `Prompt for ${field} on launch` })).not.toBeChecked();
      }
      await user.click(dialog.getByRole('checkbox', { name: 'Prompt for limit on launch' }));
    } else {
      expect(dialog.queryByRole('checkbox', { name: 'Prompt for limit on launch' })).toBeNull();
    }
    await user.click(dialog.getByRole('button', { name: 'Create Template' }));

    await waitFor(() => { expect(ansibleJobTemplatesApi.create).toHaveBeenCalledTimes(1); });
    const input = vi.mocked(ansibleJobTemplatesApi.create).mock.calls[0][1];
    if (supported) {
      expect(input).toEqual(expect.objectContaining({
        ask_variables_on_launch: false, ask_limit_on_launch: true, ask_tags_on_launch: false, ask_skip_tags_on_launch: false,
      }));
    } else {
      expect(input).not.toHaveProperty('ask_limit_on_launch');
    }
    // An API that names only the prompts takes no playbook source, and refuses the attribute.
    expect(input).not.toHaveProperty('ask_source_mode_on_launch');
  });

  it('sets the playbook source prompt of a new template against an API that names it (#725)', async () => {
    const user = userEvent.setup();
    serverTemplates = [];
    serverSupports = ['launch-prompts', 'launch-source-mode'];
    vi.mocked(ansibleJobTemplatesApi.create).mockResolvedValue({ data: template('tpl-3', 'rotate-certs') });
    renderPage(cachingClient());

    await user.click(await screen.findByRole('button', { name: 'New Job Template' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.type(dialog.getByLabelText('Name *'), 'rotate-certs');
    await user.click(await dialog.findByRole('button', { name: 'site.yml' }));
    await user.click(selectShowing(dialog, 'Select an inventory'));
    await user.click(await screen.findByRole('option', { name: 'production' }));
    await user.click(dialog.getByRole('checkbox', { name: 'Prompt for playbook source on launch' }));
    await user.click(dialog.getByRole('button', { name: 'Create Template' }));

    await waitFor(() => { expect(ansibleJobTemplatesApi.create).toHaveBeenCalledTimes(1); });
    expect(vi.mocked(ansibleJobTemplatesApi.create).mock.calls[0][1])
      .toEqual(expect.objectContaining({ ask_source_mode_on_launch: true, ask_limit_on_launch: false }));
  });

  it('refuses malformed forks text in the create dialog without saving as 0 (#1607)', async () => {
    const user = userEvent.setup();
    serverTemplates = [];
    renderPage(cachingClient());

    await user.click(await screen.findByRole('button', { name: 'New Job Template' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.type(dialog.getByLabelText('Name *'), 'rotate-certs');
    await user.click(await dialog.findByRole('button', { name: 'site.yml' }));
    await user.click(selectShowing(dialog, 'Select an inventory'));
    await user.click(await screen.findByRole('option', { name: 'production' }));

    const forksInput = dialog.getByLabelText(/^Forks/);
    await user.type(forksInput, '1e');
    await user.click(dialog.getByRole('button', { name: 'Create Template' }));

    expect(forksInput).toHaveValue('1e');
    expect(forksInput).toHaveAttribute('aria-invalid', 'true');
    expect(dialog.getByRole('alert')).toHaveTextContent(/whole number/i);
    expect(ansibleJobTemplatesApi.create).not.toHaveBeenCalled();
  });
});

it('displays the latest aggregated run and hides history when the API withholds it', async () => {
  const withRun = template('summary', 'Sliced deploy');
  withRun.attributes['recent-runs'] = [{ id: 'first-slice', status: 'failed', 'created-at': '2026-03-01T10:00:00Z', 'job-count': 2 }];
  const hidden = template('hidden', 'Restricted deploy');
  hidden.attributes['recent-runs'] = null;
  vi.mocked(ansibleJobTemplatesApi.listByOrganization).mockResolvedValue({ data: [withRun, hidden] });
  vi.mocked(ansibleJobsApi.listByOrganization).mockClear().mockResolvedValue({
    data: [job('last-slice', 'summary', 'successful')],
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  renderPage(client);
  expect(await screen.findByRole('link', { name: /failed/i })).toHaveAttribute('href', '/app/acme/ansible/jobs/first-slice');
  expect(screen.getByText('Run history unavailable')).toBeVisible();
  expect(ansibleJobsApi.listByOrganization).not.toHaveBeenCalled();
});

it('uses the combined run status and links to the failed slice', async () => {
  serverTemplates[0].attributes['recent-runs'] = [{
    id: 'job-1', status: 'failed', 'created-at': '2026-12-01T10:00:00Z',
    'job-count': 2, 'failed-job-id': 'job-2',
  }];
  renderPage(cachingClient());
  const templateCard = await card('deploy-web');
  expect(templateCard.queryByText('successful')).not.toBeInTheDocument();
  expect(templateCard.getByRole('link', { name: /failed/i })).toHaveAttribute('href', '/app/acme/ansible/jobs/job-2');
});

it('hides New Job Template for template managers without organization Ansible management', async () => {
  permissions.canManageAnsible = false;
  try {
    renderPage(cachingClient());
    const templateCard = await card('deploy-web');
    expect(screen.queryByRole('button', { name: 'New Job Template' })).not.toBeInTheDocument();
    await userEvent.click(templateCard.getByRole('button', { name: 'Job template actions' }));
    expect(await screen.findByRole('menuitem', { name: 'Edit' })).toBeVisible();
  } finally {
    permissions.canManageAnsible = true;
  }
});
