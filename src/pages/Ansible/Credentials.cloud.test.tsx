// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The key of an AWS credential, with the session token of a temporary one, and the cloud of an Azure one: their
// fields are on the page when the credentials list says that the API has them, and the parts of a key are
// replaced together.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Credentials from './Credentials';

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('@/api/client', () => ({ projectsApi: { listAll: vi.fn().mockResolvedValue([]) }, apiClient: http }));
vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ currentOrg: { id: 'org-1', name: 'acme' } }),
}));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => ({ canManageCredentials: true, canManageAnsible: true }) }));
vi.mock('@/hooks/useCredentialTypes', () => ({ useCredentialTypes: () => ({ types: null, isError: false, refetch: vi.fn() }) }));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const capable = { capabilities: ['connection-settings', 'aws-session-token', 'azure-cloud-environment'] };
const aws = (attributes: Record<string, unknown> = {}) => ({
  id: 'cred-1',
  type: 'ansible-credentials',
  attributes: { name: 'aws-prod', 'credential-type': 'aws', 'has-aws-session-token': false, ...attributes },
  relationships: { project: { data: null } },
});

/** What a request holds under data.attributes, as it goes over the wire: without undefined members. */
const sentBy = (mock: typeof http.post) =>
  (JSON.parse(JSON.stringify(mock.mock.calls[0][1])) as { data: { attributes: Record<string, unknown> } }).data.attributes;

async function renderPage(rows: unknown[], meta?: Record<string, unknown>) {
  http.get.mockResolvedValue({ data: rows, meta });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/app/acme/ansible/credentials']}><Credentials /></MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByRole('heading', { name: 'Credentials' });
}

async function openNew(type: string, meta?: Record<string, unknown>) {
  await renderPage([], meta);
  await userEvent.click(await screen.findByRole('button', { name: 'New Credential' }));
  const dialog = within(await screen.findByRole('dialog'));
  await userEvent.click(dialog.getByRole('combobox', { name: 'Type' }));
  await userEvent.click(await screen.findByRole('option', { name: type }));
  fireEvent.change(dialog.getByLabelText('Name'), { target: { value: 'new' } });
  await userEvent.click(dialog.getByRole('combobox', { name: 'Available to' }));
  await userEvent.click(await screen.findByRole('option', { name: 'Whole organization' }));
  return dialog;
}

async function openEdit(row: unknown, meta?: Record<string, unknown>) {
  await renderPage([row], meta);
  await userEvent.click(await screen.findByRole('button', { name: 'Credential actions' }));
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
  return within(await screen.findByRole('dialog'));
}

const type = (dialog: ReturnType<typeof within>, label: string, value: string) =>
  fireEvent.change(dialog.getByLabelText(label), { target: { value } });
const save = (dialog: ReturnType<typeof within>) => userEvent.click(dialog.getByRole('button', { name: 'Save Changes' }));

beforeEach(() => {
  vi.clearAllMocks();
  http.post.mockResolvedValue({ data: aws() });
  http.patch.mockResolvedValue({ data: aws() });
});

