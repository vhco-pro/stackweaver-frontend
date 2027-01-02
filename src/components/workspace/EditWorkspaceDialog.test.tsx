// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The edit workspace dialog's "Allow destroy plans" checkbox.
//
// It opens showing what the workspace has stored: off only when the workspace says false, on for
// true and for a workspace that does not report the setting (the same reading the new-run dialog
// uses to enable its Destroy choice). Saving sends the box's state when it changes.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  workspacesApi,
  vcsConnectionsApi,
  agentPoolsApi,
  projectsApi,
  terraformVersionsApi,
  type Project,
  type VCSConnection,
  type Workspace,
} from '@/api/client';
import { effectiveSettingsApi, type EffectiveSetting, type EffectiveTofuVersion } from '@/api/runPlacement';
import { queryClient } from '@/lib/queryClient';
import { toast } from '@/lib/toast';
import { EditWorkspaceDialog } from './EditWorkspaceDialog';
import { identityBindingOptions } from '@/test/identityBindings';

vi.mock('@/api/client', () => ({
  workspacesApi: { update: vi.fn() },
  vcsConnectionsApi: {
    list: vi.fn(),
    listAllRepositories: vi.fn(),
    listBranches: vi.fn(),
    listProjects: vi.fn(),
  },
  agentPoolsApi: { list: vi.fn() },
  projectsApi: { getById: vi.fn() },
  terraformVersionsApi: { listEnabled: vi.fn() },
}));

vi.mock('@/api/runPlacement', () => ({ effectiveSettingsApi: { get: vi.fn() } }));
vi.mock('@/hooks/useRunPlacement', () => ({
  useRunImages: () => ({ data: [] }),
  useIdentityBindingOptions: () => ({ data: identityBindingOptions }),
}));

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const baseWorkspace: Workspace = {
  id: 'ws-abc',
  project_id: 'proj-1',
  name: 'network-prod',
  auto_apply: false,
  force_delete: false,
  execution_mode: 'remote',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

function setup(
  workspace: Workspace,
  tofuVersion: EffectiveTofuVersion = { value: '1.13.1', level: 'deployment' },
  connections: VCSConnection[] = [],
  agentPool?: EffectiveSetting<string | null>,
  reselectRepository = false,
) {
  vi.mocked(vcsConnectionsApi.list).mockResolvedValue(connections);
  vi.mocked(agentPoolsApi.list).mockResolvedValue(
    { data: [] } as unknown as Awaited<ReturnType<typeof agentPoolsApi.list>>,
  );
  vi.mocked(terraformVersionsApi.listEnabled).mockResolvedValue({
    data: ['1.13.1', '1.9.0'].map((version) => ({
      id: `tv-${version}`,
      type: 'terraform-versions',
      attributes: {
        version, url: '', sha: '', deprecated: false, 'deprecated-reason': null, official: true,
        enabled: true, beta: false, usage: 0, 'created-at': '2026-01-01T00:00:00Z',
      },
    })),
  });
  vi.mocked(effectiveSettingsApi.get).mockResolvedValue({ tofu_version: tofuVersion, agent_pool_id: agentPool });
  vi.mocked(workspacesApi.update).mockResolvedValue(workspace);

  const onUpdated = vi.fn();
  const onOpenChange = vi.fn();
  const client = new QueryClient({
    defaultOptions: { queries: { ...queryClient.getDefaultOptions().queries, retry: false } },
  });
  const editor = (open: boolean, currentWorkspace: Workspace) => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/workspaces/network-prod']}>
        <EditWorkspaceDialog open={open} onOpenChange={onOpenChange} orgName="acme" workspace={currentWorkspace} onUpdated={onUpdated} reselectRepository={reselectRepository} />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const { rerender } = render(editor(true, workspace));
  return {
    user: userEvent.setup(), onUpdated,
    refreshWorkspace: (currentWorkspace: Workspace) => { rerender(editor(true, currentWorkspace)); },
    reopen: (currentWorkspace: Workspace) => {
      expect(onOpenChange).toHaveBeenCalledWith(false);
      rerender(editor(false, currentWorkspace));
      rerender(editor(true, currentWorkspace));
    },
  };
}

const dialog = () => within(screen.getByRole('dialog'));
const allowDestroyPlans = () => dialog().getByRole('checkbox', { name: 'Allow destroy plans' });

async function save(user: ReturnType<typeof userEvent.setup>) {
  await user.click(dialog().getByRole('button', { name: 'Update Workspace' }));
  await waitFor(() => {
    expect(workspacesApi.update).toHaveBeenCalledTimes(1);
  });
  return vi.mocked(workspacesApi.update).mock.calls[0];
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.mocked(projectsApi.getById).mockResolvedValue({
    id: 'proj-1', default_execution_mode: 'remote', settings_overwritten: true,
  } as Project);
});

