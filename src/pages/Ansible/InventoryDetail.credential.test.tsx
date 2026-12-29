// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The cloud credential of a VCS inventory (#1320, AC-13): which credentials the edit form offers, what
// it sends, and what a caller without the right to use credentials sees. The API client is the only
// thing replaced, so the tests read the body that would go out.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vcsConnectionsApi, type VCSConnection } from '@/api/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import InventoryDetail from './InventoryDetail';

const { get, patch } = vi.hoisted(() => ({
  get: vi.fn<(path: string) => Promise<unknown>>(),
  patch: vi.fn<(path: string, body: unknown) => Promise<unknown>>(),
}));

vi.mock('@/api/client', () => ({
  apiClient: { get, patch },
  vcsConnectionsApi: { list: vi.fn().mockResolvedValue([]) },
  azureOIDCConfigApi: { list: vi.fn().mockResolvedValue({ data: [] }) },
  permissionsApi: { getEffective: vi.fn().mockResolvedValue({}) },
}));

vi.mock('@/api/runPlacement', async (original) => ({
  ...(await original<object>()),
  effectiveSettingsApi: { get: vi.fn().mockResolvedValue({ settings: {} }) },
}));

vi.mock('@/hooks/useRunPlacement', () => ({
  useRunImages: () => ({ data: [] }),
  useIdentityBindingOptions: () => ({ data: [{ binding: { id: 'binding-1', name: 'reader', agent_pool_id: 'pool-1' }, poolName: 'edge' }] }),
}));

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const TRUST = 'The plugin file in the repository decides what runs with this credential. Anyone who can push to the branch can use and read it. Use a credential with read-only access to what the inventory lists.';
const NOT_BOTH = 'A VCS inventory uses a credential or an identity binding, not both.';
const NO_RIGHT = 'You need the right to use credentials to change this.';
const CONNECTION: VCSConnection = {
  id: 'conn-1', organization_id: 'org-1', provider: 'github', account_name: 'acme',
  account_type: 'organization', created_at: '2026-12-27T00:00:00Z', updated_at: '2026-12-27T00:00:00Z',
};

const linkage = (id: string | null, type: string) => ({ data: id ? { id, type } : null });

interface Shown {
  attributes?: Record<string, unknown>;
  /** The credential the inventory has, null for none; undefined for an API without the relationship. */
  credential?: string | null;
  project?: string | null;
  type?: string;
}

function inventoryDocument({ attributes = {}, credential, project = 'project-1', type = 'vcs' }: Shown) {
  return {
    data: {
      id: 'inv-1',
      type: 'ansible-inventories',
      attributes: {
        name: 'cloud', 'inventory-type': type, 'vcs-connection-id': 'conn-1', 'vcs-repository': 'acme/inventory',
        'vcs-branch': 'main', 'inventory-path': 'aws_ec2.yml', 'last-sync-status': 'successful', 'identity-binding-id': null, ...attributes,
      },
      relationships: {
        project: linkage(project, 'projects'),
        ...(credential === undefined ? {} : { credential: linkage(credential, 'ansible-credentials') }),
      },
    },
  };
}

const credential = (id: string, type: string, project: string | null) => ({
  id, type: 'ansible-credentials', attributes: { name: id, 'credential-type': type }, relationships: { project: linkage(project, 'projects') },
});

// 45 credentials in three pages of 15. The ones an inventory of project-1 may name are on the first
// and the third page.
const CREDENTIALS = Array.from({ length: 45 }, (_, i) => credential(`other-${i}`, i % 2 ? 'ssh' : 'vault', null));
CREDENTIALS[3] = credential('aws-org', 'aws', null);
CREDENTIALS[4] = credential('aws-elsewhere', 'aws', 'project-2');
CREDENTIALS[20] = credential('custom', 'custom', null);
CREDENTIALS[32] = credential('azure-project', 'azure', 'project-1');
CREDENTIALS[33] = credential('gcp-org', 'gcp', null);
CREDENTIALS[44] = credential('vmware-project', 'vmware', 'project-1');

