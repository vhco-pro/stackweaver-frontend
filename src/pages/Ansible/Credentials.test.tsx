// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// An Azure credential's subscription ID (#928) can be changed on the page, and only when the API
// answers the attribute: an API without it would accept the write and drop the value.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ansibleCredentialsApi } from '@/api/ansible';
import Credentials from './Credentials';

vi.mock('@/api/ansible', () => ({
  ansibleCredentialsApi: { list: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
}));
vi.mock('@/api/client', () => ({ projectsApi: { listAll: vi.fn().mockResolvedValue([]) } }));
vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ currentOrg: { id: 'org-1', name: 'acme' } }),
}));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => ({ canManageCredentials: true }) }));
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
