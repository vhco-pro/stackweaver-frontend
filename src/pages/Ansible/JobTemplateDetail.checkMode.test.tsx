// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Pins the job template page's job type, diff mode and launch prompts against both API versions
// (#1376, AC-12, AC-13).
//
// Against an API whose template reads carry `job-type`, the execution card shows the template's job
// type, diff mode and both prompts, the edit dialog sets them, and the launch dialog lets the user
// change a value only when its prompt is on, sending it only when it differs from the template's.
// The edit dialog's pool select reads the project's launch pools. Against an older API, whose
// template reads lack `job-type` and whose launch-pools read answers 404, the page is the one it
// was and a launch never sends `job-type` or `diff-mode`.
//
// The API layer is real here and only the HTTP client is replaced, so the assertions read the
// request bodies the page sends.

import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { agentPoolsApi } from '@/api/client';
import JobTemplateDetail from './JobTemplateDetail';

// The HTTP client the real API layer calls. Its methods are plain mocks, so they are read
// unbound below.
const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() }));

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>();
  return {
    ...actual,
    apiClient: http,
    variableSetsApi: { listByJobTemplate: vi.fn().mockResolvedValue([]), get: vi.fn() },
    agentPoolsApi: { list: vi.fn() },
  };
});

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
vi.mock('@/components/ansible/PlaybookSourcePicker', () => ({ PlaybookSourcePicker: () => null }));
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({ canManageJobTemplates: true, canExecuteJobs: true }),
}));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

type Attributes = Record<string, unknown>;

/** The template as the API reads it; `extra` adds or replaces attributes. */
function templateResource(extra: Attributes = {}) {
  return {
    id: 'tpl-1',
    type: 'ansible-job-templates',
    attributes: {
      name: 'deploy-web',
      enabled: true,
      verbosity: 0,
      forks: 5,
      limit: '',
      tags: '',
      'skip-tags': '',
      'created-at': '2026-12-01T10:00:00Z',
      'updated-at': '2026-12-01T10:00:00Z',
      ...extra,
    },
    relationships: {
      project: { data: { id: 'proj-1', type: 'projects' } },
      playbook: { data: { id: 'pb-1', type: 'ansible-playbooks' } },
      inventory: { data: { id: 'inv-1', type: 'ansible-inventories' } },
    },
  };
}

/** The attributes an API with job types adds to every template read. */
const jobTypeAttributes = (jobType: string, diffMode: boolean, askJobType: boolean, askDiffMode: boolean) => ({
  'job-type': jobType,
  'diff-mode': diffMode,
  'ask-job-type-on-launch': askJobType,
  'ask-diff-mode-on-launch': askDiffMode,
});

const launchPoolsDoc = {
  data: [
    { id: 'pool-build', type: 'ansible-launch-pools', attributes: { name: 'build-agents', kind: 'customer', default: false } },
    { id: 'pool-prod', type: 'ansible-launch-pools', attributes: { name: 'production-agents', kind: 'customer', default: true } },
    { id: 'pool-hosted', type: 'ansible-launch-pools', attributes: { name: 'Hosted capacity', kind: 'hosted', default: false } },
  ],
  meta: {
    'default-source': 'project',
    pagination: { 'current-page': 1, 'next-page': null, 'prev-page': null, 'page-size': 3, 'total-count': 3, 'total-pages': 1 },
  },
};

const notFound = () => Object.assign(new Error('Not Found'), { status: 404 });
const emptyList = { data: [], meta: { pagination: { 'current-page': 1, 'next-page': null } } };

