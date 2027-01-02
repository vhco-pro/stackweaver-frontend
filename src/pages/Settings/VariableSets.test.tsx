// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The settings and assignments save together. A late answer from a closed dialog must
// never change which set the current dialog edits.

import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { projectsApi, variableSetsApi, workspacesApi, type VariableSet } from '@/api/client';
import { toast } from '@/lib/toast';
import VariableSets from './VariableSets';

vi.mock('@/api/client', () => ({
  variableSetsApi: {
    list: vi.fn(), get: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(), createVariable: vi.fn(),
    assignProject: vi.fn(), unassignProject: vi.fn(), assignWorkspace: vi.fn(), unassignWorkspace: vi.fn(),
  },
  projectsApi: { listAll: vi.fn(), listVariableSetOwners: vi.fn() },
  workspacesApi: { list: vi.fn(), search: vi.fn(), getById: vi.fn() },
}));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const set = {
  id: 'varset-1', name: 'Shared', scope: 'workspace', priority: false, variables: [],
  projects: [{ id: 'prj-a', name: 'Alpha' }], workspaces: [],
} as unknown as VariableSet;

function show(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/settings/variable-sets']}>
        <Link to="/app/other/settings/variable-sets">Other organization</Link>
        <Routes>
          <Route path="/app/:orgName/settings/variable-sets" element={<VariableSets />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

async function swapAlphaForBeta(client?: QueryClient, rename = false) {
  const user = show(client);
  await user.click(await screen.findByRole('button', { name: /manage/i }));
  if (rename) await user.type(await screen.findByLabelText(/^Name/), ' renamed');
  await user.click(await screen.findByRole('tab', { name: /assignment/i }));
  await user.click(await screen.findByRole('button', { name: /Alpha/ }));
  await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Beta' }));
  await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Alpha' }));
  await user.keyboard('{Escape}');
  await user.click(await screen.findByRole('button', { name: /save/i }));
}

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
});