it('retries a VCS connection load before reporting that a saved connection is unavailable', async () => {
  vi.mocked(vcsConnectionsApi.list).mockRejectedValueOnce(new Error('offline'));
  const { user } = setup({ ...baseWorkspace, vcs_connection_id: 'vcs-saved' });
  expect(await dialog().findByRole('alert')).toHaveTextContent('Could not load VCS connections.');
  expect(dialog().queryByText('VCS connection not available')).not.toBeInTheDocument();

  await user.click(dialog().getByRole('button', { name: 'Retry' }));
  expect(await dialog().findByText('VCS connection not available')).toBeInTheDocument();
});

it('omits plan policy controls when the workspace API omits the attributes', () => {
  setup(baseWorkspace);
  expect(dialog().queryByRole('combobox', { name: 'Auto-apply policy' })).toBeNull();
  expect(dialog().queryByRole('spinbutton', { name: 'Plan confirmation window (hours)' })).toBeNull();
});

it('shows the saved policy and submits a zero confirmation window', async () => {
  const user = userEvent.setup();
  setup({ ...baseWorkspace, auto_apply_policy: 'creates-only', plan_expiry_hours: 336 });
  expect(dialog().getByRole('combobox', { name: 'Auto-apply policy' })).toHaveTextContent('Creates only');
  const window = dialog().getByRole('spinbutton', { name: 'Plan confirmation window (hours)' });
  expect(window).toHaveValue(336);
  await user.clear(window);
  await user.type(window, '0');
  const call = await save(user);
  expect(call?.[2].plan_expiry_hours).toBe(0);
  expect(call?.[2].auto_apply_policy).toBeUndefined();
});

describe('EditWorkspaceDialog: Allow destroy plans (AC10)', () => {
  it.each([
    { stored: false, checked: false },
    { stored: true, checked: true },
    { stored: undefined, checked: true },
  ])('opens with the box checked=$checked when the workspace has allow_destroy_plan $stored', ({ stored, checked }) => {
    setup({ ...baseWorkspace, allow_destroy_plan: stored });

    if (checked) {
      expect(allowDestroyPlans()).toBeChecked();
    } else {
      expect(allowDestroyPlans()).not.toBeChecked();
    }
  });

  it('sits in the Destruction and Deletion box, above force delete', () => {
    setup({ ...baseWorkspace, allow_destroy_plan: true });

    const boxes = dialog().getAllByRole('checkbox').map((box) => box.id);
    expect(boxes.indexOf('edit-allow-destroy-plan')).toBeGreaterThanOrEqual(0);
    expect(boxes.indexOf('edit-allow-destroy-plan')).toBe(boxes.indexOf('edit-force-delete') - 1);

    const section = dialog().getByText('Destruction and Deletion').parentElement;
    expect(section).not.toBeNull();
    expect(within(section as HTMLElement).getByRole('checkbox', { name: 'Allow destroy plans' })).toBeInTheDocument();
  });

  it('saves allow_destroy_plan true after the box is checked on a workspace that had it off', async () => {
    const { user, onUpdated } = setup({ ...baseWorkspace, allow_destroy_plan: false });

    await user.click(allowDestroyPlans());
    expect(allowDestroyPlans()).toBeChecked();
    const [orgName, workspaceName, data] = await save(user);

    expect(orgName).toBe('acme');
    expect(workspaceName).toBe('network-prod');
    expect(data.allow_destroy_plan).toBe(true);
    await waitFor(() => {
      expect(onUpdated).toHaveBeenCalledTimes(1);
    });
  });

  it('saves allow_destroy_plan false after the box is unchecked', async () => {
    const { user } = setup({ ...baseWorkspace, allow_destroy_plan: true });

    await user.click(allowDestroyPlans());
    expect(allowDestroyPlans()).not.toBeChecked();
    const [, , data] = await save(user);

    expect(data).toMatchObject({ allow_destroy_plan: false });
  });

  it.each([
    { stored: false },
    { stored: true },
    { stored: undefined },
  ])('leaves allow_destroy_plan out of the save when its $stored setting was untouched', async ({ stored }) => {
    const { user } = setup({ ...baseWorkspace, allow_destroy_plan: stored });

    const [, , data] = await save(user);

    expect(data.allow_destroy_plan).toBeUndefined();
  });

  it('sends force delete without deciding auto-apply or destroy plans', async () => {
    const { user } = setup({ ...baseWorkspace, allow_destroy_plan: false, auto_apply: true });

    await user.click(dialog().getByRole('checkbox', { name: /Allow force delete.*API.*workspace name/ }));
    const [, , data] = await save(user);

    expect(data.force_delete).toBe(true);
    expect(data.allow_destroy_plan).toBeUndefined();
    expect(data.auto_apply).toBeUndefined();
  });

  it('leaves force delete out when turning off destroy plans', async () => {
    const { user } = setup({ ...baseWorkspace, allow_destroy_plan: true, force_delete: true });

    await user.click(allowDestroyPlans());
    const [, , data] = await save(user);

    expect(data.allow_destroy_plan).toBe(false);
    expect(data.force_delete).toBeUndefined();
  });
});

