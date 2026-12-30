// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// An Azure credential's subscription ID (#928) can be changed on the page, and only when the API
// answers the attribute: an API without it would accept the write and drop the value. A machine
// credential's key, passphrase, become settings and port (#1626) have their fields when the list says
// that the API has them.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ansibleCredentialsApi } from '@/api/ansible';
import Credentials from './Credentials';

vi.mock('@/api/ansible', () => ({
  ansibleCredentialsApi: { list: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
}));
const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('@/api/client', () => ({
  projectsApi: { listAll: vi.fn().mockResolvedValue([]) },
  apiClient: http,
}));
vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ currentOrg: { id: 'org-1', name: 'acme' } }),
}));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => ({ canManageCredentials: true, canManageAnsible: true }) }));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const subscription = '33333333-3333-3333-3333-333333333333';
const credential = (attributes: Record<string, unknown>) => ({
  id: 'cred-1',
  type: 'ansible-credentials',
  attributes: { name: 'azure-prod', 'credential-type': 'azure', ...attributes },
});

async function openEdit(attributes: Record<string, unknown>) {
  vi.mocked(ansibleCredentialsApi.list).mockResolvedValue({ data: [credential(attributes)] });
  vi.mocked(ansibleCredentialsApi.update).mockResolvedValue({ data: credential(attributes) });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/app/acme/ansible/credentials']}>
        <Credentials />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByText('azure-prod');
  await userEvent.click(screen.getByRole('button', { name: /actions|menu|options/i }));
  await userEvent.click(await screen.findByRole('menuitem', { name: /edit/i }));
  await screen.findByRole('dialog');
}

describe('editing an Azure credential', () => {
  beforeEach(() => vi.clearAllMocks());

  it('clears just the description', async () => {
    await openEdit({ description: 'Cloud login' });
    await userEvent.clear(screen.getByLabelText('Description'));
    await userEvent.click(screen.getByRole('button', { name: /save changes/i }));
    await waitFor(() => expect(ansibleCredentialsApi.update).toHaveBeenCalledWith(
      'cred-1', { description: '' }));
  });

  it('sends the changed subscription ID', async () => {
    await openEdit({ 'azure-subscription-id': '' });
    await userEvent.click(screen.getByLabelText(/subscription id/i));
    await userEvent.paste(subscription);
    await userEvent.click(screen.getByRole('button', { name: /save changes/i }));
    await waitFor(() => expect(ansibleCredentialsApi.update).toHaveBeenCalledWith(
      'cred-1', expect.objectContaining({ azure_subscription_id: subscription })));
  });

  it('sends nothing for a subscription ID that was not changed', async () => {
    await openEdit({ 'azure-subscription-id': subscription });
    await userEvent.click(screen.getByRole('button', { name: /save changes/i }));
    await waitFor(() => expect(ansibleCredentialsApi.update).toHaveBeenCalledTimes(1));
    expect(vi.mocked(ansibleCredentialsApi.update).mock.calls[0][1]).not.toHaveProperty('azure_subscription_id');
  });

  it('sends an empty value to clear it', async () => {
    await openEdit({ 'azure-subscription-id': subscription });
    await userEvent.clear(screen.getByLabelText(/subscription id/i));
    await userEvent.click(screen.getByRole('button', { name: /save changes/i }));
    await waitFor(() => expect(ansibleCredentialsApi.update).toHaveBeenCalledWith(
      'cred-1', expect.objectContaining({ azure_subscription_id: '' })));
  });

  it('leaves the field out when the API does not answer the attribute', async () => {
    await openEdit({});
    expect(screen.queryByLabelText(/subscription id/i)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /save changes/i }));
    await waitFor(() => expect(ansibleCredentialsApi.update).toHaveBeenCalled());
    expect(vi.mocked(ansibleCredentialsApi.update).mock.calls[0][1]).not.toHaveProperty('azure_subscription_id');
  });
});

const capable = { capabilities: ['connection-settings'] };
const key = '-----BEGIN OPENSSH PRIVATE KEY-----\nnew\n-----END OPENSSH PRIVATE KEY-----\n';

