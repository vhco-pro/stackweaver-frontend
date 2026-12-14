// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// The edit workspace dialog's "Allow destroy plans" checkbox.
//
// It opens showing what the workspace has stored: off only when the workspace says false, on for
// true and for a workspace that does not report the setting (the same reading the new-run dialog
// uses to enable its Destroy choice). Saving always sends the box's state, so turning the setting
// off and turning it back on are both one save.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  workspacesApi,
  vcsConnectionsApi,
  agentPoolsApi,
  terraformVersionsApi,
  type Workspace,
} from '@/api/client';
import { effectiveSettingsApi, type EffectiveSetting } from '@/api/runPlacement';
import { EditWorkspaceDialog } from './EditWorkspaceDialog';

vi.mock('@/api/client', () => ({
  workspacesApi: { update: vi.fn() },
  vcsConnectionsApi: {
    list: vi.fn(),
    listAllRepositories: vi.fn(),
    listBranches: vi.fn(),
    listProjects: vi.fn(),
  },
  agentPoolsApi: { list: vi.fn() },
  terraformVersionsApi: { listEnabled: vi.fn() },
}));

vi.mock('@/api/runPlacement', () => ({ effectiveSettingsApi: { get: vi.fn() } }));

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

function setup(workspace: Workspace, tofuVersion: EffectiveSetting<string> = { value: '1.13.1', level: 'deployment' }) {
  vi.mocked(vcsConnectionsApi.list).mockResolvedValue([]);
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
  vi.mocked(effectiveSettingsApi.get).mockResolvedValue({ tofu_version: tofuVersion });
  vi.mocked(workspacesApi.update).mockResolvedValue(workspace);

  const onUpdated = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/workspaces/network-prod']}>
        <EditWorkspaceDialog open onOpenChange={vi.fn()} orgName="acme" workspace={workspace} onUpdated={onUpdated} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { user: userEvent.setup(), onUpdated };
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
    expect(data).toMatchObject({ allow_destroy_plan: true, auto_apply: false, force_delete: false });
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
    { stored: false, sent: false },
    { stored: true, sent: true },
    { stored: undefined, sent: true },
  ])('saves allow_destroy_plan $sent untouched when the workspace has $stored', async ({ stored, sent }) => {
    const { user } = setup({ ...baseWorkspace, allow_destroy_plan: stored });

    const [, , data] = await save(user);

    expect(data).toMatchObject({ allow_destroy_plan: sent });
  });

  it('leaves the other checkboxes sending their own values', async () => {
    const { user } = setup({ ...baseWorkspace, allow_destroy_plan: false, auto_apply: true });

    await user.click(dialog().getByRole('checkbox', { name: /^Allow force delete/ }));
    const [, , data] = await save(user);

    expect(data).toMatchObject({ allow_destroy_plan: false, auto_apply: true, force_delete: true });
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
    await user.click(screen.getByRole('option', { name: 'Inherit' }));
    const [, , data] = await save(user);
    expect(data.terraform_version).toBeNull();
  });
});

// An update keeps an attribute it leaves out (#1089), so clearing a field must send an empty string:
// leaving it out would keep the old value.
describe('EditWorkspaceDialog: clearing description and working directory (#1089)', () => {
  const described = { ...baseWorkspace, description: 'Production network', working_directory: 'envs/prod' };

  it('sends an empty description and working directory after both fields are cleared', async () => {
    const { user } = setup(described);

    await user.clear(dialog().getByLabelText('Description'));
    await user.clear(dialog().getByLabelText('Working Directory'));
    const [, , data] = await save(user);

    expect(data).toMatchObject({ description: '', working_directory: '' });
  });

  it('sends the stored values unchanged when neither field is touched', async () => {
    const { user } = setup(described);

    const [, , data] = await save(user);

    expect(data).toMatchObject({ description: 'Production network', working_directory: 'envs/prod' });
  });
});

// TFE setting-overwrites: the dialog shows an inheriting workspace as Inherit and keeps it inheriting
// on save, and choosing Remote makes remote the workspace's own mode.
describe('EditWorkspaceDialog: execution setting-overwrites', () => {
  const mode = () => dialog().getByRole('combobox', { name: 'Execution Mode' });

  it('opens an inheriting workspace on Inherit and saves it inheriting', async () => {
    const { user } = setup({ ...baseWorkspace, execution_mode: 'remote', execution_overwritten: false });
    expect(mode()).toHaveTextContent('Inherit defaults (project, then organization)');

    const [, , data] = await save(user);
    expect(data).toMatchObject({ execution_overwritten: false });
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

  it('opens an overwritten remote workspace on Remote', () => {
    setup({ ...baseWorkspace, execution_mode: 'remote', execution_overwritten: true });
    expect(mode()).toHaveTextContent('Remote');
    expect(mode()).not.toHaveTextContent('Inherit');
  });
});

// Against an API that predates the stored flag the workspace carries no execution_overwritten. The
// dialog then offers no Inherit choice and saves exactly what it saved before: the mode, without
// setting-overwrites (the image-first rule's runtime detection).
describe('EditWorkspaceDialog: execution against an earlier API', () => {
  const mode = () => dialog().getByRole('combobox', { name: 'Execution Mode' });

  it('offers no Inherit choice and saves the mode without setting-overwrites', async () => {
    const { user } = setup({ ...baseWorkspace, execution_mode: 'remote', execution_overwritten: undefined });
    expect(mode()).toHaveTextContent('Remote');

    await user.click(mode());
    expect(await screen.findByRole('option', { name: 'Remote' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Inherit/ })).toBeNull();
    await user.keyboard('{Escape}');

    const [, , data] = await save(user);
    expect(data).toMatchObject({ execution_mode: 'remote', agent_pool_id: null });
    expect(data.execution_overwritten).toBeUndefined();
  });
});