// The workspace's terraform-version always reads a concrete version (the effective one, #1069 D2),
// so the version select takes the pin from the effective-settings level instead: only level
// "workspace" is a version the workspace stores. Anything else selects the inherit choice, and a
// save that does not touch the select sends no terraform-version, so it never stamps a pin.
describe('EditWorkspaceDialog: OpenTofu version select (AC23)', () => {
  const versionTrigger = () => dialog().getByRole('combobox', { name: 'OpenTofu Version' });

  it('selects the stored version when the effective level is workspace', async () => {
    setup({ ...baseWorkspace, terraform_version: '1.9.0' }, { value: '1.9.0', level: 'workspace' });
    await waitFor(() => {
      expect(versionTrigger()).toHaveTextContent('1.9.0');
    });
    expect(dialog().queryByTestId('edit-tofu-version-inherited')).not.toBeInTheDocument();
  });

  it('selects the inherit choice when the version comes from another level, though terraform_version is concrete', async () => {
    setup({ ...baseWorkspace, terraform_version: '1.13.1' }, { value: '1.13.1', level: 'deployment' });
    const hint = await dialog().findByTestId('edit-tofu-version-inherited');
    expect(hint).toHaveTextContent('1.13.1');
    expect(versionTrigger()).not.toHaveTextContent('1.13.1');
  });

  it.each<{ name: string; stored: string; setting: EffectiveSetting<string> }>([
    { name: 'an inherited version', stored: '1.13.1', setting: { value: '1.13.1', level: 'deployment' } },
    { name: 'a pinned version', stored: '1.9.0', setting: { value: '1.9.0', level: 'workspace' } },
  ])('sends no terraform-version on a save that leaves the select alone ($name)', async ({ stored, setting }) => {
    const { user } = setup({ ...baseWorkspace, terraform_version: stored }, setting);
    await waitFor(() => {
      expect(effectiveSettingsApi.get).toHaveBeenCalled();
    });
    await user.click(allowDestroyPlans());
    const [, , data] = await save(user);
    expect(data.terraform_version).toBeUndefined();
  });

  it('offers Inherit first, and saving it on a pinned workspace sends a null terraform-version', async () => {
    const { user } = setup({ ...baseWorkspace, terraform_version: '1.9.0' }, { value: '1.9.0', level: 'workspace' });
    await waitFor(() => {
      expect(versionTrigger()).toHaveTextContent('1.9.0');
    });
    await user.click(versionTrigger());
    const options = (await screen.findAllByRole('option')).map((o) => o.textContent);
    expect(options[0]).toBe('Inherit');
    expect(options).not.toContain('Latest');
    expect(options).not.toContain('Constraint');
    await user.click(screen.getByRole('option', { name: 'Inherit' }));
    const [, , data] = await save(user);
    expect(data.terraform_version).toBeNull();
  });

  const constraint = { ...baseWorkspace, terraform_version: '~> 1.9.0' };
  const unmatched = { value: null, level: 'workspace', setting: '~> 1.9.0' } satisfies EffectiveTofuVersion;
  const constraintInput = () => dialog().findByRole('textbox', { name: 'Version constraint' });

  it.each([
    { choice: '1.9.0', version: '1.9.0' },
    { choice: 'Latest', version: 'latest' },
    { choice: 'Constraint', version: '>= 1.8, < 1.10' },
  ])('saves $choice', async ({ choice, version }) => {
    const { user } = setup(baseWorkspace, { value: '1.13.1', level: 'deployment', setting: null });
    await dialog().findByTestId('edit-tofu-version-inherited');
    await user.click(versionTrigger());
    await user.click(await screen.findByRole('option', { name: choice }));
    if (choice === 'Constraint') {
      await user.click(await constraintInput());
      await user.paste(version);
    }
    const [, , data] = await save(user);
    expect(data.terraform_version).toBe(version);
  });

  it.each([null, '1.9.4'])('keeps the stored constraint on an unrelated save with resolution %s', async (value) => {
    const { user } = setup(constraint, { ...unmatched, value });
    expect(await constraintInput()).toHaveValue('~> 1.9.0');
    if (value === null) {
      expect(dialog().getByText('No enabled version matches')).toBeInTheDocument();
    }
    await user.click(allowDestroyPlans());
    const [, , data] = await save(user);
    expect(data.terraform_version).toBeUndefined();
  });

  it('edits an unmatched constraint and shows the reason for a refusal', async () => {
    const { user } = setup(constraint, unmatched);
    const reason = 'No enabled version satisfies "~> 2.0".';
    vi.mocked(workspacesApi.update).mockRejectedValueOnce(Object.assign(new Error(reason), { status: 422 }));
    const input = await constraintInput();
    await user.clear(input);
    await user.paste('~> 2.0');
    const [, , data] = await save(user);
    expect(data.terraform_version).toBe('~> 2.0');
    expect(toast.error).toHaveBeenCalledWith(reason);
  });

  it('shows the saved constraint when reopened without a page reload', async () => {
    const newSetting = '~> 1.10.0';
    const updatedWorkspace = { ...constraint, terraform_version: newSetting };
    const { user, onUpdated, reopen } = setup(constraint, { ...unmatched, value: '1.9.4' });
    vi.mocked(workspacesApi.update).mockImplementationOnce(() => {
      vi.mocked(effectiveSettingsApi.get).mockResolvedValue({
        tofu_version: { value: '1.10.1', level: 'workspace', setting: newSetting },
      });
      return Promise.resolve(updatedWorkspace);
    });

    const input = await constraintInput();
    expect(input).toHaveValue('~> 1.9.0');
    await user.clear(input);
    await user.paste(newSetting);
    const [, , data] = await save(user);
    expect(data.terraform_version).toBe(newSetting);
    await waitFor(() => { expect(onUpdated).toHaveBeenCalledTimes(1); });

    reopen(updatedWorkspace);
    expect(await constraintInput()).toHaveValue(newSetting);
  });

  it('clears an unmatched constraint to inherit', async () => {
    const { user } = setup(constraint, unmatched);
    await constraintInput();
    await user.click(versionTrigger());
    await user.click(await screen.findByRole('option', { name: 'Inherit' }));
    expect(dialog().queryByRole('textbox', { name: 'Version constraint' })).toBeNull();
    const [, , data] = await save(user);
    expect(data.terraform_version).toBeNull();
  });
});

