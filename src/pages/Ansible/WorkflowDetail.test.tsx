// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The page that builds a workflow. The API layer is real and only the HTTP client and the worker that
// arranges the picture are replaced, so the assertions read the requests the page sends.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import { draftOf, setDraft } from '@/components/ansible/workflow-editor/drafts';
import WorkflowDetail from './WorkflowDetail';

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() }));
vi.mock('@/api/client', () => ({ apiClient: http }));
const arrangeGraph = vi.hoisted(() => vi.fn<(graph: { edges: unknown[] }) => unknown>());
vi.mock('@/lib/arrangeGraph', () => ({ arrangeGraph }));
vi.mock('@/components/ansible/WorkflowRunsDialog', () => ({ WorkflowRunsDialog: () => <div data-testid="runs" /> }));

type Json = Record<string, unknown>;
interface Document { data: { attributes: Json; relationships: { nodes: { data: Json[] }; edges: { data: Json[] } } } }

const named = (type: string, id?: string) => ({ data: id ? { type, id } : null });
const node = (id: string, attributes: Json = {}, relationships: Json = {}) => ({
  type: 'ansible-workflow-nodes', id,
  attributes: { 'node-type': 'approval', identifier: id, 'extra-vars': '{}', 'approval-timeout': 0, 'approval-message': `Is ${id} right?`, ...attributes },
  relationships,
});
const job = (id: string, attributes: Json = {}, template = 'tpl') =>
  node(id, { 'node-type': 'job_template', 'job-template-name': 'Patch servers', 'approval-message': '', ...attributes }, { 'job-template': named('ansible-job-templates', template) });
const edge = (from: string, to: string, condition = 'on_success') => ({
  type: 'ansible-workflow-edges', id: `${from}-${to}`, attributes: { condition },
  relationships: { 'source-node': named('ansible-workflow-nodes', from), 'target-node': named('ansible-workflow-nodes', to) },
});
const workflow = (nodes: Json[], edges: Json[] = [], attributes: Json = {}) => ({
  data: {
    type: 'ansible-workflows', id: 'wf',
    attributes: { name: 'Nightly', description: '', limit: '', 'extra-vars': '{}', 'graph-revision': 'r1', permissions: { 'can-update': true, 'can-launch': true }, ...attributes },
    relationships: { nodes: { data: nodes }, edges: { data: edges } },
  },
});
const template = (attributes: Json = {}) => ({
  type: 'ansible-job-templates', id: 'tpl',
  attributes: { name: 'Patch servers', 'ask-variables-on-launch': true, 'ask-limit-on-launch': false, 'ask-tags-on-launch': false, 'ask-skip-tags-on-launch': false, ...attributes },
});

function open(stored: ReturnType<typeof workflow> | Error, templates: Json[] = [template()], client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  http.get.mockImplementation((url: string) => (stored instanceof Error ? Promise.reject(stored) : Promise.resolve(url.split('?')[0].endsWith('/ansible/workflows/wf')
    ? stored
    : { data: url.includes('job-templates') ? templates : [], meta: { pagination: { 'current-page': 1, 'total-pages': 1, 'total-count': templates.length } } })));
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/ansible/workflows/wf']}>
        <Routes>
          <Route path="/app/:orgName/ansible/workflows" element={<p>The list</p>} />
          <Route path="/app/:orgName/ansible/workflows/:workflowId" element={<WorkflowDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const rows = async () => within(await screen.findByRole('table')).getAllByRole('row').slice(1).map((row) => row.textContent);
const choose = async (user: ReturnType<typeof userEvent.setup>, step: string, action: string) => {
  await user.click(await screen.findByRole('button', { name: `Actions for ${step}` }));
  await user.click(await screen.findByRole('menuitem', { name: action }));
};
const sent = (call = 0) => (http.put.mock.calls[call] as [string, Document])[1].data;
const refusal = (status: number, message: string, refusals: Json[] = []) => Object.assign(new Error(message), { status, refusals });

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  arrangeGraph.mockReturnValue({ result: Promise.resolve({ width: 0, height: 0, children: [], edges: [] }), stop: () => undefined });
  setDraft('wf', undefined);
  // jsdom has no layout, so the picture's observers never report.
  vi.stubGlobal('ResizeObserver', class { observe() { /* nothing to measure */ } unobserve() { /* same */ } disconnect() { /* same */ } });
});