/** What a request body holds under data.attributes, as it goes over the wire: without undefined members. */
const sentBy = (body: unknown) =>
  (JSON.parse(JSON.stringify(body)) as { data: { attributes: Record<string, unknown> } }).data.attributes;

describe('a machine credential', () => {
  const machine = (attributes: Record<string, unknown> = {}) => ({
    id: 'cred-1',
    type: 'ansible-credentials',
    attributes: {
      name: 'deploy-key', 'credential-type': 'ssh', username: 'deploy', 'has-ssh-private-key': true, 'has-ssh-passphrase': false,
      'ssh-become-user': '', 'become-method': '', 'ssh-port': null, 'applies-connection-settings': false, ...attributes,
    },
    relationships: { project: { data: null } },
  });

  // The page's requests go through the real client functions, so a test sees the body the API gets.
  beforeEach(async () => {
    vi.clearAllMocks();
    const actual = await vi.importActual<typeof import('@/api/ansible')>('@/api/ansible');
    vi.mocked(ansibleCredentialsApi.create).mockImplementation(actual.ansibleCredentialsApi.create);
    vi.mocked(ansibleCredentialsApi.update).mockImplementation(actual.ansibleCredentialsApi.update);
    http.post.mockResolvedValue({ data: machine() });
    http.patch.mockResolvedValue({ data: machine() });
  });

  async function renderPage(rows: unknown[], meta?: Record<string, unknown>) {
    vi.mocked(ansibleCredentialsApi.list).mockResolvedValue({ data: rows, meta } as never);
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/app/acme/ansible/credentials']}>
          <Credentials />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByRole('heading', { name: 'Credentials' });
  }

  async function openNew(meta?: Record<string, unknown>, type?: string) {
    await renderPage([], meta);
    await userEvent.click(await screen.findByRole('button', { name: 'New Credential' }));
    const dialog = within(await screen.findByRole('dialog'));
    if (type) {
      await userEvent.click(dialog.getByRole('combobox', { name: 'Type' }));
      await userEvent.click(await screen.findByRole('option', { name: type }));
    }
    fireEvent.change(dialog.getByLabelText('Name'), { target: { value: 'new-key' } });
    await userEvent.click(dialog.getByRole('combobox', { name: 'Available to' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Whole organization' }));
    return dialog;
  }

  async function openMachineEdit(attributes?: Record<string, unknown>, meta: Record<string, unknown> | undefined = capable) {
    await renderPage([machine(attributes)], meta);
    await userEvent.click(await screen.findByRole('button', { name: 'Credential actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    return within(await screen.findByRole('dialog'));
  }

  const chooseMethod = async (dialog: ReturnType<typeof within>, method: string) => {
    await userEvent.click(dialog.getByRole('combobox', { name: 'Become method' }));
    await userEvent.click(await screen.findByRole('option', { name: method }));
  };
  const save = (dialog: ReturnType<typeof within>) => userEvent.click(dialog.getByRole('button', { name: 'Save Changes' }));

  describe.each([['SSH'], ['Machine SSH']])('of type %s', (type) => {
    it('is created with its key, passphrase, become settings and port, from an empty list', async () => {
      const dialog = await openNew(capable, type);
      await userEvent.click(dialog.getByLabelText(/private key/i));
      await userEvent.paste(key);
      fireEvent.change(dialog.getByLabelText(/key passphrase \(optional\)/i), { target: { value: 'phrase' } });
      await chooseMethod(dialog, 'su');
      fireEvent.change(dialog.getByLabelText('Become user'), { target: { value: 'app' } });
      fireEvent.change(dialog.getByLabelText('SSH port'), { target: { value: '2222' } });
      await userEvent.click(dialog.getByRole('button', { name: 'Create' }));
      await waitFor(() => expect(http.post).toHaveBeenCalledTimes(1));
      expect(sentBy(http.post.mock.calls[0][1])).toMatchObject({
        'ssh-private-key': key, 'ssh-passphrase': 'phrase', 'become-method': 'su', 'ssh-become-user': 'app', 'ssh-port': 2222,
      });
    });

    it('is created without any of them', async () => {
      const dialog = await openNew(capable, type);
      expect(dialog.getByRole('combobox', { name: 'Become method' })).toHaveTextContent('Not set');
      expect(dialog.getByLabelText('Become user')).toHaveValue('');
      expect(dialog.getByLabelText('SSH port')).toHaveValue('');
      await userEvent.click(dialog.getByRole('button', { name: 'Create' }));
      await waitFor(() => expect(http.post).toHaveBeenCalledTimes(1));
      const sent = sentBy(http.post.mock.calls[0][1]);
      for (const name of ['ssh-passphrase', 'become-method', 'ssh-become-user', 'ssh-port']) expect(sent).not.toHaveProperty(name);
    });
  });

  it('sends the VMware login when creating a credential', async () => {
    const dialog = await openNew(capable, 'VMware');
    const user = userEvent.setup();
    await user.type(dialog.getByLabelText('Username'), 'automation');
    await user.type(dialog.getByLabelText('Password'), 'test-password');
    await user.click(dialog.getByRole('button', { name: /^Create/i }));
    await waitFor(() => expect(http.post).toHaveBeenCalled());
    expect(sentBy(http.post.mock.calls[0][1])).toMatchObject({
      'credential-type': 'vmware', username: 'automation', password: 'test-password',
    });
  });

  it('has the fields on an edit of either type, and a vault credential has none', async () => {
    for (const [type, has] of [['ssh', true], ['machine-ssh', true], ['vault', false]] as const) {
      const dialog = await openMachineEdit({ 'credential-type': type });
      expect(dialog.queryByLabelText('Become user') !== null, type).toBe(has);
      expect(dialog.queryByLabelText('SSH port') !== null, type).toBe(has);
      expect(dialog.queryByRole('combobox', { name: 'Become method' }) !== null, type).toBe(has);
      expect(dialog.queryByRole('button', { name: 'Replace key' }) !== null, type).toBe(has);
      cleanup();
    }
    const dialog = await openNew(capable, 'Ansible Vault');
    expect(dialog.queryByLabelText('Become user')).toBeNull();
  });

  it('shows the stored settings, and sends only what was changed', async () => {
    const dialog = await openMachineEdit({ 'ssh-become-user': 'app', 'become-method': 'su', 'ssh-port': 2222, 'has-ssh-passphrase': true });
    expect(dialog.getByRole('combobox', { name: 'Become method' })).toHaveTextContent('su');
    expect(dialog.getByLabelText('Become user')).toHaveValue('app');
    expect(dialog.getByLabelText('SSH port')).toHaveValue('2222');
    await userEvent.clear(dialog.getByLabelText('SSH port'));
    await save(dialog);
    await waitFor(() => expect(http.patch).toHaveBeenCalledTimes(1));
    const sent = sentBy(http.patch.mock.calls[0][1]);
    expect(sent).toHaveProperty('ssh-port', null);
    for (const name of ['ssh-become-user', 'become-method', 'ssh-private-key', 'ssh-passphrase']) expect(sent).not.toHaveProperty(name);
  });

  it('clears the become user and the method', async () => {
    const dialog = await openMachineEdit({ 'ssh-become-user': 'app', 'become-method': 'su' });
    await userEvent.clear(dialog.getByLabelText('Become user'));
    await chooseMethod(dialog, 'Not set');
    await save(dialog);
    await waitFor(() => expect(http.patch).toHaveBeenCalledTimes(1));
    const sent = sentBy(http.patch.mock.calls[0][1]);
    expect(sent).toMatchObject({ 'ssh-become-user': '', 'become-method': '' });
    expect(sent).not.toHaveProperty('ssh-port');
  });

  it('refuses a port that is no number before it sends anything', async () => {
    const dialog = await openMachineEdit();
    await userEvent.type(dialog.getByLabelText('SSH port'), '22a');
    await save(dialog);
    expect(await dialog.findByText('Enter a port from 1 to 65535.')).toBeInTheDocument();
    expect(http.patch).not.toHaveBeenCalled();
  });

  it('never shows a stored key or passphrase, and replaces them together', async () => {
    const dialog = await openMachineEdit({ 'has-ssh-passphrase': true });
    expect(dialog.queryByLabelText(/new private key/i)).toBeNull();
    await userEvent.click(dialog.getByRole('button', { name: 'Replace key' }));
    expect(dialog.getByLabelText(/new private key/i)).toHaveValue('');
    expect(dialog.getByLabelText(/key passphrase \(optional\)/i)).toHaveValue('');
    await userEvent.click(dialog.getByLabelText(/new private key/i));
    await userEvent.paste(key);
    await userEvent.type(dialog.getByLabelText(/key passphrase \(optional\)/i), 'phrase');
    await save(dialog);
    await waitFor(() => expect(http.patch).toHaveBeenCalledTimes(1));
    expect(sentBy(http.patch.mock.calls[0][1])).toMatchObject({ 'ssh-private-key': key, 'ssh-passphrase': 'phrase' });
  });

  it('sends an empty passphrase with a new key that has none, because the stored one would not open it', async () => {
    const dialog = await openMachineEdit({ 'has-ssh-passphrase': true });
    await userEvent.click(dialog.getByRole('button', { name: 'Replace key' }));
    await userEvent.click(dialog.getByLabelText(/new private key/i));
    await userEvent.paste(key);
    await save(dialog);
    await waitFor(() => expect(http.patch).toHaveBeenCalledTimes(1));
    expect(sentBy(http.patch.mock.calls[0][1])).toMatchObject({ 'ssh-private-key': key, 'ssh-passphrase': '' });
  });

  it('asks for the key when Replace key was chosen and none was given', async () => {
    const dialog = await openMachineEdit();
    await userEvent.click(dialog.getByRole('button', { name: 'Replace key' }));
    await save(dialog);
    expect(await dialog.findByText('Paste the new private key, or keep the current one.')).toBeInTheDocument();
    expect(http.patch).not.toHaveBeenCalled();
    await userEvent.click(dialog.getByRole('button', { name: 'Keep current key' }));
    await save(dialog);
    await waitFor(() => expect(http.patch).toHaveBeenCalledTimes(1));
    expect(sentBy(http.patch.mock.calls[0][1])).not.toHaveProperty('ssh-private-key');
  });

  it('replaces the passphrase alone, and removes it', async () => {
    let dialog = await openMachineEdit({ 'has-ssh-passphrase': true });
    await userEvent.click(dialog.getByRole('button', { name: 'Replace passphrase' }));
    await userEvent.type(dialog.getByLabelText('New key passphrase'), 'phrase');
    await save(dialog);
    await waitFor(() => expect(http.patch).toHaveBeenCalledTimes(1));
    let sent = sentBy(http.patch.mock.calls[0][1]);
    expect(sent).toHaveProperty('ssh-passphrase', 'phrase');
    expect(sent).not.toHaveProperty('ssh-private-key');

    cleanup();
    dialog = await openMachineEdit({ 'has-ssh-passphrase': true });
    await userEvent.click(dialog.getByRole('button', { name: 'Remove passphrase' }));
    await save(dialog);
    await waitFor(() => expect(http.patch).toHaveBeenCalledTimes(2));
    sent = sentBy(http.patch.mock.calls[1][1]);
    expect(sent).toHaveProperty('ssh-passphrase', '');
    expect(sent).not.toHaveProperty('ssh-private-key');
  });

  it('shows a refusal at the field it names', async () => {
    const refusal = Object.assign(new Error('ssh-become-user must be an account name'), { status: 422, pointer: '/data/attributes/ssh-become-user' });
    http.patch.mockRejectedValueOnce(refusal);
    const dialog = await openMachineEdit();
    await userEvent.type(dialog.getByLabelText('Become user'), 'a b');
    await save(dialog);
    expect(await dialog.findByText('ssh-become-user must be an account name')).toBeInTheDocument();
    expect(dialog.getByLabelText('Become user')).toHaveAccessibleDescription(/must be an account name/);
    expect(dialog.getByLabelText('Become user')).toHaveValue('a b');
    // The next attempt starts without it.
    await save(dialog);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('shows a refusal on a new credential at its field', async () => {
    http.post.mockRejectedValueOnce(Object.assign(
      new Error('The passphrase does not open this private key.'), { status: 422, pointer: '/data/attributes/ssh-passphrase' }));
    const dialog = await openNew(capable);
    await userEvent.type(dialog.getByLabelText(/key passphrase \(optional\)/i), 'wrong');
    await userEvent.click(dialog.getByRole('button', { name: 'Create' }));
    expect(await dialog.findByText('The passphrase does not open this private key.')).toBeInTheDocument();
    expect(dialog.getByLabelText(/key passphrase \(optional\)/i)).toHaveAccessibleDescription(/does not open/);
  });

  it('sends nothing of a key or setting that was typed before the type was changed', async () => {
    const dialog = await openNew(capable);
    const enter = async (input: HTMLElement, text: string) => {
      await userEvent.click(input);
      await userEvent.paste(text);
    };
    await enter(dialog.getByLabelText('Username'), 'deploy');
    await enter(dialog.getByLabelText('SSH Private Key'), key);
    await enter(dialog.getByLabelText(/key passphrase \(optional\)/i), 'phrase');
    await enter(dialog.getByLabelText('Become user'), 'app');
    const choose = async (type: string) => {
      await userEvent.click(dialog.getByRole('combobox', { name: 'Type' }));
      await userEvent.click(await screen.findByRole('option', { name: type }));
    };
    // Both machine types have these fields, so they keep what was typed.
    await choose('Machine SSH');
    expect(dialog.getByLabelText('SSH Private Key')).toHaveValue(key);
    expect(dialog.getByLabelText('Become user')).toHaveValue('app');
    await enter(dialog.getByLabelText('Password'), 'login-pass');

    await choose('Ansible Vault');
    await enter(dialog.getByLabelText('Vault Password'), 'vault-pass');
    await userEvent.click(dialog.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(http.post).toHaveBeenCalledTimes(1));
    const sent = sentBy(http.post.mock.calls[0][1]);
    for (const name of ['ssh-private-key', 'ssh-passphrase', 'become-method', 'ssh-become-user', 'ssh-port']) expect(sent).not.toHaveProperty(name);
    expect(sent).toMatchObject({ name: 'new-key', 'vault-password': 'vault-pass', username: '', password: '' });
  });

  it('leaves the machine attributes of another type out of a create', async () => {
    await ansibleCredentialsApi.create('acme', {
      name: 'v', type: 'vault', vault_password: 'p', ssh_private_key: key, ssh_key_passphrase: 'phrase', ssh_become_user: 'app', become_method: 'su', ssh_port: 22,
    });
    const sent = sentBy(http.post.mock.calls[0][1]);
    for (const name of ['ssh-private-key', 'ssh-passphrase', 'become-method', 'ssh-become-user', 'ssh-port']) expect(sent).not.toHaveProperty(name);
  });

  it('removes the key of a credential that can log in with its password', async () => {
    const dialog = await openMachineEdit({ 'credential-type': 'machine-ssh', 'has-password': true, 'has-ssh-passphrase': true });
    await userEvent.click(dialog.getByRole('button', { name: 'Remove key' }));
    expect(dialog.getByRole('group', { name: 'Private key' })).toHaveTextContent('Removed when you save');
    await userEvent.click(dialog.getByRole('button', { name: 'Keep key' }));
    expect(dialog.getByRole('group', { name: 'Private key' })).toHaveTextContent('Set');
    await userEvent.click(dialog.getByRole('button', { name: 'Remove key' }));
    await save(dialog);
    await waitFor(() => expect(http.patch).toHaveBeenCalledTimes(1));
    expect(sentBy(http.patch.mock.calls[0][1])).toMatchObject({ 'ssh-private-key': '', 'ssh-passphrase': '' });
  });

  it('offers to remove the key only when a password remains or is given', async () => {
    let dialog = await openMachineEdit({ 'credential-type': 'ssh', 'has-password': true });
    expect(dialog.queryByRole('button', { name: 'Remove key' })).toBeNull();
    cleanup();
    dialog = await openMachineEdit({ 'credential-type': 'machine-ssh', 'has-password': false });
    expect(dialog.queryByRole('button', { name: 'Remove key' })).toBeNull();
    await userEvent.type(dialog.getByLabelText(/^New password/), 'new-pass');
    expect(dialog.getByRole('button', { name: 'Remove key' })).toBeInTheDocument();
  });

  it('can remove a passphrase that is stored without a key', async () => {
    const dialog = await openMachineEdit({ 'has-ssh-private-key': false, 'has-ssh-passphrase': true });
    expect(dialog.queryByRole('button', { name: 'Replace passphrase' })).toBeNull();
    await userEvent.click(dialog.getByRole('button', { name: 'Remove passphrase' }));
    await save(dialog);
    await waitFor(() => expect(http.patch).toHaveBeenCalledTimes(1));
    expect(sentBy(http.patch.mock.calls[0][1])).toHaveProperty('ssh-passphrase', '');
  });

  it('marks a refused become method on its control', async () => {
    http.patch.mockRejectedValueOnce(Object.assign(new Error('become-method must be one of sudo'), { status: 422, pointer: '/data/attributes/become-method' }));
    const dialog = await openMachineEdit();
    await chooseMethod(dialog, 'su');
    await save(dialog);
    await dialog.findByText('become-method must be one of sudo');
    expect(dialog.getByRole('combobox', { name: 'Become method' })).toBeInvalid();
    expect(dialog.getByRole('combobox', { name: 'Become method' })).toHaveAccessibleDescription(/must be one of/);
  });

  it.each([['SSH'], ['Machine SSH']])('is created with a become password, for type %s', async (type) => {
    const dialog = await openNew(capable, type);
    const input = dialog.getByLabelText('Become password');
    expect(input).toHaveAttribute('type', 'password');
    await userEvent.type(input, 'escalate');
    await userEvent.click(dialog.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(http.post).toHaveBeenCalledTimes(1));
    expect(sentBy(http.post.mock.calls[0][1])).toHaveProperty('become-password', 'escalate');
  });

  it('leaves an empty become password, and one typed for another type, out of a create', async () => {
    let dialog = await openNew(capable);
    await userEvent.click(dialog.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(http.post).toHaveBeenCalledTimes(1));
    expect(sentBy(http.post.mock.calls[0][1])).not.toHaveProperty('become-password');
    cleanup();
    dialog = await openNew(capable);
    await userEvent.type(dialog.getByLabelText('Become password'), 'escalate');
    await userEvent.click(dialog.getByRole('combobox', { name: 'Type' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Ansible Vault' }));
    expect(dialog.queryByLabelText('Become password')).toBeNull();
    await userEvent.click(dialog.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(http.post).toHaveBeenCalledTimes(2));
    expect(sentBy(http.post.mock.calls[1][1])).not.toHaveProperty('become-password');
  });

  it('shows a stored become password only as set, and leaves it alone', async () => {
    const dialog = await openMachineEdit({ 'has-become-password': true });
    expect(dialog.getByRole('group', { name: 'Become password' })).toHaveTextContent('Set');
    expect(dialog.queryByLabelText('New become password')).toBeNull();
    await userEvent.click(dialog.getByRole('button', { name: 'Replace become password' }));
    expect(dialog.getByLabelText('New become password')).toHaveValue('');
    await userEvent.click(dialog.getByRole('button', { name: 'Keep current become password' }));
    await save(dialog);
    await waitFor(() => expect(http.patch).toHaveBeenCalledTimes(1));
    expect(sentBy(http.patch.mock.calls[0][1])).not.toHaveProperty('become-password');
  });

  it('replaces and removes the become password', async () => {
    let dialog = await openMachineEdit({ 'has-become-password': true });
    await userEvent.click(dialog.getByRole('button', { name: 'Replace become password' }));
    await save(dialog);
    expect(await dialog.findByText('Enter the become password, or keep the current one.')).toBeInTheDocument();
    expect(dialog.getByLabelText('New become password')).toBeInvalid();
    expect(http.patch).not.toHaveBeenCalled();
    await userEvent.type(dialog.getByLabelText('New become password'), 'escalate');
    await save(dialog);
    await waitFor(() => expect(http.patch).toHaveBeenCalledTimes(1));
    expect(sentBy(http.patch.mock.calls[0][1])).toHaveProperty('become-password', 'escalate');

    cleanup();
    dialog = await openMachineEdit({ 'has-become-password': true });
    await userEvent.click(dialog.getByRole('button', { name: 'Remove become password' }));
    expect(dialog.getByRole('group', { name: 'Become password' })).toHaveTextContent('Removed when you save');
    await save(dialog);
    await waitFor(() => expect(http.patch).toHaveBeenCalledTimes(2));
    expect(sentBy(http.patch.mock.calls[1][1])).toHaveProperty('become-password', '');
  });

  it('adds a become password to a credential without one', async () => {
    const dialog = await openMachineEdit({ 'has-become-password': false });
    expect(dialog.getByRole('group', { name: 'Become password' })).toHaveTextContent('Not set');
    expect(dialog.queryByRole('button', { name: 'Remove become password' })).toBeNull();
    await userEvent.click(dialog.getByRole('button', { name: 'Add become password' }));
    await userEvent.type(dialog.getByLabelText('New become password'), 'escalate');
    await save(dialog);
    await waitFor(() => expect(http.patch).toHaveBeenCalledTimes(1));
    expect(sentBy(http.patch.mock.calls[0][1])).toHaveProperty('become-password', 'escalate');
  });

  it('is marked in the list with the settings it applies', async () => {
    await renderPage([
      machine({ 'ssh-become-user': 'app', 'become-method': 'su', 'ssh-port': 2222, 'applies-connection-settings': true }),
      { ...machine({ name: 'plain-key' }), id: 'cred-2' },
    ], capable);
    await screen.findByText('plain-key');
    const badges = screen.getAllByText('Connection settings');
    expect(badges).toHaveLength(1);
    expect(badges[0]).toHaveAttribute('title', 'Become user app, become method su, port 2222');
    // Readable without a pointer to hover with.
    expect(screen.getByText('Become user app, become method su, port 2222')).toBeVisible();
  });

  it('has none of the new controls against an API without the capability', async () => {
    let dialog = await openMachineEdit({ 'applies-connection-settings': true }, {});
    for (const absent of ['Replace key', 'Replace passphrase', 'Add passphrase']) {
      expect(dialog.queryByRole('button', { name: absent })).toBeNull();
    }
    expect(dialog.queryByLabelText('Become user')).toBeNull();
    expect(dialog.queryByText('Become password')).toBeNull();
    expect(screen.queryByText('Connection settings')).toBeNull();
    cleanup();

    dialog = await openNew(undefined);
    expect(dialog.queryByLabelText('Become user')).toBeNull();
    expect(dialog.getByLabelText('SSH Private Key')).toBeInTheDocument();
    cleanup();

    dialog = await openNew(undefined, 'Machine SSH');
    expect(dialog.queryByLabelText(/private key/i)).toBeNull();
  });
});

describe('a vault credential', () => {
  const vault = (attributes: Record<string, unknown>) => ({
    id: 'cred-1',
    type: 'ansible-credentials',
    attributes: { name: 'vault-prod', 'credential-type': 'vault', 'vault-id': '', ...attributes },
    relationships: { project: { data: null } },
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(ansibleCredentialsApi.create).mockReset().mockResolvedValue({ data: vault({}) } as never);
    vi.mocked(ansibleCredentialsApi.update).mockReset().mockResolvedValue({ data: vault({}) } as never);
  });

  async function renderPage(rows: ReturnType<typeof vault>[]) {
    vi.mocked(ansibleCredentialsApi.list).mockResolvedValue({ data: rows } as never);
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/app/acme/ansible/credentials']}>
          <Credentials />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByRole('heading', { name: 'Credentials' });
  }

  const chooseType = async (dialog: ReturnType<typeof within>, type: string) => {
    await userEvent.click(dialog.getByRole('combobox', { name: 'Type' }));
    await userEvent.click(await screen.findByRole('option', { name: type }));
  };

  async function openNewVault() {
    await renderPage([]);
    await userEvent.click(await screen.findByRole('button', { name: 'New Credential' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.queryByLabelText('Vault ID')).toBeNull();
    await userEvent.type(dialog.getByLabelText('Name'), 'vault-prod');
    await userEvent.click(dialog.getByRole('combobox', { name: 'Available to' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Whole organization' }));
    await chooseType(dialog, 'Ansible Vault');
    await userEvent.type(dialog.getByLabelText('Vault ID'), 'prod');
    return dialog;
  }

  const submitted = async (dialog: ReturnType<typeof within>) => {
    await userEvent.click(dialog.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(ansibleCredentialsApi.create).toHaveBeenCalledTimes(1));
    return vi.mocked(ansibleCredentialsApi.create).mock.calls[0][1];
  };

  it('is created with its vault ID, and the field says that it is fixed', async () => {
    const dialog = await openNewVault();
    expect(dialog.getByLabelText('Vault ID')).toHaveAccessibleDescription(/cannot be changed later/);
    expect(await submitted(dialog)).toMatchObject({ type: 'vault', vault_id: 'prod' });
  });

  it('shows a refused vault ID at its field until it is changed', async () => {
    const dialog = await openNewVault();
    vi.mocked(ansibleCredentialsApi.create).mockRejectedValueOnce(
      Object.assign(new Error('vault-id must not contain @'), { pointer: '/data/attributes/vault-id' }),
    );
    await userEvent.type(dialog.getByLabelText('Vault ID'), 'a@b');
    await userEvent.click(dialog.getByRole('button', { name: 'Create' }));
    expect(await dialog.findByText('vault-id must not contain @')).toBeInTheDocument();
    expect(dialog.getByLabelText('Vault ID')).toBeInvalid();
    await userEvent.type(dialog.getByLabelText('Vault ID'), 'c');
    expect(dialog.queryByText('vault-id must not contain @')).toBeNull();
  });

  it('loses the vault ID when the type is switched away, also when it is switched back', async () => {
    const dialog = await openNewVault();
    await chooseType(dialog, 'SSH');
    expect(dialog.queryByLabelText('Vault ID')).toBeNull();
    await chooseType(dialog, 'Ansible Vault');
    expect(dialog.getByLabelText('Vault ID')).toHaveValue('');
    await userEvent.type(dialog.getByLabelText('Vault ID'), 'prod');
    await chooseType(dialog, 'SSH');
    const input = await submitted(dialog);
    expect(input.type).toBe('ssh');
    expect(input.vault_id).toBeUndefined();
  });

  it('has its vault ID in the list and, disabled, in the edit form', async () => {
    await renderPage([vault({ 'vault-id': 'prod' }), { ...vault({ name: 'vault-plain' }), id: 'cred-2' }]);
    expect(await screen.findByText('vault-id: prod')).toBeInTheDocument();
    expect(screen.getAllByText(/^vault-id:/)).toHaveLength(1);
    await userEvent.click(screen.getAllByRole('button', { name: 'Credential actions' })[0]);
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByLabelText('Vault ID')).toBeDisabled();
    expect(dialog.getByLabelText('Vault ID')).toHaveValue('prod');
    await userEvent.click(dialog.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(ansibleCredentialsApi.update).toHaveBeenCalledTimes(1));
    expect(vi.mocked(ansibleCredentialsApi.update).mock.calls[0][1]).not.toHaveProperty('vault_id');
  });
});
