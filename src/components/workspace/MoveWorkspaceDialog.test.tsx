// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { projectsApi, workspacesApi, type WorkspaceProjectMovePreview } from '@/api/client';
import { queryClient } from '@/lib/queryClient';
import { MoveWorkspaceDialog } from './MoveWorkspaceDialog';

vi.mock('@/api/client', () => ({
  projectsApi: { listAdministered: vi.fn() },
  workspacesApi: { previewProjectMove: vi.fn(), moveToProject: vi.fn() },
}));

const names = { lost: [], gained: [] };
const ready: WorkspaceProjectMovePreview = {
  'source-project-id': 'source',
  'destination-project-id': 'target',
  'workspace-version': 'source/2026-12-27T00:00:00Z',
  teams: [{ name: 'Platform', before: { runs: 'read' }, after: { runs: 'apply' } }],
  'project-keys': { before: { read: 1 }, after: {} },
  'variable-sets': { lost: ['Current settings'], gained: ['Target settings'] },
  'detached-variable-sets': ['Current settings'],
  variables: [{ key: 'REGION', category: 'env', sensitive: true }],
  'git-credentials': names,
  'git-credential-routes': [],
  settings: [{ name: 'engine-version', before: { value: '1.9.0', level: 'project' }, after: { value: '1.10.0', level: 'project' } }],
  identity: { 'subject-prefix': { before: 'old-subject', after: 'new-subject' }, 'project-claims': {}, 'platform-variables': {} },
  'inbound-triggers': ['network'],
  'outbound-triggers': [],
  tags: names,
  notifications: names,
  'change-request-recipients': names,
  blockers: [],
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(projectsApi.listAdministered).mockResolvedValue(
    [{ id: 'source', name: 'Source' }, { id: 'target', name: 'Target' }].map(project => ({
      ...project, organization_id: 'org', created_at: '', updated_at: '',
    })),
  );
  vi.mocked(workspacesApi.previewProjectMove).mockResolvedValue(ready);
  vi.mocked(workspacesApi.moveToProject).mockResolvedValue({
    id: 'ws-1', project_id: 'target', name: 'network', created_at: '', updated_at: '',
  });
});

async function selectTarget(client = new QueryClient()) {
  const onMoved = vi.fn();
  const onWorkspaceChanged = vi.fn();
  const onOpenChange = vi.fn();
  const user = userEvent.setup();
  const { unmount } = render(
    <QueryClientProvider client={client}>
      <MoveWorkspaceDialog orgName="org" workspaceId="ws-1" projectId="source"
        onOpenChange={onOpenChange} onMoved={onMoved} onWorkspaceChanged={onWorkspaceChanged} />
    </QueryClientProvider>,
  );
  const picker = await screen.findByRole('combobox', { name: 'Destination project' });
  await waitFor(() => { expect(picker).toBeEnabled(); });
  await user.click(picker);
  expect(screen.getByRole('option', { name: 'Source (current project)' })).toHaveAttribute('aria-disabled', 'true');
  await user.click(await screen.findByRole('option', { name: 'Target' }));
  return { user, onMoved, onWorkspaceChanged, onOpenChange, unmount, confirm: screen.getByRole('button', { name: 'Confirm move' }) };
}

it('shows provider lock mode and an unmatched engine version', async () => {
  vi.mocked(workspacesApi.previewProjectMove).mockResolvedValue({
    ...ready,
    settings: [
      { name: 'provider-lock-mode', before: { value: 'update', level: 'deployment' }, after: { value: 'readonly', level: 'project' } },
      { name: 'engine-version', before: { value: '1.9.0', level: 'project' }, after: { value: null, level: 'workspace' } },
    ],
  });
  await selectTarget();
  expect(await screen.findByText('Provider lock mode')).toBeInTheDocument();
  expect(screen.getByText('readonly (project)')).toBeInTheDocument();
  expect(screen.getByText('No enabled version matches')).toBeInTheDocument();
});

it('keeps confirmation disabled while loading the preview', async () => {
  vi.mocked(workspacesApi.previewProjectMove).mockImplementation(() => new Promise(() => {}));
  const { confirm } = await selectTarget();
  expect(screen.getByRole('status', { name: 'Loading preview' })).toBeInTheDocument();
  expect(confirm).toBeDisabled();
});

it('offers a retry when the preview fails', async () => {
  vi.mocked(workspacesApi.previewProjectMove).mockRejectedValueOnce(new Error('Preview unavailable'));
  const { user, confirm } = await selectTarget();
  expect(await screen.findByRole('alert')).toHaveTextContent('Preview unavailable');
  expect(confirm).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Retry preview' }));
  await waitFor(() => { expect(confirm).toBeEnabled(); });
});

it('shows blockers before the changes and refuses confirmation', async () => {
  vi.mocked(workspacesApi.previewProjectMove).mockResolvedValue({
    ...ready, blockers: [{ code: 'unfinished-work', detail: 'Finish the pending run first.' }],
  });
  const { confirm } = await selectTarget();
  expect(await screen.findByText('Finish the pending run first.')).toBeInTheDocument();
  expect(confirm).toBeDisabled();
  expect(workspacesApi.moveToProject).not.toHaveBeenCalled();
});

