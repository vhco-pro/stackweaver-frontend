// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The create workspace dialog's three checkboxes, and the project it preselects.
//
// "Allow destroy plans" decides whether destroy runs can be queued on the workspace. It is on by
// default, as it is in Terraform Enterprise, and an unchecked box has to reach the API as false:
// the dialog navigates straight to the new workspace, so a value lost on the way would show up
// only when a destroy run is refused or, worse, accepted.
//
// The auto-apply and auto-queue-runs rows are the same Checkbox primitive as the new row, so all
// three are reachable by role and name, and both still submit their values.

import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CreateModuleDialog } from '@/components/registry/CreateModuleDialog';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  workspacesApi,
  vcsConnectionsApi,
  projectsApi,
  organizationsApi,
  agentPoolsApi,
  terraformVersionsApi,
  type Repository,
  type Project,
  type VCSConnection,
} from '@/api/client';
import { CreateWorkspaceDialog } from './CreateWorkspaceDialog';
import { toast } from '@/lib/toast';
import { identityBindingOptions } from '@/test/identityBindings';

vi.mock('@/api/client', () => ({
  workspacesApi: { create: vi.fn() },
  vcsConnectionsApi: {
    list: vi.fn(),
    listAllRepositories: vi.fn(),
    listBranches: vi.fn(),
    listProjects: vi.fn(),
  },
  projectsApi: { list: vi.fn(), getById: vi.fn() },
  organizationsApi: { get: vi.fn() },
  agentPoolsApi: { list: vi.fn() },
  terraformVersionsApi: { listEnabled: vi.fn() },
}));

// The run image and identity binding selects read through their own hooks, which the client mock
// above does not cover: unmocked, each render queries an API that is not there.
vi.mock('@/hooks/useRunPlacement', () => ({
  useRunImages: () => ({ data: [] }),
  useIdentityBindingOptions: () => ({ data: identityBindingOptions }),
}));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const githubConnection: VCSConnection = {
  id: 'conn-1',
  organization_id: 'org-1',
  provider: 'github',
  account_name: 'acme-org',
  account_type: 'organization',
  installation_id: '101',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

// A second installation; the dialog lists every connection by id, labelled App or token (#938).
const otherConnection: VCSConnection = { ...githubConnection, id: 'conn-2', account_name: 'other-org', installation_id: '102' };

type ProjectStub = Pick<Project, 'id' | 'name' | 'default_execution_mode' | 'default_agent_pool_id' | 'settings_overwritten'>;

const defaultProject: ProjectStub = { id: 'proj-default', name: 'default' };
const platformProject: ProjectStub = { id: 'proj-platform', name: 'platform' };
const sandboxProject: ProjectStub = { id: 'proj-sandbox', name: 'sandbox' };

/** A repository whose only branch is its default branch. */
function repository(id: number, owner: string, name: string, defaultBranch: string): Repository {
  return {
    id: String(id),
    name,
    full_name: `${owner}/${name}`,
    description: '',
    private: false,
    default_branch: defaultBranch,
    url: '',
    clone_url: '',
    ssh_url: '',
  };
}

const networkRepo = repository(1, 'acme-org', 'network', 'main');
const legacyRepo = repository(2, 'acme-org', 'legacy', 'trunk');
const billingRepo = repository(3, 'other-org', 'billing', 'main');

/** What each connection can see. One repository unless a test asks for more. */
type RepositoriesByConnection = Record<string, Repository[]>;

function mockApi(
  connections: VCSConnection[] = [],
  projects: ProjectStub[] = [defaultProject],
  repositories: RepositoriesByConnection = { 'conn-1': [networkRepo] },
) {
  vi.mocked(projectsApi.list).mockResolvedValue({
    data: projects,
  } as Awaited<ReturnType<typeof projectsApi.list>>);
  vi.mocked(projectsApi.getById).mockImplementation((id) => Promise.resolve(projects.find(project => project.id === id) as Project));
  vi.mocked(vcsConnectionsApi.list).mockResolvedValue(connections);
  vi.mocked(vcsConnectionsApi.listAllRepositories).mockImplementation(
    (connectionId) => Promise.resolve(repositories[connectionId] ?? []),
  );
  vi.mocked(vcsConnectionsApi.listBranches).mockImplementation((connectionId, owner, name) => {
    const repo = (repositories[connectionId] ?? []).find((r) => r.full_name === `${owner}/${name}`);
    return Promise.resolve(
      repo ? [{ name: repo.default_branch, commit: { sha: 'abc', url: '' }, protected: false }] : [],
    );
  });
  vi.mocked(agentPoolsApi.list).mockResolvedValue(
    { data: [] } as unknown as Awaited<ReturnType<typeof agentPoolsApi.list>>,
  );
  vi.mocked(terraformVersionsApi.listEnabled).mockResolvedValue({ data: [] });
  vi.mocked(workspacesApi.create).mockResolvedValue(
    { id: 'ws-1', name: 'network' } as Awaited<ReturnType<typeof workspacesApi.create>>,
  );
}

interface OpenOptions {
  connections?: VCSConnection[];
  projects?: ProjectStub[];
  repositories?: RepositoriesByConnection;
  /** Set by the project page, which opens the dialog for its own project. */
  projectId?: string;
  /** Shared between two renders to reach the dialog with its reference data already cached. */
  client?: QueryClient;
  versionCatalogue?: Awaited<ReturnType<typeof terraformVersionsApi.listEnabled>>;
}

// The application keeps query results fresh for 30 seconds (see the QueryClient in App.tsx), so
// within that window a query that already ran answers from the cache without a new request.
const cachingClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });

