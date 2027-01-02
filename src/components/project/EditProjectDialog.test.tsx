// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The Edit project dialog writes the project's own settings (#933, D0, D15): inheriting the
// organization's execution defaults clears the project's overwrite, and an empty run image,
// binding or timeout defers to the organization.

import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { agentPoolsApi, projectsApi, platformSettingsApi, terraformVersionsApi, type PlatformSettings, type Project } from '@/api/client';
import { toast } from '@/lib/toast';
import { EditProjectDialog } from './EditProjectDialog';

vi.mock('@/api/client', () => ({
  platformSettingsApi: { get: vi.fn().mockResolvedValue({}) },
  organizationsApi: { get: vi.fn().mockResolvedValue({ provider_lock_mode: 'readonly' }) },
  agentPoolsApi: { list: vi.fn() },
  projectsApi: { update: vi.fn() },
  terraformVersionsApi: { listEnabled: vi.fn() },
}));
vi.mock('@/api/runPlacement', () => ({
  runImagesApi: { list: vi.fn().mockResolvedValue([]) },
  identityBindingsApi: { listOrganization: vi.fn().mockResolvedValue([]) },
}));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const refused = (message: string, attribute: string) => Object.assign(new Error(message), { status: 422, pointer: `/data/attributes/${attribute}` });

const project: Project = {
  id: 'prj-1', organization_id: 'org-1', name: 'platform', description: 'Shared infra',
  default_execution_mode: 'agent', default_agent_pool_id: 'pool-1', settings_overwritten: true,
  run_timeout: 3600, tofu_run_image_id: null, ansible_run_image_id: null, identity_binding_id: null,
  created_at: '', updated_at: '',
};

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
});

