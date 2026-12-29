// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Saving a variable set applies it to its new targets before it leaves the old ones, so a refused target
// does not cost the set the ones it had. An answer for one set that arrives after another was opened does
// not change which set the page writes to.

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
  projectsApi: { list: vi.fn() },
  workspacesApi: { list: vi.fn(), search: vi.fn(), getById: vi.fn() },
}));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const set = {
  id: 'varset-1', name: 'Shared', scope: 'workspace', priority: false, variables: [],
  projects: [{ id: 'prj-a', name: 'Alpha' }], workspaces: [],
} as unknown as VariableSet;

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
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

async function swapAlphaForBeta(rename = false) {
  const user = show();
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
  const calls: string[] = [];
  beforeEach(() => {
    vi.clearAllMocks();
    calls.length = 0;
    vi.mocked(variableSetsApi.list).mockResolvedValue([set]);
    vi.mocked(variableSetsApi.get).mockResolvedValue(set);
    vi.mocked(projectsApi.list).mockResolvedValue({ data: [{ id: 'prj-a', name: 'Alpha' }, { id: 'prj-b', name: 'Beta' }] } as never);
    vi.mocked(workspacesApi.search).mockResolvedValue({
      data: [], projects: [],
      meta: { pagination: { 'current-page': 1, 'page-size': 100, 'prev-page': null, 'next-page': null, 'total-pages': 0, 'total-count': 0 } },
    });
    vi.mocked(workspacesApi.list).mockResolvedValue({ data: [], meta: { pagination: {} } } as never);
    vi.mocked(variableSetsApi.update).mockReset().mockImplementation(() => { calls.push('update'); return Promise.resolve(set); });
    vi.mocked(variableSetsApi.unassignProject).mockImplementation((_org, _set, id) => { calls.push(`leave ${id}`); return Promise.resolve({} as never); });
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

  it('applies the set to its new project before it leaves the old one', async () => {
    vi.mocked(variableSetsApi.assignProject).mockImplementation(async (_org, _set, id) => {
      await new Promise(resolve => setTimeout(resolve, 20));
      calls.push(`apply ${id}`);
      return {};
    });
    await swapAlphaForBeta();
    await waitFor(() => { expect(toast.success).toHaveBeenCalled(); });
    expect(calls).toEqual(['apply prj-b', 'leave prj-a']);
  });

  it('keeps the set on its old project when the new one is refused', async () => {
    vi.mocked(variableSetsApi.assignProject).mockRejectedValue(new Error('not the owner'));
    await swapAlphaForBeta();
    await waitFor(() => { expect(toast.error).toHaveBeenCalledWith('not the owner'); });
    expect(calls).toEqual([]);
  });

  const save = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await screen.findByRole('button', { name: 'Save Changes' }));
  };
  const saveAgain = async () => {
    await waitFor(() => { expect(screen.getByRole('button', { name: 'Save Changes' })).toBeEnabled(); });
    calls.length = 0;
    await save(userEvent.setup());
    await waitFor(() => { expect(toast.success).toHaveBeenCalled(); });
  };
  const openManage = async () => {
    const user = show();
    await user.click(await screen.findByRole('button', { name: /manage/i }));
    await screen.findByRole('dialog');
    return user;
  };

  describe('after a partly failed save', () => {
    beforeEach(() => {
      vi.mocked(variableSetsApi.assignProject).mockImplementation((_org, _set, id) => { calls.push(`apply ${id}`); return Promise.resolve({}); });
    });

    it('does not repeat the addition when the settings were refused', async () => {
      vi.mocked(variableSetsApi.update).mockRejectedValueOnce(new Error('name taken'));
      await swapAlphaForBeta(true);
      await waitFor(() => { expect(toast.error).toHaveBeenCalledWith('name taken'); });
      expect(calls).toEqual(['apply prj-b']);
      await saveAgain();
      expect(calls).toEqual(['update', 'leave prj-a']);
    });

    it('takes the set off a new project that was unchecked again', async () => {
      vi.mocked(variableSetsApi.update).mockRejectedValueOnce(new Error('name taken'));
      await swapAlphaForBeta(true);
      await waitFor(() => { expect(toast.error).toHaveBeenCalledWith('name taken'); });
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: /Beta/ }));
      await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Alpha' }));
      await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Beta' }));
      await user.keyboard('{Escape}');
      await saveAgain();
      expect(calls).toEqual(['update', 'leave prj-b']);
    });

    it('waits for every addition before it can be saved again, and sends only the refused one', async () => {
      vi.mocked(projectsApi.list).mockResolvedValue({ data: ['a', 'b', 'c'].map((n) => ({ id: `prj-${n}`, name: `Project ${n}` })) } as never);
      let answer = () => {};
      let refuse = true;
      vi.mocked(variableSetsApi.assignProject).mockImplementation((_org, _set, id) => {
        calls.push(`apply ${id}`);
        if (id === 'prj-b' && refuse) return Promise.reject(new Error('refused'));
        return id === 'prj-c' ? new Promise((resolve) => { answer = () => { resolve({}); }; }) : Promise.resolve({});
      });
      const user = await openManage();
      await user.click(await screen.findByRole('tab', { name: /assignment/i }));
      await user.click(await screen.findByRole('button', { name: /Project a/ }));
      await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Project b' }));
      await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Project c' }));
      await user.keyboard('{Escape}');
      await save(user);
      await waitFor(() => { expect(calls).toEqual(['apply prj-b', 'apply prj-c']); });
      await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 0); }); });
      expect(screen.getByRole('button', { name: 'Save Changes' })).toBeDisabled();
      await act(async () => { answer(); await Promise.resolve(); });
      await waitFor(() => { expect(toast.error).toHaveBeenCalledWith('refused'); });
      refuse = false;
      await saveAgain();
      expect(calls).toEqual(['apply prj-b']);
    });

    it('does not repeat a removal that succeeded', async () => {
      vi.mocked(variableSetsApi.get).mockResolvedValue({ ...set, workspaces: [{ id: 'ws-1', name: 'one' }] } as never);
      vi.mocked(variableSetsApi.unassignWorkspace)
        .mockRejectedValueOnce(new Error('refused'))
        .mockImplementation((_org, _set, id) => { calls.push(`leave ${id}`); return Promise.resolve({} as never); });
      const user = await openManage();
      await user.click(await screen.findByRole('tab', { name: /assignment/i }));
      await user.click(await screen.findByRole('radio', { name: /Apply to all/ }));
      await save(user);
      await waitFor(() => { expect(toast.error).toHaveBeenCalledWith('refused'); });
      expect(calls).toEqual(['update', 'leave prj-a']);
      await saveAgain();
      expect(calls).toEqual(['leave ws-1']);
    });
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
    expect(calls).toEqual([]);
  });

  it('keeps a global set global when it still has an assignment', async () => {
    vi.mocked(variableSetsApi.get).mockResolvedValue({ ...set, scope: 'organization' } as never);
    const user = await openManage();
    await user.type(await screen.findByLabelText('Description'), 'new text');
    await save(user);
    await waitFor(() => { expect(toast.success).toHaveBeenCalled(); });
    expect(variableSetsApi.update).toHaveBeenCalledWith('acme', 'varset-1', { description: 'new text' });
  });

  it('lists a global set as applied to all, whatever is still assigned', async () => {
    vi.mocked(variableSetsApi.list).mockResolvedValue([{ ...set, scope: 'organization' }] as never);
    show();
    expect(await screen.findByRole('cell', { name: 'All' })).toBeInTheDocument();
    expect(screen.queryByText('1 project')).not.toBeInTheDocument();
  });

  it('is applied to its projects before it stops being global', async () => {
    vi.mocked(variableSetsApi.get).mockResolvedValue({ ...set, scope: 'organization', projects: [] } as never);
    vi.mocked(variableSetsApi.assignProject).mockImplementation((_org, _set, id) => { calls.push(`apply ${id}`); return Promise.resolve({}); });
    const user = await openManage();
    await user.click(await screen.findByRole('tab', { name: /assignment/i }));
    await user.click(await screen.findByRole('radio', { name: /Apply to specific/ }));
    await user.click(await screen.findByRole('button', { name: /Select projects/ }));
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Beta' }));
    await user.keyboard('{Escape}');
    await save(user);
    await waitFor(() => { expect(toast.success).toHaveBeenCalled(); });
    expect(calls).toEqual(['apply prj-b', 'update']);
    expect(variableSetsApi.update).toHaveBeenCalledWith('acme', 'varset-1', expect.objectContaining({ scope: 'workspace' }));
  });

  it('becomes global before it leaves its projects', async () => {
    const user = await openManage();
    await user.click(await screen.findByRole('tab', { name: /assignment/i }));
    await user.click(await screen.findByRole('radio', { name: /Apply to all/ }));
    await save(user);
    await waitFor(() => { expect(toast.success).toHaveBeenCalled(); });
    expect(calls).toEqual(['update', 'leave prj-a']);
    expect(variableSetsApi.update).toHaveBeenCalledWith('acme', 'varset-1', expect.objectContaining({ scope: 'organization' }));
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
    vi.mocked(variableSetsApi.update).mockResolvedValue(set);
    vi.mocked(variableSetsApi.assignWorkspace).mockImplementation(() => {
      vi.mocked(variableSetsApi.get).mockResolvedValue({ ...set, workspaces: [match] });
      return Promise.resolve({});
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
    await waitFor(() => { expect(variableSetsApi.assignWorkspace).toHaveBeenCalledWith('acme', set.id, match.id); });
    await screen.findByRole('button', { name: /manage/i });

    await user.click(screen.getByRole('button', { name: /manage/i }));
    await user.click(await screen.findByRole('tab', { name: /assignment/i }));
    expect(await screen.findByRole('button', { name: 'Remove network-120' })).toBeVisible();
    expect(vi.mocked(workspacesApi.getById).mock.calls).toContainEqual([match.id]);
    expect(vi.mocked(workspacesApi.list).mock.calls).toHaveLength(0);
  });
});