/** Opens the dialog and waits for its reference data, without touching any control. */
async function openDialog({ connections, projects, repositories, projectId, client, versionCatalogue }: OpenOptions = {}) {
  mockApi(connections, projects, repositories);
  if (versionCatalogue) {
    vi.mocked(terraformVersionsApi.listEnabled).mockResolvedValue(versionCatalogue);
  }
  const queryClient = client ?? new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/app/acme/workspaces']}>
        <CreateWorkspaceDialog open onOpenChange={vi.fn()} orgName="acme" projectId={projectId} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  // Under load, the dialog can still show the VCS connections spinner after the shared 10 s wait.
  await waitFor(() => {
    expect(screen.queryByText('Loading VCS connections...')).toBeNull();
  }, { timeout: 30_000 });
  return { user: userEvent.setup(), unmount: view.unmount };
}

async function pickProject(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(projectSelect());
  await user.click(await screen.findByRole('option', { name }));
}

async function setup(connections: VCSConnection[] = []) {
  const { user } = await openDialog({ connections });
  // The checkbox tests pick the project the way a user does, so they hold whatever the dialog
  // preselects. The preselection has its own tests below.
  await pickProject(user, 'default');
  return user;
}

const dialog = () => within(screen.getByRole('dialog'));

it.each(['Workspace', 'Module'] as const)('blocks Create %s after the selected connection disappears', async (kind) => {
  const client = cachingClient();
  const user = userEvent.setup();
  if (kind === 'Workspace') {
    await openDialog({ connections: [githubConnection, otherConnection], client });
  } else {
    mockApi([githubConnection, otherConnection]);
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <CreateModuleDialog open onOpenChange={vi.fn()} orgName="acme" />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }
  await user.click(await dialog().findByText('GitHub - acme-org (App)'));
  await user.click(await dialog().findByRole('combobox', { name: /^Repository/ }));
  await user.click(await screen.findByRole('option', { name: new RegExp(networkRepo.full_name) }));
  if (kind === 'Workspace') {
    expect(await dialog().findByRole('combobox', { name: /^Branch/ })).toBeVisible();
  }
  const create = dialog().getByRole('button', { name: `Create ${kind}` });
  expect(create).toBeEnabled();

  const projectFilter = kind === 'Workspace' ? defaultProject.id : 'none';
  act(() => { client.setQueryData(['vcsConnections', 'acme', projectFilter], [otherConnection]); });
  await waitFor(() => { expect(dialog().queryByText('GitHub - acme-org (App)')).not.toBeInTheDocument(); });
  expect(create).toBeDisabled();
  expect(dialog().getByRole('alert')).toHaveTextContent('The selected VCS connection is unavailable.');
  expect(dialog().queryByRole('combobox', { name: /^Repository/ })).not.toBeInTheDocument();
  expect(dialog().queryByRole('combobox', { name: /^Branch/ })).not.toBeInTheDocument();

  await user.click(await dialog().findByText('GitHub - other-org (App)'));
  expect(await dialog().findByText(/No repositories found/)).toBeVisible();
  expect(dialog().queryByRole('alert')).not.toBeInTheDocument();
});

