// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Credentials of a custom type (#991, AC-15): the form is built from the type's fields, and a stored
// secret is kept, replaced or cleared and never shown. The requests go through the real client functions.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import Credentials from './Credentials';

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('@/api/client', () => ({ projectsApi: { listAll: vi.fn(() => Promise.resolve([])) }, apiClient: http }));
vi.mock('@/contexts/OrganizationContext', () => ({ useOrganization: () => ({ currentOrg: { id: 'org-1', name: 'acme' } }) }));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => ({ canManageCredentials: true, canManageAnsible: true }) }));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const inputs = {
  fields: [
    { id: 'url', label: 'Server URL', type: 'string', help_text: 'With https', format: 'url' },
    { id: 'api_token', label: 'API Token', secret: true },
    { id: 'spare', label: 'Spare token', type: 'string', secret: true },
    { id: 'cert_key', label: 'Certificate key', type: 'string', secret: true, multiline: true },
    { id: 'notes', label: 'Notes', type: 'string', multiline: true },
    { id: 'region', label: 'Region', type: 'string', choices: ['eu', 'us'], default: 'eu' },
    { id: 'tier', label: 'Tier', type: 'string', choices: ['', 'gold'] },
    { id: 'verify', label: 'Verify TLS', type: 'boolean', default: true, help_text: 'Check the certificate' },
  ],
  required: ['url', 'api_token'],
};
const cloud = { id: 'type-1', type: 'ansible-credential-types', attributes: { name: 'My Cloud', description: 'Tokens of my cloud', inputs, 'inputs-version': 'v1', injectors: {}, 'credential-count': 1 } };
const stored = {
  id: 'cred-1',
  type: 'ansible-credentials',
  attributes: {
    name: 'cloud-prod', 'credential-type': 'custom', 'credential-type-name': 'My Cloud',
    inputs: { url: 'https://a', region: 'us', verify: true }, 'secret-inputs-set': ['api_token', 'spare'],
  },
  relationships: { project: { data: null }, 'credential-type': { data: { id: 'type-1', type: 'ansible-credential-types' } } },
};
/** The type after another manager made its token a plain field. */
const loosened = {
  ...cloud,
  attributes: { ...cloud.attributes, inputs: { ...inputs, fields: inputs.fields.map((field) => (field.id === 'api_token' ? { ...field, secret: false } : field)) }, 'inputs-version': 'v2' },
};
const refused = (status: number, message: string, pointer?: string, code?: string) => Object.assign(new Error(message), { status, pointer, code });

/** Answers the two lists of the page. */
function answer({ types = [cloud] as unknown[] | Error, credentials = [stored] as unknown[] } = {}) {
  http.get.mockImplementation((path: string) => {
    if (!path.includes('/credential-types')) return Promise.resolve({ data: credentials });
    return types instanceof Error ? Promise.reject(types) : Promise.resolve({ data: types });
  });
}

let client: QueryClient;

async function renderPage() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/settings/credentials']}>
        <Routes><Route path="/app/:orgName/settings/credentials" element={<Credentials />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await waitFor(() => { expect(screen.queryByTestId('page-header-action-skeleton')).toBeNull(); });
}

/** What hides the text of a multi-line field, which has no password type. */
const MASKED = '[-webkit-text-security:disc]';

const choose = async (label: string | RegExp, option: string) => {
  await userEvent.click(screen.getByLabelText(label));
  await userEvent.click(await screen.findByRole('option', { name: option }));
};

async function openNew() {
  await renderPage();
  await userEvent.click(screen.getByRole('button', { name: /new credential/i }));
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'cloud' } });
  await choose('Available to', 'Whole organization');
  await choose('Type', 'My Cloud');
}

async function openEdit() {
  await renderPage();
  await userEvent.click(await screen.findByRole('button', { name: 'Credential actions' }));
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
  await screen.findByLabelText(/^Server URL/);
}

const create = () => userEvent.click(screen.getByRole('button', { name: 'Create' }));
const save = () => userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
const attributesOf = (call: unknown[]) =>
  (JSON.parse(JSON.stringify(call[1])) as { data: { attributes: { inputs?: unknown } } }).data.attributes;
