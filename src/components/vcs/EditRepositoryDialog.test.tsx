// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { vcsConnectionsApi, type Branch, type Repository, type VCSConnection } from '@/api/client';
import { EditRepositoryDialog } from './EditRepositoryDialog';

vi.mock('@/api/client', () => ({
  vcsConnectionsApi: { list: vi.fn(), listAllRepositories: vi.fn(), listBranches: vi.fn() },
}));

it('keeps the inventory branch when confirming its current repository', async () => {
  const repository = { id: '42', full_name: 'acme/renamed', default_branch: 'main' } as Repository;
  vi.mocked(vcsConnectionsApi.list).mockResolvedValue([
    { id: 'app', provider: 'github', account_name: 'acme' } as VCSConnection,
  ]);
  vi.mocked(vcsConnectionsApi.listAllRepositories).mockResolvedValue([repository]);
  vi.mocked(vcsConnectionsApi.listBranches).mockResolvedValue([{ name: 'main' }, { name: 'production' }] as Branch[]);
  const onSave = vi.fn().mockResolvedValue(undefined);
  const user = userEvent.setup();
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <EditRepositoryDialog organization="acme" projectFilter="project-1" connectionId="app" repository="acme/old"
        currentRepository={repository.full_name} branch="production" inventoryPath="hosts.yml" onClose={vi.fn()} onSave={onSave} />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  await user.click(await screen.findByRole('combobox', { name: 'Repository *' }));
  expect(vcsConnectionsApi.list).toHaveBeenCalledWith('acme', 'project-1');
  await user.click(await screen.findByRole('option', { name: repository.full_name }));
  await user.click(screen.getByRole('button', { name: 'Save repository' }));
  await waitFor(() => {
    expect(onSave).toHaveBeenCalledWith({
      vcs_connection_id: 'app', vcs_repository: repository.full_name, vcs_repository_id: repository.id,
      vcs_branch: 'production', inventory_path: 'hosts.yml',
    });
  });
});