it('refreshes a blocked preview when the dialog is reopened', async () => {
  const client = new QueryClient({ defaultOptions: queryClient.getDefaultOptions() });
  vi.mocked(workspacesApi.previewProjectMove).mockResolvedValueOnce({
    ...ready, blockers: [{ code: 'pool-unavailable', detail: 'Select a different pool.' }],
  });
  const first = await selectTarget(client);
  expect(await screen.findByText('Select a different pool.')).toBeInTheDocument();
  expect(first.confirm).toBeDisabled();
  await first.user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(first.onOpenChange).toHaveBeenCalledWith(false);
  first.unmount();

  const reopened = await selectTarget(client);
  await waitFor(() => { expect(reopened.confirm).toBeEnabled(); });
  expect(workspacesApi.previewProjectMove).toHaveBeenCalledTimes(2);
  expect(screen.queryByText('Select a different pool.')).not.toBeInTheDocument();
});

it('refreshes the available destinations when the dialog is reopened', async () => {
  const client = new QueryClient({ defaultOptions: queryClient.getDefaultOptions() });
  const source = { id: 'source', name: 'Source', organization_id: 'org', created_at: '', updated_at: '' };
  vi.mocked(projectsApi.listAdministered).mockResolvedValueOnce([source]);
  const onOpenChange = vi.fn();
  const dialog = (
    <QueryClientProvider client={client}>
      <MoveWorkspaceDialog orgName="org" workspaceId="ws-1" projectId={source.id}
        onOpenChange={onOpenChange} onMoved={vi.fn()} onWorkspaceChanged={vi.fn()} />
    </QueryClientProvider>
  );
  const user = userEvent.setup();
  const first = render(dialog);
  const empty = 'No other projects you administer are available.';
  expect(await screen.findByText(empty)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onOpenChange).toHaveBeenCalledWith(false);
  first.unmount();

  render(dialog);
  expect(screen.getByRole('status', { name: 'Loading projects' })).toBeInTheDocument();
  expect(screen.queryByText(empty)).not.toBeInTheDocument();
  const picker = screen.getByRole('combobox', { name: 'Destination project' });
  await waitFor(() => { expect(picker).toBeEnabled(); });
  await user.click(picker);
  expect(await screen.findByRole('option', { name: 'Target' })).toBeVisible();
  expect(projectsApi.listAdministered).toHaveBeenCalledTimes(2);
});

it('labels effective pools, run images and identity bindings', async () => {
  const settings = [
    { name: 'execution-target', value: { mode: 'agent', 'pool-id': 'pool-id' }, label: 'Destination runners' },
    { name: 'run-image', value: 'image-id', label: 'Production image' },
    { name: 'identity-binding', value: 'binding-id', label: 'Production AWS role' },
  ].map(({ name, value, label }) => ({
    name, before: { value: null, level: '' }, after: { value, level: 'project', name: label },
  }));
  vi.mocked(workspacesApi.previewProjectMove).mockResolvedValue({ ...ready, settings });
  await selectTarget();

  expect(await screen.findByText('agent / Destination runners (project)')).toBeInTheDocument();
  expect(screen.getByText('Production image (project)')).toBeInTheDocument();
  expect(screen.getByText('Production AWS role (project)')).toBeInTheDocument();
});

it('shows the move refusal and reloads a stale preview', async () => {
  const refreshed = { ...ready, 'workspace-version': 'source/2026-12-27T00:01:00Z' };
  vi.mocked(workspacesApi.previewProjectMove).mockResolvedValueOnce(ready).mockResolvedValueOnce(refreshed);
  vi.mocked(workspacesApi.moveToProject).mockRejectedValueOnce(Object.assign(new Error('The workspace changed.'), { status: 409 }));
  const { user, confirm, onWorkspaceChanged } = await selectTarget();
  await waitFor(() => { expect(confirm).toBeEnabled(); });
  await user.click(confirm);
  expect(await screen.findByRole('alert')).toHaveTextContent('The workspace changed.');
  await waitFor(() => { expect(workspacesApi.previewProjectMove).toHaveBeenCalledTimes(2); });
  expect(onWorkspaceChanged).toHaveBeenCalledOnce();
  await waitFor(() => { expect(confirm).toBeEnabled(); });
  await user.click(confirm);
  expect(workspacesApi.moveToProject).toHaveBeenLastCalledWith('ws-1', refreshed);
});

it('shows the consequence sections and submits the ready preview', async () => {
  const { user, onMoved, onOpenChange, confirm } = await selectTarget();
  expect(await screen.findByText('Gained Target settings')).toBeInTheDocument();
  expect(screen.getByText('REGION', { exact: false })).toBeInTheDocument();
  expect(screen.getByText('network')).toBeInTheDocument();
  expect(screen.getByText('Platform')).toBeInTheDocument();
  expect(screen.getByText('new-subject')).toBeInTheDocument();
  await user.click(confirm);
  expect(workspacesApi.moveToProject).toHaveBeenCalledWith('ws-1', ready);
  await waitFor(() => { expect(onMoved).toHaveBeenCalledOnce(); });
  expect(onOpenChange).toHaveBeenCalledWith(false);
});