const projectSelect = () => dialog().getByRole('combobox', { name: /^Project/ });
const allowDestroyPlans = () => dialog().getByRole('checkbox', { name: 'Allow destroy plans' });
const autoApply = () => dialog().getByRole('checkbox', { name: 'Automatically apply successful plans' });
const autoQueueRuns = () => dialog().getByRole('checkbox', { name: 'Automatically queue runs on VCS push' });

async function submit(user: ReturnType<typeof userEvent.setup>) {
  // One paste, not seven keystrokes that each render the whole dialog again.
  await user.click(dialog().getByRole('textbox', { name: /^Name/ }));
  await user.paste('network');
  await user.click(dialog().getByRole('button', { name: 'Create Workspace' }));
  await waitFor(() => {
    expect(workspacesApi.create).toHaveBeenCalledTimes(1);
  });
  return vi.mocked(workspacesApi.create).mock.calls[0];
}

// Radix Select drives its listbox with pointer capture and scrolls the chosen option into view;
// jsdom implements neither.
beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
});

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.mocked(organizationsApi.get).mockResolvedValue({ id: 'acme', name: 'acme', created_at: '', updated_at: '' });
});

// A workspace created without a version stores none and inherits its project's, its
// organization's or the installation default (#1069, D2). The choice reads "Inherit", as it does in
// the edit dialog, and creating with it sends no terraform-version.
describe('CreateWorkspaceDialog: OpenTofu version', () => {
  it('offers Inherit first, shows it by default, and creates with no terraform-version', async () => {
    const user = await setup();
    const versionSelect = dialog().getByRole('combobox', { name: 'OpenTofu Version' });
    expect(versionSelect).toHaveTextContent('Inherit');

    await user.click(versionSelect);
    const options = (await screen.findAllByRole('option')).map((o) => o.textContent);
    expect(options[0]).toBe('Inherit');
    expect(options).not.toContain('Latest');
    expect(options).not.toContain('Constraint');
    await user.click(screen.getByRole('option', { name: 'Inherit' }));

    const [, data] = await submit(user);
    expect(data.terraform_version).toBeUndefined();
  });

  const versionCatalogue = {
    meta: { 'workspace-version-constraints': true },
    data: [{
      id: 'tv-1', type: 'terraform-versions',
      attributes: {
        version: '1.9.4', url: '', sha: '', deprecated: false, 'deprecated-reason': null,
        official: true, enabled: true, beta: false, usage: 0, 'created-at': '2026-01-01T00:00:00Z',
      },
    }],
  };

  it.each([
    { choice: '1.9.4', version: '1.9.4' },
    { choice: 'Latest', version: 'latest' },
    { choice: 'Constraint', version: '~> 1.9.0' },
  ])('creates with $choice', async ({ choice, version }) => {
    const { user } = await openDialog({ versionCatalogue });
    await user.click(dialog().getByRole('combobox', { name: 'OpenTofu Version' }));
    await user.click(await screen.findByRole('option', { name: choice }));
    if (choice === 'Constraint') {
      await user.click(dialog().getByRole('textbox', { name: 'Version constraint' }));
      await user.paste(version);
    }
    const [, data] = await submit(user);
    expect(data.terraform_version).toBe(version);
  });

  it('shows the reason when the API refuses a constraint', async () => {
    const { user } = await openDialog({ versionCatalogue });
    const reason = 'No enabled version satisfies "~> 2.0".';
    vi.mocked(workspacesApi.create).mockRejectedValueOnce(Object.assign(new Error(reason), { status: 422 }));
    await user.click(dialog().getByRole('combobox', { name: 'OpenTofu Version' }));
    await user.click(await screen.findByRole('option', { name: 'Constraint' }));
    await user.click(dialog().getByRole('textbox', { name: 'Version constraint' }));
    await user.paste('~> 2.0');
    await submit(user);
    expect(toast.error).toHaveBeenCalledWith(reason);
  });
});