/** Serves the page's reads: the template given, and the launch pools or a 404 for an older API. */
function serve(
  template: ReturnType<typeof templateResource> | string,
  launchPools: 'present' | 'absent' | 'retry' | 'refresh-error',
  effective: Attributes = {},
) {
  const templateBody = typeof template === 'string' ? template : JSON.stringify({ data: template });
  let poolReads = 0;
  http.get.mockImplementation((endpoint: string, parse: (text: string) => unknown = JSON.parse) => {
    const path = endpoint.split('?')[0];
    if (path === '/ansible/job-templates/tpl-1') return Promise.resolve(parse(templateBody));
    if (path === '/ansible/job-templates/tpl-1/effective-settings') {
      return Promise.resolve({ data: { id: 'tpl-1', type: 'effective-settings', attributes: effective } });
    }
    if (path === '/projects/proj-1/ansible/launch-pools') {
      poolReads += 1;
      if (launchPools === 'absent') return Promise.reject(notFound());
      if ((launchPools === 'retry' && poolReads === 1) || (launchPools === 'refresh-error' && poolReads > 1)) {
        return Promise.reject(Object.assign(new Error('Internal Server Error'), { status: 500 }));
      }
      return Promise.resolve(launchPoolsDoc);
    }
    if (path === '/organizations/acme/ansible/inventories') {
      return Promise.resolve({ ...emptyList, data: [{ id: 'inv-1', type: 'ansible-inventories', attributes: { name: 'production' } }] });
    }
    if (path === '/ansible/job-templates/tpl-1/vars') return Promise.resolve({ data: [] });
    if (path.startsWith('/organizations/acme/')) return Promise.resolve(emptyList);
    return Promise.reject(notFound());
  });
  http.patch.mockResolvedValue({ data: template });
  http.post.mockResolvedValue({
    data: { id: 'job-9', type: 'ansible-jobs', attributes: { name: 'deploy-web', status: 'pending' } },
  });
}

/** The attributes of the one request the client sent to an endpoint, as they go on the wire. */
function sentAttributes(method: 'post' | 'patch', endpoint: string): Attributes {
  const call = http[method].mock.calls.find(([url]) => url === endpoint);
  if (!call) throw new Error(`no ${method} to ${endpoint}`);
  const body = JSON.parse(JSON.stringify(call[1] ?? {})) as { data?: { attributes?: Attributes } };
  return body.data?.attributes ?? {};
}

