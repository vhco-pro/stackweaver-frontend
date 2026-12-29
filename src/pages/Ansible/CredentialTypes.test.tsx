// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The Credential types page (#991, AC-15): a manager creates, edits and deletes a type from AWX's two
// documents, a refusal is shown under the editor it concerns with the member it names, and a type in use
// says what it does not allow. The requests go through the real client functions.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import CredentialTypes from './CredentialTypes';

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('@/api/client', () => ({ apiClient: http }));
const permissions = vi.hoisted(() => ({ canManageAnsible: true }));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => permissions }));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const inputs = { fields: [{ id: 'api_token', label: 'API Token', secret: true }] };
const injectors = { env: { CLOUD_TOKEN: '{{api_token}}' }, extra_vars: { some_var: 'x' }, file: { 'template.cert': 'x', 'template.key': 'x' } };
const type = (id: string, name: string, attributes: Record<string, unknown> = {}) => ({
  id, type: 'ansible-credential-types', attributes: { name, description: '', inputs, injectors, 'credential-count': 0, ...attributes },
});
const refused = (status: number, message: string, pointer?: string) => Object.assign(new Error(message), { status, pointer });

let client: QueryClient;

async function renderPage(...types: unknown[]) {
  if (types.length > 0) http.get.mockResolvedValue({ data: types });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/settings/credential-types']}>
        <Routes><Route path="/app/:orgName/settings/credential-types" element={<CredentialTypes />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await waitFor(() => { expect(screen.queryByTestId('credential-types-loading')).toBeNull(); });
}

const attributesOf = (call: unknown[]) => (JSON.parse(JSON.stringify(call[1])) as { data: { attributes: unknown } }).data.attributes;

async function paste(label: string, text: string) {
  const editor = screen.getByLabelText(label);
  await userEvent.clear(editor);
  await userEvent.click(editor);
  await userEvent.paste(text);
}

beforeEach(() => {
  vi.resetAllMocks();
  permissions.canManageAnsible = true;
  http.get.mockResolvedValue({ data: [] });
  http.post.mockResolvedValue({ data: type('new', 'new') });
  http.patch.mockResolvedValue({ data: type('new', 'new') });
  http.delete.mockResolvedValue({});
});

describe('the list', () => {
  it('shows each type with its fields, what it sets and how many credentials use it', async () => {
    await renderPage(type('t1', 'Cloud', { description: 'A cloud', 'credential-count': 2 }), type('t2', 'Other'));
    const rows = screen.getAllByTestId('credential-type-row');
    expect(rows[0]).toHaveTextContent('Cloud');
    expect(rows[0]).toHaveTextContent('A cloud');
    expect(rows[0]).toHaveTextContent('API Token');
    expect(rows[0]).toHaveTextContent('CLOUD_TOKEN');
    expect(rows[0]).toHaveTextContent('some_var');
    expect(rows[0]).toHaveTextContent('cert, key');
    expect(rows[0]).toHaveTextContent('Used by 2 credentials');
    expect(rows[1]).toHaveTextContent('Not used by a credential');
  });

  it('loads every page', async () => {
    http.get.mockImplementation((path: string) => Promise.resolve(path.includes('5Bnumber%5D=2')
      ? { data: [type('t2', 'Second page')], meta: { pagination: { 'next-page': null } } }
      : { data: [type('t1', 'First page')], meta: { pagination: { 'next-page': 2 } } }));
    await renderPage();
    expect(screen.getByText('First page')).toBeInTheDocument();
    expect(screen.getByText('Second page')).toBeInTheDocument();
  });

  it('offers a reader no way to change anything', async () => {
    permissions.canManageAnsible = false;
    await renderPage(type('t1', 'Cloud'));
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('offers the first type when there is none, and only to a manager', async () => {
    await renderPage();
    expect(screen.getAllByRole('button', { name: 'New credential type' })).toHaveLength(1);
  });

  it('shows a failed load with a retry', async () => {
    http.get.mockRejectedValueOnce(refused(500, 'broken'));
    await renderPage();
    http.get.mockResolvedValue({ data: [type('t1', 'Cloud')] });
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Cloud')).toBeInTheDocument();
  });

  it('says so to someone who may not read them, also after the access was lost', async () => {
    http.get.mockRejectedValue(refused(403, 'Forbidden'));
    await renderPage();
    expect(screen.getByText('You cannot see the credential types')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    http.get.mockResolvedValue({ data: [type('t1', 'Cloud')] });
    await client.invalidateQueries();
    expect(await screen.findByText('Cloud')).toBeInTheDocument();
    http.get.mockRejectedValue(refused(403, 'Forbidden'));
    await client.invalidateQueries();
    expect(await screen.findByText('You cannot see the credential types')).toBeInTheDocument();
    expect(screen.queryByText('Cloud')).toBeNull();
  });

  it('says so when the API has no credential types', async () => {
    http.get.mockRejectedValue(refused(404, 'Not Found'));
    await renderPage();
    expect(screen.getByText('Credential types are not available')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('creating a type', () => {
  const open = async () => {
    await renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'New credential type' }));
    await userEvent.type(screen.getByLabelText(/^Name/), 'Cloud');
  };
  const create = () => userEvent.click(screen.getByRole('button', { name: 'Create' }));

  it('sends the documents pasted from AWX, one in YAML and one in JSON', async () => {
    await open();
    await paste('Inputs', 'fields:\n  - id: api_token\n    label: API Token\n    secret: true\n');
    await paste('Injectors', JSON.stringify(injectors));
    await create();
    await waitFor(() => { expect(http.post).toHaveBeenCalledTimes(1); });
    expect(attributesOf(http.post.mock.calls[0])).toEqual({ name: 'Cloud', description: '', inputs, injectors });
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
  });

  it('does not send a text that is no document, and says where it ends', async () => {
    await open();
    await paste('Injectors', '{"env": {"A": "x"');
    await create();
    expect(screen.getByLabelText('Injectors')).toHaveAccessibleDescription(/not valid JSON or YAML.*line 1/);
    expect(screen.getByLabelText('Inputs')).toBeValid();
    expect(http.post).not.toHaveBeenCalled();
  });

  it('shows the refusal of the API at the member it names, and selects that member', async () => {
    await open();
    await paste('Inputs', '{"fields": [\n  {"id": "a", "label": "A", "secret": true, "default": "x"}\n]}');
    http.post.mockRejectedValueOnce(refused(422, 'a secret field has no default', '/data/attributes/inputs/fields/0/default'));
    await create();
    const editor = screen.getByLabelText<HTMLTextAreaElement>('Inputs');
    await waitFor(() => {
      expect(editor).toHaveAccessibleDescription(/fields\[0\]\.default \(line 2\): a secret field has no default/);
    });
    expect(editor).toHaveFocus();
    expect(editor.value.slice(editor.selectionStart, editor.selectionEnd)).toBe('"default": "x"');
    expect(screen.getByLabelText('Injectors')).toBeValid();
    expect(toast.error).not.toHaveBeenCalled();
    // The refusal goes when the text it is about is edited.
    await userEvent.type(editor, ' ');
    expect(editor).toBeValid();
  });

  it('shows a refusal that names no member in the dialog', async () => {
    await open();
    http.post.mockRejectedValueOnce(refused(409, 'The organization already has a credential type with this name'));
    await create();
    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent('already has a credential type with this name');
  });
});

describe('a stored type', () => {
  it('sends only the document that was changed', async () => {
    await renderPage(type('t1', 'Cloud'));
    await userEvent.click(screen.getByRole('button', { name: 'Edit Cloud' }));
    expect(screen.getByLabelText('Inputs')).toHaveValue(JSON.stringify(inputs, null, 2));
    await paste('Injectors', 'env:\n  OTHER: "{{ api_token }}"\n');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => { expect(http.patch).toHaveBeenCalledTimes(1); });
    expect(http.patch.mock.calls[0][0]).toBe('/ansible/credential-types/t1');
    expect(attributesOf(http.patch.mock.calls[0])).toEqual({ name: 'Cloud', description: '', injectors: { env: { OTHER: '{{ api_token }}' } } });
  });

  it('sends an emptied document as an empty one', async () => {
    await renderPage(type('t1', 'Cloud'));
    await userEvent.click(screen.getByRole('button', { name: 'Edit Cloud' }));
    await userEvent.clear(screen.getByLabelText('Injectors'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => { expect(http.patch).toHaveBeenCalledTimes(1); });
    expect(attributesOf(http.patch.mock.calls[0])).toMatchObject({ injectors: {} });
  });

  it('says why its inputs cannot change and it cannot be deleted while a credential uses it', async () => {
    await renderPage(type('t1', 'Cloud', { 'credential-count': 1 }));
    const remove = screen.getByRole('button', { name: 'Delete Cloud' });
    expect(remove).toBeDisabled();
    expect(remove).toHaveAccessibleDescription(/Used by 1 credential.*cannot be deleted/);
    await userEvent.click(screen.getByRole('button', { name: 'Edit Cloud' }));
    const editor = screen.getByLabelText('Inputs');
    expect(editor).toHaveAttribute('readonly');
    expect(editor).toHaveAccessibleDescription(/1 credential uses this type, so its inputs cannot change/);
    expect(screen.getByLabelText('Injectors')).not.toHaveAttribute('readonly');
  });

  it('gives the focus back to the button that opened a dialog', async () => {
    await renderPage(type('t1', 'Cloud'));
    for (const name of ['New credential type', 'Edit Cloud', 'Delete Cloud']) {
      const button = screen.getByRole('button', { name });
      await userEvent.click(button);
      await screen.findByRole('dialog');
      await userEvent.keyboard('{Escape}');
      await waitFor(() => { expect(button).toHaveFocus(); });
    }
  });

  it.each([['another type is left', [type('t2', 'Other')]], ['none is left', []]])('moves the focus to a control that stays after a delete: %s', async (_, left) => {
    await renderPage(type('t1', 'Cloud'), ...left);
    http.delete.mockImplementation(() => {
      http.get.mockResolvedValue({ data: left });
      return Promise.resolve({});
    });
    await userEvent.click(screen.getByRole('button', { name: 'Delete Cloud' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(screen.queryByText('Cloud')).toBeNull();
    expect(screen.getByRole('button', { name: 'New credential type' })).toHaveFocus();
  });

  it('has the lists that show its name read again after a change', async () => {
    await renderPage(type('t1', 'Cloud'));
    const keys = [['credentials', 'acme', 'all'], ['templateCredentialOptions', 'acme', 'p1'], ['templateCredentials', 't1']];
    for (const key of keys) client.setQueryData(key, []);
    await userEvent.click(screen.getByRole('button', { name: 'Edit Cloud' }));
    await userEvent.type(screen.getByLabelText(/^Name/), ' 2');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => { expect(keys.every((key) => client.getQueryState(key)?.isInvalidated)).toBe(true); });
  });

  it('deletes after a confirmation', async () => {
    await renderPage(type('t1', 'Cloud'));
    await userEvent.click(screen.getByRole('button', { name: 'Delete Cloud' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => { expect(http.delete).toHaveBeenCalledWith('/ansible/credential-types/t1'); });
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
  });

  it('shows in the confirmation that a credential was created in the meantime', async () => {
    await renderPage(type('t1', 'Cloud'));
    http.delete.mockRejectedValueOnce(refused(409, 'Credentials use this credential type.'));
    http.get.mockResolvedValue({ data: [type('t1', 'Cloud', { 'credential-count': 1 })] });
    await userEvent.click(screen.getByRole('button', { name: 'Delete Cloud' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Credentials use this credential type.');
    // The list is read again, so the row knows it too.
    await waitFor(() => { expect(screen.getByTestId('credential-type-row')).toHaveTextContent('Used by 1 credential'); });
  });
});

describe('an answer that arrives after its dialog was closed', () => {
  const answers: [string, (yes: (answer: unknown) => void, no: (error: Error) => void) => void, () => void][] = [
    ['it was saved', (yes) => { yes({ data: type('t1', 'Cloud') }); }, () => { expect(toast.success).toHaveBeenCalledWith('Credential type saved'); }],
    ['it is refused', (_, no) => { no(refused(422, 'the name is taken', '/data/attributes/name')); }, () => { expect(toast.error).toHaveBeenCalledWith('the name is taken'); }],
  ];

  it.each(answers)('leaves a new type alone: %s', async (_, answerIt, told) => {
    await renderPage(type('t1', 'Cloud'));
    let yes!: (answer: unknown) => void;
    let no!: (error: Error) => void;
    http.patch.mockReturnValueOnce(new Promise((resolve, reject) => { yes = resolve; no = reject; }));
    await userEvent.click(screen.getByRole('button', { name: 'Edit Cloud' }));
    await userEvent.type(screen.getByLabelText(/^Name/), ' 2');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    await userEvent.click(screen.getByRole('button', { name: 'New credential type' }));
    await userEvent.type(screen.getByLabelText(/^Name/), 'Later');
    expect(screen.getByRole('button', { name: 'Create' })).toBeEnabled();
    answerIt(yes, no);
    await waitFor(told);
    expect(screen.getByLabelText(/^Name/)).toHaveValue('Later');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('leaves the question about another type open', async () => {
    await renderPage(type('t1', 'Cloud'), type('t2', 'Other'));
    let deleted!: (answer: unknown) => void;
    http.delete.mockReturnValueOnce(new Promise((resolve) => { deleted = resolve; }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete Cloud' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    await userEvent.click(screen.getByRole('button', { name: 'Delete Other' }));
    deleted({});
    await waitFor(() => { expect(toast.success).toHaveBeenCalledWith('Credential type deleted'); });
    expect(screen.getByRole('dialog')).toHaveTextContent('Other');
  });
});