describe('EditProjectDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(agentPoolsApi.list).mockResolvedValue({ data: [], meta: { pagination: { 'current-page': 1, 'page-size': 20, 'total-count': 0, 'prev-page': null, 'next-page': null, 'total-pages': 1 } } });
    vi.mocked(projectsApi.update).mockResolvedValue(project);
    vi.mocked(terraformVersionsApi.listEnabled).mockResolvedValue({
      data: ['1.9.0', '1.10.0'].map(version => ({ id: version, type: 'terraform-versions', attributes: { version, enabled: true } })),
    } as Awaited<ReturnType<typeof terraformVersionsApi.listEnabled>>);
  });

  function openWith(saved: Project) {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><EditProjectDialog open onOpenChange={vi.fn()} orgName="acme" project={saved} onUpdated={vi.fn()} /></QueryClientProvider>);
    return { user, version: screen.getByRole('combobox', { name: 'OpenTofu version' }) };
  }

  it('sets the OpenTofu version the workspaces inherit', async () => {
    const { user, version } = openWith(project);
    expect(version).toHaveTextContent('Inherit from the organization');
    await user.click(version);
    await user.click(await screen.findByRole('option', { name: '1.10.0' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => { expect(projectsApi.update).toHaveBeenCalledWith(project.id, expect.objectContaining({ tofu_version: '1.10.0' })); });
  });

  it('says that the versions could not be read, saves another edit, and reads them again', async () => {
    vi.mocked(terraformVersionsApi.listEnabled).mockRejectedValueOnce(new Error('unavailable'));
    const { user, version } = openWith({ ...project, default_agent_pool_id: 'pool-1' });
    expect(await screen.findByRole('alert')).toHaveTextContent('The OpenTofu versions could not be read.');
    await user.type(screen.getByLabelText('Description'), '!');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => { expect(projectsApi.update).toHaveBeenCalledWith(project.id, expect.objectContaining({ description: 'Shared infra!' })); });

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => { expect(screen.queryByRole('alert')).toBeNull(); });
    await user.click(version);
    expect(await screen.findByRole('option', { name: '1.10.0' })).toBeInTheDocument();
  });

  it('keeps a version the catalogue no longer offers until it is changed, and clears it', async () => {
    const { user, version } = openWith({ ...project, tofu_version: '1.6.2' });
    expect(version).toHaveTextContent('1.6.2');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => { expect(projectsApi.update).toHaveBeenCalledTimes(1); });
    expect(vi.mocked(projectsApi.update).mock.calls[0][1]).not.toHaveProperty('tofu_version');

    await user.click(version);
    await user.click(await screen.findByRole('option', { name: 'Inherit from the organization' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => { expect(projectsApi.update).toHaveBeenLastCalledWith(project.id, expect.objectContaining({ tofu_version: '' })); });
  });

  it('shows when the organization decides the lock mode', async () => {
    vi.mocked(platformSettingsApi.get).mockResolvedValueOnce({ deployment: { provider_lock_mode_default: 'update' } } as PlatformSettings);
    const client = new QueryClient();
    render(<QueryClientProvider client={client}><EditProjectDialog open onOpenChange={vi.fn()} orgName="acme" project={project} onUpdated={vi.fn()} /></QueryClientProvider>);
    expect(await screen.findByText(/Read-only.*organization/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('combobox', { name: 'Provider lock file' }));
    expect(screen.queryByRole('option', { name: 'Allow changes' })).toBeNull();
  });

  it('starts from the saved settings and inherits the organization defaults', async () => {
    const user = userEvent.setup();
    const onUpdated = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const templateSettings = ['effectiveSettings', 'job-template', 'tpl-1'];
    const launchPools = ['ansibleLaunchPools', 'project', project.id];
    client.setQueryData(templateSettings, { agent_pool_id: { value: 'pool-1', level: 'project' } });
    client.setQueryData(launchPools, { default_source: 'project' });
    render(
      <QueryClientProvider client={client}>
        <EditProjectDialog open onOpenChange={() => undefined} orgName="acme" project={project} onUpdated={onUpdated} />
      </QueryClientProvider>,
    );
    expect(screen.getByLabelText('Run timeout (minutes)')).toHaveValue('60');
    expect(screen.queryByRole('combobox', { name: 'Provider lock file' })).toBeNull();
    await user.click(screen.getByRole('combobox', { name: 'Default execution mode' }));
    await user.click(await screen.findByRole('option', { name: 'Inherit from the organization' }));
    await user.clear(screen.getByLabelText('Run timeout (minutes)'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(projectsApi.update).toHaveBeenCalledWith(project.id, {
        name: 'platform', description: 'Shared infra', settings_overwritten: false, run_timeout: 0,
        tofu_run_image_id: '', ansible_run_image_id: '', identity_binding_id: '',
      });
    });
    expect(onUpdated).toHaveBeenCalled();
    expect([templateSettings, launchPools].map(key => client.getQueryState(key)?.isInvalidated)).toEqual([true, true]);
  });

  it('refreshes the cached project list and workspace project label after a rename', async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
    const renamed = { ...project, name: 'payments' };
    const listKey = ['projects', 'acme'];
    const otherListKey = ['projects', 'other'];
    const workspacesKey = ['workspaces', 'acme', 'fleet'];
    const otherWorkspacesKey = ['workspaces', 'other', 'fleet'];
    const workspaceProjectKey = ['workspace-project', project.id];
    const list = vi.fn().mockResolvedValue([renamed]);
    client.setQueryData(listKey, [project]);
    client.setQueryData(otherListKey, []);
    client.setQueryData(workspacesKey, [{ project_name: project.name }]);
    client.setQueryData(otherWorkspacesKey, []);
    client.setQueryData(workspaceProjectKey, project);
    vi.mocked(projectsApi.update).mockResolvedValue(renamed);
    const onUpdated = vi.fn();
    render(
      <QueryClientProvider client={client}>
        <EditProjectDialog open onOpenChange={vi.fn()} orgName="acme" project={project} onUpdated={onUpdated} />
      </QueryClientProvider>,
    );

    await user.clear(screen.getByRole('textbox', { name: 'Name' }));
    await user.type(screen.getByRole('textbox', { name: 'Name' }), renamed.name);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => { expect(onUpdated).toHaveBeenCalledWith(renamed); });

    expect.soft(await client.fetchQuery({ queryKey: listKey, queryFn: list })).toEqual([renamed]);
    expect.soft(await client.fetchQuery({ queryKey: workspaceProjectKey, queryFn: () => renamed })).toEqual(renamed);
    expect(await client.fetchQuery({
      queryKey: workspacesKey, queryFn: () => [{ project_name: renamed.name }],
    })).toEqual([{ project_name: renamed.name }]);
    expect(client.getQueryState(otherListKey)?.isInvalidated).toBe(false);
    expect(client.getQueryState(otherWorkspacesKey)?.isInvalidated).toBe(false);
  });

  it('refuses a negative timeout or text instead of saving it as inherit', async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <EditProjectDialog open onOpenChange={() => undefined} orgName="acme" project={project} onUpdated={vi.fn()} />
      </QueryClientProvider>,
    );
    const field = screen.getByLabelText('Run timeout (minutes)');
    for (const bad of ['-10', 'abc']) {
      await user.clear(field);
      await user.type(field, bad);
      expect(screen.getByTestId('project-run-timeout-error')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    }
    expect(projectsApi.update).not.toHaveBeenCalled();
  });

  it('saves a timeout above 24 hours and shows the API\'s refusal at the field', async () => {
    const user = userEvent.setup();
    const refusal = 'the largest value is 86400 (24 hours)';
    vi.mocked(projectsApi.update).mockRejectedValueOnce(refused(refusal, 'run-timeout'));
    const onUpdated = vi.fn();
    const onOpenChange = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <EditProjectDialog open onOpenChange={onOpenChange} orgName="acme" project={project} onUpdated={onUpdated} />
      </QueryClientProvider>,
    );
    const field = screen.getByLabelText('Run timeout (minutes)');
    expect(screen.getByText("Empty uses the next level's limit. There is no unlimited.")).toBeInTheDocument();
    await user.clear(field);
    await user.type(field, '2880');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => { expect(projectsApi.update).toHaveBeenCalledWith(project.id, expect.objectContaining({ run_timeout: 172800 })); });
    expect(await screen.findByTestId('project-run-timeout-error')).toHaveTextContent(refusal);
    expect(toast.error).not.toHaveBeenCalled();
    expect(onUpdated).not.toHaveBeenCalled();
    await user.type(field, '{Backspace}');
    expect(screen.queryByTestId('project-run-timeout-error')).not.toBeInTheDocument();

    await user.type(field, '0');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => { expect(onUpdated).toHaveBeenCalledTimes(1); });
    expect(projectsApi.update).toHaveBeenLastCalledWith(project.id, expect.objectContaining({ run_timeout: 172800 }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('leaves the timeout out of a save that did not change it', async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <EditProjectDialog open onOpenChange={() => undefined} orgName="acme" project={{ ...project, run_timeout: 172800 }} onUpdated={vi.fn()} />
      </QueryClientProvider>,
    );
    await user.type(screen.getByLabelText('Description'), ' two');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => { expect(projectsApi.update).toHaveBeenCalledTimes(1); });
    const sent = vi.mocked(projectsApi.update).mock.calls[0][1];
    expect(sent).toMatchObject({ description: 'Shared infra two' });
    expect(sent).not.toHaveProperty('run_timeout');
  });

  describe('collections from the job image', () => {
    const FIELD = 'Collections from the job image';
    function open(shown: Project) {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const onOpenChange = vi.fn();
      render(
        <QueryClientProvider client={client}>
          <EditProjectDialog open onOpenChange={onOpenChange} orgName="acme" project={shown} onUpdated={vi.fn()} />
        </QueryClientProvider>,
      );
      return { user: userEvent.setup(), onOpenChange };
    }
    const saved = () => vi.mocked(projectsApi.update).mock.calls[0][1];

    it('shows the saved names one per line and sends what is edited', async () => {
      const { user } = open({ ...project, ansible_image_collections: ['azure.azcollection', 'community.general'] });
      const field = screen.getByLabelText(FIELD);
      expect(field).toHaveValue('azure.azcollection\ncommunity.general');
      expect(screen.getByText(/skip the repository's requirement for them/)).toBeInTheDocument();
      expect(screen.getByText(/does not contain a named collection/)).toBeInTheDocument();
      expect(screen.getByText(/its own copy in a collections directory/)).toBeInTheDocument();
      await user.clear(field);
      await user.click(field);
      await user.paste('  amazon.aws \n\nazure.azcollection\n');
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => { expect(projectsApi.update).toHaveBeenCalled(); });
      expect(saved().ansible_image_collections).toEqual(['amazon.aws', 'azure.azcollection']);
    });

    it('clears the list when the field is emptied', async () => {
      const { user } = open({ ...project, ansible_image_collections: ['azure.azcollection'] });
      await user.clear(screen.getByLabelText(FIELD));
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => { expect(projectsApi.update).toHaveBeenCalled(); });
      expect(saved().ansible_image_collections).toEqual([]);
    });

    it("shows the API's refusal at the field until it is edited, and stays open", async () => {
      const refusal = 'ansible-image-collections: "azcollection" is not a collection name';
      vi.mocked(projectsApi.update).mockRejectedValueOnce(Object.assign(new Error(refusal), { status: 422, pointer: '/data/attributes/ansible-image-collections/0' }));
      const { user, onOpenChange } = open({ ...project, ansible_image_collections: [] });
      await user.type(screen.getByLabelText(FIELD), 'azcollection');
      await user.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(refusal);
      const field = screen.getByLabelText(FIELD);
      expect(field).toHaveAttribute('aria-invalid', 'true');
      expect(field).toHaveAccessibleDescription(expect.stringContaining(refusal));
      expect(field).toHaveAccessibleDescription(expect.stringContaining('One name per line.'));
      expect(toast.error).not.toHaveBeenCalled();
      expect(onOpenChange).not.toHaveBeenCalled();
      expect(field).toHaveValue('azcollection');
      await user.type(field, 's');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(field).toHaveAttribute('aria-invalid', 'false');
    });

    it('says anything else in a message', async () => {
      vi.mocked(projectsApi.update).mockRejectedValueOnce(Object.assign(new Error('Project with this name already exists'), { status: 409 }));
      const { user } = open({ ...project, ansible_image_collections: [] });
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => { expect(toast.error).toHaveBeenCalledWith('Project with this name already exists'); });
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('is absent, and nothing is sent for it, when the API does not know the setting', async () => {
      const { user } = open(project);
      expect(screen.queryByLabelText(FIELD)).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => { expect(projectsApi.update).toHaveBeenCalled(); });
      expect(saved()).not.toHaveProperty('ansible_image_collections');
    });
  });
});
