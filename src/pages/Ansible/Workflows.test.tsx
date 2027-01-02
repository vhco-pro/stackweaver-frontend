// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The workflows page (#1118, AC-22): Edit changes a workflow and whether it prompts for variables,
// Launch asks for variables exactly when it does, and the options that did nothing are gone.
//
// The API layer is real here and only the HTTP client is replaced, so the assertions read the
// request bodies the page sends. The page needs no signal of what the API supports, so every body
// must hold only what the API before the launch prompts reads.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { draftOf, setDraft } from '@/components/ansible/workflow-editor/drafts';
import { toast } from '@/lib/toast';
import Workflows from './Workflows';

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() }));
const listProjects = vi.hoisted(() => vi.fn());
const getOrganization = vi.hoisted(() => vi.fn());
const permissions = vi.hoisted(() => ({ canManageAnsible: true, canManageJobTemplates: true, canExecuteJobs: true }));

vi.mock('@/api/client', () => ({
  apiClient: http,
  projectsApi: { listAll: listProjects, getById: vi.fn().mockResolvedValue({}) },
  organizationsApi: { get: getOrganization },
}));
vi.mock('@/contexts/OrganizationContext', () => ({ useOrganization: () => ({ currentOrg: null }) }));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => permissions }));
vi.mock('@/components/ansible/WorkflowRunsDialog', () => ({
  WorkflowRunsDialog: ({ workflowName }: { workflowName: string }) => <div data-testid="runs">{workflowName}</div>,
}));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

type Attributes = Record<string, unknown>;

/** What the API before the launch prompts reads from a workflow it creates or updates. */
const EARLIER_ATTRIBUTES = [
  'name', 'description', 'allow-simultaneous', 'ask-variables-on-launch', 'ask-inventory-on-launch',
  'ask-limit-on-launch', 'extra-vars', 'limit', 'survey-enabled',
];

function workflow(attributes: Attributes = {}) {
  return {
    id: 'wf-1',
    type: 'ansible-workflows',
    attributes: {
      name: 'nightly-flow',
      description: 'patch, then verify',
      'allow-simultaneous': false,
      'ask-variables-on-launch': false,
      'ask-inventory-on-launch': false,
      'ask-limit-on-launch': false,
      'extra-vars': '{"region":"eu-west-1"}',
      limit: '',
      'survey-enabled': true,
      'created-at': '2026-12-01T10:00:00Z',
      'updated-at': '2026-12-01T10:00:00Z',
      ...attributes,
    },
    relationships: { organization: { data: { id: 'org-1', type: 'organizations' } } },
  };
}

function serve(attributes: Attributes = {}) {
  http.get.mockResolvedValue({ data: [workflow(attributes)] });
}

/** The attributes of the one request sent to an endpoint, as they go on the wire. */
function sent(method: 'post' | 'patch', endpoint: string): Attributes | undefined {
  const body = JSON.parse(sentBody(method, endpoint) ?? '{}') as { data?: { attributes?: Attributes } };
  return body.data?.attributes;
}

function sentBody(method: 'post' | 'patch', endpoint: string): string | undefined {
  const calls = http[method].mock.calls.filter(([url]) => url === endpoint);
  expect(calls).toHaveLength(1);
  return JSON.stringify(calls[0][1]);
}

