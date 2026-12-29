// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { beforeAll, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ansibleInventoriesApi, ansiblePlaybooksApi } from '@/api/ansible';
import { projectsApi, vcsConnectionsApi } from '@/api/client';
import Inventories from './Inventories';
import Playbooks from './Playbooks';

vi.mock('@/api/client', () => ({
  projectsApi: { get: vi.fn() },
  vcsConnectionsApi: { list: vi.fn() },
}));
vi.mock('@/api/ansible', () => ({
  ansibleInventoriesApi: { list: vi.fn() },
  ansiblePlaybooksApi: { listByOrganization: vi.fn() },
}));
vi.mock('@/contexts/OrganizationContext', () => ({ useOrganization: () => ({ currentOrg: { name: 'acme' } }) }));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => ({ canManageInventories: true, canManagePlaybooks: true }) }));

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
});

it.each([
  { resource: 'Playbook', Page: Playbooks, button: 'New Playbook' },
  { resource: 'Playbook import', Page: Playbooks, button: 'Import from repository' },
  { resource: 'Inventory', Page: Inventories, button: 'New Inventory' },
])('retries the default project lookup in the $resource dialog', async ({ resource, Page, button }) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.mocked(ansibleInventoriesApi.list).mockResolvedValue({ data: [] });
  vi.mocked(ansiblePlaybooksApi.listByOrganization).mockResolvedValue({ data: [] });
  vi.mocked(projectsApi.get).mockRejectedValue({ status: 500 });
  vi.mocked(vcsConnectionsApi.list).mockClear().mockResolvedValue([]);
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Page />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await user.click(await screen.findByRole('button', { name: button }));
  const dialog = within(screen.getByRole('dialog'));
  if (resource === 'Inventory') {
    await user.click(dialog.getByRole('combobox', { name: /Type/ }));
    await user.click(await screen.findByRole('option', { name: 'VCS' }));
  }
  expect(await dialog.findByRole('alert')).toHaveTextContent('Could not load the default project.');
  expect(vcsConnectionsApi.list).not.toHaveBeenCalled();

  vi.mocked(projectsApi.get).mockResolvedValue({
    id: 'proj-default', name: 'default', organization_id: 'acme', created_at: '', updated_at: '',
  });
  await user.click(dialog.getByRole('button', { name: 'Retry' }));
  await waitFor(() => { expect(vcsConnectionsApi.list).toHaveBeenCalledWith('acme', 'proj-default'); });
});