const inputsOf = (call: unknown[]) => attributesOf(call).inputs;

beforeEach(() => {
  vi.resetAllMocks();
  answer();
  http.post.mockResolvedValue({ data: stored });
  http.patch.mockResolvedValue({ data: stored });
});

describe('a new credential of a custom type', () => {
  it('has a field for each of the type, with its label, help text, required mark and default', async () => {
    await openNew();
    expect(screen.getByText('Tokens of my cloud')).toBeInTheDocument();
    expect(screen.getByText('Server URL').closest('label')).toHaveTextContent('Server URL *');
    expect(screen.getByLabelText(/^Server URL/)).toHaveAccessibleDescription('With https');
    expect(screen.getByLabelText(/^API Token/)).toHaveAttribute('type', 'password');
    expect(screen.getByText('Spare token').closest('label')).not.toHaveTextContent('*');
    expect(screen.getByLabelText('Certificate key').tagName).toBe('TEXTAREA');
    expect(screen.getByLabelText('Notes').tagName).toBe('TEXTAREA');
    expect(screen.getByLabelText('Region')).toHaveTextContent('eu');
    expect(screen.getByRole('checkbox', { name: 'Verify TLS' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Verify TLS' })).toHaveAccessibleDescription('Check the certificate');
  });

  it('sends a value for each field, and null for one left empty', async () => {
    await openNew();
    fireEvent.change(screen.getByLabelText(/^Server URL/), { target: { value: 'https://b' } });
    fireEvent.change(screen.getByLabelText(/^API Token/), { target: { value: ' s3cret ' } });
    await choose('Region', 'Not set');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Verify TLS' }));
    await create();
    await waitFor(() => { expect(http.post).toHaveBeenCalledTimes(1); });
    expect(inputsOf(http.post.mock.calls[0])).toEqual({
      url: 'https://b', api_token: ' s3cret ', spare: null, cert_key: null, notes: null, region: null, tier: null, verify: false,
    });
  });

  it('hides a secret of several lines while it is entered, keeps its lines, and shows it on request', async () => {
    await openNew();
    const key = screen.getByLabelText('Certificate key');
    await userEvent.click(key);
    await userEvent.paste('line one\nline two');
    expect(key).toHaveValue('line one\nline two');
    expect(key).toHaveClass(MASKED);
    await userEvent.click(screen.getByRole('button', { name: 'Show Certificate key' }));
    expect(key).not.toHaveClass(MASKED);
    await userEvent.click(screen.getByRole('button', { name: 'Hide Certificate key' }));
    expect(key).toHaveClass(MASKED);
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'public' } });
    expect(screen.getByLabelText('Notes')).not.toHaveClass(MASKED);
    fireEvent.change(screen.getByLabelText(/^Server URL/), { target: { value: 'https://b' } });
    fireEvent.change(screen.getByLabelText(/^API Token/), { target: { value: 'x' } });
    await create();
    await waitFor(() => { expect(http.post).toHaveBeenCalledTimes(1); });
    expect(inputsOf(http.post.mock.calls[0])).toMatchObject({ cert_key: 'line one\nline two' });
  });

  it('names the version of the inputs it was filled in for', async () => {
    await openNew();
    await userEvent.type(screen.getByLabelText(/^Server URL/), 'https://b');
    await userEvent.type(screen.getByLabelText(/^API Token/), 'x');
    await create();
    await waitFor(() => { expect(http.post).toHaveBeenCalledTimes(1); });
    expect(attributesOf(http.post.mock.calls[0])).toMatchObject({ 'inputs-version': 'v1' });
  });

  it('drops the values when the type changes under them, and asks for them again', async () => {
    await openNew();
    await userEvent.type(screen.getByLabelText(/^API Token/), 's3cret');
    answer({ types: [loosened] });
    await client.invalidateQueries({ queryKey: ['credentialTypes'] });
    expect(await screen.findByText(/type changed/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^API Token/)).not.toHaveAttribute('type', 'password');
    expect(screen.getByLabelText(/^API Token/)).toHaveValue('');
    expect(document.body.innerHTML).not.toContain('s3cret');
  });

  it('drops the values when the API says that the type changed', async () => {
    await openNew();
    await userEvent.type(screen.getByLabelText(/^Server URL/), 'https://b');
    await userEvent.type(screen.getByLabelText(/^API Token/), 's3cret');
    answer({ types: [loosened] });
    http.post.mockRejectedValueOnce(refused(409, 'the inputs of the credential type changed', undefined, 'credential-type-changed'));
    await create();
    expect(await screen.findByText(/type changed/i)).toBeInTheDocument();
    await waitFor(() => { expect(screen.getByLabelText(/^API Token/)).not.toHaveAttribute('type', 'password'); });
    expect(screen.getByLabelText(/^API Token/)).toHaveValue('');
    expect(screen.getByLabelText('Name')).toHaveValue('cloud');
    await userEvent.type(screen.getByLabelText(/^Server URL/), 'https://b');
    await userEvent.type(screen.getByLabelText(/^API Token/), 'public');
    expect(screen.queryByText(/type changed/i)).toBeNull();
    await create();
    await waitFor(() => { expect(http.post).toHaveBeenCalledTimes(2); });
    expect(attributesOf(http.post.mock.calls[1])).toMatchObject({ 'inputs-version': 'v2', inputs: { api_token: 'public' } });
  });

  it.each([
    ['Cancel', () => userEvent.click(screen.getByRole('button', { name: 'Cancel' }))],
    ['Escape', () => userEvent.keyboard('{Escape}')],
    ['the close button', () => userEvent.click(screen.getByRole('button', { name: 'Close' }))],
  ])('drops what was typed when it is left by %s', async (_, leave) => {
    await openNew();
    await userEvent.type(screen.getByLabelText(/^API Token/), 's3cret');
    await leave();
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    await userEvent.click(screen.getByRole('button', { name: /new credential/i }));
    expect(screen.getByLabelText('Name')).toHaveValue('');
    await choose('Type', 'My Cloud');
    expect(screen.getByLabelText(/^API Token/)).toHaveValue('');
  });

  it('does not bring back what was typed when a request is refused after the dialog was left', async () => {
    await openNew();
    await userEvent.type(screen.getByLabelText(/^Server URL/), 'x');
    await userEvent.type(screen.getByLabelText(/^API Token/), 's3cret');
    let refuse!: (error: Error) => void;
    http.post.mockReturnValueOnce(new Promise((_, reject) => { refuse = reject; }));
    await create();
    await userEvent.keyboard('{Escape}');
    refuse(refused(422, 'url must be at most 64 KiB', '/data/attributes/inputs/url'));
    await userEvent.click(await screen.findByRole('button', { name: /new credential/i }));
    await choose('Type', 'My Cloud');
    expect(screen.getByLabelText(/^API Token/)).toHaveValue('');
    expect(screen.getByLabelText(/^Server URL/)).toBeValid();
  });

  it('never gets what was typed into an edit', async () => {
    await openNew();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(await screen.findByRole('button', { name: 'Credential actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    await userEvent.type(await screen.findByLabelText(/^API Token/), 'replacement');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    await userEvent.click(screen.getByRole('button', { name: /new credential/i }));
    await choose('Type', 'My Cloud');
    expect(screen.getByLabelText(/^API Token/)).toHaveValue('');
    await userEvent.keyboard('{Escape}');
    await userEvent.click(await screen.findByRole('button', { name: 'Credential actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    expect(await screen.findByLabelText(/^API Token/)).toHaveValue('');
  });

  it('names every required field that is empty, and sends nothing', async () => {
    await openNew();
    await create();
    expect(screen.getByLabelText(/^Server URL/)).toHaveAccessibleDescription(/Server URL is required/);
    expect(screen.getByLabelText(/^API Token/)).toHaveAccessibleDescription(/API Token is required/);
    expect(http.post).not.toHaveBeenCalled();
  });

  it('shows the refusal of the API at the field it names', async () => {
    await openNew();
    await userEvent.type(screen.getByLabelText(/^Server URL/), 'x');
    await userEvent.type(screen.getByLabelText(/^API Token/), 'x');
    http.post.mockRejectedValueOnce(refused(422, 'url must be at most 64 KiB', '/data/attributes/inputs/url'));
    await create();
    await waitFor(() => { expect(screen.getByLabelText(/^Server URL/)).toHaveAccessibleDescription(/at most 64 KiB/); });
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('drops what was typed when another type is chosen', async () => {
    await openNew();
    await userEvent.type(screen.getByLabelText(/^API Token/), 's3cret');
    await choose('Type', 'Container registry');
    await choose('Type', 'My Cloud');
    expect(screen.getByLabelText(/^API Token/)).toHaveValue('');
  });

  it('offers only the built-in types when the API has no others', async () => {
    answer({ types: refused(404, 'Not Found') as never });
    await renderPage();
    expect(screen.queryByRole('link', { name: /credential types/i })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /new credential/i }));
    await userEvent.click(screen.getByLabelText('Type'));
    expect(await screen.findAllByRole('option')).toHaveLength(8);
  });

  it('offers only the built-in types, and no Retry, to someone who may not read the others', async () => {
    await renderPage();
    expect(screen.getByRole('link', { name: /credential types/i })).toBeInTheDocument();
    // The access went after the types were read once.
    answer({ types: refused(403, 'Forbidden') as never });
    await client.invalidateQueries({ queryKey: ['credentialTypes'] });
    await waitFor(() => { expect(screen.queryByRole('link', { name: /credential types/i })).toBeNull(); });
    await userEvent.click(screen.getByRole('button', { name: /new credential/i }));
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    await userEvent.click(screen.getByLabelText('Type'));
    expect(await screen.findAllByRole('option')).toHaveLength(8);
  });

  it('says that the custom types could not be loaded, and tries again', async () => {
    answer({ types: refused(500, 'broken') as never });
    await renderPage();
    await userEvent.click(screen.getByRole('button', { name: /new credential/i }));
    expect(await screen.findByText(/custom types could not be loaded/i)).toBeInTheDocument();
    answer();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => { expect(screen.queryByText(/custom types could not be loaded/i)).toBeNull(); });
    await choose('Type', 'My Cloud');
    expect(screen.getByLabelText(/^API Token/)).toBeInTheDocument();
  });
});

describe('a stored credential of a custom type', () => {
  it('shows its values, and of a secret only that it is stored', async () => {
    await openEdit();
    expect(screen.getByLabelText(/^Server URL/)).toHaveValue('https://a');
    expect(screen.getByLabelText('Region')).toHaveTextContent('us');
    expect(screen.getByLabelText(/^API Token/)).toHaveValue('');
    expect(screen.getByLabelText(/^API Token/)).toHaveAccessibleDescription(/A value is stored/);
    expect(screen.getByLabelText('Certificate key')).toHaveAccessibleDescription(/No value is stored/);
    expect(screen.queryByRole('button', { name: 'Clear API Token' })).toBeNull(); // required
    expect(screen.queryByRole('button', { name: 'Clear Certificate key' })).toBeNull(); // nothing stored
  });

  it('keeps what is left alone', async () => {
    await openEdit();
    await save();
    await waitFor(() => { expect(http.patch).toHaveBeenCalledTimes(1); });
    expect(inputsOf(http.patch.mock.calls[0])).toBeUndefined();
  });

  it('replaces a secret that is typed into, clears one, and sends only the other fields that changed', async () => {
    await openEdit();
    await userEvent.type(screen.getByLabelText(/^API Token/), 'fresh');
    await userEvent.click(screen.getByRole('button', { name: 'Clear Spare token' }));
    expect(screen.getByRole('group', { name: 'Spare token' })).toHaveTextContent('Cleared when you save');
    await choose('Region', 'Not set');
    await save();
    await waitFor(() => { expect(http.patch).toHaveBeenCalledTimes(1); });
    expect(inputsOf(http.patch.mock.calls[0])).toEqual({ api_token: 'fresh', spare: null, region: null });
  });

  it('sends no inputs when it is saved before the type arrived', async () => {
    const lists = http.get.getMockImplementation()!;
    http.get.mockImplementation((path: string) => (path.includes('/credential-types') ? new Promise(() => {}) : lists(path) as unknown));
    await renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Credential actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    expect(screen.queryByLabelText(/^Server URL/)).toBeNull();
    await save();
    await waitFor(() => { expect(http.patch).toHaveBeenCalledTimes(1); });
    expect(attributesOf(http.patch.mock.calls[0])).not.toHaveProperty('inputs');
  });

  it('leaves a stored key alone that a save would write another way', async () => {
    const keyed = { ...cloud, attributes: { ...cloud.attributes, inputs: { fields: [{ id: 'url', label: 'Server URL' }, { id: 'pub', label: 'Public key', format: 'ssh_private_key', multiline: true }] } } };
    answer({ types: [keyed], credentials: [{ ...stored, attributes: { ...stored.attributes, inputs: { url: 'https://a', pub: 'KEY' }, 'secret-inputs-set': [] } }] });
    await openEdit();
    await userEvent.type(screen.getByLabelText('Name'), '-2');
    await save();
    await waitFor(() => { expect(http.patch).toHaveBeenCalledTimes(1); });
    expect(attributesOf(http.patch.mock.calls[0])).not.toHaveProperty('inputs');
  });

  it('moves the focus with Clear and Keep', async () => {
    await openEdit();
    await userEvent.click(screen.getByRole('button', { name: 'Clear Spare token' }));
    expect(screen.getByRole('button', { name: 'Keep Spare token' })).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Keep Spare token' }));
    expect(screen.getByLabelText('Spare token')).toHaveFocus();
  });

  it('has the lists that name a credential read again after it was saved and after it was deleted', async () => {
    await openEdit();
    const keys = [['templateCredentialOptions', 'acme', 'p1'], ['templateCredentials', 't1'], ['inventoryCredentialOptions', 'acme', null]];
    const fill = () => { for (const key of keys) client.setQueryData(key, []); };
    const stale = () => keys.every((key) => client.getQueryState(key)?.isInvalidated);
    fill();
    await save();
    await waitFor(() => { expect(stale()).toBe(true); });
    fill();
    http.delete.mockResolvedValue({});
    await userEvent.click(await screen.findByRole('button', { name: 'Credential actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => { expect(stale()).toBe(true); });
  });

  it('clears nothing when the type arrives after the form was opened', async () => {
    answer({ types: refused(500, 'broken') as never });
    await renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Credential actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    answer();
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByLabelText(/^Server URL/)).toHaveValue('https://a');
    await save();
    await waitFor(() => { expect(http.patch).toHaveBeenCalledTimes(1); });
    expect(inputsOf(http.patch.mock.calls[0])).toBeUndefined();
  });

  it('keeps a secret whose clearing is taken back', async () => {
    await openEdit();
    await userEvent.click(screen.getByRole('button', { name: 'Clear Spare token' }));
    await userEvent.click(screen.getByRole('button', { name: 'Keep Spare token' }));
    await save();
    await waitFor(() => { expect(http.patch).toHaveBeenCalledTimes(1); });
    expect(inputsOf(http.patch.mock.calls[0])).toBeUndefined();
  });

  it('is listed, filtered and described under the name of its type', async () => {
    const other = { ...stored, id: 'cred-2', attributes: { ...stored.attributes, name: 'other', 'credential-type-name': 'Other' }, relationships: { 'credential-type': { data: { id: 'type-2', type: 'ansible-credential-types' } } } };
    answer({ credentials: [stored, other] });
    await renderPage();
    expect(await screen.findByText('My Cloud')).toBeInTheDocument();
    await choose('Filter by type', 'My Cloud');
    await waitFor(() => { expect(screen.queryByText('other')).toBeNull(); });
    expect(screen.getByText('cloud-prod')).toBeInTheDocument();
    expect(http.get.mock.calls.map(([path]) => new URL(path as string, 'http://x').searchParams.get('filter[type]'))).toContain('custom');
  });

  it('links to the page of the types', async () => {
    await renderPage();
    expect(within(document.querySelector<HTMLElement>('[data-page-header]')!).getByRole('link', { name: 'Credential types' }))
      .toHaveAttribute('href', '/app/acme/settings/credential-types');
  });
});

/** A request that is answered when the test says so. */
function pending(request: typeof http.post) {
  let resolve!: (answer: unknown) => void;
  let reject!: (error: Error) => void;
  request.mockReturnValueOnce(new Promise((yes, no) => { resolve = yes; reject = no; }));
  return { resolve, reject };
}

describe('an answer that arrives after its dialog was closed', () => {
  const leave = async () => {
    await userEvent.keyboard('{Escape}');
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
  };
  const openSecondEdit = async () => {
    await userEvent.click(screen.getAllByRole('button', { name: 'Credential actions' })[1]);
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    await screen.findByLabelText(/^Server URL/);
  };
  const second = { ...stored, id: 'cred-2', attributes: { ...stored.attributes, name: 'cloud-test' } };
  const answers: [string, (request: ReturnType<typeof pending>) => void, () => void][] = [
    ['the type changed', (request) => { request.reject(refused(409, 'the inputs changed', undefined, 'credential-type-changed')); }, () => { expect(toast.error).toHaveBeenCalledWith('the inputs changed'); }],
    ['a field is refused', (request) => { request.reject(refused(422, 'url is too long', '/data/attributes/inputs/url')); }, () => { expect(toast.error).toHaveBeenCalledWith('url is too long'); }],
    ['it was saved', (request) => { request.resolve({ data: stored }); }, () => { expect(toast.success).toHaveBeenCalled(); }],
  ];

  it.each(answers)('leaves a new credential alone: %s', async (_, answerIt, told) => {
    await openNew();
    await userEvent.type(screen.getByLabelText(/^Server URL/), 'https://b');
    await userEvent.type(screen.getByLabelText(/^API Token/), 'first');
    const request = pending(http.post);
    await create();
    await leave();
    await userEvent.click(screen.getByRole('button', { name: /new credential/i }));
    await userEvent.type(screen.getByLabelText('Name'), 'later');
    await choose('Type', 'My Cloud');
    await userEvent.type(screen.getByLabelText(/^API Token/), 'second');
    expect(screen.getByRole('button', { name: 'Create' })).toBeEnabled();
    answerIt(request);
    await waitFor(told);
    expect(screen.getByLabelText('Name')).toHaveValue('later');
    expect(screen.getByLabelText(/^API Token/)).toHaveValue('second');
    expect(screen.getByLabelText(/^Server URL/)).toBeValid();
    expect(screen.queryByText(/inputs changed|type changed|too long/)).toBeNull();
  });

  it.each(answers)('leaves the edit of another credential alone: %s', async (_, answerIt, told) => {
    answer({ credentials: [stored, second] });
    await renderPage();
    await userEvent.click((await screen.findAllByRole('button', { name: 'Credential actions' }))[0]);
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    await userEvent.type(await screen.findByLabelText(/^API Token/), 'first');
    const request = pending(http.patch);
    await save();
    await leave();
    await openSecondEdit();
    await userEvent.type(screen.getByLabelText(/^API Token/), 'second');
    expect(screen.getByRole('button', { name: 'Save Changes' })).toBeEnabled();
    answerIt(request);
    await waitFor(told);
    expect(screen.getByLabelText(/^API Token/)).toHaveValue('second');
    expect(screen.getByLabelText(/^Server URL/)).toBeValid();
    expect(screen.queryByText(/inputs changed|type changed|too long/)).toBeNull();
  });

  it('leaves the question about another credential open', async () => {
    answer({ credentials: [stored, second] });
    await renderPage();
    const askToDelete = async (index: number) => {
      await userEvent.click((await screen.findAllByRole('button', { name: 'Credential actions' }))[index]);
      await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    };
    await askToDelete(0);
    const request = pending(http.delete);
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await leave();
    await askToDelete(1);
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' })).toBeEnabled();
    request.resolve({});
    await waitFor(() => { expect(toast.success).toHaveBeenCalledWith('Credential deleted successfully'); });
    expect(screen.getByRole('dialog')).toHaveTextContent('cloud-test');
  });
});
