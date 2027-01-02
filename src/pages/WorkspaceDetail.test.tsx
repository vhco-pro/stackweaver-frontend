// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, MemoryRouter, Route, RouterProvider, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { apiClient } from '@/api/client';
import WorkspaceDetail from './WorkspaceDetail';

afterEach(() => { vi.restoreAllMocks(); });

function renderWorkspace({ seedWorkspace = true, search = '', permissions = {} }: {
  seedWorkspace?: boolean;
  search?: string;
  permissions?: Record<string, boolean>;
} = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  if (seedWorkspace) {
    client.setQueryData(['workspace-detail', 'acme', 'sample'], {
      workspace: { id: 'ws-one', name: 'sample', auto_apply: true, auto_apply_policy: 'all-changes', allow_destroy_plan: true, permissions },
      runs: [], variables: [], variableSets: [], stateVersions: [], platformVariableKeys: [],
    });
  }
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/acme/sample${search}`]}>
        <Routes>
          <Route path="/:orgName/:workspaceName" element={<WorkspaceDetail />} />
          <Route path="/app/:orgName/workspaces/:workspaceName/runs/:runId" element={<p>Run detail</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

it('warns that a replacement can apply automatically under the workspace policy', async () => {
  vi.spyOn(apiClient, 'get').mockResolvedValue({ data: [], meta: { 'run-create-attributes': ['replace-addrs'] } });
  const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: { id: 'run-one', type: 'runs' } });
  renderWorkspace({ permissions: { 'can-queue-run': true, 'can-queue-apply': true } });
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'New run' }));
  await user.type(await screen.findByLabelText('Replace addresses'), 'terraform_data.example');
  await user.click(screen.getByRole('button', { name: /Plan & Apply.*can apply automatically/i }));
  await waitFor(() => {
    expect(post).toHaveBeenCalledWith('/runs', {
      data: {
        type: 'runs',
        attributes: { 'replace-addrs': ['terraform_data.example'] },
        relationships: { workspace: { data: { type: 'workspaces', id: 'ws-one' } } },
      },
    });
  });
});

it('lists a run started here after going back to the workspace', async () => {
  const run = { id: 'run-one', type: 'runs', attributes: { status: 'applied', operation: 'plan-only', 'created-at': '2026-01-01T00:00:00Z' } };
  let started = false;
  vi.spyOn(apiClient, 'get').mockImplementation(path => {
    if (path === '/organizations/acme/workspaces/sample') {
      return Promise.resolve({ data: { id: 'ws-one', type: 'workspaces', attributes: { name: 'sample' } } });
    }
    return Promise.resolve({ data: started && path.startsWith('/workspaces/ws-one/runs') ? [run] : [] });
  });
  vi.spyOn(apiClient, 'post').mockImplementation(() => { started = true; return Promise.resolve({ data: run }); });
  const router = createMemoryRouter([
    { path: '/app/:orgName/workspaces/:workspaceName', element: <WorkspaceDetail /> },
    { path: '/app/:orgName/workspaces/:workspaceName/runs/:runId', element: <p>Run detail</p> },
  ], { initialEntries: ['/app/acme/workspaces/sample'] });
  // The app keeps what it read for a while, so a return within that time shows the cached list.
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'New run' }));
  await user.click(screen.getByRole('button', { name: /^Plan Only/ }));
  expect(await screen.findByText('Run detail')).toBeInTheDocument();
  await act(() => router.navigate(-1));
  await user.click(await screen.findByRole('tab', { name: 'Runs' }));
  expect(await screen.findByRole('link', { name: 'Plan Only run-one' })).toBeInTheDocument();
});

it('opens the latest run from its card, which holds no second control', async () => {
  const run = { id: 'run-one', type: 'runs', attributes: { status: 'applied', operation: 'plan-and-apply', 'created-at': '2026-01-01T00:00:00Z' } };
  vi.spyOn(apiClient, 'get').mockImplementation(path => {
    if (path === '/organizations/acme/workspaces/sample') {
      return Promise.resolve({ data: { id: 'ws-one', type: 'workspaces', attributes: { name: 'sample' } } });
    }
    return Promise.resolve({ data: path.startsWith('/workspaces/ws-one/runs') ? [run] : [] });
  });
  renderWorkspace({ seedWorkspace: false });
  const text = await screen.findByText('See details');
  const card = screen.getByRole('link', { name: /See details/ });
  expect(within(card).queryByRole('button')).not.toBeInTheDocument();
  await userEvent.click(text);
  expect(await screen.findByText('Run detail')).toBeInTheDocument();
});

it.each([false, true])('offers run history retry with a prior successful read of %s', async hadHistory => {
  const run = { id: 'run-one', type: 'runs', attributes: { status: 'planning', operation: 'plan-only', 'created-at': '2026-01-01T00:00:00Z' } };
  let unavailable = !hadHistory;
  vi.spyOn(apiClient, 'get').mockImplementation(path => {
    if (path === '/organizations/acme/workspaces/sample') {
      return Promise.resolve({ data: { id: 'ws-one', type: 'workspaces', attributes: { name: 'sample' } } });
    }
    if (path.startsWith('/workspaces/ws-one/runs?')) {
      if (unavailable) return Promise.reject(Object.assign(new Error('Unavailable'), { status: 500 }));
      return Promise.resolve({ data: [run] });
    }
    return Promise.resolve({ data: [] });
  });
  const client = renderWorkspace({ seedWorkspace: false, search: '?tab=runs' });
  const runLink = { name: 'Plan Only run-one' };
  if (hadHistory) {
    expect(await screen.findByRole('link', runLink)).toBeVisible();
    unavailable = true;
    await act(() => client.refetchQueries({ queryKey: ['workspace-detail', 'acme', 'sample'] }));
    expect(screen.getByRole('link', runLink)).toBeVisible();
  }
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('Could not load run history');
  expect(screen.queryByText('No runs found.')).not.toBeInTheDocument();

  unavailable = false;
  await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
  await waitFor(() => { expect(screen.queryByRole('alert')).not.toBeInTheDocument(); });
  expect(await screen.findByRole('link', runLink)).toBeVisible();
});

it('retries an unavailable initial workspace read', async () => {
  let reads = 0;
  vi.spyOn(apiClient, 'get').mockImplementation(path => {
    if (path === '/organizations/acme/workspaces/sample') {
      if (++reads === 1) return Promise.reject(Object.assign(new Error('Unavailable'), { status: 503 }));
      return Promise.resolve({ data: { id: 'ws-one', type: 'workspaces', attributes: { name: 'sample' } } });
    }
    return Promise.resolve({ data: [] });
  });
  renderWorkspace({ seedWorkspace: false });

  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load workspace.');
  await userEvent.click(screen.getByRole('button', { name: 'Retry workspace' }));
  expect(await screen.findByRole('button', { name: 'New run' })).toBeVisible();
  expect(reads).toBe(2);
});

it('shows the missing workspace state for a 404', async () => {
  vi.spyOn(apiClient, 'get').mockRejectedValue(Object.assign(new Error('Missing'), { status: 404 }));
  renderWorkspace({ seedWorkspace: false });

  expect(await screen.findByText('Workspace not found')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Retry workspace' })).not.toBeInTheDocument();
});

it('shows empty tabs for a workspace without state', async () => {
  vi.spyOn(apiClient, 'get').mockRejectedValue(Object.assign(new Error('No state'), { status: 404 }));
  renderWorkspace();
  expect(await screen.findByText('This workspace does not have any resources.')).toBeInTheDocument();
  await userEvent.click(await screen.findByRole('tab', { name: 'Outputs (0)' }));
  expect(screen.getByText('No outputs available.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('tab', { name: 'States' }));
  expect(screen.getByText('No state versions found.')).toBeInTheDocument();
});

it.each([
  ['finish', 'applied', 'Applied'],
  ['fail after it saved its state', 'errored', 'Errored'],
])('shows the first state version when a run poll sees the apply %s', async (_end, status, badge) => {
  const version = {
    id: 'sv-one', type: 'state-versions', attributes: { 'state-version': 1, 'created-at': '2026-01-01T00:00:00Z' },
  };
  let applied = false;
  vi.spyOn(apiClient, 'get').mockImplementation(path => {
    if (path === '/organizations/acme/workspaces/sample') {
      return Promise.resolve({ data: { id: 'ws-one', type: 'workspaces', attributes: { name: 'sample' } } });
    }
    if (path.startsWith('/workspaces/ws-one/runs?')) {
      return Promise.resolve({ data: [{
        id: 'run-one', type: 'runs',
        attributes: { status: applied ? status : 'applying', operation: 'plan-and-apply', 'created-at': '2026-01-01T00:00:00Z' },
      }] });
    }
    if (path.startsWith('/workspaces/ws-one/state-versions?')) return Promise.resolve({ data: applied ? [version] : [] });
    if (path === '/state-versions/sv-one') return Promise.resolve({ data: version });
    return Promise.resolve({ data: [] });
  });
  vi.useFakeTimers();
  try {
    renderWorkspace({ seedWorkspace: false, search: '?tab=runs' });
    await act(() => vi.advanceTimersByTimeAsync(10));
    expect(screen.getByText('Applying')).toBeVisible();
    const statesTab = screen.getByRole('tab', { name: 'States' });
    fireEvent.mouseDown(statesTab, { button: 0 });
    expect(screen.getByText('No state versions found.')).toBeVisible();

    applied = true;
    await act(() => vi.advanceTimersByTimeAsync(5010));
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Runs' }), { button: 0 });
    expect(screen.getAllByText(badge)[0]).toBeVisible();
    fireEvent.mouseDown(statesTab, { button: 0 });
    expect(screen.getByRole('link', { name: /State version #1/ })).toBeVisible();
  } finally {
    vi.useRealTimers();
  }
});

it('shows state versions after retrying a failed list', async () => {
  const version = {
    id: 'sv-one', type: 'state-versions', attributes: { 'state-version': 1, 'created-at': '2026-01-01T00:00:00Z' },
  };
  let listRequests = 0;
  vi.spyOn(apiClient, 'get').mockImplementation(path => {
    if (path === '/organizations/acme/workspaces/sample') {
      return Promise.resolve({ data: { id: 'ws-one', type: 'workspaces', attributes: { name: 'sample' } } });
    }
    if (path.startsWith('/workspaces/ws-one/state-versions?')) {
      listRequests++;
      if (listRequests === 1) {
        return Promise.reject(Object.assign(new Error('Unavailable'), { status: 500 }));
      }
      return Promise.resolve({ data: [version] });
    }
    if (path === '/state-versions/sv-one') return Promise.resolve({ data: version });
    return Promise.resolve({ data: [] });
  });
  renderWorkspace({ seedWorkspace: false });
  const user = userEvent.setup();
  await user.click(await screen.findByRole('tab', { name: 'States' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Could not load state versions.');
  expect(screen.queryByText('No state versions found.')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Retry state versions' }));
  expect(await screen.findByRole('link', { name: /State version #1/ })).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('shows rows and counts after retrying failed state requests', async () => {
  const failed = new Set<string>();
  vi.spyOn(apiClient, 'get').mockImplementation(path => {
    if (!failed.has(path)) {
      failed.add(path);
      return Promise.reject(Object.assign(new Error('Unavailable'), { status: 503 }));
    }
    return Promise.resolve({ data: path.endsWith('outputs')
      ? [{ id: 'out', attributes: { name: 'region', value: 'west' } }]
      : [{ id: 'res', attributes: { mode: 'managed', address: 'terraform_data.one', name: 'one', type: 'terraform_data' } }] });
  });
  renderWorkspace();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Retry resources' }));
  expect(await screen.findByText('terraform_data.one')).toBeInTheDocument();
  expect(screen.getByRole('tab', { name: 'Resources (1)' })).toBeInTheDocument();
  await user.click(screen.getByRole('tab', { name: 'Outputs' }));
  await user.click(await screen.findByRole('button', { name: 'Retry outputs' }));
  expect(await screen.findByText('region')).toBeInTheDocument();
  expect(screen.getByRole('tab', { name: 'Outputs (1)' })).toBeInTheDocument();
});

it('shows the state error detail in each state tab', async () => {
  const detail = "The state cannot be opened with this installation's encryption key. Ask your administrator to check ENCRYPTION_KEY.";
  vi.spyOn(apiClient, 'get').mockImplementation(path => path.includes('current-state-version-')
    ? Promise.reject(Object.assign(new Error(detail), { status: 409 }))
    : Promise.resolve({ data: [] }));
  renderWorkspace();
  const user = userEvent.setup();

  for (const tab of ['Resources', 'Data Sources', 'Outputs']) {
    await user.click(await screen.findByRole('tab', { name: tab }));
    expect(await screen.findByRole('alert')).toHaveTextContent(detail);
  }
});

it('shows the output size limit without offering a retry', async () => {
  const detail = 'Output list needs 268701776 bytes, above the 268435456 bytes limit. Download the state to read its outputs.';
  vi.spyOn(apiClient, 'get').mockImplementation(path => path.endsWith('outputs')
    ? Promise.reject(Object.assign(new Error(detail), { status: 422 }))
    : Promise.resolve({ data: [] }));
  renderWorkspace();

  await userEvent.click(await screen.findByRole('tab', { name: 'Outputs' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(detail);
  expect(screen.queryByRole('button', { name: 'Retry outputs' })).not.toBeInTheDocument();
});

it('loads outputs after a workspace refresh observes a new state version', async () => {
  const detail = 'The output list exceeds the response limit.';
  let version = 1;
  vi.spyOn(apiClient, 'get').mockImplementation(path => {
    const state = { id: `sv-${version}`, type: 'state-versions', attributes: { 'state-version': version } };
    if (path === '/organizations/acme/workspaces/sample') {
      return Promise.resolve({ data: { id: 'ws-one', type: 'workspaces', attributes: { name: 'sample' } } });
    }
    if (path.startsWith('/workspaces/ws-one/state-versions?')) return Promise.resolve({ data: [state] });
    if (path === `/state-versions/${state.id}`) return Promise.resolve({ data: state });
    if (path === '/workspaces/ws-one/current-state-version-outputs') {
      if (version === 1) return Promise.reject(Object.assign(new Error(detail), { status: 422 }));
      return Promise.resolve({ data: [{ id: 'out', attributes: { name: 'region', value: 'west' } }] });
    }
    return Promise.resolve({ data: [] });
  });
  const client = renderWorkspace({ seedWorkspace: false });
  await userEvent.click(await screen.findByRole('tab', { name: 'Outputs' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(detail);

  version = 2;
  await act(() => client.refetchQueries({ queryKey: ['workspace-detail', 'acme', 'sample'] }));

  expect(await screen.findByText('region')).toBeInTheDocument();
  expect(screen.getByRole('tab', { name: 'Outputs (1)' })).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('shows the output permission error without offering a retry', async () => {
  const detail = 'Insufficient permissions to view outputs';
  vi.spyOn(apiClient, 'get').mockImplementation(path => path.endsWith('outputs')
    ? Promise.reject(Object.assign(new Error(detail), { status: 403 }))
    : Promise.resolve({ data: [] }));
  renderWorkspace();

  await userEvent.click(await screen.findByRole('tab', { name: 'Outputs' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(detail);
  expect(screen.queryByRole('button', { name: 'Retry outputs' })).not.toBeInTheDocument();
});

it('shows managed resources, data sources and outputs on the first read', async () => {
  vi.spyOn(apiClient, 'get').mockImplementation(path => Promise.resolve({ data: path.endsWith('kept-states') ? [] : path.endsWith('outputs')
    ? [{ id: 'out', attributes: { name: 'region', value: 'west' } }]
    : [
      { id: 'res', attributes: { mode: 'managed', address: 'terraform_data.one', name: 'one', type: 'terraform_data' } },
      { id: 'data', attributes: { mode: 'data', address: 'data.example.two', name: 'two', type: 'example' } },
    ] }));
  renderWorkspace();
  expect(await screen.findByText('terraform_data.one')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('tab', { name: 'Data Sources (1)' }));
  expect(screen.getByText('two')).toBeInTheDocument();
  await userEvent.click(await screen.findByRole('tab', { name: 'Outputs (1)' }));
  expect(screen.getByText('region')).toBeInTheDocument();
});

it('removes a resource from the state version that the list showed when the dialog was opened', async () => {
  let current = 'sv-1';
  // The history is not read here: the version comes with the resource.
  vi.spyOn(apiClient, 'get').mockImplementation(path => Promise.resolve({ data: path.endsWith('resources')
    ? [{ id: 'res', attributes: { mode: 'managed', address: 'terraform_data.one', name: 'one', type: 'terraform_data', 'state-version-id': current } }]
    : [] }));
  const post = vi.spyOn(apiClient, 'post').mockRejectedValue(Object.assign(new Error('The state has changed'), { status: 409 }));
  const client = renderWorkspace();

  await userEvent.click(await screen.findByRole('button', { name: 'Remove terraform_data.one from state' }));
  current = 'sv-2';
  await act(() => client.invalidateQueries({ queryKey: ['current-state-resources'] }));
  await userEvent.click(await screen.findByRole('button', { name: 'Remove from State' }));

  expect(post).toHaveBeenCalledWith('/workspaces/ws-one/state-versions/remove-resource', {
    data: { type: 'state-versions', attributes: { address: 'terraform_data.one', 'state-version-id': 'sv-1' } },
  });
  // The refusal closes the dialog, so the next attempt starts from the current state.
  await waitFor(() => { expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); });
});

it.each([
  { name: 'advertised and writable', offered: true, canWrite: true },
  { name: 'advertised and read-only', offered: true, canWrite: false },
  { name: 'unadvertised', offered: false, canWrite: true },
])('gates run options on the live workspace response when $name', async ({ offered, canWrite }) => {
  vi.spyOn(apiClient, 'get').mockImplementation(path => {
    if (path === '/organizations/acme/workspaces/sample') {
      return Promise.resolve({
        data: {
          id: 'ws-one',
          type: 'workspaces',
          attributes: { name: 'sample', permissions: { 'can-update-variable': canWrite } },
        },
      });
    }
    if (path.startsWith('/workspaces/ws-one/runs?')) {
      return Promise.resolve({ data: [], meta: offered ? { 'run-create-attributes': ['target-addrs', 'variables'] } : {} });
    }
    return Promise.resolve({ data: [] });
  });
  const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: { id: 'run-created', type: 'runs' } });
  renderWorkspace({ seedWorkspace: false });
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'New run' }));

  expect(Boolean(screen.queryByRole('group', { name: 'Options' }))).toBe(offered);
  expect(Boolean(screen.queryByRole('button', { name: 'Add run variable' }))).toBe(offered && canWrite);
  if (offered) {
    await user.type(screen.getByLabelText('Target addresses'), 'module.net');
  }
  await user.click(screen.getByRole('button', { name: /^Plan Only/ }));
  expect(post).toHaveBeenCalledWith('/runs', expect.objectContaining({
    data: expect.objectContaining({
      attributes: { 'plan-only': true, ...(offered && { 'target-addrs': ['module.net'] }) },
    }),
  }));
});

it.each(['Import .env', 'Delete'])('closes the %s dialog on a workspace switch', async (action) => {
  vi.spyOn(apiClient, 'get').mockResolvedValue({ data: [] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  for (const name of ['one', 'two']) {
    client.setQueryData(['workspace-detail', 'acme', name], {
      workspace: { id: `ws-${name}`, name, permissions: {} },
      runs: [], variables: [], variableSets: [], stateVersions: [], platformVariableKeys: [],
    });
  }
  const router = createMemoryRouter(
    [{ path: '/:orgName/workspaces/:workspaceName', element: <WorkspaceDetail /> }],
    { initialEntries: ['/acme/workspaces/one?tab=variables'] },
  );
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: action }));
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  if (action === 'Import .env') {
    fireEvent.change(screen.getByLabelText('Or paste the contents'), { target: { value: 'FOR_ONE=1' } });
    expect(screen.getByDisplayValue('FOR_ONE')).toBeInTheDocument();
  }
  await act(() => router.navigate('/acme/workspaces/two?tab=variables'));
  expect(screen.getByRole('heading', { name: 'two', hidden: true })).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('opens the Team access tab from the workspace URL', async () => {
  const get = vi.spyOn(apiClient, 'get').mockResolvedValue({ data: [] });
  renderWorkspace({ search: '?tab=team-access' });
  expect(await screen.findByRole('tab', { name: 'Team access', selected: true })).toBeVisible();
  expect(await screen.findByRole('region', { name: 'Granted here' })).toBeVisible();
  expect(get).toHaveBeenCalledWith('/workspaces/ws-one/effective-team-access');
  expect(screen.queryByRole('button', { name: 'Add team' })).not.toBeInTheDocument();
});

it('shows only the sets returned for this workspace, with their owner, attachments and priority', async () => {
  const set = (id: string, parentType: string, parentId: string, projectIds: string[], workspaceIds: string[]) => ({
    id, type: 'varsets', attributes: { name: id, priority: true },
    relationships: {
      parent: { data: { type: parentType, id: parentId } },
      projects: { data: projectIds.map(id => ({ id, type: 'projects' })) },
      workspaces: { data: workspaceIds.map(id => ({ id, type: 'workspaces' })) },
    },
  });
  vi.spyOn(apiClient, 'get').mockImplementation(path => {
    if (path === '/organizations/acme/workspaces/sample') {
      return Promise.resolve({ data: { id: 'ws-one', type: 'workspaces', attributes: { name: 'sample' } } });
    }
    if (path.startsWith('/workspaces/ws-one/varsets?')) {
      const page = new URL(path, 'https://stackweaver.example').searchParams.get('page[number]');
      return Promise.resolve(page === '1' ? {
        data: [set('Project defaults', 'projects', 'prj-1', ['prj-1'], ['ws-one', 'ws-two'])],
        meta: { pagination: { 'next-page': 2 } },
      } : {
        data: [set('Shared credentials', 'organizations', 'acme', [], ['ws-one'])],
        meta: { pagination: { 'next-page': null } },
      });
    }
    if (path === '/organizations/acme/varsets') {
      return Promise.resolve({ data: [set('Detached', 'projects', 'prj-1', [], [])] });
    }
    return Promise.resolve({ data: [] });
  });

  renderWorkspace({ seedWorkspace: false });
  await userEvent.click(await screen.findByRole('tab', { name: 'Variables' }));
  expect(await screen.findByText('Project defaults')).toBeVisible();
  expect(screen.getByText('Owned by project')).toBeVisible();
  expect(screen.getByText('1 project, 2 workspaces')).toBeVisible();
  expect(screen.getByText('Shared credentials')).toBeVisible();
  expect(screen.getByText('Owned by organization')).toBeVisible();
  expect(screen.queryByText('Detached')).not.toBeInTheDocument();
  expect(screen.getByText(/unless that set has priority/)).toBeVisible();
});

it('marks a long environment variable key without submitting', async () => {
  vi.spyOn(apiClient, 'get').mockResolvedValue({ data: [] });
  const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: {} });
  renderWorkspace({ search: '?tab=variables' });
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Add variable' }));
  const dialog = within(screen.getByRole('dialog'));
  await user.click(dialog.getByRole('combobox', { name: 'Category' }));
  await user.click(screen.getByRole('option', { name: 'Environment' }));
  const key = dialog.getByLabelText('Key');
  fireEvent.change(key, { target: { value: 'A'.repeat(256) } });
  await user.type(dialog.getByLabelText('Value'), 'yes');
  await user.click(dialog.getByRole('button', { name: 'Create' }));

  expect(key).toHaveAccessibleDescription('Key must be at most 255 characters.');
  expect(post).not.toHaveBeenCalled();
});

it('preserves a variable value changed after the description editor opens', async () => {
  let attributes = { key: 'REGION', value: 'old-region', description: 'Old description', category: 'env', hcl: false, sensitive: false };
  vi.spyOn(apiClient, 'get').mockImplementation(path => {
    if (path === '/organizations/acme/workspaces/sample') {
      return Promise.resolve({ data: { id: 'ws-one', type: 'workspaces', attributes: { name: 'sample' } } });
    }
    if (path === '/workspaces/ws-one/vars') {
      return Promise.resolve({ data: [{ id: 'var-one', type: 'vars', attributes }] });
    }
    return Promise.resolve({ data: [] });
  });
  const patch = vi.spyOn(apiClient, 'patch').mockImplementation((_path, body) => {
    const request = body as { data: { attributes: Partial<typeof attributes> } };
    attributes = { ...attributes, ...request.data.attributes };
    return Promise.resolve({ data: { id: 'var-one', type: 'vars', attributes } });
  });
  renderWorkspace({ seedWorkspace: false, search: '?tab=variables' });
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Edit variable REGION' }));
  const description = screen.getByRole('textbox', { name: 'Description (optional)' });
  await user.clear(description);
  await user.type(description, 'New description');
  attributes = { ...attributes, value: 'new-region' };
  await user.click(screen.getByRole('button', { name: 'Update' }));

  await waitFor(() => { expect(patch).toHaveBeenCalledTimes(1); });
  expect(attributes).toMatchObject({ description: 'New description', value: 'new-region' });
  expect(await screen.findByText('new-region')).toBeVisible();
});

it('can turn an HCL variable into an empty environment variable in one edit', async () => {
  vi.spyOn(apiClient, 'get').mockImplementation(path => {
    if (path === '/organizations/acme/workspaces/sample') {
      return Promise.resolve({ data: { id: 'ws-one', type: 'workspaces', attributes: { name: 'sample' } } });
    }
    if (path === '/workspaces/ws-one/vars') {
      return Promise.resolve({ data: [{
        id: 'var-one', type: 'vars',
        attributes: { key: 'REGION', value: '"prod"', category: 'terraform', hcl: true, sensitive: false },
      }] });
    }
    return Promise.resolve({ data: [] });
  });
  const patch = vi.spyOn(apiClient, 'patch').mockResolvedValue({
    data: { id: 'var-one', type: 'vars', attributes: { key: 'REGION', value: '', category: 'env', hcl: false, sensitive: false } },
  });
  renderWorkspace({ seedWorkspace: false, search: '?tab=variables' });
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Edit variable REGION' }));
  await user.click(screen.getByRole('combobox', { name: 'Category' }));
  await user.click(screen.getByRole('option', { name: 'Environment' }));
  await user.clear(screen.getByRole('textbox', { name: 'Value' }));
  await user.click(screen.getByRole('button', { name: 'Update' }));

  expect(patch).toHaveBeenCalledExactlyOnceWith('/workspaces/ws-one/vars/var-one', {
    data: { id: 'var-one', type: 'vars', attributes: { category: 'env', value: '', hcl: false } },
  });
});

it('preserves HCL when switching from OpenTofu to Environment and back', async () => {
  let attributes = { key: 'REGIONS', value: '["a"]', category: 'terraform', hcl: true, sensitive: false };
  vi.spyOn(apiClient, 'get').mockImplementation(path => {
    if (path === '/organizations/acme/workspaces/sample') {
      return Promise.resolve({ data: { id: 'ws-one', type: 'workspaces', attributes: { name: 'sample' } } });
    }
    if (path === '/workspaces/ws-one/vars') {
      return Promise.resolve({ data: [{ id: 'var-one', type: 'vars', attributes }] });
    }
    return Promise.resolve({ data: [] });
  });
  const patch = vi.spyOn(apiClient, 'patch').mockImplementation((_path, body) => {
    const request = body as { data: { attributes: Partial<typeof attributes> } };
    attributes = { ...attributes, ...request.data.attributes };
    return Promise.resolve({ data: { id: 'var-one', type: 'vars', attributes } });
  });
  renderWorkspace({ seedWorkspace: false, search: '?tab=variables' });
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Edit variable REGIONS' }));
  const category = screen.getByRole('combobox', { name: 'Category' });
  const hcl = screen.getByRole('checkbox', { name: /Evaluate value as HCL/ });
  await user.click(category);
  await user.click(screen.getByRole('option', { name: 'Environment' }));
  expect(hcl).toBeDisabled();
  expect(hcl).not.toBeChecked();
  await user.click(category);
  await user.click(screen.getByRole('option', { name: 'OpenTofu' }));
  await user.click(screen.getByRole('button', { name: 'Update' }));

  await waitFor(() => { expect(patch).toHaveBeenCalledTimes(1); });
  expect(attributes).toMatchObject({ category: 'terraform', value: '["a"]', hcl: true });
});

it.each([[true, 'On'], [false, 'Off']])('shows a stored run-trigger auto-apply of %s', async (stored, label) => {
  vi.spyOn(apiClient, 'get').mockImplementation(path => {
    if (path === '/organizations/acme/workspaces/sample') {
      return Promise.resolve({ data: { id: 'ws-one', type: 'workspaces', attributes: { name: 'sample', 'auto-apply-run-trigger': stored } } });
    }
    return Promise.resolve({ data: [] });
  });
  renderWorkspace({ seedWorkspace: false });
  expect(await screen.findByText(`Auto-apply run triggers: ${label}`)).toBeInTheDocument();
});

it.each([
  ['a repository workspace a run trigger targets', 'conn-1', ['network'], true],
  ['a repository workspace without a run trigger', 'conn-1', [], false],
  ['a workspace without a repository', undefined, ['network'], false],
])('says on the empty run list that run triggers wait for a configuration: %s', async (_name, connection, sources, said) => {
  const read = vi.spyOn(apiClient, 'get').mockImplementation(path => {
    if (path === '/organizations/acme/workspaces/sample') {
      return Promise.resolve({ data: { id: 'ws-one', type: 'workspaces', attributes: {
        name: 'sample', ...(connection ? { 'vcs-connection-id': connection, 'vcs-repo': { identifier: 'acme/infra' } } : {}),
      } } });
    }
    if (path === '/workspaces/ws-one/run-triggers?filter%5Brun-trigger%5D%5Btype%5D=inbound') {
      return Promise.resolve({ data: sources.map(name => ({ id: `rt-${name}`, type: 'run-triggers', attributes: { 'sourceable-name': name } })) });
    }
    return Promise.resolve({ data: [] });
  });
  renderWorkspace({ seedWorkspace: false, search: '?tab=runs' });
  expect(await screen.findByText('No runs found.')).toBeInTheDocument();
  const notice = /An apply of network queues no run here until this workspace has a configuration/;
  if (said) {
    expect(await screen.findByText(notice)).toBeInTheDocument();
  } else {
    await waitFor(() => { expect(read.mock.calls.length).toBeGreaterThan(2); });
    expect(screen.queryByText(notice)).not.toBeInTheDocument();
    expect(screen.getByText('Create a run to get started.')).toBeInTheDocument();
  }
});

it('says who can confirm a saved plan when the caller cannot', async () => {
  vi.spyOn(apiClient, 'get').mockResolvedValue({ data: [], meta: { 'run-create-attributes': ['save-plan'] } });
  renderWorkspace({ permissions: { 'can-queue-run': true, 'can-queue-apply': false } });
  await userEvent.click(await screen.findByRole('button', { name: 'New run' }));
  expect(await screen.findByRole('button', { name: /^Save the plan for later/ })).toHaveTextContent('until someone with Apply permission confirms');
});

it('disables New run for a caller who cannot queue runs', async () => {
  vi.spyOn(apiClient, 'get').mockResolvedValue({ data: [] });
  renderWorkspace({ permissions: { 'can-queue-run': false, 'can-queue-apply': false } });
  const start = await screen.findByRole('button', { name: 'New run' });
  expect(start).toBeDisabled();
  expect(start).toHaveAccessibleDescription('Starting a run requires Plan permission on this workspace.');
});

it('tells a caller who can plan but not apply that the run waits, without Destroy', async () => {
  vi.spyOn(apiClient, 'get').mockResolvedValue({ data: [] });
  renderWorkspace({ permissions: { 'can-queue-run': true, 'can-queue-apply': false } });
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'New run' }));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByText('This run waits for someone who can apply runs.')).toBeInTheDocument();
  expect(dialog.queryByRole('button', { name: /^Destroy/ })).toBeNull();
});

it('keeps the full run dialog when the API sends no queue flags', async () => {
  vi.spyOn(apiClient, 'get').mockResolvedValue({ data: [] });
  renderWorkspace();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'New run' }));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.queryByText('This run waits for someone who can apply runs.')).toBeNull();
  expect(dialog.getByRole('button', { name: /^Destroy/ })).toBeInTheDocument();
});