describe('the list of steps', () => {
  it('says in words how every step starts', async () => {
    open(workflow([node('a'), node('b'), node('c', { 'all-parents-must-converge': true }), node('d')], [edge('a', 'b', 'on_failure'), edge('a', 'c'), edge('b', 'c', 'always'), edge('a', 'd', 'on_failure'), edge('b', 'd', 'on_failure')]));
    const text = await rows();
    expect(text[0]).toContain('Starts with the workflow');
    expect(text[1]).toContain('After a fails');
    expect(text[2]).toContain('After a succeeds and b ends, when all of them apply');
    expect(text[3]).toMatch(/After a fails or b fails$/);
  });

  it('remembers that the picture is closed', async () => {
    const user = userEvent.setup();
    open(workflow([node('a')]));
    await user.click(await screen.findByRole('button', { name: 'Hide picture' }));
    expect(screen.queryByRole('region', { name: 'Picture of the workflow' })).toBeNull();
    expect(Object.values(localStorage)).toContain('true');
  });
});

describe('saving', () => {
  it('sends the whole graph over the version that was read, and nothing before Save', async () => {
    const user = userEvent.setup();
    open(workflow([job('patch', { 'extra-vars': '{"n": 1}' }), node('gate')], [edge('patch', 'gate')]));
    await user.click(await screen.findByRole('button', { name: 'patch' }));
    const field = await screen.findByLabelText(/^Variables/);
    expect(field).toHaveValue('n: 1');
    expect(field).toBeValid();
    fireEvent.change(field, { target: { value: 'region: [' } });
    expect(field).toBeInvalid();
    fireEvent.change(field, { target: { value: 'region: eu-west-1\naccount: 12345678901234567890' } });
    expect(field).toBeValid();
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(http.put).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('1 change is not saved');
    expect(screen.getByRole('button', { name: /Launch/ })).toBeDisabled();

    http.put.mockResolvedValue(workflow([job('patch'), node('gate')], [edge('patch', 'gate')], { 'graph-revision': 'r2' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => { expect(draftOf('wf')).toBeUndefined(); });
    expect(http.put.mock.calls[0][0]).toBe('/ansible/workflows/wf/graph');
    expect(sent().attributes).toEqual({ 'graph-revision': 'r1' });
    expect(sent().relationships.nodes.data.map((step) => (step.attributes as Json)['extra-vars'])).toEqual(['{"region":"eu-west-1","account":12345678901234567890}', '{}']);
    expect(sent().relationships.edges.data).toHaveLength(1);
  });

  it('keeps the changes after a refusal and shows it at its step', async () => {
    const user = userEvent.setup();
    open(workflow([node('a'), node('b')]));
    await user.click(await screen.findByRole('button', { name: 'b' }));
    fireEvent.change(await screen.findByLabelText(/^Name/), { target: { value: 'c' } });
    await user.click(screen.getByRole('button', { name: 'Done' }));
    http.put.mockRejectedValue(refusal(422, 'Refused', [{ detail: 'The name c is taken.', pointer: '/data/relationships/nodes/data/1/attributes/identifier' }]));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(async () => { expect((await rows())[1]).toContain('The name c is taken.'); });
    expect((await rows())[0]).not.toContain('taken');
  });

  it('shows what somebody else changed, and saves over it only when asked', async () => {
    const user = userEvent.setup();
    open(workflow([node('a'), node('b')]));
    await choose(user, 'b', 'Remove');
    const theirs = workflow([node('a', { 'approval-message': 'Another text' }), node('b')], [edge('a', 'b')], { 'graph-revision': 'r2' });
    http.put.mockRejectedValueOnce(refusal(409, 'The workflow changed'));
    http.get.mockResolvedValue(theirs);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    const dialog = await screen.findByRole('dialog', { name: 'Somebody else changed this workflow' });
    expect(dialog).toHaveTextContent('Step a: text');
    expect(dialog).toHaveTextContent('b after a succeeds');
    expect(http.put).toHaveBeenCalledTimes(1);
    http.put.mockResolvedValue(workflow([node('a')], [], { 'graph-revision': 'r3' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save mine over it' }));
    await waitFor(() => { expect(http.put).toHaveBeenCalledTimes(2); });
    expect(sent(1).attributes).toEqual({ 'graph-revision': 'r2' });
    expect(sent(1).relationships.nodes.data.map((step) => step.id)).toEqual(['a']);
  });
});

describe('a save that fails', () => {
  it('says so to somebody who left the page meanwhile', async () => {
    const user = userEvent.setup();
    const warning = vi.spyOn(toast, 'warning');
    open(workflow([node('a'), node('b')]));
    await choose(user, 'b', 'Remove');
    let fail: (error: Error) => void = vi.fn();
    http.put.mockReturnValue(new Promise((_resolve, reject) => { fail = reject; }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(screen.getByRole('link', { name: 'Back to workflows' }));
    expect(await screen.findByText('The list')).toBeInTheDocument();
    expect(warning).not.toHaveBeenCalled();
    fail(refusal(500, 'down'));
    await waitFor(() => { expect(warning).toHaveBeenCalledWith('The changes to the workflow are not saved', expect.objectContaining({ id: 'unsaved-workflow-wf' })); });
    expect(draftOf('wf')?.graph.steps).toHaveLength(1);
  });

  it('marks a time limit the API cannot store', async () => {
    const user = userEvent.setup();
    open(workflow([node('gate')]));
    await user.click(await screen.findByRole('button', { name: 'gate' }));
    fireEvent.change(await screen.findByLabelText(/^Time limit/), { target: { value: '2147483648' } });
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect((await rows())[0]).toContain('The time limit can be at most 2147483647 seconds.');
    expect(http.put).not.toHaveBeenCalled();
  });
});

describe('a link of a step that is not there', () => {
  const stray = () => workflow([node('a')], [edge('a', 'gone')]);

  it('shows it and removes it as a change', async () => {
    const user = userEvent.setup();
    open(stray());
    expect(await screen.findByText(/1 link names a step that is not in this workflow/)).toBeInTheDocument();
    expect(arrangeGraph.mock.calls.map(([graph]) => graph.edges)).toEqual([[]]);
    await user.click(screen.getByRole('button', { name: 'Remove the link' }));
    expect(draftOf('wf')?.graph.links).toEqual([]);
    expect(screen.getByRole('status')).toHaveTextContent('1 change is not saved');
  });

  it('shows a refusal of it beside Save, where no step can', async () => {
    const user = userEvent.setup();
    open(stray());
    await user.click(await screen.findByRole('button', { name: 'a' }));
    fireEvent.change(await screen.findByLabelText(/^Text/), { target: { value: 'new' } });
    await user.click(screen.getByRole('button', { name: 'Done' }));
    http.put.mockRejectedValue(refusal(422, 'Refused', [{ detail: 'This step is not in the workflow.', pointer: '/data/relationships/edges/data/0/relationships/target-node' }]));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('This step is not in the workflow.')).toBeInTheDocument();
  });
});

it('lets somebody discard the changes of a workflow that cannot be read', async () => {
  const user = userEvent.setup();
  const stored = { graph: { steps: [], links: [] }, canUpdate: true, canLaunch: true };
  setDraft('wf', { stored, graph: stored.graph, marks: [] });
  open(refusal(404, 'resource not found'));
  await user.click(await screen.findByRole('button', { name: 'Discard the changes' }));
  await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Discard' }));
  expect(draftOf('wf')).toBeUndefined();
});

it('names an inventory source that the schedules already read', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['inventory-source', 'src'], { id: 'src', name: 'vmware-eu', inventory_id: 'inv' });
  open(workflow([node('sync', { 'node-type': 'inventory_sync', 'approval-message': '' }, { 'inventory-source': named('inventory-sources', 'src') })]), undefined, client);
  expect((await rows())[0]).toContain('vmware-eu');
});

it('leaves the schedules the inventory source they read', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const stored = workflow([node('sync', { 'node-type': 'inventory_sync', 'approval-message': '' }, { 'inventory-source': named('inventory-sources', 'src') })]);
  open(stored, undefined, client);
  http.get.mockImplementation((url: string) => Promise.resolve(url.endsWith('/inventory-sources/src')
    ? { data: { type: 'inventory-sources', id: 'src', attributes: { name: 'vmware-eu' } } }
    : url.includes('/ansible/workflows/wf') ? stored : { data: [], meta: { pagination: { 'current-page': 1, 'total-pages': 1, 'total-count': 0 } } }));
  await waitFor(async () => { expect((await rows())[0]).toContain('vmware-eu'); });
  expect(client.getQueryData(['inventory-source', 'src'])).toMatchObject({ id: 'src', name: 'vmware-eu' });
});

describe('removing a step', () => {
  it('can be undone for a step that was only just added', async () => {
    const user = userEvent.setup();
    const success = vi.spyOn(toast, 'success');
    open(workflow([node('a')]));
    await user.click(await screen.findByRole('button', { name: 'Add step' }));
    await user.click(await screen.findByRole('button', { name: 'Approval' }));
    fireEvent.change(await screen.findByLabelText(/^Name/), { target: { value: 'new' } });
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await choose(user, 'new', 'Remove');
    expect(draftOf('wf')).toBeUndefined();
    const undo = success.mock.calls[0][1]?.action as unknown as { onClick: () => void };
    act(() => { undo.onClick(); });
    expect(draftOf('wf')?.graph.steps.map((step) => step.name)).toEqual(['a', 'new']);
  });

  it('asks before a step that ran after a failure starts with every launch', async () => {
    const user = userEvent.setup();
    open(workflow([node('a'), node('repair')], [edge('a', 'repair', 'on_failure')]));
    await choose(user, 'a', 'Remove');
    const dialog = await screen.findByRole('dialog', { name: 'Remove a?' });
    expect(within(dialog).getByRole('listitem')).toHaveTextContent('repair');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(draftOf('wf')).toBeUndefined();
  });

  it('counts the removed step and those that start differently', async () => {
    const user = userEvent.setup();
    open(workflow([node('a'), node('b'), node('c'), node('d')], [edge('a', 'b'), edge('b', 'c'), edge('b', 'd')]));
    await choose(user, 'b', 'Remove');
    expect(await screen.findByText('3 changes are not saved')).toBeInTheDocument();
    expect((await rows())[1]).toContain('After a succeeds');
  });
});

describe('what the page does not offer', () => {
  it.each([
    ['a reader', { permissions: { 'can-update': false, 'can-launch': false } }],
    ['an API without the operation', { 'graph-revision': undefined, permissions: undefined }],
    ['an editor whose answer has no version to save over', { 'graph-revision': undefined }],
  ])('shows %s everything and no change', async (_, attributes) => {
    const user = userEvent.setup();
    open(workflow([node('a')], [], attributes));
    await user.click(await screen.findByRole('button', { name: 'a' }));
    const panel = await screen.findByRole('dialog', { name: 'a' });
    expect(within(panel).getByLabelText(/^Name/)).toBeDisabled();
    expect(within(panel).queryByRole('button', { name: 'Remove step' })).toBeNull();
    fireEvent.click(within(panel).getAllByRole('button', { name: 'Close' })[0]);
    for (const name of [/Add step/, /^Actions for/, /^Save/]) expect(screen.queryByRole('button', { name })).toBeNull();
  });

  it('keeps a step of a type it does not know, and sends it back as it was', async () => {
    const user = userEvent.setup();
    const unknown = node('inner', { 'node-type': 'workflow', 'nested-workflow': 'x' }, { workflow: named('ansible-workflows', 'other') });
    open(workflow([node('a'), unknown]));
    await user.click(await screen.findByRole('button', { name: 'inner' }));
    expect(await screen.findByText(/does not know steps of the type workflow/)).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: /^(Done|Close)$/ })[0]);
    await user.click(screen.getByRole('button', { name: 'a' }));
    fireEvent.change(await screen.findByLabelText(/^Text/), { target: { value: 'new' } });
    await user.click(screen.getByRole('button', { name: 'Done' }));
    http.put.mockResolvedValue(workflow([node('a'), unknown]));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => { expect(http.put).toHaveBeenCalled(); });
    expect(sent().relationships.nodes.data[1]).toMatchObject(unknown);
  });
});

