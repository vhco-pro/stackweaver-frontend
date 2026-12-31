// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The agent pools edit dialog sends only what the administrator changed, so a policy change committed
// while the dialog was open survives an unrelated save (#1261, D3, AC-01).

import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { agentPoolsApi, projectsApi, workspacesApi, runnersApi, type AgentPool } from '@/api/client';
import { toast } from '@/lib/toast';
import AgentPools from './AgentPools';

vi.mock('@/api/client', () => ({
  agentPoolsApi: { list: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
  projectsApi: { list: vi.fn() },
  workspacesApi: { list: vi.fn(), search: vi.fn(), getById: vi.fn() },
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
  const edit = await screen.findByRole('button', { name: /^Edit$/ });
  await user.click(edit);
  const dialog = await screen.findByRole('dialog');
  return { user, dialog, edit };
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
    vi.mocked(workspacesApi.search).mockResolvedValue({
      data: [], projects: [],
      meta: { pagination: { 'current-page': 1, 'page-size': 100, 'prev-page': null, 'next-page': null, 'total-pages': 0, 'total-count': 0 } },
    });
    vi.mocked(workspacesApi.list).mockResolvedValue({ data: [] } as unknown as Awaited<ReturnType<typeof workspacesApi.list>>);
    vi.mocked(runnersApi.list).mockResolvedValue({ data: [] } as unknown as Awaited<ReturnType<typeof runnersApi.list>>);
  });

  it('reports a refused pool ID copy without claiming success', async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'));
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Copy agent pool ID' }));
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('Copying pool ID failed');
  });

  it('explains that launchers must be removed before deleting a pool', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Delete agent pool build-pool' }));
    expect(await screen.findByRole('dialog')).toHaveAccessibleDescription(/Remove all launchers from this pool before deleting it\./);
  });

  it('summarizes the assignment rules active for each pool scope', async () => {
    vi.mocked(agentPoolsApi.list).mockResolvedValue({
      data: [
        { ...pool, allowed_project_ids: ['prj-1', 'prj-2'], allowed_workspace_ids: ['ws-1', 'ws-2'], excluded_workspace_ids: ['ws-old'] },
        { ...pool, id: 'apool-2', name: 'shared-pool', organization_scoped: true, allowed_workspace_ids: ['ws-old'], excluded_workspace_ids: ['ws-excluded'] },
      ],
      meta: undefined,
    });
    renderPage();

    const sharedHeading = await screen.findByRole('heading', { name: 'shared-pool' });
    const restrictedHeading = screen.getByRole('heading', { name: 'build-pool' });
    const sharedCard = within(sharedHeading.closest<HTMLElement>('.overflow-hidden')!);
    const restrictedCard = within(restrictedHeading.closest<HTMLElement>('.overflow-hidden')!);

    expect(restrictedCard.getByText('2 allowed projects')).toBeInTheDocument();
    expect(restrictedCard.getByText('2 allowed workspaces')).toBeInTheDocument();
    expect(restrictedCard.queryByText(/excluded workspace/)).not.toBeInTheDocument();
    expect(sharedCard.getByText('1 excluded workspace')).toBeInTheDocument();
    expect(sharedCard.queryByText(/allowed (project|workspace)/)).not.toBeInTheDocument();
  });

  it('reports a refused launcher read and retries it in the expanded pool', async () => {
    vi.mocked(runnersApi.list).mockRejectedValueOnce(new Error('Unavailable'));
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Expand build-pool' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not load launchers in this pool');
    expect(screen.queryByText('No launchers in this pool')).not.toBeInTheDocument();

    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No launchers in this pool')).toBeInTheDocument();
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

  it.each(['Cancel', 'Escape'])('returns focus to Edit after %s', async (dismissal) => {
    const { user, dialog, edit } = await openEditDialog();
    if (dismissal === 'Escape') await user.keyboard('{Escape}');
    else await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => { expect(edit).toHaveFocus(); });
  });

  it('focuses the next remove button, then the picker after the last removal', async () => {
    vi.mocked(agentPoolsApi.list).mockResolvedValue({
      data: [{ ...pool, allowed_project_ids: ['prj-1', 'prj-2'] }],
    } as Awaited<ReturnType<typeof agentPoolsApi.list>>);
    vi.mocked(projectsApi.list).mockResolvedValue({
      data: [{ id: 'prj-1', name: 'payments' }, { id: 'prj-2', name: 'web' }],
    } as Awaited<ReturnType<typeof projectsApi.list>>);
    const { user, dialog } = await openEditDialog();
    const next = within(dialog).getByRole('button', { name: 'Remove allowed project web' });
    await user.click(within(dialog).getByRole('button', { name: 'Remove allowed project payments' }));
    expect(next).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(within(dialog).getByRole('combobox', { name: /^Allowed projects/ })).toHaveFocus();
  });

  it('sends an emptied set as an empty array', async () => {
    const { user, dialog } = await openEditDialog();
    await user.click(within(dialog).getByRole('button', { name: 'Remove allowed project payments' }));
    await user.click(within(dialog).getByRole('button', { name: /Save/ }));
    expect(agentPoolsApi.update).toHaveBeenCalledWith('apool-1', { allowed_project_ids: [] });
  });

  it('saves nothing when nothing changed', async () => {
    const { user, dialog } = await openEditDialog();
    await user.click(within(dialog).getByRole('button', { name: /Save/ }));
    expect(agentPoolsApi.update).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('allows a workspace found by fleet search and resolves it when reopening the pool', async () => {
    const match = { id: 'ws-120', name: 'network-120', project_id: 'prj-1', created_at: '', updated_at: '' };
    vi.mocked(workspacesApi.search).mockImplementation((_org, options) => Promise.resolve({
      data: options?.q === 'network' ? [match] : [], projects: [],
      meta: {
        'fleet-search': true,
        pagination: { 'current-page': 1, 'page-size': 100, 'prev-page': null, 'next-page': null, 'total-pages': 1, 'total-count': 1 },
      },
    }));
    vi.mocked(workspacesApi.getById).mockResolvedValue(match);
    vi.mocked(agentPoolsApi.update).mockImplementation(() => {
      const updated = { ...pool, organization_scoped: false, allowed_workspace_ids: [match.id] };
      vi.mocked(agentPoolsApi.list).mockResolvedValue({ data: [updated] } as Awaited<ReturnType<typeof agentPoolsApi.list>>);
      return Promise.resolve(updated);
    });

    const { user, dialog, edit } = await openEditDialog();
    await user.click(await within(dialog).findByRole('button', { name: /^Allowed workspaces/ }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Search workspaces' }), { target: { value: 'network' } });
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'network-120' }));
    await user.keyboard('{Escape}');
    await user.click(within(dialog).getByRole('button', { name: /Save/ }));
    await waitFor(() => {
      expect(agentPoolsApi.update).toHaveBeenCalledWith(pool.id, expect.objectContaining({ allowed_workspace_ids: [match.id] }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    await user.click(edit);
    expect(await screen.findByRole('button', { name: 'Remove allowed workspace network-120' })).toBeVisible();
    expect(vi.mocked(workspacesApi.getById).mock.calls).toContainEqual([match.id]);
    expect(vi.mocked(workspacesApi.list).mock.calls).toHaveLength(0);
  });
});