describe('CreateWorkspaceDialog: Allow destroy plans (AC9)', () => {
  it('shows the checkbox checked by default', async () => {
    await setup();

    expect(allowDestroyPlans()).toBeChecked();
  });

  it('creates the workspace with allow_destroy_plan true when the box is left checked', async () => {
    const user = await setup();

    const [orgName, data] = await submit(user);

    expect(orgName).toBe('acme');
    expect(data).toMatchObject({ name: 'network', project_id: 'proj-default', allow_destroy_plan: true });
  });

  it('creates the workspace with allow_destroy_plan false when the box is unchecked', async () => {
    const user = await setup();

    await user.click(allowDestroyPlans());
    expect(allowDestroyPlans()).not.toBeChecked();
    const [, data] = await submit(user);

    expect(data).toMatchObject({ allow_destroy_plan: false });
  });

  it('toggles from its label, like the rows beside it', async () => {
    const user = await setup();

    await user.click(dialog().getByText('Allow destroy plans'));

    expect(allowDestroyPlans()).not.toBeChecked();
  });
});

describe('CreateWorkspaceDialog: the rows beside it are the same checkbox (AC11)', () => {
  // The shared Checkbox primitive renders a button that carries its state in data-state; a raw
  // <input type="checkbox"> has the role too, so the role alone would not tell them apart.
  const expectSharedCheckbox = (box: HTMLElement) => {
    expect(box.tagName).toBe('BUTTON');
    expect(box).toHaveAttribute('data-state');
  };

  it('renders all three rows with the shared Checkbox primitive', async () => {
    const user = await setup([githubConnection]);
    await user.click(dialog().getByText('GitHub - acme-org (App)'));

    expectSharedCheckbox(allowDestroyPlans());
    expectSharedCheckbox(autoApply());
    expectSharedCheckbox(autoQueueRuns());
  });

  it('reaches auto-apply by role and submits it off by default', async () => {
    const user = await setup();

    expect(autoApply()).not.toBeChecked();
    const [, data] = await submit(user);

    expect(data).toMatchObject({ auto_apply: false });
    // With no VCS connection the workspace cannot queue runs from a push, so the value is not sent.
    expect(data.auto_queue_runs).toBeUndefined();
  });

  it('submits auto-apply on when it is checked', async () => {
    const user = await setup();

    await user.click(autoApply());
    expect(autoApply()).toBeChecked();
    const [, data] = await submit(user);

    expect(data).toMatchObject({ auto_apply: true, allow_destroy_plan: true });
  });

  it('shows auto-queue-runs only once a VCS connection is selected', async () => {
    const user = await setup([githubConnection]);

    expect(dialog().queryByRole('checkbox', { name: 'Automatically queue runs on VCS push' })).toBeNull();
    expect(dialog().queryByRole('checkbox', { name: 'Include submodules' })).toBeNull();

    await user.click(dialog().getByText('GitHub - acme-org (App)'));

    expect(autoQueueRuns()).not.toBeChecked();
  });

  it('marks a long working directory without creating the workspace', async () => {
    const user = await setup([githubConnection]);
    await user.click(dialog().getByText('GitHub - acme-org (App)'));
    await user.click(await dialog().findByRole('combobox', { name: /^Repository/ }));
    await user.click(await screen.findByRole('option', { name: /acme-org\/network/ }));
    const directory = dialog().getByLabelText('Working Directory');
    fireEvent.change(directory, { target: { value: 'a/'.repeat(250) + 'b' } });
    await user.click(dialog().getByRole('button', { name: 'Create Workspace' }));

    expect(workspacesApi.create).not.toHaveBeenCalled();
    expect(directory).toHaveAccessibleDescription(expect.stringContaining('Working Directory must be at most 500 characters.'));
  });

  it('submits auto-queue-runs with a VCS connection, repository and branch selected', async () => {
    const user = await setup([githubConnection]);

    await user.click(dialog().getByText('GitHub - acme-org (App)'));
    await user.click(await dialog().findByRole('combobox', { name: /^Repository/ }));
    await user.click(await screen.findByRole('option', { name: /acme-org\/network/ }));
    // The repository's default branch is selected once the branch list loads.
    await waitFor(() => {
      expect(dialog().getByRole('combobox', { name: /^Branch/ })).toHaveTextContent('Default branch (main)');
    });

    await user.click(autoQueueRuns());
    expect(autoQueueRuns()).toBeChecked();
    const includeSubmodules = dialog().getByRole('checkbox', { name: 'Include submodules' });
    expect(includeSubmodules).not.toBeChecked();
    await user.click(includeSubmodules);
    await user.click(dialog().getByRole('button', { name: 'Create Workspace' }));

    await waitFor(() => {
      expect(workspacesApi.create).toHaveBeenCalledTimes(1);
    });
    expect(vi.mocked(workspacesApi.create).mock.calls[0][1]).toMatchObject({
      // The name is filled in from the repository the user picked.
      name: 'network',
      vcs_connection_id: 'conn-1',
      vcs_repository: 'acme-org/network',
      vcs_branch: '',
      auto_queue_runs: true,
      ingress_submodules: true,
      auto_apply: false,
      allow_destroy_plan: true,
    });
  });
});