// An update keeps an attribute it leaves out (#1089), so clearing a field must send an empty string:
// leaving it out would keep the old value.
describe('EditWorkspaceDialog: clearing description and working directory (#1089)', () => {
  const described = { ...baseWorkspace, description: 'Production network', working_directory: 'envs/prod' };

  it('marks a long working directory without submitting', async () => {
    const { user } = setup(described);
    const dir = dialog().getByLabelText('Working Directory');
    fireEvent.change(dir, { target: { value: 'a/'.repeat(250) + 'b' } });
    await user.click(dialog().getByRole('button', { name: 'Update Workspace' }));

    expect(dir).toHaveAccessibleDescription(expect.stringContaining('Working Directory must be at most 500 characters.'));
    expect(workspacesApi.update).not.toHaveBeenCalled();
  });

  it('sends an empty description and working directory after both fields are cleared', async () => {
    const { user } = setup(described);

    await user.clear(dialog().getByLabelText('Description'));
    await user.clear(dialog().getByLabelText('Working Directory'));
    const [, , data] = await save(user);

    expect(data).toMatchObject({ description: '', working_directory: '' });
  });

  it('omits the description and working directory when neither field is touched', async () => {
    const { user } = setup(described);

    const [, , data] = await save(user);

    expect(data.description).toBeUndefined();
    expect(data.working_directory).toBeUndefined();
  });
});

