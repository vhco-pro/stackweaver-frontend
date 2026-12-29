// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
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

describe('OrgDefaultExecution', () => {
  it('shows an error instead of a mode when the organization did not load, and the saved mode after a retry', async () => {
    vi.spyOn(organizationsApi, 'get')
      .mockRejectedValueOnce(new Error('refused'))
      .mockResolvedValue({ id: 'org-1', name: 'acme', default_execution_mode: 'local' } as Organization);
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <OrgDefaultExecution orgName="acme" pools={[]} />
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Could not load the default execution settings')).toBeInTheDocument();
    expect(screen.queryByText('Remote')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Local')).toBeInTheDocument();
  });

  it('hides Save after a failed refresh of cached settings and offers a retry', async () => {
    const org: Organization = { id: 'acme', name: 'acme', created_at: '', updated_at: '', default_execution_mode: 'remote' };
    const key = ['organization', 'acme'];
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
    client.setQueryData(key, org);
    vi.mocked(organizationsApi.get).mockRejectedValueOnce(new Error('Unavailable'));
    vi.mocked(organizationsApi.updateDefaultSettings).mockClear();
    const user = userEvent.setup();
    render(<QueryClientProvider client={client}><OrgDefaultExecution orgName="acme" pools={[]} /></QueryClientProvider>);

    await user.click(screen.getByRole('combobox', { name: 'Execution mode' }));
    await user.click(await screen.findByRole('option', { name: 'Local' }));
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    await act(() => client.invalidateQueries({ queryKey: key }));

    expect(client.getQueryData(key)).toEqual(org);
    expect(client.getQueryState(key)?.status).toBe('error');
    await waitFor(() => { expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument(); });
    expect(screen.getByText('Could not load the default execution settings')).toBeInTheDocument();
    expect(organizationsApi.updateDefaultSettings).not.toHaveBeenCalled();

    vi.mocked(organizationsApi.get).mockResolvedValue(org);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('combobox', { name: 'Execution mode' })).toHaveTextContent('Local');
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('requires a new edit when retry returns different execution settings', async () => {
    const org: Organization = {
      id: 'acme', name: 'acme', created_at: '', updated_at: '',
      default_execution_mode: 'agent', default_agent_pool_id: 'pool-1',
    };
    const key = ['organization', 'acme'];
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
    client.setQueryData(key, org);
    vi.mocked(organizationsApi.get)
      .mockRejectedValueOnce(new Error('Unavailable'))
      .mockResolvedValue({ ...org, default_execution_mode: 'remote', default_agent_pool_id: undefined });
    const user = userEvent.setup();
    const pools = [{ id: 'pool-1', name: 'Original pool' }, { id: 'pool-2', name: 'New pool' }] as AgentPool[];
    render(<QueryClientProvider client={client}><OrgDefaultExecution orgName="acme" pools={pools} /></QueryClientProvider>);

    await user.click(screen.getByRole('combobox', { name: 'Default agent pool' }));
    await user.click(await screen.findByRole('option', { name: 'New pool' }));
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    await act(() => client.invalidateQueries({ queryKey: key }));
    await user.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Default execution settings changed while you were editing');
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(organizationsApi.updateDefaultSettings).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Discard draft' }));
    expect(screen.getByRole('combobox', { name: 'Execution mode' })).toHaveTextContent('Remote');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.click(screen.getByRole('combobox', { name: 'Execution mode' }));
    await user.click(await screen.findByRole('option', { name: 'Local' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(organizationsApi.updateDefaultSettings).toHaveBeenCalledExactlyOnceWith('acme', 'local', null);
  });
});