// The Project select is required, so a dialog that opens without a project blocks the submit
// until the user picks one by hand. Opened from the Workspaces list the dialog has no project of
// its own and uses the organization's default if visible.
describe('CreateWorkspaceDialog: the project is preselected', () => {
  it('offers Retry without remounting the picker when the VCS list keeps failing', async () => {
    const { user } = await openDialog({ connections: [githubConnection], projects: [defaultProject, platformProject] });
    vi.mocked(vcsConnectionsApi.list).mockRejectedValue(new Error('unavailable'));

    await pickProject(user, 'platform');
    const connectionField = within(dialog().getByRole('group', { name: 'VCS Connection (Optional)' }));
    expect(await connectionField.findByRole('alert')).toHaveTextContent('Could not load VCS connections.');
    const requests = () => vi.mocked(vcsConnectionsApi.list).mock.calls.filter(([, filter]) => filter === platformProject.id);
    expect(requests()).toHaveLength(1);

    await user.click(connectionField.getByRole('button', { name: 'Retry' }));
    await waitFor(() => { expect(requests()).toHaveLength(2); });
    expect(await connectionField.findByRole('alert')).toBeInTheDocument();
  });

  it('preselects the organization default after it is renamed', async () => {
    const organization = { id: 'acme', name: 'acme', created_at: '', updated_at: '', default_project_id: defaultProject.id };
    vi.mocked(organizationsApi.get).mockResolvedValue(organization);
    const { user } = await openDialog({
      projects: [{ ...platformProject, name: 'default' }, { ...defaultProject, name: 'renamed' }],
    });

    expect(projectSelect()).toHaveTextContent('renamed');
    const [orgName, data] = await submit(user);

    expect(orgName).toBe('acme');
    expect(data).toMatchObject({ name: 'network', project_id: 'proj-default' });
  });

  it('preselects the first project when the organization has no default', async () => {
    const { user } = await openDialog({ projects: [platformProject, sandboxProject] });

    expect(projectSelect()).toHaveTextContent('platform');
    const [, data] = await submit(user);

    expect(data).toMatchObject({ project_id: 'proj-platform' });
  });

  it('keeps a project the user picked over the preselected one', async () => {
    const { user } = await openDialog({ projects: [defaultProject, platformProject] });

    await pickProject(user, 'platform');
    expect(projectSelect()).toHaveTextContent('platform');
    const [, data] = await submit(user);

    expect(data).toMatchObject({ project_id: 'proj-platform' });
  });

  it('preselects the project of the project page it was opened from', async () => {
    const { user } = await openDialog({
      projects: [defaultProject, platformProject],
      projectId: 'proj-platform',
    });

    expect(projectSelect()).toHaveTextContent('platform');
    const [, data] = await submit(user);

    expect(data).toMatchObject({ project_id: 'proj-platform' });
  });

  it('lets the user leave the project the project page preselected', async () => {
    const { user } = await openDialog({
      projects: [defaultProject, platformProject],
      projectId: 'proj-platform',
    });

    await pickProject(user, 'default');
    const [, data] = await submit(user);

    expect(data).toMatchObject({ project_id: 'proj-default' });
  });

  it('still has its projects and connections when it is mounted again while they are cached', async () => {
    // Leaving the page and coming back mounts the dialog again without a new request.
    const client = cachingClient();
    vi.mocked(organizationsApi.get).mockResolvedValue({
      id: 'acme', name: 'acme', created_at: '', updated_at: '', default_project_id: defaultProject.id,
    });
    const options = { client, connections: [githubConnection], projects: [platformProject, defaultProject] };
    const first = await openDialog(options);
    expect(projectSelect()).toHaveTextContent('default');
    first.unmount();

    const { user } = await openDialog(options);

    expect(projectsApi.list).toHaveBeenCalledTimes(1);
    expect(projectSelect()).toHaveTextContent('default');
    expect(dialog().getByText('GitHub - acme-org (App)')).toBeInTheDocument();
    const [, data] = await submit(user);

    expect(data).toMatchObject({ project_id: 'proj-default' });
  });
});

