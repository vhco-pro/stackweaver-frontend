// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// The agent pools edit dialog sends only what the administrator changed, so a policy change committed
// while the dialog was open survives an unrelated save (#1261, D3, AC-01).

import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { agentPoolsApi, projectsApi, workspacesApi, runnersApi, type AgentPool } from '@/api/client';
import AgentPools from './AgentPools';

vi.mock('@/api/client', () => ({
  agentPoolsApi: { list: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
  projectsApi: { list: vi.fn() },
  workspacesApi: { list: vi.fn() },
  runnersApi: { list: vi.fn() },
}));
vi.mock('@/components/settings/OrgDefaultExecution', () => ({ OrgDefaultExecution: () => null }));
vi.mock('@/components/settings/HostedCapacity', () => ({ HostedCapacity: () => null }));
vi.mock('@/components/settings/AgentPoolTokens', () => ({ AgentPoolTokens: () => null }));
vi.mock('@/components/settings/AgentPoolIdentityBindings', () => ({ AgentPoolIdentityBindings: () => null }));
vi.mock('@/components/settings/AgentPoolPullSecrets', () => ({ AgentPoolPullSecrets: () => null }));
vi.mock('@/components/settings/PoolPlacementSettings', () => ({
  DeploymentSettingsPanel: () => null,
  LauncherDriver: () => null,
  PoolSettingsSummary: () => null,
}));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const pool: AgentPool = {
  id: 'apool-1', name: 'build-pool', organization_scoped: false, agent_count: 0, created_at: '2026-12-01T00:00:00Z',
  allowed_workspace_ids: [], allowed_project_ids: ['prj-1'], excluded_workspace_ids: [], kind: 'customer',
  keep_failed_jobs_for: 1800, cpu_limit: '', memory_limit: '', limits_required: false, local_readthrough: true,
};

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/settings/agent-pools']}>
        <Routes>
          <Route path="/app/:orgName/settings/agent-pools" element={<AgentPools />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function openEditDialog() {
  const user = userEvent.setup();
  renderPage();
  await user.click(await screen.findByRole('button', { name: /^Edit$/ }));
  const dialog = await screen.findByRole('dialog');
  return { user, dialog };
}

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
});

describe('Agent pools edit dialog (#1261, D3)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(agentPoolsApi.list).mockResolvedValue({ data: [pool] } as Awaited<ReturnType<typeof agentPoolsApi.list>>);
    vi.mocked(agentPoolsApi.update).mockResolvedValue(pool);
    vi.mocked(projectsApi.list).mockResolvedValue({ data: [{ id: 'prj-1', name: 'payments' }] } as Awaited<ReturnType<typeof projectsApi.list>>);
    vi.mocked(workspacesApi.list).mockResolvedValue({ data: [] } as unknown as Awaited<ReturnType<typeof workspacesApi.list>>);
    vi.mocked(runnersApi.list).mockResolvedValue({ data: [] } as unknown as Awaited<ReturnType<typeof runnersApi.list>>);
  });

  it('sends only the name for a rename, leaving every policy set out', async () => {
    const { user, dialog } = await openEditDialog();
    const name = within(dialog).getByDisplayValue('build-pool');
    await user.clear(name);
    await user.type(name, 'renamed-pool');
    await user.click(within(dialog).getByRole('button', { name: /Save/ }));
    expect(agentPoolsApi.update).toHaveBeenCalledTimes(1);
    expect(agentPoolsApi.update).toHaveBeenCalledWith('apool-1', { name: 'renamed-pool' });
  });

  it('sends an emptied set as an empty array', async () => {
    const { user, dialog } = await openEditDialog();
    await user.click(within(dialog).getByText('payments ×'));
    await user.click(within(dialog).getByRole('button', { name: /Save/ }));
    expect(agentPoolsApi.update).toHaveBeenCalledWith('apool-1', { allowed_project_ids: [] });
  });

  it('saves nothing when nothing changed', async () => {
    const { user, dialog } = await openEditDialog();
    await user.click(within(dialog).getByRole('button', { name: /Save/ }));
    expect(agentPoolsApi.update).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