function renderPage(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/ansible/job-templates/tpl-1']}>
        <Routes>
          <Route path="/app/:orgName/ansible/job-templates/:templateId" element={<JobTemplateDetail />} />
          <Route path="/app/:orgName/ansible/jobs/:jobId" element={<h1>Job page</h1>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** The value shown beside a label on the execution card. */
/** The row of a setting in the Settings tab's table. */
async function cardValue(label: string) {
  const term = await within(await screen.findByTestId('settings-section')).findByText(label);
  return term.parentElement;
}

async function openDialog(user: ReturnType<typeof userEvent.setup>, button: string) {
  await user.click(await screen.findByRole('button', { name: button }));
  return within(await screen.findByRole('dialog'));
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
  http.get.mockReset();
  http.post.mockReset();
  http.patch.mockReset();
  vi.mocked(agentPoolsApi.list).mockReset();
  vi.mocked(agentPoolsApi.list).mockResolvedValue({ data: [{ id: 'pool-org', name: 'edge-pool' }] } as never);
});

describe('JobTemplateDetail against an API with job types and launch pools', () => {
  it('names the stored pool after access is revoked and leaves it alone on an unrelated edit', async () => {
    const user = userEvent.setup();
    const template = templateResource(jobTypeAttributes('run', false, false, false));
    const storedTemplate = {
      ...template,
      relationships: {
        ...template.relationships,
        'agent-pool': { data: { id: 'pool-revoked', type: 'agent-pools' } },
      },
    };
    serve(storedTemplate, 'present', {
      'agent-pool-id': { value: 'pool-revoked', level: 'job-template', name: 'restricted-agents' },
    });
    renderPage();

    expect(await within(await screen.findByTestId('identity-card')).findByText('restricted-agents')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Settings/ }));
    expect(await cardValue('Runs on')).toHaveTextContent('restricted-agents');

    const dialog = await openDialog(user, 'Edit');
    const pool = dialog.getByRole('combobox', { name: 'Agent pool (optional)' });
    expect(pool).toHaveTextContent('restricted-agents (unavailable)');
    await user.click(pool);
    expect(screen.getByRole('option', { name: 'restricted-agents (unavailable)' })).toHaveAttribute('aria-disabled', 'true');
    await user.keyboard('{Escape}');
    await user.type(dialog.getByLabelText('Name'), '-edited');
    await user.click(dialog.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => { expect(http.patch).toHaveBeenCalled(); });
    expect(sentAttributes('patch', '/ansible/job-templates/tpl-1')).toEqual({ name: 'deploy-web-edited' });
    expect(http.patch.mock.calls[0][1]).not.toHaveProperty('data.relationships');
    expect(agentPoolsApi.list).not.toHaveBeenCalled();
  });

  it('offers a retry when the edit dialog cannot load the launch pools', async () => {
    const user = userEvent.setup();
    serve(templateResource(jobTypeAttributes('run', false, false, false)), 'retry');
    renderPage();

    const dialog = await openDialog(user, 'Edit');
    expect(await dialog.findByRole('alert')).toHaveTextContent('Internal Server Error');
    expect(dialog.queryByRole('combobox', { name: 'Agent pool (optional)' })).toBeNull();
    expect(agentPoolsApi.list).not.toHaveBeenCalled();

    await user.click(dialog.getByRole('button', { name: 'Try again' }));
    expect(await dialog.findByRole('combobox', { name: 'Agent pool (optional)' })).toHaveTextContent('Project default (production-agents)');
  });

  it('keeps a changed pool and Save Changes available after a failed refresh', async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    serve(templateResource(jobTypeAttributes('run', false, false, false)), 'refresh-error');
    renderPage(client);

    const dialog = await openDialog(user, 'Edit');
    await user.click(await dialog.findByRole('combobox', { name: 'Agent pool (optional)' }));
    await user.click(await screen.findByRole('option', { name: 'build-agents' }));
    const refresh = client.refetchQueries({ queryKey: ['ansibleLaunchPools', 'project', 'proj-1'] }, { throwOnError: true });
    await waitFor(() => expect(refresh).rejects.toThrow('Internal Server Error'));

    expect(dialog.getByRole('combobox', { name: 'Agent pool (optional)' })).toHaveTextContent('build-agents');
    expect(dialog.getByRole('button', { name: 'Save Changes' })).toBeEnabled();
    expect(agentPoolsApi.list).not.toHaveBeenCalled();
  });

  it('shows the job type, diff mode and both prompts in the settings', async () => {
    const user = userEvent.setup();
    serve(templateResource(jobTypeAttributes('check', true, true, false)), 'present');
    renderPage();

    // The overview's launch options mark a check template.
    expect(within(await screen.findByTestId('identity-card')).getByText('Job type')).toBeInTheDocument();
    await user.click(await screen.findByRole('tab', { name: /Settings/ }));
    expect(await cardValue('Job type')).toHaveTextContent('Check');
    expect(await cardValue('Diff mode')).toHaveTextContent('on');
    expect(await cardValue('Prompt for job type on launch')).toHaveTextContent('yes');
    expect(await cardValue('Prompt for diff mode on launch')).toHaveTextContent('no');
  });

  it('edits the job type, diff mode and prompts, and offers the project default pool', async () => {
    const user = userEvent.setup();
    serve(templateResource(jobTypeAttributes('check', true, true, false)), 'present');
    renderPage();

    const dialog = await openDialog(user, 'Edit');
    const jobType = dialog.getByRole('combobox', { name: 'Job type' });
    expect(jobType).toHaveTextContent('Check');
    expect(dialog.getByRole('switch', { name: 'Diff mode' })).toBeChecked();
    expect(dialog.getByRole('checkbox', { name: 'Prompt for job type on launch' })).toBeChecked();
    expect(dialog.getByRole('checkbox', { name: 'Prompt for diff mode on launch' })).not.toBeChecked();
    expect(dialog.getAllByText('Prompt on launch')).toHaveLength(2);

    await user.click(jobType);
    expect((await screen.findAllByRole('option')).map((option) => option.textContent?.trim())).toEqual(['Run', 'Check']);
    await user.click(screen.getByRole('option', { name: 'Run' }));
    await user.click(dialog.getByRole('checkbox', { name: 'Prompt for diff mode on launch' }));

    const pool = dialog.getByRole('combobox', { name: 'Agent pool (optional)' });
    await waitFor(() => { expect(pool).toHaveTextContent('Project default (production-agents)'); });
    await user.click(pool);
    expect((await screen.findAllByRole('option')).map((option) => option.textContent?.trim())).toEqual([
      'Project default (production-agents)', 'Hosted capacity', 'build-agents',
    ]);
    expect(screen.queryByRole('option', { name: 'edge-pool' })).toBeNull();
    // The organization's pool list needs pool management, so an API with launch pools is not asked.
    expect(agentPoolsApi.list).not.toHaveBeenCalled();
    await user.click(screen.getByRole('option', { name: 'Project default (production-agents)' }));

    await user.click(dialog.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => { expect(http.patch).toHaveBeenCalled(); });
    expect(sentAttributes('patch', '/ansible/job-templates/tpl-1')).toEqual({
      'job-type': 'run',
      'ask-diff-mode-on-launch': true,
    });
  });

  it('shows the template values read-only on a launch whose prompts are off, and sends them as shown', async () => {
    const user = userEvent.setup();
    serve(templateResource(jobTypeAttributes('check', true, false, false)), 'present');
    renderPage();

    const dialog = await openDialog(user, 'Launch');
    const jobType = dialog.getByRole('combobox', { name: 'Job type' });
    expect(jobType).toHaveTextContent('Check');
    expect(jobType).toBeDisabled();
    const diffMode = dialog.getByRole('switch', { name: 'Diff mode' });
    expect(diffMode).toBeChecked();
    expect(diffMode).toBeDisabled();

    await user.click(dialog.getByRole('button', { name: 'Launch Job' }));
    await screen.findByRole('heading', { name: 'Job page' });
    // The launch carries what the dialog showed, so a template changed since the page loaded is
    // refused by the API instead of launched as something the dialog did not show.
    expect(sentAttributes('post', '/ansible/job-templates/tpl-1/launch')).toEqual(expect.objectContaining({
      'job-type': 'check',
      'diff-mode': true,
    }));
  });

  it('lets a launch change the job type and diff mode when their prompts are on', async () => {
    const user = userEvent.setup();
    serve(templateResource(jobTypeAttributes('run', false, true, true)), 'present');
    renderPage();

    const dialog = await openDialog(user, 'Launch');
    const jobType = dialog.getByRole('combobox', { name: 'Job type' });
    expect(jobType).toHaveTextContent('Run');
    expect(jobType).toBeEnabled();
    const diffMode = dialog.getByRole('switch', { name: 'Diff mode' });
    expect(diffMode).not.toBeChecked();
    expect(diffMode).toBeEnabled();

    await user.click(jobType);
    await user.click(await screen.findByRole('option', { name: 'Check' }));
    await user.click(diffMode);
    await user.click(dialog.getByRole('button', { name: 'Launch Job' }));
    await screen.findByRole('heading', { name: 'Job page' });
    expect(sentAttributes('post', '/ansible/job-templates/tpl-1/launch')).toEqual(expect.objectContaining({
      'job-type': 'check',
      'diff-mode': true,
    }));
  });

  it('sends the template values as shown on a prompted launch that keeps them', async () => {
    const user = userEvent.setup();
    serve(templateResource(jobTypeAttributes('run', false, true, true)), 'present');
    renderPage();

    const dialog = await openDialog(user, 'Launch');
    await user.click(dialog.getByRole('button', { name: 'Launch Job' }));
    await screen.findByRole('heading', { name: 'Job page' });
    expect(sentAttributes('post', '/ansible/job-templates/tpl-1/launch')).toEqual(expect.objectContaining({
      'job-type': 'run',
      'diff-mode': false,
    }));
  });

  it.each(['untouched prefill', 'adjacent integer edit'] as const)('launches with exact extra vars after %s', async (edit) => {
    const user = userEvent.setup();
    const stored = '{"nested":{"values":[9007199254740993,1.0,0.1234567890123456789,0.00001230,"9007199254740993",null,true]}}';
    const template = templateResource({
      ...jobTypeAttributes('run', false, false, false),
      'ask-variables-on-launch': true,
      'extra-vars': 'template extra vars fixture',
    });
    serve(JSON.stringify({ data: template }).replace('"template extra vars fixture"', stored), 'present');
    renderPage();

    const dialog = await openDialog(user, 'Launch');
    const variables = dialog.getByRole<HTMLTextAreaElement>('textbox', { name: /^Extra Variables/ });
    expect(variables.value.replace(/\s/g, '')).toBe(stored);
    const edited = stored.replace('[9007199254740993', '[9007199254740992');
    if (edit === 'adjacent integer edit') {
      await user.clear(variables);
      await user.paste(edited);
    }
    await user.click(dialog.getByRole('button', { name: 'Launch Job' }));
    await screen.findByRole('heading', { name: 'Job page' });

    const launch = http.post.mock.calls.find(([url]) => url === '/ansible/job-templates/tpl-1/launch');
    expect(launch).toBeDefined();
    const body = JSON.stringify(launch?.[1]);
    if (edit === 'adjacent integer edit') {
      expect(body).toContain(`"extra-vars":${edited}`);
    } else {
      expect(body).not.toContain('"extra-vars"');
    }
  });
});