function renderPage(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/ansible/workflows']}>
        <Routes>
          <Route path="/app/:orgName/ansible/workflows" element={<Workflows />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function choose(user: ReturnType<typeof userEvent.setup>, action: string) {
  await user.click(await screen.findByRole('button', { name: 'Workflow actions' }));
  await user.click(await screen.findByRole('menuitem', { name: action }));
}

const dialog = async () => within(await screen.findByRole('dialog'));

async function replace(user: ReturnType<typeof userEvent.setup>, field: HTMLElement, text: string) {
  await user.clear(field);
  // userEvent reads "{" as the start of a key name; doubled, it is the character.
  await user.type(field, text.replaceAll('{', '{{'));
}

beforeEach(() => {
  vi.clearAllMocks();
  permissions.canManageAnsible = true;
  serve();
  listProjects.mockResolvedValue([{ id: 'p-net', name: 'network' }, { id: 'p-default', name: 'default' }]);
  getOrganization.mockResolvedValue({ id: 'acme', name: 'acme', default_project_id: 'p-default' });
  http.patch.mockResolvedValue({ data: workflow() });
  http.post.mockResolvedValue({ data: { id: 'run-1', type: 'ansible-workflow-jobs', attributes: {} } });
});

/** A refusal as the API client throws it: one error for each refused value, with its pointer. */
const refusedAt = (...refusals: [attribute: string, detail: string][]) => Object.assign(new Error(refusals[0][1]), {
  status: 400,
  refusals: refusals.map(([attribute, detail]) => ({ pointer: `/data/attributes/${attribute}`, detail })),
});

describe('Workflows: Edit', () => {
  it('turns Prompt for Variables on and sends only that', async () => {
    const user = userEvent.setup();
    renderPage();
    await choose(user, 'Settings');

    const edit = await dialog();
    expect(edit.getByLabelText(/^Name/)).toHaveValue('nightly-flow');
    expect(edit.getByLabelText(/^Description/)).toHaveValue('patch, then verify');
    expect(JSON.parse((edit.getByLabelText<HTMLTextAreaElement>(/^Extra Variables/)).value)).toEqual({ region: 'eu-west-1' });
    const prompt = edit.getByRole('checkbox', { name: 'Prompt for Variables' });
    expect(prompt).not.toBeChecked();
    await user.click(prompt);
    await user.click(edit.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => { expect(http.patch).toHaveBeenCalled(); });
    expect(sent('patch', '/ansible/workflows/wf-1')).toEqual({ 'ask-variables-on-launch': true });
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    // The list is read again, so the row shows what was saved.
    expect(http.get).toHaveBeenCalledTimes(2);
  });

  it('changes the name, description, simultaneous runs and variables with what the earlier API reads', async () => {
    const user = userEvent.setup();
    renderPage();
    await choose(user, 'Settings');

    const edit = await dialog();
    await replace(user, edit.getByLabelText(/^Name/), 'weekly-flow');
    await user.clear(edit.getByLabelText(/^Description/));
    await replace(user, edit.getByLabelText(/^Extra Variables/), '{"region": "eu-west-3"}');
    await user.click(edit.getByRole('checkbox', { name: 'Allow Simultaneous Runs' }));
    await user.click(edit.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => { expect(http.patch).toHaveBeenCalled(); });
    const attributes = sent('patch', '/ansible/workflows/wf-1') ?? {};
    expect(EARLIER_ATTRIBUTES).toEqual(expect.arrayContaining(Object.keys(attributes)));
    const { 'extra-vars': variables, ...others } = attributes;
    expect(others).toEqual({ name: 'weekly-flow', description: '', 'allow-simultaneous': true });
    // The attribute is a JSON object travelling as text.
    expect(JSON.parse(String(variables))).toEqual({ region: 'eu-west-3' });
  });

  it('keeps every digit of a number it does not change', async () => {
    const user = userEvent.setup();
    const stored = '{"serial": 12345678901234567890, "ratio": 1.10, "region": "eu-west-1"}';
    serve({ 'extra-vars': stored });
    renderPage();
    await choose(user, 'Settings');
    const edit = await dialog();
    const variables = edit.getByLabelText<HTMLTextAreaElement>(/^Extra Variables/);
    expect(variables).toHaveValue(stored);
    fireEvent.change(variables, { target: { value: variables.value.replace('eu-west-1', 'eu-west-3') } });
    await user.click(edit.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => { expect(http.patch).toHaveBeenCalled(); });
    expect(sent('patch', '/ansible/workflows/wf-1')).toEqual({ 'extra-vars': stored.replace('eu-west-1', 'eu-west-3') });
  });

  it('shows no variables as an empty field', async () => {
    const user = userEvent.setup();
    serve({ 'extra-vars': '{}' });
    renderPage();
    await choose(user, 'Settings');
    expect((await dialog()).getByLabelText(/^Extra Variables/)).toHaveValue('');
  });

  it('lets users edit a workflow whose stored extra vars are null', async () => {
    const user = userEvent.setup();
    serve({ 'extra-vars': 'null' });
    renderPage();
    await choose(user, 'Settings');

    const edit = await dialog();
    expect(edit.getByLabelText(/^Extra Variables/)).toHaveValue('');
    await replace(user, edit.getByLabelText(/^Description/), 'verify before patching');
    await user.click(edit.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => { expect(http.patch).toHaveBeenCalled(); });
    expect(sent('patch', '/ansible/workflows/wf-1')).toEqual({ description: 'verify before patching' });
  });

  it('shows an error at its field and describes each option', async () => {
    const user = userEvent.setup();
    http.patch.mockRejectedValue(refusedAt(['extra-vars', 'extra variable "x" is refused'], ['name', 'the name is taken']));
    renderPage();
    await choose(user, 'Settings');
    const edit = await dialog();
    const name = edit.getByLabelText(/^Name/);
    const variables = edit.getByLabelText(/^Extra Variables/);
    expect(edit.getByRole('checkbox', { name: 'Prompt for Variables' })).toHaveAccessibleDescription(/only while this is ticked/);

    await user.clear(name);
    await replace(user, variables, 'region=eu');
    await user.click(edit.getByRole('button', { name: 'Save Changes' }));
    expect(await edit.findAllByRole('alert')).toHaveLength(2);
    expect(name).toBeInvalid();
    expect(name).toHaveAccessibleDescription('Name is required');
    expect(variables).toBeInvalid();
    expect(variables).toHaveAccessibleDescription('Invalid JSON in extra variables');
    expect(http.patch).not.toHaveBeenCalled();

    await replace(user, name, 'weekly-flow');
    await replace(user, variables, '{"x": 1}');
    await user.click(edit.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => { expect(name).toHaveAccessibleDescription('the name is taken'); });
    expect(variables).toHaveAccessibleDescription('extra variable "x" is refused');
    expect(edit.getAllByRole('alert')).toHaveLength(2);
  });

  it('clears the variables with an empty object', async () => {
    const user = userEvent.setup();
    renderPage();
    await choose(user, 'Settings');
    const edit = await dialog();
    await user.clear(edit.getByLabelText(/^Extra Variables/));
    await user.click(edit.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => { expect(http.patch).toHaveBeenCalled(); });
    expect(sent('patch', '/ansible/workflows/wf-1')).toEqual({ 'extra-vars': '{}' });
  });

  it('shows a refusal in the dialog and keeps what was typed', async () => {
    const user = userEvent.setup();
    http.patch.mockRejectedValue(new Error('You do not have permission to update this workflow'));
    renderPage();
    await choose(user, 'Settings');
    const edit = await dialog();
    await replace(user, edit.getByLabelText(/^Name/), 'weekly-flow');
    await user.click(edit.getByRole('button', { name: 'Save Changes' }));
    expect(await edit.findByRole('alert')).toHaveTextContent('You do not have permission');
    expect(edit.getByLabelText(/^Name/)).toHaveValue('weekly-flow');
  });
});

describe('Workflows: Launch', () => {
  it('keeps each workflow disabled while its own launch is pending', async () => {
    http.get.mockResolvedValue({
      data: [workflow(), { ...workflow({ name: 'second-flow' }), id: 'wf-2' }],
    });
    type Run = { data: { id: string; type: string; attributes: Attributes } };
    let finishFirst!: (run: Run) => void;
    let finishSecond!: (run: Run) => void;
    const first = new Promise<Run>(resolve => { finishFirst = resolve; });
    const second = new Promise<Run>(resolve => { finishSecond = resolve; });
    http.post.mockImplementation((path: string) => path.includes('/wf-1/') ? first : second);
    const user = userEvent.setup();
    renderPage();
    const openLaunch = async (name: string) => {
      const row = await screen.findByRole('row', { name: new RegExp(name) });
      await user.click(within(row).getByRole('button', { name: 'Workflow actions' }));
      return screen.findByRole('menuitem', { name: 'Launch' });
    };

    await user.click(await openLaunch('nightly-flow'));
    await user.click(await openLaunch('second-flow'));
    await user.click(await openLaunch('nightly-flow'));
    expect(http.post.mock.calls.map(([path]) => path)).toEqual([
      '/ansible/workflows/wf-1/launch',
      '/ansible/workflows/wf-2/launch',
    ]);

    await user.keyboard('{Escape}');
    finishSecond({ data: { id: 'run-2', type: 'ansible-workflow-jobs', attributes: {} } });
    await screen.findByText('second-flow', { selector: '[data-testid="runs"]' });
    expect(await openLaunch('nightly-flow')).toHaveAttribute('aria-disabled', 'true');
    await user.keyboard('{Escape}');
    finishFirst({ data: { id: 'run-1', type: 'ansible-workflow-jobs', attributes: {} } });
    await screen.findByText('nightly-flow', { selector: '[data-testid="runs"]' });
    expect(await openLaunch('nightly-flow')).not.toHaveAttribute('aria-disabled');
  });

  it('launches at once, without variables, when the workflow does not prompt', async () => {
    const user = userEvent.setup();
    renderPage();
    await choose(user, 'Launch');
    expect(await screen.findByTestId('runs')).toHaveTextContent('nightly-flow');
    expect(sentBody('post', '/ansible/workflows/wf-1/launch')).toBeUndefined();
  });

  // The workflow run control spec, AC-16: `permissions` is what tells an API that queues runs apart.
  it.each([
    ['queued', 'at once', false, 'pending', true],
    ['queued', 'through the dialog', true, 'pending', true],
    ['launched', 'at once', false, 'running', true],
    ['launched', 'against an API that queues nothing', false, 'pending', false],
  ])('says the run was %s: %s', async (what, _how, prompts, status, runControl) => {
    const user = userEvent.setup();
    serve({ 'ask-variables-on-launch': prompts });
    http.post.mockResolvedValue({
      data: { id: 'run-1', type: 'ansible-workflow-jobs', attributes: { status, ...(runControl ? { permissions: { 'can-cancel': true, 'can-relaunch': false } } : {}) } },
    });
    renderPage();
    await choose(user, 'Launch');
    if (prompts) await user.click((await dialog()).getByRole('button', { name: 'Launch Workflow' }));
    await screen.findByTestId('runs');
    if (what === 'queued') {
      expect(toast.info).toHaveBeenCalledWith('Workflow "nightly-flow" queued', { description: 'It starts when the run in progress ends.' });
      expect(toast.success).not.toHaveBeenCalled();
    } else {
      expect(toast.success).toHaveBeenCalledWith('Workflow "nightly-flow" launched');
      expect(toast.info).not.toHaveBeenCalled();
    }
  });

  it('drops the cached runs of the workflow, so the runs dialog shows the new one at once', async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(['workflowRuns', 'wf-1'], []);
    renderPage(client);
    await choose(user, 'Launch');
    await screen.findByTestId('runs');
    expect(client.getQueryState(['workflowRuns', 'wf-1'])?.isInvalidated).toBe(true);
  });

  it('asks for the variables when the workflow prompts, and sends the changed one', async () => {
    const user = userEvent.setup();
    serve({ 'ask-variables-on-launch': true, 'extra-vars': '{"region":"eu-west-1","tier":"web"}' });
    renderPage();
    await choose(user, 'Launch');

    const launch = await dialog();
    expect(http.post).not.toHaveBeenCalled();
    const variables = launch.getByLabelText<HTMLTextAreaElement>(/^Extra Variables/);
    expect(JSON.parse(variables.value)).toEqual({ region: 'eu-west-1', tier: 'web' });
    await replace(user, variables, '{"region": "eu-west-3", "tier": "web"}');
    await user.click(launch.getByRole('button', { name: 'Launch Workflow' }));

    expect(await screen.findByTestId('runs')).toHaveTextContent('nightly-flow');
    expect(sent('post', '/ansible/workflows/wf-1/launch')).toEqual({ 'extra-vars': { region: 'eu-west-3' } });
  });

  it('sends a workflow override when only an adjacent integer changes', async () => {
    const user = userEvent.setup();
    const stored = '{"nested":[9007199254740993,1.0]}';
    const edited = stored.replace('9007199254740993', '9007199254740992');
    serve({ 'ask-variables-on-launch': true, 'extra-vars': stored });
    renderPage();
    await choose(user, 'Launch');
    const launch = await dialog();
    const variables = launch.getByLabelText(/^Extra Variables/);
    expect(variables).toHaveValue(stored);
    await user.clear(variables);
    await user.paste(edited);
    await user.click(launch.getByRole('button', { name: 'Launch Workflow' }));

    expect(await screen.findByTestId('runs')).toHaveTextContent('nightly-flow');
    expect(sentBody('post', '/ansible/workflows/wf-1/launch')).toContain(`"extra-vars":${edited}`);
  });

  // The API checks every variable a launch sends, also one equal to the workflow's own, against
  // what someone who may only launch may set.
  it('sends no variables when none was changed', async () => {
    const user = userEvent.setup();
    serve({ 'ask-variables-on-launch': true });
    renderPage();
    await choose(user, 'Launch');
    await user.click((await dialog()).getByRole('button', { name: 'Launch Workflow' }));
    await screen.findByTestId('runs');
    expect(sentBody('post', '/ansible/workflows/wf-1/launch')).toBeUndefined();
  });

  it('shows a refusal in the dialog and keeps what was typed', async () => {
    const user = userEvent.setup();
    serve({ 'ask-variables-on-launch': true });
    const refusal = 'extra-vars ("color") needs ask-variables-on-launch on the workflow';
    http.post.mockRejectedValue(refusedAt(['extra-vars', refusal]));
    renderPage();
    await choose(user, 'Launch');
    const launch = await dialog();
    const variables = launch.getByLabelText(/^Extra Variables/);
    await replace(user, variables, '{"color": "red"}');
    await user.click(launch.getByRole('button', { name: 'Launch Workflow' }));
    expect(await launch.findByRole('alert')).toHaveTextContent(refusal);
    expect(variables).toBeInvalid();
    expect(variables).toHaveAccessibleDescription(expect.stringContaining(refusal) as string);
    expect(variables).toHaveValue('{"color": "red"}');
    expect(screen.queryByTestId('runs')).toBeNull();
  });
});

describe('Workflows: options that had no effect', () => {
  it('offers no inventory prompt or survey, and shows no Survey badge', async () => {
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByText('nightly-flow')).toBeInTheDocument();
    expect(screen.queryByText('Survey')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'New Workflow' }));
    const create = await dialog();
    expect(create.queryByText('Prompt for Inventory')).toBeNull();
    expect(create.queryByText('Enable Survey')).toBeNull();
    await user.type(create.getByLabelText(/^Name/), 'release');
    await user.click(create.getByRole('checkbox', { name: 'Prompt for Variables' }));
    http.post.mockResolvedValue({ data: workflow({ name: 'release' }) });
    await user.click(create.getByRole('button', { name: 'Create Workflow' }));

    await waitFor(() => { expect(http.post).toHaveBeenCalled(); });
    const attributes = sent('post', '/organizations/acme/ansible/workflows') ?? {};
    expect(EARLIER_ATTRIBUTES).toEqual(expect.arrayContaining(Object.keys(attributes)));
    expect(attributes).toEqual(expect.objectContaining({ name: 'release', 'ask-variables-on-launch': true }));
  });
});