describe('stored values that do not fit', () => {
  it('names an unused one and clears it', async () => {
    const user = userEvent.setup();
    open(workflow([job('patch', { limit: 'web' })]));
    await user.click(await screen.findByRole('button', { name: 'patch' }));
    await user.click(await screen.findByRole('button', { name: 'Clear limit' }));
    expect(draftOf('wf')?.graph.steps[0].limit).toBe('');
  });

  it('does not call a value unused when the template cannot be viewed', async () => {
    const user = userEvent.setup();
    open(workflow([job('patch', { limit: 'web' })]), []);
    await user.click(await screen.findByRole('button', { name: 'patch' }));
    expect(await screen.findByText('Stored values')).toBeInTheDocument();
    expect(screen.queryByText('Stored values that are not used')).toBeNull();
  });

  it('says that an inventory source was deleted', async () => {
    const user = userEvent.setup();
    open(workflow([node('sync', { 'node-type': 'inventory_sync', 'inventory-source-deleted': true, 'approval-message': '' }, { 'inventory-source': named('inventory-sources', 'gone') })]));
    expect((await rows())[0]).toContain('The inventory source was deleted');
    await user.click(screen.getByRole('button', { name: 'sync' }));
    expect(await screen.findByText(/Choose another one/)).toBeInTheDocument();
  });
});