describe('JobTemplateDetail against an API without job types or launch pools', () => {
  it('shows the earlier card, edit dialog and launch dialog, and sends no job type or diff mode', async () => {
    const user = userEvent.setup();
    serve(templateResource(), 'absent');
    renderPage();

    expect(within(await screen.findByTestId('identity-card')).queryByText('Job type')).toBeNull();
    await user.click(await screen.findByRole('tab', { name: /Settings/ }));
    // Diff mode was a template setting before job types, so it shows; the job type and prompts do not.
    expect(await cardValue('Diff mode')).toHaveTextContent('off');
    expect(screen.queryByText('Job type')).toBeNull();
    expect(screen.queryByText(/Prompt for .* on launch/)).toBeNull();

    const edit = await openDialog(user, 'Edit');
    const pool = edit.getByRole('combobox', { name: 'Agent pool (optional)' });
    expect(pool).toHaveTextContent('Hosted capacity');
    expect(edit.queryByRole('combobox', { name: 'Job type' })).toBeNull();
    expect(edit.queryByRole('switch', { name: 'Diff mode' })).toBeNull();
    expect(edit.queryByText('Prompt on launch')).toBeNull();
    await user.click(pool);
    expect(await screen.findByRole('option', { name: 'edge-pool' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Hosted capacity' })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/project default/i);
    await user.click(screen.getByRole('option', { name: 'Hosted capacity' }));
    await user.click(edit.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => { expect(http.patch).toHaveBeenCalled(); });
    const saved = sentAttributes('patch', '/ansible/job-templates/tpl-1');
    for (const key of ['job-type', 'diff-mode', 'ask-job-type-on-launch', 'ask-diff-mode-on-launch']) {
      expect(saved).not.toHaveProperty(key);
    }
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });

    const launch = await openDialog(user, 'Launch');
    expect(launch.queryByRole('combobox', { name: 'Job type' })).toBeNull();
    expect(launch.queryByRole('switch', { name: 'Diff mode' })).toBeNull();
    await user.click(launch.getByRole('button', { name: 'Launch Job' }));
    await screen.findByRole('heading', { name: 'Job page' });
    const attributes = sentAttributes('post', '/ansible/job-templates/tpl-1/launch');
    expect(attributes).not.toHaveProperty('job-type');
    expect(attributes).not.toHaveProperty('diff-mode');
    // The page asked whether the API has launch pools; the 404 is what kept the earlier dialogs.
    expect(http.get).toHaveBeenCalledWith('/projects/proj-1/ansible/launch-pools');
  });
});