describe('Workflows: the project of a new workflow', () => {
  it('offers no new workflow without the right of the organization, which the API asks for', async () => {
    permissions.canManageAnsible = false;
    const user = userEvent.setup();
    renderPage();
    await choose(user, 'Settings');
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New Workflow', hidden: true })).toBeNull();
  });

  const openCreate = async (user: ReturnType<typeof userEvent.setup>) => {
    renderPage();
    await screen.findByText('nightly-flow');
    await user.click(screen.getByRole('button', { name: 'New Workflow' }));
    const create = await dialog();
    await user.type(create.getByLabelText(/^Name/), 'release');
    http.post.mockResolvedValue({ data: workflow({ name: 'release' }) });
    return create;
  };
  const sentProject = () =>
    (JSON.parse(sentBody('post', '/organizations/acme/ansible/workflows') ?? '{}') as { data?: { relationships?: unknown } }).data?.relationships;

  it('starts on the default project', async () => {
    const user = userEvent.setup();
    const create = await openCreate(user);
    await waitFor(() => { expect(create.getByRole('combobox', { name: /^Project/ })).toHaveTextContent('default'); });
    await user.click(create.getByRole('button', { name: 'Create Workflow' }));
    await waitFor(() => { expect(http.post).toHaveBeenCalled(); });
    expect(sentProject()).toEqual({ project: { data: { id: 'p-default' } } });
  });

  it('creates it in the project that is chosen', async () => {
    const user = userEvent.setup();
    const create = await openCreate(user);
    await user.click(await create.findByRole('combobox', { name: /^Project/ }));
    await user.click(await screen.findByRole('option', { name: 'network' }));
    await user.click(create.getByRole('button', { name: 'Create Workflow' }));
    await waitFor(() => { expect(http.post).toHaveBeenCalled(); });
    expect(sentProject()).toEqual({ project: { data: { id: 'p-net' } } });
  });

  it('leaves the project to the API for somebody who may view none', async () => {
    const user = userEvent.setup();
    listProjects.mockResolvedValue([]);
    const create = await openCreate(user);
    expect(await create.findByText(/It is created in the default project/)).toBeInTheDocument();
    expect(create.queryByRole('combobox', { name: /^Project/ })).toBeNull();
    await user.click(create.getByRole('button', { name: 'Create Workflow' }));
    await waitFor(() => { expect(http.post).toHaveBeenCalled(); });
    expect(sentProject()).toEqual({});
  });

  it('starts on the stored default project, whatever its name', async () => {
    const user = userEvent.setup();
    getOrganization.mockResolvedValue({ id: 'acme', name: 'acme', default_project_id: 'p-net' });
    const create = await openCreate(user);
    await waitFor(() => { expect(create.getByRole('combobox', { name: /^Project/ })).toHaveTextContent('network'); });
    await user.click(create.getByRole('button', { name: 'Create Workflow' }));
    await waitFor(() => { expect(http.post).toHaveBeenCalled(); });
    expect(sentProject()).toEqual({ project: { data: { id: 'p-net' } } });
  });

  it('asks for a project when the organization has no default', async () => {
    const user = userEvent.setup();
    getOrganization.mockResolvedValue({ id: 'acme', name: 'acme', default_project_id: null });
    const create = await openCreate(user);
    await waitFor(() => { expect(create.getByRole('combobox', { name: /^Project/ })).toHaveTextContent('Choose a project'); });
    expect(create.getByRole('button', { name: 'Create Workflow' })).toBeDisabled();
  });

  it('says that the projects could not be read, and reads them again', async () => {
    const user = userEvent.setup();
    listProjects.mockRejectedValueOnce(new Error('down'));
    const create = await openCreate(user);
    expect(await create.findByText('The projects could not be loaded.')).toBeInTheDocument();
    expect(create.getByRole('button', { name: 'Create Workflow' })).toBeDisabled();
    await user.click(create.getByRole('button', { name: 'Try again' }));
    await waitFor(() => { expect(create.getByRole('combobox', { name: /^Project/ })).toHaveTextContent('default'); });
    expect(create.getByRole('button', { name: 'Create Workflow' })).toBeEnabled();
  });
});

