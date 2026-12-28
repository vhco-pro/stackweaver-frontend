// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { organizationsApi, type AgentPool, type Organization } from '@/api/client';
import { OrgDefaultExecution } from './OrgDefaultExecution';

vi.mock('@/api/client', () => ({ organizationsApi: { get: vi.fn(), updateDefaultSettings: vi.fn() } }));

it('invalidates cached template pools when the organization default changes', async () => {
  const org: Organization = { id: 'acme', name: 'acme', created_at: '', updated_at: '', default_execution_mode: 'remote' };
  vi.mocked(organizationsApi.get).mockResolvedValue(org);
  vi.mocked(organizationsApi.updateDefaultSettings).mockResolvedValue({ ...org, default_execution_mode: 'agent', default_agent_pool_id: 'pool-1' });
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } });
  const templateSettings = ['effectiveSettings', 'job-template', 'tpl-1'];
  const launchPools = ['ansibleLaunchPools', 'project', 'proj-1'];
  client.setQueryData(templateSettings, { agent_pool_id: { value: null, level: null } });
  client.setQueryData(launchPools, { default_source: 'hosted' });
  const user = userEvent.setup();
  const pools = [{ id: 'pool-1', name: 'build-pool' } as AgentPool];
  render(<QueryClientProvider client={client}><OrgDefaultExecution orgName="acme" pools={pools} /></QueryClientProvider>);

  await user.click(await screen.findByRole('combobox', { name: 'Execution mode' }));
  await user.click(await screen.findByRole('option', { name: 'Agent' }));
  await user.click(screen.getByRole('combobox', { name: 'Default agent pool' }));
  await user.click(await screen.findByRole('option', { name: 'build-pool' }));
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => { expect(organizationsApi.updateDefaultSettings).toHaveBeenCalledWith('acme', 'agent', 'pool-1'); });
  expect([templateSettings, launchPools].map(key => client.getQueryState(key)?.isInvalidated)).toEqual([true, true]);
});