describe('an AWS credential', () => {
  it('is created with the session token of a temporary key', async () => {
    const dialog = await openNew('AWS', capable);
    type(dialog, 'Access Key ID', 'ASIAEXAMPLE');
    type(dialog, 'Secret Access Key', 'secret');
    expect(dialog.getByLabelText('Session token (optional)')).toHaveAttribute('type', 'password');
    type(dialog, 'Session token (optional)', 'token');
    await userEvent.click(dialog.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(http.post).toHaveBeenCalledTimes(1));
    expect(sentBy(http.post)).toMatchObject({
      'aws-access-key-id': 'ASIAEXAMPLE', 'aws-secret-access-key': 'secret', 'aws-session-token': 'token',
    });
  });

  it('sends no session token when none was given, nor one typed before the type was changed', async () => {
    const dialog = await openNew('AWS', capable);
    type(dialog, 'Session token (optional)', 'token');
    await userEvent.click(dialog.getByRole('combobox', { name: 'Type' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Azure' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(http.post).toHaveBeenCalledTimes(1));
    expect(sentBy(http.post)).not.toHaveProperty('aws-session-token');
  });

  it('has no field for the token, and no way to replace its key, with an API that does not store one', async () => {
    const created = await openNew('AWS', { capabilities: ['connection-settings'] });
    expect(created.queryByLabelText('Session token (optional)')).toBeNull();
    await userEvent.keyboard('{Escape}');
  });

  it('leaves the edit as it is with an API that does not store a token', async () => {
    const dialog = await openEdit(aws(), { capabilities: ['connection-settings'] });
    expect(dialog.queryByRole('button', { name: 'Replace access key' })).toBeNull();
  });

  it('keeps its key when nothing of it was changed', async () => {
    const dialog = await openEdit(aws({ 'has-aws-session-token': true }), capable);
    expect(dialog.getByRole('group', { name: 'Access key' })).toHaveTextContent('With a session token');
    await save(dialog);
    await waitFor(() => expect(http.patch).toHaveBeenCalledTimes(1));
    for (const name of ['aws-access-key-id', 'aws-secret-access-key', 'aws-session-token']) {
      expect(sentBy(http.patch)).not.toHaveProperty(name);
    }
  });

  it('gets the three parts of a new temporary key together', async () => {
    const dialog = await openEdit(aws({ 'has-aws-session-token': true }), capable);
    await userEvent.click(dialog.getByRole('button', { name: 'Replace access key' }));
    type(dialog, 'New access key ID', 'ASIANEW');
    type(dialog, 'New secret access key', 'new-secret');
    type(dialog, 'Session token (optional)', 'new-token');
    await save(dialog);
    await waitFor(() => expect(http.patch).toHaveBeenCalledTimes(1));
    expect(sentBy(http.patch)).toMatchObject({
      'aws-access-key-id': 'ASIANEW', 'aws-secret-access-key': 'new-secret', 'aws-session-token': 'new-token',
    });
  });

  it('loses the stored token with a new key that has none', async () => {
    const dialog = await openEdit(aws({ 'has-aws-session-token': true }), capable);
    await userEvent.click(dialog.getByRole('button', { name: 'Replace access key' }));
    type(dialog, 'New access key ID', 'AKIANEW');
    type(dialog, 'New secret access key', 'new-secret');
    await save(dialog);
    await waitFor(() => expect(http.patch).toHaveBeenCalledTimes(1));
    expect(sentBy(http.patch)).toHaveProperty('aws-session-token', '');
  });

  // Another window may have stored a token since this one was opened.
  it('sends an empty token with a new key also when it knows of no stored one', async () => {
    const dialog = await openEdit(aws({ 'has-aws-session-token': false }), capable);
    await userEvent.click(dialog.getByRole('button', { name: 'Replace access key' }));
    type(dialog, 'New access key ID', 'AKIANEW');
    type(dialog, 'New secret access key', 'new-secret');
    await save(dialog);
    await waitFor(() => expect(http.patch).toHaveBeenCalledTimes(1));
    expect(sentBy(http.patch)).toHaveProperty('aws-session-token', '');
  });

  it('asks for the missing part of a new key before it sends anything', async () => {
    const dialog = await openEdit(aws(), capable);
    await userEvent.click(dialog.getByRole('button', { name: 'Replace access key' }));
    await save(dialog);
    expect(dialog.getByLabelText('New access key ID')).toHaveAccessibleDescription(/Enter the new access key ID/);
    type(dialog, 'New access key ID', 'AKIANEW');
    await save(dialog);
    expect(dialog.getByLabelText('New secret access key')).toHaveAccessibleDescription(/Enter the new secret access key/);
    expect(http.patch).not.toHaveBeenCalled();
    await userEvent.click(dialog.getByRole('button', { name: 'Keep current access key' }));
    await save(dialog);
    await waitFor(() => expect(http.patch).toHaveBeenCalledTimes(1));
    expect(sentBy(http.patch)).not.toHaveProperty('aws-access-key-id');
  });

  it('shows a refusal of the token at its field', async () => {
    http.post.mockRejectedValueOnce(Object.assign(
      new Error('A session token needs its key.'), { status: 422, pointer: '/data/attributes/aws-session-token' }));
    const dialog = await openNew('AWS', capable);
    type(dialog, 'Session token (optional)', 'token');
    await userEvent.click(dialog.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(dialog.getByLabelText('Session token (optional)')).toHaveAccessibleDescription(/needs its key/));
  });
});

describe('an Azure credential', () => {
  const azure = (cloud: string) => ({
    id: 'cred-2',
    type: 'ansible-credentials',
    attributes: { name: 'azure-gov', 'credential-type': 'azure', 'azure-subscription-id': '', 'azure-cloud-environment': cloud },
    relationships: { project: { data: null } },
  });
  const choose = async (dialog: ReturnType<typeof within>, cloud: string) => {
    await userEvent.click(dialog.getByRole('combobox', { name: 'Cloud (optional)' }));
    await userEvent.click(await screen.findByRole('option', { name: cloud }));
  };

  it('is created in the chosen cloud', async () => {
    const dialog = await openNew('Azure', capable);
    expect(dialog.getByRole('combobox', { name: 'Cloud (optional)' })).toHaveTextContent('Not set');
    await choose(dialog, 'Azure US Government');
    await userEvent.click(dialog.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(http.post).toHaveBeenCalledTimes(1));
    expect(sentBy(http.post)).toHaveProperty('azure-cloud-environment', 'AzureUSGovernment');
  });

  it('has no choice of cloud with an API that does not store one', async () => {
    const dialog = await openNew('Azure', { capabilities: ['connection-settings'] });
    expect(dialog.queryByRole('combobox', { name: 'Cloud (optional)' })).toBeNull();
    await userEvent.click(dialog.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(http.post).toHaveBeenCalledTimes(1));
    expect(sentBy(http.post)).not.toHaveProperty('azure-cloud-environment');
  });

  it('gets another cloud, or none, in an edit', async () => {
    const dialog = await openEdit(azure('AzureChinaCloud'), capable);
    expect(dialog.getByRole('combobox', { name: 'Cloud (optional)' })).toHaveTextContent('Azure China');
    await choose(dialog, 'Not set');
    await save(dialog);
    await waitFor(() => expect(http.patch).toHaveBeenCalledTimes(1));
    expect(sentBy(http.patch)).toHaveProperty('azure-cloud-environment', '');
  });

  it('sends no cloud with an edit that leaves it', async () => {
    const dialog = await openEdit(azure('AzureChinaCloud'), capable);
    await save(dialog);
    await waitFor(() => expect(http.patch).toHaveBeenCalledTimes(1));
    expect(sentBy(http.patch)).not.toHaveProperty('azure-cloud-environment');
  });
});