it('sends only the description when other workspace settings change during editing', async () => {
  const workspace = {
    ...baseWorkspace,
    description: 'Original',
    working_directory: 'envs/prod',
    execution_mode: 'agent',
    execution_overwritten: true,
    agent_pool_id: 'pool-old',
    run_image_id: 'image-old',
    identity_binding_id: 'binding-old',
  };
  const { user, refreshWorkspace } = setup(workspace);
  const description = dialog().getByLabelText('Description');
  await user.clear(description);
  await user.type(description, 'Edited');
  refreshWorkspace({
    ...workspace,
    name: 'renamed',
    working_directory: 'envs/new',
    agent_pool_id: 'pool-new',
    run_image_id: 'image-new',
    identity_binding_id: 'binding-new',
  });

  const [, workspaceName, data] = await save(user);
  expect(workspaceName).toBe('renamed');
  expect(JSON.stringify(data)).toBe(JSON.stringify({ description: 'Edited' }));
});

// TFE setting-overwrites: the dialog shows an inheriting workspace as Inherit and keeps it inheriting
// on save, and choosing Remote makes remote the workspace's own mode.
describe('EditWorkspaceDialog: execution setting-overwrites', () => {
  const mode = () => dialog().getByRole('combobox', { name: 'Execution Mode' });

  it('opens an inheriting workspace on Inherit and leaves execution alone on save', async () => {
    const { user } = setup({ ...baseWorkspace, execution_mode: 'remote', execution_overwritten: false });
    expect(mode()).toHaveTextContent('Inherit defaults (project, then organization)');

    const [, , data] = await save(user);
    expect(data.execution_overwritten).toBeUndefined();
    expect(data.execution_mode).toBeUndefined();
    expect(data.agent_pool_id).toBeUndefined();
  });

  it('saves Remote as an overwrite on a workspace that inherited', async () => {
    const { user } = setup({ ...baseWorkspace, execution_mode: 'remote', execution_overwritten: false });
    await user.click(mode());
    await user.click(await screen.findByRole('option', { name: 'Remote' }));

    const [, , data] = await save(user);
    expect(data).toMatchObject({ execution_mode: 'remote', execution_overwritten: true, agent_pool_id: null });
  });

  it('leaves the pool out when Agent is chosen without one, since null would leave agent mode', async () => {
    const { user } = setup({ ...baseWorkspace, execution_mode: 'remote', execution_overwritten: true });
    await user.click(mode());
    await user.click(await screen.findByRole('option', { name: 'Agent' }));
    const [, , data] = await save(user);
    expect(data).toMatchObject({ execution_mode: 'agent' });
    expect(data.agent_pool_id).toBeUndefined();
  });

  it('opens an overwritten remote workspace on Remote', () => {
    setup({ ...baseWorkspace, execution_mode: 'remote', execution_overwritten: true });
    expect(mode()).toHaveTextContent('Remote');
    expect(mode()).not.toHaveTextContent('Inherit');
  });
});

// Against an API that predates the stored flag the workspace carries no execution_overwritten. The
// dialog offers no Inherit choice and sends a mode change without setting-overwrites.
describe('EditWorkspaceDialog: execution against an earlier API', () => {
  const mode = () => dialog().getByRole('combobox', { name: 'Execution Mode' });

  it('offers no Inherit choice and saves the mode without setting-overwrites', async () => {
    const { user } = setup({ ...baseWorkspace, execution_mode: 'remote', execution_overwritten: undefined });
    expect(mode()).toHaveTextContent('Remote');

    await user.click(mode());
    expect(await screen.findByRole('option', { name: 'Remote' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Inherit/ })).toBeNull();
    await user.click(screen.getByRole('option', { name: 'Local' }));

    const [, , data] = await save(user);
    expect(data).toMatchObject({ execution_mode: 'local', agent_pool_id: null });
    expect(data.execution_overwritten).toBeUndefined();
  });
});

describe('EditWorkspaceDialog identity binding options', () => {
  it.each([
    { overwritten: false, pool: 'pool-deploy', expected: 'deploy (build-pool)' },
    { overwritten: false, pool: null, expected: 'hosted (hosted capacity)' },
    { overwritten: true, pool: null, expected: 'hosted (hosted capacity)' },
  ])('offers $expected with Remote, own settings $overwritten and read pool $pool', async ({ overwritten, pool, expected }) => {
    const { user } = setup({ ...baseWorkspace, execution_overwritten: overwritten }, undefined, [], {
      value: pool, level: overwritten ? 'workspace' : pool ? 'project' : 'deployment',
    });
    const binding = dialog().getByRole('combobox', { name: 'Identity binding' });
    await waitFor(() => { expect(binding).toBeEnabled(); });
    await user.click(binding);
    await screen.findByRole('option', { name: expected });
    expect(screen.getAllByRole('option').map(option => option.textContent)).toEqual(['Inherit', expected]);
  });

  it('uses the project default when the edit switches from Remote to Inherit', async () => {
    vi.mocked(projectsApi.getById).mockResolvedValue({
      id: 'proj-1', default_execution_mode: 'agent', settings_overwritten: true, default_agent_pool_id: 'pool-deploy',
    } as Project);
    const { user } = setup({ ...baseWorkspace, execution_overwritten: true }, undefined, [], {
      value: null, level: 'workspace',
    });
    await user.click(dialog().getByRole('combobox', { name: 'Execution Mode' }));
    await user.click(await screen.findByRole('option', { name: /Inherit defaults/ }));

    const binding = dialog().getByRole('combobox', { name: 'Identity binding' });
    await waitFor(() => { expect(binding).toBeEnabled(); });
    await user.click(binding);
    await screen.findByRole('option', { name: 'deploy (build-pool)' });
    expect(screen.getAllByRole('option').map(option => option.textContent))
      .toEqual(['Inherit', 'deploy (build-pool)']);
  });
});

