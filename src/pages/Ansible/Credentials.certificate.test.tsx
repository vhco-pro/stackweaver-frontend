// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The signed certificate of a machine credential's key: it is no secret, so an edit shows the stored one, and a
// new key starts without the certificate of the old one.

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

const FIELD = 'Signed certificate (optional)';
const stored = 'ssh-ed25519-cert-v01@openssh.com AAAAold deploy';
const capable = { capabilities: ['connection-settings', 'ssh-certificate'] };
const row = (attributes: Record<string, unknown> = {}) => ({
  id: 'cred-1',
  type: 'ansible-credentials',
  attributes: { name: 'deploy', 'credential-type': 'ssh', 'has-ssh-private-key': true, 'ssh-certificate': stored, ...attributes },
  relationships: { project: { data: null } },
});

const sentBy = (mock: typeof http.post) =>
  (JSON.parse(JSON.stringify(mock.mock.calls[0][1])) as { data: { attributes: Record<string, unknown> } }).data.attributes;

async function renderPage(rows: unknown[], meta: Record<string, unknown>) {
  http.get.mockResolvedValue({ data: rows, meta });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/app/acme/ansible/credentials']}><Credentials /></MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByRole('heading', { name: 'Credentials' });
}

async function openNew(meta: Record<string, unknown>) {
  await renderPage([], meta);
  await userEvent.click(await screen.findByRole('button', { name: 'New Credential' }));
  const dialog = within(await screen.findByRole('dialog'));
  fireEvent.change(dialog.getByLabelText('Name'), { target: { value: 'new' } });
  await userEvent.click(dialog.getByRole('combobox', { name: 'Available to' }));
  await userEvent.click(await screen.findByRole('option', { name: 'Whole organization' }));
  return dialog;
}

async function openEdit(meta: Record<string, unknown>, attributes?: Record<string, unknown>) {
  await renderPage([row(attributes)], meta);
  await userEvent.click(await screen.findByRole('button', { name: 'Credential actions' }));
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
  return within(await screen.findByRole('dialog'));
}

const type = (dialog: ReturnType<typeof within>, label: string, value: string) =>
  fireEvent.change(dialog.getByLabelText(label), { target: { value } });

async function save(dialog: ReturnType<typeof within>) {
  await userEvent.click(dialog.getByRole('button', { name: 'Save Changes' }));
  await waitFor(() => expect(http.patch).toHaveBeenCalledTimes(1));
  return sentBy(http.patch);
}

beforeEach(() => {
  vi.clearAllMocks();
  http.post.mockResolvedValue({ data: row() });
  http.patch.mockResolvedValue({ data: row() });
});

describe('the certificate of a machine credential', () => {
  it('goes with a new key', async () => {
    const dialog = await openNew(capable);
    type(dialog, 'SSH Private Key', 'key');
    type(dialog, FIELD, `${stored}\n`);
    await userEvent.click(dialog.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(http.post).toHaveBeenCalledTimes(1));
    expect(sentBy(http.post)).toHaveProperty('ssh-certificate', stored);
  });

  it('has no field with an API that does not store one', async () => {
    const dialog = await openNew({ capabilities: ['connection-settings'] });
    expect(dialog.queryByLabelText(FIELD)).toBeNull();
  });

  it('is shown in an edit, and sent only when it changed', async () => {
    const dialog = await openEdit(capable);
    expect(dialog.getByLabelText(FIELD)).toHaveValue(stored);
    expect(await save(dialog)).not.toHaveProperty('ssh-certificate');
  });

  it('is renewed or removed on its own', async () => {
    const dialog = await openEdit(capable);
    type(dialog, FIELD, '');
    const sent = await save(dialog);
    expect(sent).toHaveProperty('ssh-certificate', '');
    expect(sent).not.toHaveProperty('ssh-private-key');
  });

  it('of the old key does not stay with a new one', async () => {
    const dialog = await openEdit(capable);
    await userEvent.click(dialog.getByRole('button', { name: 'Replace key' }));
    expect(dialog.getByLabelText(FIELD)).toHaveValue('');
    type(dialog, 'New private key', 'new key');
    expect(await save(dialog)).toHaveProperty('ssh-certificate', '');
  });

  it('is back when the current key is kept after all', async () => {
    const dialog = await openEdit(capable);
    await userEvent.click(dialog.getByRole('button', { name: 'Replace key' }));
    type(dialog, FIELD, 'another');
    await userEvent.click(dialog.getByRole('button', { name: 'Keep current key' }));
    expect(dialog.getByLabelText(FIELD)).toHaveValue(stored);
  });

  it('goes with a key that is removed', async () => {
    const dialog = await openEdit(capable, { 'credential-type': 'machine-ssh', 'has-password': true });
    await userEvent.click(dialog.getByRole('button', { name: 'Remove key' }));
    expect(dialog.queryByLabelText(FIELD)).toBeNull();
    expect(await save(dialog)).toMatchObject({ 'ssh-private-key': '', 'ssh-certificate': '' });
  });

  it('that fits another key is refused at its field', async () => {
    http.patch.mockRejectedValueOnce(Object.assign(
      new Error('This certificate was signed for another key.'), { status: 422, pointer: '/data/attributes/ssh-certificate' }));
    const dialog = await openEdit(capable);
    type(dialog, FIELD, 'another');
    await save(dialog);
    await waitFor(() => expect(dialog.getByLabelText(FIELD)).toHaveAccessibleDescription(/signed for another key/));
  });
});