describe('Workflows: changes that are not saved', () => {
  const stored = { graph: { steps: [], links: [] }, canUpdate: true, canLaunch: true };
  beforeEach(() => { setDraft('wf-1', { stored, graph: stored.graph, marks: [] }); });
  afterEach(() => { setDraft('wf-1', undefined); });

  it('does not launch the stored version behind them', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Workflow actions' }));
    const launch = await screen.findByRole('menuitem', { name: 'Launch' });
    expect(launch).toHaveAttribute('aria-disabled', 'true');
    expect(launch).toHaveAttribute('title', 'Save or discard the changes first');
    fireEvent.click(launch);
    expect(http.post).not.toHaveBeenCalled();
  });

  it('drops them with the workflow', async () => {
    const user = userEvent.setup();
    http.delete.mockResolvedValue(undefined);
    renderPage();
    await choose(user, 'Delete');
    await user.click((await dialog()).getByRole('button', { name: 'Delete' }));
    await waitFor(() => { expect(draftOf('wf-1')).toBeUndefined(); });
  });
});

it('links a workflow to its page', async () => {
  renderPage();
  const workflowName = await screen.findByText('nightly-flow');
  expect(workflowName.closest('a')).toHaveAttribute('href', '/app/acme/ansible/workflows/wf-1');
});