describe('EditWorkspaceDialog: the connection of a connected workspace', () => {
  const connected = {
    ...baseWorkspace, vcs_connection_id: 'conn-a', vcs_repository: 'acme/network', vcs_branch: 'release',
    auto_apply: true, auto_queue_runs: true,
  };

  function setupConnected(workspace: Workspace, reselectRepository = false) {
    const connections = ['a', 'b'].map((name) => ({
      id: `conn-${name}`, provider: 'github', account_name: `account-${name}`, account_type: 'organization', installation_id: name,
    }) as VCSConnection);
    vi.mocked(vcsConnectionsApi.listAllRepositories).mockResolvedValue([]);
    vi.mocked(vcsConnectionsApi.listBranches).mockResolvedValue([]);
    vi.mocked(vcsConnectionsApi.listProjects).mockResolvedValue([]);
    return setup(workspace, undefined, connections, undefined, reselectRepository);
  }

  it('retries listing repositories while choosing a replacement', async () => {
    const reason = 'GitHub could not list repositories.';
    const { user } = setupConnected(connected, true);
    vi.mocked(vcsConnectionsApi.listAllRepositories).mockRejectedValueOnce(new Error(reason));

    expect(await dialog().findByRole('alert')).toHaveTextContent(reason);
    expect(dialog().queryByText(/No repositories found/)).not.toBeInTheDocument();
    await user.click(dialog().getByRole('button', { name: 'Retry' }));
    expect(await dialog().findByText('No repositories found for this connection.')).toBeVisible();
  });

  it.each(['acme/network', 'acme/renamed', 'Acme/Network'])('keeps the branch when confirming %s', async (fullName) => {
    const { user } = setupConnected({ ...connected, vcs_repository_current: 'acme/renamed' }, true);
    vi.mocked(vcsConnectionsApi.listAllRepositories).mockResolvedValue(
      [{ id: '42', name: 'network', full_name: fullName, private: false, default_branch: 'trunk' }] as Awaited<ReturnType<typeof vcsConnectionsApi.listAllRepositories>>,
    );
    await user.click(await dialog().findByRole('combobox', { name: 'Repository *' }));
    await user.click(await screen.findByRole('option', { name: fullName }));
    await waitFor(() => {
      expect(dialog().getByRole('combobox', { name: 'Branch *' })).toHaveTextContent('release');
    });
    const [, , data] = await save(user);

    expect(data).toMatchObject({ vcs_repository: fullName, vcs_repository_id: '42' });
    expect(data.vcs_branch).toBe(fullName === connected.vcs_repository ? undefined : 'release');
  });

  it('sends no repository settings when editing the description', async () => {
    const { user } = setupConnected(connected);

    await user.click(await dialog().findByText(/account-a/));
    await user.clear(dialog().getByLabelText('Description'));
    await user.type(dialog().getByLabelText('Description'), 'Edited');
    const [, , data] = await save(user);

    expect(data).toMatchObject({ description: 'Edited' });
    expect(data).not.toHaveProperty('vcs_connection_id');
    expect(data).not.toHaveProperty('vcs_repository');
    expect(data).not.toHaveProperty('vcs_branch');
    expect(data).not.toHaveProperty('vcs_repo');
    expect(data.auto_queue_runs).toBeUndefined();
    expect(data.auto_apply).toBeUndefined();
  });

  it('sends false when the user turns off auto-queue and auto-apply', async () => {
    const { user } = setupConnected(connected);

    await user.click(dialog().getByRole('checkbox', { name: 'Automatically queue runs on VCS push' }));
    await user.click(dialog().getByRole('checkbox', { name: 'Auto-apply runs' }));
    const [, , data] = await save(user);

    expect(data).toMatchObject({ auto_queue_runs: false, auto_apply: false });
  });

  it.each([true, false])('shows a stored run-trigger auto-apply of %s and sends its change', async (stored) => {
    const { user } = setup({ ...baseWorkspace, auto_apply_run_trigger: stored });

    const box = dialog().getByRole('checkbox', { name: 'Auto-apply run triggers' });
    expect(box).toHaveAttribute('aria-checked', String(stored));
    await user.click(box);
    const [, , data] = await save(user);

    expect(data).toMatchObject({ auto_apply_run_trigger: !stored });
    expect(data.auto_apply).toBeUndefined();
  });

  it('leaves run-trigger auto-apply out of a save that did not change it', async () => {
    const { user } = setup({ ...baseWorkspace, auto_apply_run_trigger: true });

    const [, , data] = await save(user);

    expect(data.auto_apply_run_trigger).toBeUndefined();
  });

  it('returns to the saved repository and branch when the saved connection is chosen again', async () => {
    const { user } = setupConnected(connected);

    await user.click(await dialog().findByText(/account-b/));
    await user.click(dialog().getByText(/account-b/)); // a second click does not deselect
    await user.click(dialog().getByText(/account-a/));
    const [, , data] = await save(user);

    expect(data).not.toHaveProperty('vcs_repository');
    expect(data).not.toHaveProperty('vcs_branch');
    expect(data).not.toHaveProperty('vcs_connection_id');
  });

  it.each([
    { workspace: connected, autoQueueRuns: undefined },
    { workspace: baseWorkspace, autoQueueRuns: false },
  ])('sends a new connection and the queue choice only on the first link ($workspace.vcs_repository)', async ({ workspace, autoQueueRuns }) => {
    const { user } = setupConnected(workspace);
    vi.mocked(vcsConnectionsApi.listAllRepositories).mockResolvedValue(
      [{ id: '1', name: 'edge', full_name: 'acme/edge', private: false, default_branch: 'trunk' }] as unknown as Awaited<ReturnType<typeof vcsConnectionsApi.listAllRepositories>>,
    );
    vi.mocked(vcsConnectionsApi.listBranches).mockResolvedValue(
      [{ name: 'main' }] as unknown as Awaited<ReturnType<typeof vcsConnectionsApi.listBranches>>,
    );

    await user.click(await dialog().findByText(/account-b/));
    await user.click(await dialog().findByRole('combobox', { name: 'Repository *' }));
    await user.click(await screen.findByRole('option', { name: /acme\/edge/ }));
    await waitFor(() => {
      expect(dialog().getByRole('combobox', { name: 'Branch *' })).toHaveTextContent('Default branch (trunk)');
    });
    const [, , data] = await save(user);

    expect(data).toMatchObject({ vcs_connection_id: 'conn-b', vcs_repository: 'acme/edge' });
    expect(data.vcs_branch).toBe('');
    expect(data.auto_queue_runs).toBe(autoQueueRuns);
  });

  it.each([
    ['Default branch (trunk)', ''],
    ['feature', 'feature'],
  ])('saves the branch selection %s', async (option, branch) => {
    const { user } = setupConnected(connected);
    vi.mocked(vcsConnectionsApi.listAllRepositories).mockResolvedValue(
      [{ id: '1', name: 'network', full_name: 'acme/network', private: false, default_branch: 'trunk' }] as Awaited<ReturnType<typeof vcsConnectionsApi.listAllRepositories>>,
    );
    vi.mocked(vcsConnectionsApi.listBranches).mockResolvedValue(
      [{ name: 'trunk' }, { name: 'feature' }] as Awaited<ReturnType<typeof vcsConnectionsApi.listBranches>>,
    );
    await dialog().findByText(/account-a/);
    await user.click(await dialog().findByRole('combobox', { name: 'Branch *' }));
    expect((await screen.findAllByRole('option'))[0]).toHaveTextContent('Default branch (trunk)');
    await user.click(screen.getByRole('option', { name: option }));
    const [, , data] = await save(user);
    expect(data.vcs_branch).toBe(branch);
    expect(data).not.toHaveProperty('vcs_repository');
    expect(data).not.toHaveProperty('vcs_connection_id');
  });

  it('disconnects only after confirmation', async () => {
    const { user, onUpdated } = setupConnected(connected);
    await user.type(dialog().getByLabelText('Description'), 'Unsaved description');
    const open = async () => {
      await user.click(await dialog().findByRole('button', { name: 'Disconnect repository' }));
      return within(await screen.findByRole('dialog', { name: 'Disconnect repository?' }));
    };
    const first = await open();
    expect(first.getByText(/acme\/network/)).toHaveTextContent(/pushes and pull requests/i);
    expect(first.getByText(/acme\/network/)).toHaveTextContent(/unsaved changes will be discarded/i);
    await user.click(first.getByRole('button', { name: 'Cancel' }));
    expect(workspacesApi.update).not.toHaveBeenCalled();
    expect(dialog().getByLabelText('Description')).toHaveValue('Unsaved description');

    const second = await open();
    await user.click(second.getByRole('button', { name: 'Disconnect repository' }));
    await waitFor(() => {
      expect(workspacesApi.update).toHaveBeenCalledWith('acme', connected.name, { vcs_connection_id: null });
      expect(onUpdated).toHaveBeenCalledOnce();
    });
  });

  it('keeps a typed branch required on Generic Git, beside the disconnect control', async () => {
    const git = { id: 'conn-git', provider: 'git', account_name: 'Internal Git', url: 'https://git.example.com', capabilities: ['branch-listing'] } as VCSConnection;
    const { user } = setup({ ...connected, vcs_connection_id: git.id, vcs_repository: 'team/network.git', ingress_submodules: true }, undefined, [git]);

    expect(await dialog().findByRole('textbox', { name: /^Repository/ })).toHaveValue('team/network.git');
    const branch = dialog().getByRole('combobox', { name: /^Branch/ });
    expect(branch).toBeRequired();
    expect(branch).toHaveValue('release');
    expect(dialog().queryByText(/^Default branch/)).toBeNull();
    expect(dialog().getByRole('button', { name: 'Disconnect repository' })).toBeEnabled();
    await user.clear(branch);
    await user.click(dialog().getByRole('button', { name: 'Update Workspace' }));
    expect(workspacesApi.update).not.toHaveBeenCalled();
    await user.type(branch, 'trunk');
    const [, , data] = await save(user);
    expect(data.vcs_branch).toBe('trunk');
    expect(data).not.toHaveProperty('vcs_repository');
  });

  it('can disconnect a saved connection without a repository', async () => {
    const { user } = setupConnected({ ...connected, vcs_repository: '' });

    await user.click(dialog().getByRole('button', { name: 'Disconnect repository' }));
    const confirmation = within(await screen.findByRole('dialog', { name: 'Disconnect repository?' }));
    await user.click(confirmation.getByRole('button', { name: 'Disconnect repository' }));

    await waitFor(() => {
      expect(workspacesApi.update).toHaveBeenCalledWith('acme', connected.name, { vcs_connection_id: null });
    });
  });

  it('still lets a workspace without a connection choose one and drop it again', async () => {
    const { user } = setupConnected(baseWorkspace);

    await user.click(await dialog().findByText(/account-a/));
    expect(dialog().getByText('Repository *')).toBeInTheDocument();
    await user.click(dialog().getByText(/account-a/));
    expect(dialog().queryByText('Repository *')).toBeNull();
    const [, , data] = await save(user);

    expect(data.vcs_connection_id).toBeUndefined();
  });
});