// The Branch select is required too, and its value is the repository's default branch, which
// arrives with the branch list. Going back to a repository or a connection that was already
// loaded has to show that repository's branches and that connection's repositories again.
describe('CreateWorkspaceDialog: repositories and branches follow the selection', () => {
  const branchSelect = () => dialog().getByRole('combobox', { name: /^Branch/ });

  async function pickRepository(user: ReturnType<typeof userEvent.setup>, fullName: string) {
    await user.click(await dialog().findByRole('combobox', { name: /^Repository/ }));
    await user.click(await screen.findByRole('option', { name: new RegExp(fullName) }));
  }

  async function createAndReadRequest(user: ReturnType<typeof userEvent.setup>) {
    await user.click(dialog().getByRole('button', { name: 'Create Workspace' }));
    await waitFor(() => {
      expect(workspacesApi.create).toHaveBeenCalledTimes(1);
    });
    return vi.mocked(workspacesApi.create).mock.calls[0][1];
  }

  const twoRepositories = { 'conn-1': [networkRepo, legacyRepo] };

  it('retries the selected connection after a repository load error', async () => {
    const reason = 'GitHub could not list repositories.';
    const { user } = await openDialog({ connections: [githubConnection] });
    vi.mocked(vcsConnectionsApi.listAllRepositories).mockRejectedValueOnce(new Error(reason));
    await user.click(dialog().getByText('GitHub - acme-org (App)'));

    expect(await dialog().findByRole('alert')).toHaveTextContent(reason);
    expect(dialog().queryByText(/No repositories found/)).not.toBeInTheDocument();
    await user.click(dialog().getByRole('button', { name: 'Retry' }));
    await pickRepository(user, networkRepo.full_name);
    expect(dialog().getByRole('combobox', { name: /^Repository/ })).toHaveTextContent(networkRepo.full_name);
  });

  it('selects the default branch again when the user returns to a repository', async () => {
    const { user } = await openDialog({ connections: [githubConnection], repositories: twoRepositories });
    await user.click(dialog().getByText('GitHub - acme-org (App)'));

    await pickRepository(user, 'acme-org/network');
    await waitFor(() => { expect(branchSelect()).toHaveTextContent('Default branch (main)'); });
    await pickRepository(user, 'acme-org/legacy');
    await waitFor(() => { expect(branchSelect()).toHaveTextContent('Default branch (trunk)'); });
    await pickRepository(user, 'acme-org/network');
    await waitFor(() => { expect(branchSelect()).toHaveTextContent('Default branch (main)'); });

    expect(await createAndReadRequest(user)).toMatchObject({
      vcs_repository: 'acme-org/network',
      vcs_branch: '',
    });
  });

  it('selects the default branch again when the branch list is answered from the cache', async () => {
    const { user } = await openDialog({
      client: cachingClient(),
      connections: [githubConnection],
      repositories: twoRepositories,
    });
    await user.click(dialog().getByText('GitHub - acme-org (App)'));

    await pickRepository(user, 'acme-org/network');
    await waitFor(() => { expect(branchSelect()).toHaveTextContent('Default branch (main)'); });
    await pickRepository(user, 'acme-org/legacy');
    await waitFor(() => { expect(branchSelect()).toHaveTextContent('Default branch (trunk)'); });
    await pickRepository(user, 'acme-org/network');
    await waitFor(() => { expect(branchSelect()).toHaveTextContent('Default branch (main)'); });

    // One request per repository: the third selection did not ask again.
    expect(vcsConnectionsApi.listBranches).toHaveBeenCalledTimes(2);
    expect(await createAndReadRequest(user)).toMatchObject({
      vcs_repository: 'acme-org/network',
      vcs_branch: '',
    });
  });

  it('keeps a branch the user picked', async () => {
    const featureBranch = { name: 'feature', commit: { sha: 'def', url: '' }, protected: false };
    const { user } = await openDialog({ connections: [githubConnection] });
    vi.mocked(vcsConnectionsApi.listBranches).mockResolvedValue([
      { name: 'main', commit: { sha: 'abc', url: '' }, protected: false },
      featureBranch,
    ]);
    await user.click(dialog().getByText('GitHub - acme-org (App)'));
    await pickRepository(user, 'acme-org/network');
    await waitFor(() => { expect(branchSelect()).toHaveTextContent('Default branch (main)'); });

    await user.click(branchSelect());
    await user.click(await screen.findByRole('option', { name: /feature/ }));

    expect(branchSelect()).toHaveTextContent('feature');
    expect(await createAndReadRequest(user)).toMatchObject({ vcs_branch: 'feature' });
  });

  it('asks for a typed branch on Generic Git instead of offering the default branch', async () => {
    const git = { ...githubConnection, id: 'conn-git', provider: 'git', account_name: 'Internal Git', url: 'https://git.example.com', capabilities: ['branch-listing'] } as VCSConnection;
    const { user } = await openDialog({ connections: [git] });
    await user.type(dialog().getByLabelText(/^Name/), 'network');
    await user.click(dialog().getByText(/Internal Git/));
    await user.type(dialog().getByRole('textbox', { name: /^Repository/ }), 'team/network.git');

    expect(dialog().queryByText(/^Default branch/)).toBeNull();
    const branch = dialog().getByRole('combobox', { name: /^Branch/ });
    expect(branch).toBeRequired();
    await user.click(dialog().getByRole('button', { name: 'Create Workspace' }));
    expect(workspacesApi.create).not.toHaveBeenCalled();
    await user.type(branch, 'trunk');
    const [, data] = await submit(user);
    expect(data).toMatchObject({ vcs_repository: 'team/network.git', vcs_branch: 'trunk', ingress_submodules: false });
  });

  it('lists the repositories of the connection the user returns to', async () => {
    const { user } = await openDialog({
      client: cachingClient(),
      connections: [githubConnection, otherConnection],
      repositories: { 'conn-1': [networkRepo], 'conn-2': [billingRepo] },
    });

    await user.click(dialog().getByText('GitHub - acme-org (App)'));
    await pickRepository(user, 'acme-org/network');
    await user.click(dialog().getByText('GitHub - other-org (App)'));
    await pickRepository(user, 'other-org/billing');
    await user.click(dialog().getByText('GitHub - acme-org (App)'));

    await user.click(await dialog().findByRole('combobox', { name: /^Repository/ }));
    expect(await screen.findByRole('option', { name: /acme-org\/network/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /other-org\/billing/ })).toBeNull();
  });
});