describe('Variable Sets', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(variableSetsApi.list).mockResolvedValue([set]);
    vi.mocked(variableSetsApi.get).mockResolvedValue(set);
    vi.mocked(projectsApi.listAll).mockResolvedValue([{ id: 'prj-a', name: 'Alpha' }, { id: 'prj-b', name: 'Beta' }] as never);
    vi.mocked(projectsApi.listVariableSetOwners).mockResolvedValue([{ id: 'prj-a', name: 'Alpha' }, { id: 'prj-b', name: 'Beta' }]);
    vi.mocked(workspacesApi.search).mockResolvedValue({
      data: [], projects: [],
      meta: { pagination: { 'current-page': 1, 'page-size': 100, 'prev-page': null, 'next-page': null, 'total-pages': 0, 'total-count': 0 } },
    });
    vi.mocked(workspacesApi.list).mockResolvedValue({ data: [], meta: { pagination: {} } } as never);
    vi.mocked(variableSetsApi.update).mockResolvedValue(set);
  });

  it('refreshes only this organization’s warm workspace details after a variable write', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
    const workspaceKey = ['workspace-detail', 'acme', 'prod'];
    const otherKey = ['workspace-detail', 'other', 'prod'];
    client.setQueryData(workspaceKey, {});
    client.setQueryData(otherKey, {});
    vi.mocked(variableSetsApi.createVariable).mockResolvedValue({} as never);
    const user = show(client);
    await user.click(await screen.findByRole('button', { name: /manage/i }));
    await user.click(await screen.findByRole('tab', { name: 'Variables' }));
    await user.type(screen.getByLabelText('Key *'), 'region');
    await user.type(screen.getByLabelText('Value *'), 'eu');
    await user.click(screen.getByRole('button', { name: 'Add Variable' }));
    await waitFor(() => { expect(toast.success).toHaveBeenCalledWith('Variable added successfully'); });
    expect(client.getQueryState(workspaceKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(otherKey)?.isInvalidated).toBe(false);
  });

  it('saves a sensitive variable set value with its pasted line breaks', async () => {
    const user = show();
    const certificate = 'certificate header\ncertificate data\n';
    vi.mocked(variableSetsApi.createVariable).mockResolvedValue({} as never);
    await user.click(await screen.findByRole('button', { name: /manage/i }));
    await user.click(await screen.findByRole('tab', { name: 'Variables' }));
    await user.type(screen.getByLabelText('Key *'), 'CERT');
    await user.click(screen.getByRole('checkbox', { name: /^Sensitive/ }));
    await user.click(screen.getByLabelText('Value *'));
    await user.paste(certificate);
    expect(screen.getByLabelText('Value *')).toHaveAttribute('type', 'password');
    await user.click(screen.getByRole('button', { name: 'Add Variable' }));
    await waitFor(() => {
      expect(variableSetsApi.createVariable).toHaveBeenCalledWith('acme', set.id, expect.objectContaining({
        key: 'CERT', value: certificate, sensitive: true,
      }));
    });
  });

  it.each(['retry', 'add'])('clears the failed import refresh after %s reads the set', async (recovery) => {
    const user = show();
    await user.click(await screen.findByRole('button', { name: /manage/i }));
    await user.click(await screen.findByRole('tab', { name: 'Variables' }));
    await user.click(screen.getByRole('button', { name: 'Import .env' }));
    const importDialog = within(await screen.findByRole('dialog', { name: 'Import from a .env file' }));
    const file = new File(['DEPLOY_REGION=eu'], '.env', { type: 'text/plain' });
    fireEvent.drop(importDialog.getByText('Drop a', { exact: false }), { dataTransfer: { files: [file] } });
    vi.mocked(variableSetsApi.createVariable).mockResolvedValue({} as never);
    vi.mocked(variableSetsApi.get).mockRejectedValueOnce(new Error('Unavailable'));
    await user.click(await importDialog.findByRole('button', { name: 'Import 1 variable' }));
    await user.click(await importDialog.findByRole('button', { name: 'Done' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not refresh variables after import');
    const imported = { id: 'var1', key: 'DEPLOY_REGION', value: 'eu', category: 'env' };
    const added = { id: 'var2', key: 'region', value: 'eu', category: 'terraform' };
    const variables = recovery === 'retry' ? [imported] : [imported, added];
    vi.mocked(variableSetsApi.get).mockResolvedValue({ ...set, variables: variables as VariableSet['variables'] });
    if (recovery === 'retry') {
      await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    } else {
      await user.type(screen.getByLabelText('Key *'), 'region');
      await user.type(screen.getByLabelText('Value *'), 'eu');
      await user.click(screen.getByRole('button', { name: 'Add Variable' }));
    }
    expect(await screen.findByText('DEPLOY_REGION')).toBeVisible();
    expect(screen.queryByText('Could not refresh variables after import')).not.toBeInTheDocument();
    expect(screen.queryByText('Showing variables from before the refresh')).not.toBeInTheDocument();
    expect(variableSetsApi.createVariable).toHaveBeenCalledTimes(variables.length);
  });

  it('offers the selected-project actions to keyboard menu navigation', async () => {
    const user = show();
    await user.click(await screen.findByRole('button', { name: /new variable set/i }));
    await user.click(screen.getByLabelText('Apply to specific projects and workspaces'));
    await user.click(screen.getByRole('button', { name: /apply to projects select projects/i }));
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Alpha' }));
    const filter = screen.getByRole('menuitemcheckbox', { name: 'Show selected' });
    const clear = screen.getByRole('menuitem', { name: 'Clear selected' });
    await user.keyboard('{End}');
    expect(clear).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(filter).toHaveFocus();
  });

  it.each(['create', 'edit'])('clears the project filter after deselecting the last project in %s', async (mode) => {
    const user = show();
    if (mode === 'create') {
      await user.click(await screen.findByRole('button', { name: /new variable set/i }));
      await user.click(screen.getByLabelText('Apply to specific projects and workspaces'));
      await user.click(screen.getByRole('button', { name: /apply to projects select projects/i }));
      await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Alpha' }));
    } else {
      await user.click(await screen.findByRole('button', { name: /manage/i }));
      await user.click(await screen.findByRole('tab', { name: /assignment/i }));
      await user.click(await screen.findByRole('button', { name: /Alpha/ }));
    }

    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Show selected' }));
    expect(screen.queryByRole('menuitemcheckbox', { name: 'Beta' })).toBeNull();

    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Alpha' }));
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Beta' }));

    expect(screen.getByRole('menuitemcheckbox', { name: 'Show selected' })).not.toBeChecked();
    expect(screen.getByRole('menuitemcheckbox', { name: 'Alpha' })).toBeVisible();
  });

  it('replaces its projects and leaves its workspace list out of the save', async () => {
    await swapAlphaForBeta();
    await waitFor(() => { expect(toast.success).toHaveBeenCalled(); });
    expect(variableSetsApi.update).toHaveBeenCalledExactlyOnceWith('acme', set.id, {
      scope: 'workspace', projectIds: ['prj-b'], expectedProjectIds: ['prj-a'],
    });
    expect(variableSetsApi.assignProject).not.toHaveBeenCalled();
    expect(variableSetsApi.unassignProject).not.toHaveBeenCalled();
  });

  const save = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await screen.findByRole('button', { name: 'Save Changes' }));
  };
  const saveAgain = async () => {
    await waitFor(() => { expect(screen.getByRole('button', { name: 'Save Changes' })).toBeEnabled(); });
    await save(userEvent.setup());
    await waitFor(() => { expect(toast.success).toHaveBeenCalled(); });
  };
  const openManage = async () => {
    const user = show();
    await user.click(await screen.findByRole('button', { name: /manage/i }));
    await screen.findByRole('dialog');
    return user;
  };

  it('retries the same settings and targets after the save is refused', async () => {
    vi.mocked(variableSetsApi.update).mockRejectedValueOnce(new Error('Cannot attach this set'));
    await swapAlphaForBeta(undefined, true);
    await waitFor(() => { expect(toast.error).toHaveBeenCalledWith('Cannot attach this set'); });
    expect(variableSetsApi.assignProject).not.toHaveBeenCalled();
    expect(variableSetsApi.unassignProject).not.toHaveBeenCalled();
    await saveAgain();
    expect(vi.mocked(variableSetsApi.update).mock.calls).toEqual([
      ['acme', set.id, expect.objectContaining({ name: `${set.name} renamed`, projectIds: ['prj-b'] })],
      ['acme', set.id, expect.objectContaining({ name: `${set.name} renamed`, projectIds: ['prj-b'] })],
    ]);
  });

  it('requires a fresh read before retrying a conflicting assignment', async () => {
    vi.mocked(variableSetsApi.get)
      .mockResolvedValueOnce(set)
      .mockRejectedValueOnce(new Error('Unavailable'))
      .mockResolvedValue({ ...set, projects: [] });
    vi.mocked(variableSetsApi.update).mockRejectedValueOnce(Object.assign(new Error('Assignments changed'), { status: 409 }));

    await swapAlphaForBeta();
    const reload = await screen.findByRole('button', { name: 'Reload assignments' });
    expect(variableSetsApi.update).toHaveBeenCalledTimes(1);
    await userEvent.click(reload);
    expect(await screen.findByRole('button', { name: /Select projects/ })).toBeVisible();
    await saveAgain();
    // The reread shows the set as it is, so nothing is left to write.
    expect(variableSetsApi.update).toHaveBeenCalledTimes(1);
  });

  it('states a setting again after a save with no answer, so taking it back is written', async () => {
    vi.mocked(variableSetsApi.update).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const user = await openManage();
    const name = screen.getByLabelText(/^Name/);
    await user.type(name, ' renamed');
    await save(user);
    await waitFor(() => { expect(toast.error).toHaveBeenCalledWith('Failed to fetch'); });
    await waitFor(() => { expect(screen.getByRole('button', { name: 'Save Changes' })).toBeEnabled(); });
    await user.clear(name);
    await user.type(name, set.name);
    await saveAgain();
    expect(variableSetsApi.update).toHaveBeenLastCalledWith('acme', set.id, { name: set.name });
  });

  it('clears only the description when it is emptied', async () => {
    vi.mocked(variableSetsApi.get).mockResolvedValue({ ...set, description: 'Stored description' });
    const user = await openManage();
    await user.clear(screen.getByLabelText('Description'));
    await saveAgain();
    expect(variableSetsApi.update).toHaveBeenCalledWith('acme', set.id, { description: '' });
  });

  it('keeps an assignment somebody else made while the dialog was open', async () => {
    vi.mocked(variableSetsApi.createVariable).mockResolvedValue({} as never);
    const user = await openManage();
    vi.mocked(variableSetsApi.get).mockResolvedValue({ ...set, projects: [{ id: 'prj-a', name: 'Alpha' }, { id: 'prj-b', name: 'Beta' }] } as never);
    await user.click(await screen.findByRole('tab', { name: /variables/i }));
    await user.type(await screen.findByLabelText(/^Key/), 'one');
    await user.click(screen.getByRole('button', { name: /Add Variable/ }));
    await waitFor(() => { expect(variableSetsApi.get).toHaveBeenCalledTimes(2); });
    await saveAgain();
    expect(variableSetsApi.update).not.toHaveBeenCalled();
    expect(variableSetsApi.unassignProject).not.toHaveBeenCalled();
  });

  it('keeps a global set global when it still has an assignment', async () => {
    vi.mocked(variableSetsApi.get).mockResolvedValue({ ...set, scope: 'organization' } as never);
    const user = await openManage();
    await user.type(await screen.findByLabelText('Description'), 'new text');
    await save(user);
    await waitFor(() => { expect(toast.success).toHaveBeenCalled(); });
    expect(variableSetsApi.update).toHaveBeenCalledWith('acme', 'varset-1', { description: 'new text' });
    expect(variableSetsApi.unassignProject).not.toHaveBeenCalled();
  });

  it('lists a global set as applied to all, whatever is still assigned', async () => {
    vi.mocked(variableSetsApi.list).mockResolvedValue([{ ...set, scope: 'organization' }] as never);
    show();
    expect(await screen.findByRole('cell', { name: 'All' })).toBeInTheDocument();
    expect(screen.queryByText('1 project')).not.toBeInTheDocument();
  });

  it('says there are no visible attachments when none are returned', async () => {
    vi.mocked(variableSetsApi.list).mockResolvedValue([{ ...set, project_id: 'prj-a', projects: [], workspaces: [] }]);
    show();
    expect(await screen.findByRole('cell', { name: 'No visible attachments' })).toBeVisible();
  });

  it('invalidates cached workspace detail only in the changed organization', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
    const here = ['workspace-detail', 'acme', 'sample'];
    const elsewhere = ['workspace-detail', 'other', 'sample'];
    client.setQueryData(here, { variableSets: [set] });
    client.setQueryData(elsewhere, { variableSets: [] });
    await swapAlphaForBeta(client);
    await waitFor(() => { expect(toast.success).toHaveBeenCalled(); });
    expect(client.getQueryState(here)?.isInvalidated).toBe(true);
    expect(client.getQueryState(elsewhere)?.isInvalidated).toBe(false);
  });

  it('saves the project assignment with the change from global scope', async () => {
    vi.mocked(variableSetsApi.get).mockResolvedValue({ ...set, scope: 'organization', projects: [] } as never);
    const user = await openManage();
    await user.click(await screen.findByRole('tab', { name: /assignment/i }));
    await user.click(await screen.findByRole('radio', { name: /Apply to specific/ }));
    await user.click(await screen.findByRole('button', { name: /Select projects/ }));
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Beta' }));
    await user.keyboard('{Escape}');
    await save(user);
    await waitFor(() => { expect(toast.success).toHaveBeenCalled(); });
    expect(variableSetsApi.update).toHaveBeenCalledExactlyOnceWith('acme', set.id, expect.objectContaining({ scope: 'workspace', projectIds: ['prj-b'] }));
  });

  it('clears project attachments with the change to global scope', async () => {
    const user = await openManage();
    await user.click(await screen.findByRole('tab', { name: /assignment/i }));
    await user.click(await screen.findByRole('radio', { name: /Apply to all/ }));
    await save(user);
    await waitFor(() => { expect(toast.success).toHaveBeenCalled(); });
    expect(variableSetsApi.update).toHaveBeenCalledExactlyOnceWith('acme', set.id, expect.objectContaining({ scope: 'organization', projectIds: [] }));
  });

  describe('project-owned sets', () => {
    const owned = { ...set, project_id: 'prj-a' };

    beforeEach(() => {
      vi.mocked(workspacesApi.list).mockResolvedValue({ data: [
        { id: 'ws-1', name: 'network', project_id: 'prj-a' },
        { id: 'ws-2', name: 'elsewhere', project_id: 'prj-b' },
      ], meta: { pagination: {} } } as never);
    });

    it('labels ownership separately from the targets', async () => {
      vi.mocked(variableSetsApi.list).mockResolvedValue([set, { ...owned, id: 'varset-owned', name: 'Owned' }]);
      show();
      expect(within(await screen.findByRole('row', { name: /Shared/ })).getByText('Organization')).toBeVisible();
      expect(within(screen.getByRole('row', { name: /Owned/ })).getByText('Project: Alpha')).toBeVisible();
    });

    it.each([
      ['Organization', set],
      ['Project: Alpha', { ...owned, projects: [], workspaces: [{ id: 'ws-1', name: 'network' }] as VariableSet['workspaces'] }],
    ])('shows one owner and its immutability hint in General for %s', async (owner, stored) => {
      vi.mocked(variableSetsApi.get).mockResolvedValue(stored);
      await openManage();
      const general = within(screen.getByRole('tabpanel', { name: 'General' }));
      const label = general.getByText(owner, { exact: true });
      expect(label.parentElement).toHaveTextContent('Ownership cannot be changed after creation.');
      expect(general.queryByText(/This variable set is/)).not.toBeInTheDocument();
    });

    async function openCreate() {
      vi.mocked(variableSetsApi.create).mockResolvedValue(owned);
      const user = show();
      await user.click(await screen.findByRole('button', { name: 'New Variable Set' }));
      await user.type(await screen.findByLabelText(/^Name/), 'fresh');
      return user;
    }

    async function chooseOwner(user: ReturnType<typeof userEvent.setup>, name: string) {
      await user.click(screen.getByRole('combobox', { name: 'Owner' }));
      await user.click(await screen.findByRole('option', { name: `Project: ${name}` }));
    }

    it('creates a project-owned set attached to its project by default', async () => {
      const user = await openCreate();
      await chooseOwner(user, 'Alpha');
      await user.click(screen.getByRole('button', { name: 'Create Variable Set' }));
      await waitFor(() => { expect(toast.success).toHaveBeenCalled(); });
      expect(variableSetsApi.create).toHaveBeenCalledWith('acme', expect.objectContaining({
        parentType: 'projects', parentId: 'prj-a', scope: 'workspace', projectIds: ['prj-a'], workspaceIds: [],
      }));
    });

    it('offers writable project owners even without general project read access', async () => {
      vi.mocked(projectsApi.listAll).mockResolvedValue([]);
      const user = await openCreate();
      await chooseOwner(user, 'Alpha');
      await user.click(screen.getByRole('button', { name: 'Create Variable Set' }));
      expect(variableSetsApi.create).toHaveBeenCalledWith('acme', expect.objectContaining({ parentId: 'prj-a' }));
    });

    it('clears selected workspaces and offers the new owner’s workspaces on the fleet picker', async () => {
      vi.mocked(workspacesApi.search).mockImplementation((_org, options) => {
        const choices = [
          { id: 'ws-1', name: 'network', project_id: 'prj-a' },
          { id: 'ws-2', name: 'elsewhere', project_id: 'prj-b' },
          { id: 'ws-3', name: 'storage', project_id: 'prj-b' },
        ];
        return Promise.resolve({
          data: options?.projectId ? choices.filter(w => w.project_id === options.projectId) : choices,
          projects: [],
          meta: { 'fleet-search': true, pagination: { 'next-page': null } },
        } as never);
      });
      const user = await openCreate();
      await chooseOwner(user, 'Alpha');
      await user.click(screen.getByRole('radio', { name: 'Apply to specific workspaces' }));
      await user.click(await screen.findByRole('button', { name: /Apply to workspaces|Select workspaces/ }));
      expect(screen.queryByRole('menuitemcheckbox', { name: 'elsewhere' })).not.toBeInTheDocument();
      await user.click(await screen.findByRole('menuitemcheckbox', { name: 'network' }));
      await user.click(screen.getByRole('menuitemcheckbox', { name: 'Show selected' }));
      await user.keyboard('{Escape}');

      await chooseOwner(user, 'Beta');
      await user.click(screen.getByRole('radio', { name: 'Apply to specific workspaces' }));
      expect(screen.queryByRole('button', { name: 'Remove network' })).not.toBeInTheDocument();
      await user.click(await screen.findByRole('button', { name: /Apply to workspaces|Select workspaces/ }));
      expect(screen.queryByRole('menuitemcheckbox', { name: 'network' })).not.toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: 'Clear selected' })).not.toBeInTheDocument();
      await user.click(await screen.findByRole('menuitemcheckbox', { name: 'elsewhere' }));
      await user.click(screen.getByRole('menuitemcheckbox', { name: 'Show selected' }));
      await user.click(screen.getByRole('menuitem', { name: 'Clear selected' }));
      await user.click(await screen.findByRole('button', { name: /Apply to workspaces|Select workspaces/ }));
      await user.click(await screen.findByRole('menuitemcheckbox', { name: 'storage' }));
      await user.keyboard('{Escape}');
      await user.click(screen.getByRole('button', { name: 'Create Variable Set' }));
      await waitFor(() => { expect(toast.success).toHaveBeenCalled(); });
      expect(variableSetsApi.create).toHaveBeenCalledWith('acme', expect.objectContaining({
        parentType: 'projects', parentId: 'prj-b', scope: 'workspace', projectIds: [], workspaceIds: ['ws-3'],
      }));
    });

    async function openAssignment(stored: VariableSet) {
      vi.mocked(variableSetsApi.get).mockResolvedValue(stored);
      const user = await openManage();
      await user.click(await screen.findByRole('tab', { name: 'Assignment' }));
      return user;
    }

    it('switches from its owning project to a workspace in the same save', async () => {
      const user = await openAssignment(owned);
      expect(screen.getAllByRole('radio')[0]).toBeChecked();
      await user.click(screen.getByRole('radio', { name: 'Apply to specific workspaces' }));
      expect(screen.queryByText('Apply to projects')).not.toBeInTheDocument();
      await user.click(await screen.findByRole('button', { name: /Select workspaces/ }));
      expect(screen.queryByRole('menuitemcheckbox', { name: 'elsewhere' })).not.toBeInTheDocument();
      await user.click(await screen.findByRole('menuitemcheckbox', { name: 'network' }));
      await user.keyboard('{Escape}');
      await save(user);
      await waitFor(() => { expect(toast.success).toHaveBeenCalled(); });
      expect(variableSetsApi.update).toHaveBeenCalledExactlyOnceWith('acme', set.id, expect.objectContaining({
        scope: 'workspace', projectIds: [], workspaceIds: ['ws-1'],
      }));
    });

    it('switches from individual workspaces to the owning project in the same save', async () => {
      const user = await openAssignment({ ...owned, projects: [], workspaces: [{ id: 'ws-1', name: 'network' }] as VariableSet['workspaces'] });
      expect(screen.getAllByRole('radio')[1]).toBeChecked();
      await user.click(screen.getAllByRole('radio')[0]);
      await save(user);
      await waitFor(() => { expect(toast.success).toHaveBeenCalled(); });
      expect(variableSetsApi.update).toHaveBeenCalledExactlyOnceWith('acme', set.id, expect.objectContaining({
        scope: 'workspace', projectIds: ['prj-a'], workspaceIds: [],
      }));
    });

    it('rereads assignments after a lost response and saves a correction', async () => {
      const workspace = { id: 'ws-1', name: 'network' } as NonNullable<VariableSet['workspaces']>[number];
      let stored = { ...owned, projects: [], workspaces: [workspace] } as VariableSet;
      const user = await openAssignment(stored);
      vi.mocked(variableSetsApi.get).mockImplementation(() => Promise.resolve(stored));
      vi.mocked(variableSetsApi.update).mockImplementation((_org, _id, update) => {
        stored = {
          ...stored,
          projects: update.projectIds?.map(id => ({ ...owned.projects![0], id })) ?? stored.projects,
          workspaces: update.workspaceIds?.map(() => workspace) ?? stored.workspaces,
        };
        if (update.projectIds?.includes('prj-a')) return Promise.reject(new TypeError('Failed to fetch'));
        return Promise.resolve(stored);
      });

      await user.click(screen.getByRole('radio', { name: 'Apply to the entire project' }));
      await save(user);
      await waitFor(() => { expect(toast.error).toHaveBeenCalledWith('Failed to fetch'); });
      expect(stored.projects?.map(project => project.id)).toEqual(['prj-a']);

      await waitFor(() => { expect(screen.getByRole('button', { name: 'Save Changes' })).toBeEnabled(); });
      await user.click(screen.getByRole('radio', { name: 'Apply to specific workspaces' }));
      const picker = screen.queryByRole('button', { name: /Select workspaces/ });
      if (picker) {
        await user.click(picker);
        await user.click(await screen.findByRole('menuitemcheckbox', { name: 'network' }));
        await user.keyboard('{Escape}');
      }
      await saveAgain();
      expect(stored.projects).toEqual([]);
      expect(stored.workspaces).toEqual([workspace]);
      expect(variableSetsApi.get).toHaveBeenCalledTimes(2);
      expect(variableSetsApi.update).toHaveBeenLastCalledWith('acme', set.id, expect.objectContaining({
        projectIds: [], expectedProjectIds: ['prj-a'], workspaceIds: ['ws-1'], expectedWorkspaceIds: [],
      }));
    });

    it('states the original project list with a workspace edit, without writing it', async () => {
      const user = await openAssignment({ ...owned, projects: [], workspaces: [] });
      await user.click(screen.getByRole('radio', { name: 'Apply to specific workspaces' }));
      await user.click(await screen.findByRole('button', { name: /Select workspaces/ }));
      await user.click(await screen.findByRole('menuitemcheckbox', { name: 'network' }));
      await user.keyboard('{Escape}');
      await save(user);
      await waitFor(() => { expect(toast.success).toHaveBeenCalled(); });
      expect(variableSetsApi.update).toHaveBeenCalledExactlyOnceWith('acme', set.id, {
        scope: 'workspace', workspaceIds: ['ws-1'], expectedWorkspaceIds: [], expectedProjectIds: [],
      });
    });

    it('states both lists after a lost save the reread did not see, so a late commit conflicts', async () => {
      const workspace = { id: 'ws-1', name: 'network' } as NonNullable<VariableSet['workspaces']>[number];
      const before = { ...owned, projects: [], workspaces: [workspace] } as VariableSet;
      const committed = { ...owned, workspaces: [] } as VariableSet;
      const user = await openAssignment(before);
      vi.mocked(variableSetsApi.update).mockRejectedValueOnce(new TypeError('Failed to fetch'));
      await user.click(screen.getByRole('radio', { name: 'Apply to the entire project' }));
      await save(user);
      await waitFor(() => { expect(screen.getByRole('button', { name: 'Save Changes' })).toBeEnabled(); });

      // The first write commits after the reread, so the correction is refused.
      vi.mocked(variableSetsApi.get).mockResolvedValue(committed);
      vi.mocked(variableSetsApi.update).mockRejectedValueOnce(Object.assign(new Error('assignments changed'), { status: 409 }));
      await user.click(screen.getByRole('radio', { name: 'Apply to specific workspaces' }));
      const picker = screen.queryByRole('button', { name: /Select workspaces/ });
      if (picker) {
        await user.click(picker);
        await user.click(await screen.findByRole('menuitemcheckbox', { name: 'network' }));
        await user.keyboard('{Escape}');
      }
      await waitFor(() => { expect(screen.getByRole('button', { name: 'Save Changes' })).toBeEnabled(); });
      await save(user);
      await waitFor(() => { expect(toast.error).toHaveBeenCalledWith('assignments changed'); });
      expect(variableSetsApi.update).toHaveBeenLastCalledWith('acme', set.id, expect.objectContaining({
        projectIds: [], expectedProjectIds: [], workspaceIds: ['ws-1'], expectedWorkspaceIds: ['ws-1'],
      }));
      expect(toast.success).not.toHaveBeenCalled();
      expect(screen.getByRole('dialog')).toBeVisible();
    });

    it('uses one write for the new whole-project scope and settings even when the rename is refused', async () => {
      const user = await openAssignment({ ...owned, projects: [], workspaces: [{ id: 'ws-1', name: 'network' }] as VariableSet['workspaces'] });
      await user.click(screen.getByRole('radio', { name: 'Apply to the entire project' }));
      await user.click(screen.getByRole('tab', { name: 'General' }));
      const name = 'x'.repeat(256);
      await user.clear(screen.getByLabelText('Name *'));
      fireEvent.change(screen.getByLabelText('Name *'), { target: { value: name } });
      vi.mocked(variableSetsApi.update).mockRejectedValueOnce(new Error('Name too long'));
      await save(user);
      await waitFor(() => { expect(toast.error).toHaveBeenCalledWith('Name too long'); });
      expect(variableSetsApi.assignProject).not.toHaveBeenCalled();
      expect(variableSetsApi.unassignWorkspace).not.toHaveBeenCalled();
      expect(variableSetsApi.update).toHaveBeenCalledExactlyOnceWith('acme', set.id, expect.objectContaining({
        name, scope: 'workspace', projectIds: ['prj-a'], workspaceIds: [],
      }));
      expect(screen.getByRole('dialog')).toBeVisible();
    });

    it('preserves the additional workspace attachment on a whole-project settings edit', async () => {
      const user = await openAssignment({ ...owned, workspaces: [{ id: 'ws-1', name: 'network' }] as VariableSet['workspaces'] });
      expect(screen.getByRole('radio', { name: 'Apply to the entire project' })).toBeChecked();
      await user.click(screen.getByRole('tab', { name: 'General' }));
      await user.type(screen.getByLabelText('Description'), 'New text');
      await save(user);
      await waitFor(() => { expect(toast.success).toHaveBeenCalled(); });
      expect(variableSetsApi.update).toHaveBeenCalledExactlyOnceWith('acme', set.id, { description: 'New text' });
      expect(variableSetsApi.unassignWorkspace).not.toHaveBeenCalled();
    });

    it('omits attachments when a refused scope change is taken back', async () => {
      const user = await openAssignment(owned);
      await user.click(screen.getByRole('radio', { name: 'Apply to specific workspaces' }));
      await user.click(await screen.findByRole('button', { name: /Select workspaces/ }));
      await user.click(await screen.findByRole('menuitemcheckbox', { name: 'network' }));
      await user.keyboard('{Escape}');
      vi.mocked(variableSetsApi.update).mockRejectedValueOnce(Object.assign(new Error('name taken'), { status: 422 }));
      await save(user);
      await waitFor(() => { expect(toast.error).toHaveBeenCalledWith('name taken'); });
      await user.click(screen.getByRole('radio', { name: 'Apply to the entire project' }));
      await saveAgain();
      expect(variableSetsApi.update).toHaveBeenCalledTimes(1);
    });
  });

  it('changes nothing else and stays open while it saves', async () => {
    vi.mocked(variableSetsApi.get).mockResolvedValue({ ...set, variables: [{ id: 'var-1', key: 'region', value: 'eu', category: 'terraform' }] } as never);
    let answer = () => {};
    vi.mocked(variableSetsApi.update).mockImplementation(() => new Promise((resolve) => { answer = () => { resolve(set); }; }));
    const user = await openManage();
    await user.type(await screen.findByLabelText('Description'), 'New text');
    await user.click(await screen.findByRole('tab', { name: /variables/i }));
    await user.type(await screen.findByLabelText(/^Key/), 'half');
    await save(user);
    for (const name of [/Import .env/, /Add Variable/, 'Delete variable region']) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
    }
    expect(screen.getByLabelText(/^Key/)).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /assignment/i }));
    expect(await screen.findByRole('button', { name: /Alpha/ })).toBeDisabled();
    await act(async () => { answer(); await Promise.resolve(); });
    await waitFor(() => { expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); });
  });

  it('adds an HCL value with line breaks as typed', async () => {
    vi.mocked(variableSetsApi.createVariable).mockResolvedValue({} as never);
    const user = show();
    await user.click(await screen.findByRole('button', { name: /manage/i }));
    await user.click(await screen.findByRole('tab', { name: 'Variables' }));
    await user.type(screen.getByLabelText('Key *'), 'blocks');
    await user.type(screen.getByLabelText('Value *'), 'true{Enter}');
    await user.click(screen.getByRole('checkbox', { name: 'HCL' }));
    await user.click(screen.getByRole('button', { name: 'Add Variable' }));
    await waitFor(() => {
      expect(variableSetsApi.createVariable).toHaveBeenCalledWith('acme', set.id, expect.objectContaining({
        value: 'true\n', hcl: true,
      }));
    });
  });

  it('takes keys that differ only in case, as programs that read http_proxy and HTTP_PROXY need', async () => {
    vi.mocked(variableSetsApi.get).mockResolvedValue({ ...set, variables: [{ id: 'var-1', key: 'http_proxy', value: 'a', category: 'env' }] } as never);
    vi.mocked(variableSetsApi.createVariable).mockResolvedValue({} as never);
    const user = show();
    await user.click(await screen.findByRole('button', { name: /manage/i }));
    await user.click(await screen.findByRole('tab', { name: 'Variables' }));
    await user.type(screen.getByLabelText('Key *'), 'http_proxy');
    await user.click(screen.getByRole('button', { name: 'Add Variable' }));
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('already exists'));
    expect(variableSetsApi.createVariable).not.toHaveBeenCalled();
    await user.clear(screen.getByLabelText('Key *'));
    await user.type(screen.getByLabelText('Key *'), 'HTTP_PROXY');
    await user.click(screen.getByRole('button', { name: 'Add Variable' }));
    await waitFor(() => {
      expect(variableSetsApi.createVariable).toHaveBeenCalledWith('acme', set.id, expect.objectContaining({ key: 'HTTP_PROXY' }));
    });
  });

  it('submits the variables with the set and preserves a refused draft', async () => {
    vi.mocked(variableSetsApi.create).mockRejectedValueOnce(new Error('Invalid HCL'));
    const user = show();
    await user.click(await screen.findByRole('button', { name: /new variable set/i }));
    await user.type(screen.getByLabelText(/^Name/), 'Deploy');
    await user.type(screen.getByLabelText('Key *'), 'blocks');
    await user.type(screen.getByLabelText('Value *'), 'hello ');
    await user.click(screen.getByRole('checkbox', { name: 'HCL' }));
    await user.click(screen.getByRole('button', { name: 'Add Variable' }));
    await user.click(screen.getByRole('button', { name: 'Create Variable Set' }));

    await waitFor(() => { expect(toast.error).toHaveBeenCalledWith('Invalid HCL'); });
    expect(screen.getByText('blocks')).toBeInTheDocument();
    expect(variableSetsApi.create).toHaveBeenCalledWith('acme', expect.objectContaining({
      variables: [expect.objectContaining({ key: 'blocks', value: 'hello ', hcl: true })],
    }));
    expect(variableSetsApi.createVariable).not.toHaveBeenCalled();
  });

  it('drops the staged variables when the create dialog is cancelled', async () => {
    const user = show();
    await user.click(await screen.findByRole('button', { name: /new variable set/i }));
    await user.type(screen.getByLabelText('Key *'), 'region');
    await user.click(screen.getByRole('button', { name: 'Add Variable' }));
    expect(screen.getByText('region')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(await screen.findByRole('button', { name: /new variable set/i }));
    await user.type(screen.getByLabelText(/^Name/), 'Another');
    await user.click(screen.getByRole('button', { name: 'Create Variable Set' }));
    await waitFor(() => { expect(variableSetsApi.create).toHaveBeenCalledWith('acme', expect.objectContaining({ name: 'Another', variables: [] })); });
  });

  it('keeps the create dialog open until the set is created', async () => {
    let answer = () => {};
    vi.mocked(variableSetsApi.create).mockImplementation(() => new Promise((resolve) => { answer = () => { resolve(set); }; }));
    const user = show();
    await user.click(await screen.findByRole('button', { name: 'New Variable Set' }));
    await user.type(await screen.findByLabelText(/^Name/), 'fresh');
    await user.click(screen.getByRole('button', { name: 'Create Variable Set' }));
    await waitFor(() => { expect(variableSetsApi.create).toHaveBeenCalled(); });
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
    await act(async () => { answer(); await Promise.resolve(); });
    await waitFor(() => { expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); });
  });

  it('closes the open set when the organization changes', async () => {
    await openManage();
    fireEvent.click(screen.getByText('Other organization'));
    await waitFor(() => { expect(variableSetsApi.list).toHaveBeenCalledWith('other'); });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  /** Adds a variable to set-a and closes its dialog before the API has answered. */
  async function leaveSlowAdd() {
    const named = (id: string) => ({ ...set, id, name: `set-${id}` });
    vi.mocked(variableSetsApi.list).mockResolvedValue([named('a'), named('b')]);
    vi.mocked(variableSetsApi.get).mockImplementation((_org, id) => Promise.resolve(named(id)));
    let answer = () => {};
    vi.mocked(variableSetsApi.createVariable).mockImplementation((_org, id) => (id === 'a'
      ? new Promise((resolve) => { answer = () => { resolve({} as never); }; })
      : Promise.resolve({} as never)));
    const user = show();
    await user.click(await screen.findByRole('button', { name: 'Manage variable set set-a' }));
    const dialog = within(await screen.findByRole('dialog', { name: /set-a/ }));
    await user.click(dialog.getByRole('tab', { name: /variables/i }));
    await user.type(dialog.getByLabelText(/^Key/), 'late');
    await user.click(dialog.getByRole('button', { name: /Add Variable/ }));
    await waitFor(() => { expect(variableSetsApi.createVariable).toHaveBeenCalledTimes(1); });
    await user.click(dialog.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); });
    return {
      user,
      answerLate: async () => {
        await act(async () => { answer(); await Promise.resolve(); });
        // The page has dealt with the answer once it says so.
        await waitFor(() => { expect(toast.success).toHaveBeenCalledWith('Variable added successfully'); });
        await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 0); }); });
      },
    };
  }

  it('writes to the open set after a slow write to another ended', async () => {
    const { user, answerLate } = await leaveSlowAdd();
    await user.click(screen.getByRole('button', { name: 'Manage variable set set-b' }));
    const dialog = within(await screen.findByRole('dialog', { name: /set-b/ }));
    await user.click(dialog.getByRole('tab', { name: /variables/i }));
    await user.type(dialog.getByLabelText(/^Key/), 'next');
    await answerLate();
    await user.click(dialog.getByRole('button', { name: /Add Variable/ }));
    await waitFor(() => { expect(variableSetsApi.createVariable).toHaveBeenCalledTimes(2); });
    expect(vi.mocked(variableSetsApi.createVariable).mock.calls[1]).toEqual(['acme', 'b', expect.objectContaining({ key: 'next' })]);
  });

  it('deletes the chosen set after a slow write to another ended', async () => {
    vi.mocked(variableSetsApi.delete).mockResolvedValue(undefined);
    const { user, answerLate } = await leaveSlowAdd();
    await user.click(screen.getByRole('button', { name: 'Delete variable set set-b' }));
    const dialog = within(await screen.findByRole('dialog'));
    await answerLate();
    await user.click(dialog.getByRole('button', { name: 'Delete Variable Set' }));
    await waitFor(() => { expect(variableSetsApi.delete).toHaveBeenCalledTimes(1); });
    expect(variableSetsApi.delete).toHaveBeenCalledWith('acme', 'b');
  });

  it('assigns a workspace from fleet search and resolves it when reopening the variable set', async () => {
    const match = { id: 'ws-120', name: 'network-120', project_id: 'prj-a', created_at: '', updated_at: '' };
    vi.mocked(variableSetsApi.list).mockResolvedValue([set]);
    vi.mocked(variableSetsApi.get).mockResolvedValue(set);
    vi.mocked(variableSetsApi.update).mockImplementation((_org, _id, data) => {
      const updated = data.workspaceIds?.includes(match.id) ? { ...set, workspaces: [match] } : set;
      vi.mocked(variableSetsApi.get).mockResolvedValue(updated);
      return Promise.resolve(updated);
    });
    vi.mocked(workspacesApi.search).mockImplementation((_org, options) => Promise.resolve({
      data: options?.q === 'network' ? [match] : [], projects: [],
      meta: {
        'fleet-search': true,
        pagination: { 'current-page': 1, 'page-size': 100, 'prev-page': null, 'next-page': null, 'total-pages': 1, 'total-count': 1 },
      },
    }));
    vi.mocked(workspacesApi.getById).mockResolvedValue(match);

    const user = show();
    await user.click(await screen.findByRole('button', { name: /manage/i }));
    await user.click(await screen.findByRole('tab', { name: /assignment/i }));
    await user.click(await screen.findByRole('button', { name: 'Apply to workspaces' }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Search workspaces' }), { target: { value: 'network' } });
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'network-120' }));
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => {
      expect(variableSetsApi.update).toHaveBeenCalledWith('acme', set.id, expect.objectContaining({ workspaceIds: [match.id] }));
    });
    await screen.findByRole('button', { name: /manage/i });

    await user.click(screen.getByRole('button', { name: /manage/i }));
    await user.click(await screen.findByRole('tab', { name: /assignment/i }));
    expect(await screen.findByRole('button', { name: 'Remove network-120' })).toBeVisible();
    expect(vi.mocked(workspacesApi.getById).mock.calls).toContainEqual([match.id]);
    expect(vi.mocked(workspacesApi.list).mock.calls).toHaveLength(0);
  });
});
