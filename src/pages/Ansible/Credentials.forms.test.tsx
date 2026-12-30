// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// What the credentials page asks for and sends, through the real API client: the type filter in
// the parameter the API reads, a VMware login in the attributes the API stores, and a cleared
// field as "" rather than left out, which the API reads as unchanged.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { requestsTo, stubJsonApiFetch, type SentRequest } from '@/test/jsonapi-fetch';
import Credentials from './Credentials';

vi.mock('@/contexts/OrganizationContext', () => ({ useOrganization: () => ({ currentOrg: null }) }));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => ({ canManageAnsible: true, canManageCredentials: true }) }));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const LIST = '/organizations/acme/ansible/credentials';
const credential = (type: string) => ({
  id: 'cred-1',
  type: 'credentials',
  attributes: { name: 'lab', description: 'old text', 'credential-type': type, username: 'root' },
});

let sent: () => SentRequest[];
const serve = (type: string) => {
  sent = stubJsonApiFetch({
    [`GET ${LIST}`]: { body: { data: [credential(type)] } },
    [`POST ${LIST}`]: { status: 201, body: { data: credential(type) } },
    'PATCH /ansible/credentials/cred-1': { body: { data: credential(type) } },
  });
};
const attributes = (route: string) =>
  (requestsTo(sent(), route)[0].body as { data: { attributes: Record<string, unknown> } }).data.attributes;

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/app/acme/ansible/credentials']}>
        <Routes><Route path="/app/:orgName/ansible/credentials" element={<Credentials />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

async function openEdit(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByText('lab');
  await user.click(screen.getByRole('button', { name: /actions|options|menu/i }));
  await user.click(await screen.findByRole('menuitem', { name: 'Edit' }));
  return within(await screen.findByRole('dialog'));
}

beforeEach(() => { serve('machine-ssh'); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('Credentials', { timeout: 15_000 }, () => {
  it('sends a VMware login as the username and password the API stores', async () => {
    const user = renderPage();
    await screen.findByText('lab');
    await user.click(screen.getAllByRole('button', { name: /(Create|Add|New).*Credential/i })[0]);
    const dialog = within(await screen.findByRole('dialog'));
    await user.type(dialog.getByLabelText('Name'), 'vcenter');
    await user.click(dialog.getByRole('combobox', { name: /type/i }));
    await user.click(await screen.findByRole('option', { name: /VMware/ }));
    // The API has nowhere to store a host, so the form must not ask for one.
    expect(dialog.queryByLabelText('vCenter Host')).not.toBeInTheDocument();
    await user.type(dialog.getByLabelText('Username'), 'admin@vsphere');
    await user.type(dialog.getByLabelText('Password'), 's3cret');
    await user.click(dialog.getByRole('combobox', { name: /available to/i }));
    await user.click(await screen.findByRole('option', { name: /organization/i }));
    await user.click(dialog.getByRole('button', { name: 'Create' }));
    await waitFor(() => { expect(requestsTo(sent(), `POST ${LIST}`)).toHaveLength(1); });
    expect(attributes(`POST ${LIST}`)).toMatchObject({ 'credential-type': 'vmware', username: 'admin@vsphere', password: 's3cret' });
  });

  it('lets the login of a stored VMware credential be entered', async () => {
    serve('vmware');
    const user = renderPage();
    const dialog = await openEdit(user);
    await user.clear(dialog.getByLabelText('Username'));
    await user.type(dialog.getByLabelText('Username'), 'svc');
    await user.type(dialog.getByLabelText(/^New password/), 's3cret');
    await user.type(dialog.getByLabelText('Confirm new password'), 's3cret');
    await user.click(dialog.getByRole('button', { name: /Save/ }));
    await waitFor(() => { expect(requestsTo(sent(), 'PATCH /ansible/credentials/cred-1')).toHaveLength(1); });
    expect(attributes('PATCH /ansible/credentials/cred-1')).toEqual({ username: 'svc', password: 's3cret' });
  });

  it('sends a cleared description as empty', async () => {
    const user = renderPage();
    const dialog = await openEdit(user);
    await user.clear(dialog.getByLabelText('Description'));
    await user.click(dialog.getByRole('button', { name: /Save/ }));
    await waitFor(() => { expect(requestsTo(sent(), 'PATCH /ansible/credentials/cred-1')).toHaveLength(1); });
    expect(attributes('PATCH /ansible/credentials/cred-1')).toEqual({ description: '' });
  });
});