// The execution mode names where runs execute with the standard names (one-launcher spec, AC28).
describe('CreateWorkspaceDialog execution mode', () => {
  it('names the remote mode Hosted capacity and the agent mode Agent pool', async () => {
    const { user } = await openDialog();
    const mode = screen.getByRole('combobox', { name: 'Execution Mode' });
    await user.click(mode);
    expect(await screen.findByRole('option', { name: 'Remote (Hosted capacity)' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Agent (Agent pool)' })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/platform managed|custom runner pool/i);
  });
});

// TFE setting-overwrites: a new workspace inherits its project's execution settings unless the user
// picks a mode, and a picked mode, remote included, is the workspace's own.
describe('CreateWorkspaceDialog execution setting-overwrites', () => {
  it('defaults to inheriting from the project and sends setting-overwrites false without a mode', async () => {
    const user = await setup();
    expect(dialog().getByRole('combobox', { name: 'Execution Mode' })).toHaveTextContent('Inherit defaults (project, then organization)');

    const [, data] = await submit(user);
    expect(data).toMatchObject({ execution_overwritten: false });
    expect(data.execution_mode).toBeUndefined();
    expect(data.agent_pool_id).toBeUndefined();
  });

  it('sends remote as an overwrite so the workspace opts out of a project agent pool', async () => {
    const user = await setup();
    await user.click(dialog().getByRole('combobox', { name: 'Execution Mode' }));
    await user.click(await screen.findByRole('option', { name: 'Remote (Hosted capacity)' }));

    const [, data] = await submit(user);
    expect(data).toMatchObject({ execution_mode: 'remote', execution_overwritten: true });
  });
});

describe('CreateWorkspaceDialog identity binding options', () => {
  it('retries the pool read without submitting the workspace', async () => {
    vi.mocked(organizationsApi.get)
      .mockRejectedValueOnce(new Error('Unavailable'))
      .mockResolvedValue({ id: 'acme', name: 'acme', created_at: '', updated_at: '' });
    const { user } = await openDialog();
    await user.type(dialog().getByRole('textbox', { name: /^Name/ }), 'network');
    await user.click(await dialog().findByRole('button', { name: 'Try again' }));

    await waitFor(() => { expect(organizationsApi.get).toHaveBeenCalledTimes(2); });
    expect(workspacesApi.create).not.toHaveBeenCalled();
    await user.click(dialog().getByRole('combobox', { name: 'Identity binding' }));
    expect(await screen.findByRole('option', { name: 'hosted (hosted capacity)' })).toBeVisible();
  });

  it('uses the selected project, then updates the options for a different project and for Remote', async () => {
    vi.mocked(organizationsApi.get).mockResolvedValue({
      id: 'acme', name: 'acme', default_execution_mode: 'agent', default_agent_pool_id: 'pool-other',
      created_at: '', updated_at: '',
    });
    const { user } = await openDialog({ projects: [
      { ...defaultProject, default_execution_mode: 'agent', default_agent_pool_id: 'pool-deploy', settings_overwritten: true },
      sandboxProject,
    ] });
    const binding = dialog().getByRole('combobox', { name: 'Identity binding' });
    async function expectChoices(choice: string) {
      await waitFor(() => { expect(binding).toBeEnabled(); });
      await user.click(binding);
      await screen.findByRole('option', { name: choice });
      expect(screen.getAllByRole('option').map(option => option.textContent))
        .toEqual(['Inherit from the project', choice]);
      await user.keyboard('{Escape}');
    }

    await expectChoices('deploy (build-pool)');
    await pickProject(user, 'sandbox');
    await expectChoices('other (other-pool)');
    await user.click(dialog().getByRole('combobox', { name: 'Execution Mode' }));
    await user.click(await screen.findByRole('option', { name: 'Remote (Hosted capacity)' }));
    await expectChoices('hosted (hosted capacity)');
  });
});

it('offers Retry in the module dialog when the organization-wide VCS list keeps failing', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.mocked(vcsConnectionsApi.list).mockReset().mockRejectedValue(new Error('unavailable'));
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <CreateModuleDialog open onOpenChange={vi.fn()} orgName="acme" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await dialog().findByRole('alert')).toHaveTextContent('Could not load VCS connections.');
  expect(vcsConnectionsApi.list).toHaveBeenCalledExactlyOnceWith('acme', 'none');

  await user.click(dialog().getByRole('button', { name: 'Retry' }));
  await waitFor(() => { expect(vcsConnectionsApi.list).toHaveBeenCalledTimes(2); });
  expect(await dialog().findByRole('alert')).toBeInTheDocument();
});

it('retries the repository list in the module dialog', async () => {
  const reason = 'GitHub could not list repositories.';
  const client = cachingClient();
  mockApi([githubConnection]);
  vi.mocked(vcsConnectionsApi.listAllRepositories).mockRejectedValueOnce(new Error(reason));
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <CreateModuleDialog open onOpenChange={vi.fn()} orgName="acme" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await user.click(await dialog().findByText('GitHub - acme-org (App)'));

  expect(await dialog().findByRole('alert')).toHaveTextContent(reason);
  expect(dialog().queryByText(/No repositories found/)).not.toBeInTheDocument();
  await user.click(dialog().getByRole('button', { name: 'Retry' }));
  await user.click(await dialog().findByRole('combobox', { name: 'Repository' }));
  expect(await screen.findByRole('option', { name: new RegExp(networkRepo.full_name) })).toBeVisible();
});