it('warns that deleting a workflow also removes completed run history and step results', async () => {
  const user = userEvent.setup();
  renderPage();
  await choose(user, 'Delete');

  const confirmation = await dialog();
  expect(confirmation.getByText(/completed run history and step results/i)).toBeVisible();
  expect(http.delete).not.toHaveBeenCalled();
});

it.each([true, false])('hides New Workflow for template managers (existing workflows: %s)', async (hasWorkflows) => {
  permissions.canManageAnsible = false;
  http.get.mockResolvedValue({ data: hasWorkflows ? [workflow()] : [] });
  renderPage();

  if (hasWorkflows) {
    await screen.findByText('nightly-flow');
    expect(screen.queryByRole('button', { name: 'New Workflow' })).not.toBeInTheDocument();
    await choose(userEvent.setup(), 'Settings');
    expect(await screen.findByRole('dialog')).toBeVisible();
  } else {
    await screen.findByText('No workflow templates found');
    expect(screen.queryByRole('button', { name: 'New Workflow' })).not.toBeInTheDocument();
  }
});

it('shows the server refusal if workflow creation permission is revoked', async () => {
  const refusal = 'You do not have permission to create workflows in this organization';
  const user = userEvent.setup();
  renderPage();
  await user.click(await screen.findByRole('button', { name: 'New Workflow' }));
  const create = await dialog();
  await user.type(create.getByLabelText(/^Name/), 'nightly');
  http.post.mockRejectedValueOnce(Object.assign(new Error(refusal), { status: 403 }));
  await user.click(create.getByRole('button', { name: 'Create Workflow' }));

  expect(sent('post', '/organizations/acme/ansible/workflows')).toMatchObject({ name: 'nightly' });
  await waitFor(() => { expect(toast.error).toHaveBeenCalledWith(refusal); });
  expect(create.getByLabelText(/^Name/)).toHaveValue('nightly');
});
