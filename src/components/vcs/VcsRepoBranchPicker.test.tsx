// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// The connection cards are not form controls, so a form that locks itself while it saves has to tell
// the picker.

import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { useVcsRepoBrowser } from '@/components/ansible/useVcsRepoBrowser';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { VcsRepoBranchPicker } from './VcsRepoBranchPicker';

it.each([[false, 1], [true, 0]])('with disabled %s, a click on a connection selects it %i time(s)', async (disabled, times) => {
  const selectConnection = vi.fn();
  const browser = {
    connections: [{ id: 'vcs-1', provider: 'github', account_name: 'acme', account_type: 'Organization' }],
    connectionId: '', repositories: [], branches: [], files: [], selectConnection,
  } as unknown as ReturnType<typeof useVcsRepoBrowser>;
  render(<VcsRepoBranchPicker organizationName="acme" browser={browser} disabled={disabled} />);

  await userEvent.click(screen.getByText('Organization'));
  expect(selectConnection).toHaveBeenCalledTimes(times);
});

it('accepts a nested repository and a typed branch for a connection without repository listing', () => {
  const client = new QueryClient();
  const selectRepository = vi.fn();
  const selectBranch = vi.fn();
  const conn = { id: 'git-1', provider: 'git', account_name: 'Internal', account_type: 'server',
    url: 'https://git.example.test/prefix', capabilities: ['branch-listing'] };
  const browser = {
    connections: [conn], connectionId: conn.id, connection: conn, repository: 'team/group/repo.git', branch: '',
    repositories: [], branches: [], files: [], selectRepository, selectBranch,
  } as unknown as ReturnType<typeof useVcsRepoBrowser>;
  render(<QueryClientProvider client={client}><VcsRepoBranchPicker organizationName="acme" browser={browser} /></QueryClientProvider>);
  expect(screen.getByText('https://git.example.test/prefix/team/group/repo.git')).toBeVisible();
  fireEvent.change(screen.getByRole('textbox', { name: 'Repository' }), { target: { value: 'single.git' } });
  fireEvent.change(screen.getByRole('combobox', { name: 'Branch' }), { target: { value: 'release' } });
  expect(selectRepository).toHaveBeenCalledWith('single.git');
  expect(selectBranch).toHaveBeenCalledWith('release');
});