describe('EditWorkspaceDialog: Include submodules (#1628, AC-11)', () => {
  const connected: Workspace = {
    ...baseWorkspace, vcs_connection_id: 'conn-1', vcs_repository: 'acme/network', vcs_branch: 'main',
  };
  const includeSubmodules = () => dialog().getByRole('checkbox', { name: 'Include submodules' });

  it.each([false, true])('opens on the stored value %s and saves the other one', async (stored) => {
    const { user } = setup({ ...connected, ingress_submodules: stored });

    expect(includeSubmodules()).toHaveAttribute('aria-checked', String(stored));
    expect(includeSubmodules()).toHaveAccessibleDescription(
      "Clones the repository's Git submodules with each configuration. They must be on the same Git host, readable through this connection.",
    );
    await user.click(includeSubmodules());
    const [, , data] = await save(user);

    expect(data).toMatchObject({ vcs_connection_id: 'conn-1', vcs_repo: { identifier: 'acme/network', 'ingress-submodules': !stored } });
  });

  it('is not offered, or sent, for a workspace without a connection', async () => {
    const { user } = setup(baseWorkspace);

    expect(dialog().queryByRole('checkbox', { name: 'Include submodules' })).toBeNull();
    const [, , data] = await save(user);

    expect(data).not.toHaveProperty('vcs_repo');
  });
});