function mockApi(shown: Shown, credentials?: () => Promise<unknown>) {
  const document = inventoryDocument(shown);
  get.mockImplementation((path) => {
    if (path === '/ansible/inventories/inv-1') return Promise.resolve(document);
    if (path.startsWith('/organizations/acme/ansible/credentials')) {
      if (credentials) return credentials();
      const page = Number(new URLSearchParams(path.split('?')[1]).get('page[number]') ?? 1);
      return Promise.resolve({
        data: CREDENTIALS.slice((page - 1) * 15, page * 15),
        meta: { pagination: { 'current-page': page, 'next-page': page < 3 ? page + 1 : null, 'total-count': 45, 'total-pages': 3 } },
      });
    }
    return Promise.resolve({ data: [], meta: { pagination: { 'total-count': 0, 'total-pages': 1 } } });
  });
  patch.mockResolvedValue(document);
}

const refused = (status: number) => () => Promise.reject(Object.assign(new Error(`HTTP ${status}`), { status }));

async function openEditForm() {
  const user = userEvent.setup();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/ansible/inventories/inv-1']}>
        <Routes>
          <Route path="/app/:orgName/ansible/inventories/:inventoryId" element={<InventoryDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await user.click(await screen.findByRole('button', { name: 'Edit' }));
  const dialog = await screen.findByRole('dialog', { name: 'Edit Inventory' });
  return { user, dialog };
}

type User = ReturnType<typeof userEvent.setup>;
const picker = (dialog: HTMLElement) => within(dialog).getByRole('combobox', { name: 'Credential' });
const binding = (dialog: HTMLElement) => within(dialog).getByRole('combobox', { name: 'Identity binding' });

async function choose(user: User, control: HTMLElement, option: RegExp | string) {
  await waitFor(() => { expect(control).toBeEnabled(); });
  await user.click(control);
  await user.click(await screen.findByRole('option', { name: option }));
}

/** The one PATCH the form sent, as it goes over the wire. */
async function saved(user: User, dialog: HTMLElement) {
  await user.click(within(dialog).getByRole('button', { name: /Save Changes/ }));
  await waitFor(() => { expect(patch).toHaveBeenCalledTimes(1); });
  const [path, body] = patch.mock.calls[0];
  expect(path).toBe('/ansible/inventories/inv-1');
  return (JSON.parse(JSON.stringify(body)) as { data: { attributes: Record<string, unknown>; relationships?: Record<string, unknown> } }).data;
}

describe('InventoryDetail credential', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(vcsConnectionsApi.list).mockResolvedValue([CONNECTION]);
  });

  it('explains why Generic Git needs an identity binding or native connection', async () => {
    vi.mocked(vcsConnectionsApi.list).mockResolvedValue([{ ...CONNECTION, provider: 'git', account_type: 'server' }]);
    mockApi({ credential: null });
    const { user, dialog } = await openEditForm();
    expect(within(dialog).getByText("A Generic Git connection can't approve a repository for a credential. Use an identity binding or connect through the GitHub or Azure DevOps integration.")).toBeInTheDocument();
    expect(within(dialog).queryByRole('combobox', { name: 'Credential' })).not.toBeInTheDocument();
    await choose(user, binding(dialog), /reader/);
    const sent = await saved(user, dialog);
    expect(sent.relationships).toBeUndefined();
    expect(sent.attributes['identity-binding-id']).toBe('binding-1');
  });

  it.each([
    ['a project', 'project-1', ['None', 'aws-org (aws)', 'azure-project (azure)', 'gcp-org (gcp)', 'vmware-project (vmware)']],
    ['the organization', null, ['None', 'aws-org (aws)', 'gcp-org (gcp)']],
  ])('offers every credential an inventory of %s may name, from all pages', async (_, project, offered) => {
    mockApi({ credential: null, project });
    const { user, dialog } = await openEditForm();
    await waitFor(() => { expect(picker(dialog)).toBeEnabled(); });
    expect(picker(dialog)).toHaveTextContent('None');
    expect(picker(dialog)).toHaveAccessibleDescription(TRUST);
    await user.click(picker(dialog));
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual(offered);
  });

  it('saves a choice and disables the identity binding', async () => {
    mockApi({ credential: null });
    const { user, dialog } = await openEditForm();
    expect(binding(dialog)).toBeEnabled();
    await choose(user, picker(dialog), /azure-project/);
    expect(binding(dialog)).toBeDisabled();
    expect(within(dialog).getByText(NOT_BOTH)).toBeInTheDocument();
    const sent = await saved(user, dialog);
    expect(sent.relationships).toEqual({ credential: linkage('azure-project', 'ansible-credentials') });
    // The inventory had no binding, so the binding is unchanged and not sent.
    expect(sent.attributes).not.toHaveProperty('identity-binding-id');
  });

  it('sends no relationship when the user edited something else', async () => {
    mockApi({ credential: 'aws-org', attributes: { 'credential-name': 'aws-org' } });
    const { user, dialog } = await openEditForm();
    await waitFor(() => { expect(picker(dialog)).toBeEnabled(); });
    expect(picker(dialog)).toHaveTextContent('aws-org');
    await user.type(within(dialog).getByLabelText('Description'), 'fleet');
    const sent = await saved(user, dialog);
    expect(sent.attributes.description).toBe('fleet');
    expect(sent.relationships).toBeUndefined();
  });

  it('sends null when the credential is cleared', async () => {
    mockApi({ credential: 'aws-org', attributes: { 'credential-name': 'aws-org' } });
    const { user, dialog } = await openEditForm();
    await choose(user, picker(dialog), 'None');
    expect((await saved(user, dialog)).relationships).toEqual({ credential: { data: null } });
  });

  it('sends both changes when a binding takes the credential\'s place', async () => {
    mockApi({ credential: 'aws-org', attributes: { 'credential-name': 'aws-org' } });
    const { user, dialog } = await openEditForm();
    expect(binding(dialog)).toBeDisabled();
    await choose(user, picker(dialog), 'None');
    await choose(user, binding(dialog), /reader/);
    expect(picker(dialog)).toBeDisabled();
    expect(within(dialog).getByText(NOT_BOTH)).toBeInTheDocument();
    const sent = await saved(user, dialog);
    expect(sent.relationships).toEqual({ credential: { data: null } });
    expect(sent.attributes['identity-binding-id']).toBe('binding-1');
  });

  it('shows the attached name and a disabled picker to a caller who may not list credentials', async () => {
    mockApi({ credential: 'cred-9', attributes: { 'credential-name': 'fleet-reader' } }, refused(403));
    const { user, dialog } = await openEditForm();
    expect(await within(dialog).findByText(NO_RIGHT)).toBeInTheDocument();
    expect(picker(dialog)).toBeDisabled();
    expect(picker(dialog)).toHaveTextContent('fleet-reader');
    expect(picker(dialog)).not.toHaveTextContent('None');
    await user.type(within(dialog).getByLabelText('Description'), 'fleet');
    expect((await saved(user, dialog)).relationships).toBeUndefined();
  });

  it('keeps showing an attached credential the inventory may no longer name', async () => {
    mockApi({ credential: 'aws-elsewhere', attributes: { 'credential-name': 'aws-elsewhere' } });
    const { dialog } = await openEditForm();
    await waitFor(() => { expect(picker(dialog)).toBeEnabled(); });
    expect(picker(dialog)).toHaveTextContent('aws-elsewhere');
  });

  it('offers to load the credentials again when the list fails', async () => {
    mockApi({ credential: null }, refused(500));
    const { user, dialog } = await openEditForm();
    const retry = await within(dialog).findByRole('button', { name: 'Try again' });
    expect(picker(dialog)).toBeDisabled();
    expect(within(dialog).queryByText(NO_RIGHT)).not.toBeInTheDocument();
    mockApi({ credential: null });
    await user.click(retry);
    await waitFor(() => { expect(picker(dialog)).toBeEnabled(); });
  });

  it.each([
    ['an API without the relationship', { credential: undefined }],
    ['an inventory of another type', { credential: null, type: 'static' }],
  ])('shows no picker for %s', async (_, shown) => {
    mockApi(shown);
    const { user, dialog } = await openEditForm();
    expect(within(dialog).queryByRole('combobox', { name: 'Credential' })).not.toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Description'), 'fleet');
    expect((await saved(user, dialog)).relationships).toBeUndefined();
  });

  it('names the credential in the overview', async () => {
    mockApi({ credential: 'cred-9', attributes: { 'credential-name': 'fleet-reader' } }, refused(403));
    await openEditForm();
    expect(screen.getByText('Credential:').parentElement).toHaveTextContent('fleet-reader');
  });
});
