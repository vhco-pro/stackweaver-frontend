// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { projectsApi, workspacesApi } from '@/api/client';
import { WorkspaceTags } from '@/components/workspace/WorkspaceTags';
import { toast } from '@/lib/toast';
import { ProjectTags } from './ProjectTags';

vi.mock('@/api/client', () => ({
  projectsApi: { getTags: vi.fn(), setTags: vi.fn() },
  workspacesApi: { getTags: vi.fn(), setTags: vi.fn(), getEffectiveTags: vi.fn() },
}));
vi.mock('@/lib/toast', () => ({ toast: { error: vi.fn() } }));

beforeEach(() => {
  vi.resetAllMocks();
});

it('keeps tag replacement unavailable until existing tags can be read', async () => {
  vi.mocked(projectsApi.getTags)
    .mockRejectedValueOnce(new Error('Service unavailable'))
    .mockResolvedValue([{ key: 'env', value: 'prod' }]);
  vi.mocked(projectsApi.setTags).mockResolvedValue(undefined);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <ProjectTags projectId="prj-1" orgName="acme" />
    </QueryClientProvider>,
  );

  await waitFor(() => {
    expect(screen.queryByText(/Loading tags/)).not.toBeInTheDocument();
  });
  expect(screen.queryByRole('button', { name: 'Add tag' })).not.toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('Could not load tags');
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('button', { name: 'Remove tag env' })).toBeVisible();
  await user.type(screen.getByRole('textbox', { name: 'Tag key' }), 'region');
  await user.click(screen.getByRole('button', { name: 'Add tag' }));
  expect(projectsApi.setTags).toHaveBeenCalledWith('prj-1', [
    { key: 'env', value: 'prod' },
    { key: 'region', value: '' },
  ]);
});

it.each([
  { id: 'prj-1', api: projectsApi, editor: <ProjectTags projectId="prj-1" orgName="acme" /> },
  { id: 'ws-1', api: workspacesApi, editor: <WorkspaceTags workspaceId="ws-1" orgName="acme" /> },
])('waits for saved tags across remounts before replacing tags on $id', async ({ id, api, editor }) => {
  vi.mocked(workspacesApi.getEffectiveTags).mockResolvedValue([]);
  const env = { key: 'env', value: 'prod' };
  const region = { key: 'region', value: '' };
  let finishRefresh!: (tags: (typeof env)[]) => void;
  let finishSave!: (tags: (typeof env)[]) => void;
  const refresh = new Promise<(typeof env)[]>(resolve => { finishRefresh = resolve; });
  const save = new Promise<(typeof env)[]>(resolve => { finishSave = resolve; });
  vi.mocked(api.getTags)
    .mockResolvedValueOnce([env])
    .mockReturnValueOnce(refresh)
    .mockResolvedValue([region]);
  vi.mocked(api.setTags).mockReturnValueOnce(save).mockResolvedValue([region]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  const user = userEvent.setup();
  const renderEditor = () => render(
    <QueryClientProvider client={client}>
      {editor}
    </QueryClientProvider>,
  );

  const initial = renderEditor();
  await screen.findByRole('button', { name: 'Remove tag env' });
  await user.type(screen.getByRole('textbox', { name: 'Tag key' }), 'region');
  await user.click(screen.getByRole('button', { name: 'Add tag' }));
  expect(api.setTags).toHaveBeenNthCalledWith(1, id, [env, region]);
  initial.unmount();
  const duringSave = renderEditor();
  expect.soft(screen.getByRole('button', { name: 'Remove tag env' })).toBeDisabled();
  finishSave([env, region]);
  await waitFor(() => { expect(api.getTags).toHaveBeenCalledTimes(2); });
  duringSave.unmount();
  renderEditor();

  const remove = screen.getByRole('button', { name: 'Remove tag env' });
  expect.soft(remove).toBeDisabled();
  await user.click(remove);
  await user.type(screen.getByRole('textbox', { name: 'Tag key' }), 'zone{Enter}');
  expect.soft(screen.getByRole('button', { name: 'Add tag' })).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Add tag' }));
  expect(vi.mocked(api.setTags).mock.calls).toEqual([[id, [env, region]]]);

  finishRefresh([env, region]);
  expect(await screen.findByRole('button', { name: 'Remove tag region' })).toBeVisible();
  await waitFor(() => { expect(remove).toBeEnabled(); });
  await user.click(remove);
  expect(api.setTags).toHaveBeenNthCalledWith(2, id, [region]);
});

it('waits for stale tags to refresh before sending a replacement', async () => {
  const env = { key: 'env', value: 'prod' };
  const team = { key: 'team', value: 'infra' };
  let finishRefresh!: (tags: (typeof env)[]) => void;
  const refresh = new Promise<(typeof env)[]>(resolve => { finishRefresh = resolve; });
  vi.mocked(projectsApi.getTags).mockReturnValueOnce(refresh).mockResolvedValue([team]);
  vi.mocked(projectsApi.setTags).mockResolvedValue(undefined);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  client.setQueryData(['projectTags', 'prj-1'], [env], { updatedAt: Date.now() - 31_000 });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <ProjectTags projectId="prj-1" orgName="acme" />
    </QueryClientProvider>,
  );

  const remove = screen.getByRole('button', { name: 'Remove tag env' });
  expect.soft(remove).toBeDisabled();
  await user.click(remove);
  await user.type(screen.getByRole('textbox', { name: 'Tag key' }), 'zone{Enter}');
  expect.soft(screen.getByRole('button', { name: 'Add tag' })).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Add tag' }));
  expect(projectsApi.setTags).not.toHaveBeenCalled();

  finishRefresh([env, team]);
  expect(await screen.findByRole('button', { name: 'Remove tag team' })).toBeVisible();
  expect(remove).toBeEnabled();
  await user.click(remove);
  expect(projectsApi.setTags).toHaveBeenCalledExactlyOnceWith('prj-1', [team]);
});

it.each([true, false])('reloads project and inherited workspace tags when the save response arrives: %s', async (responseArrives) => {
  const env = { key: 'env', value: 'prod' };
  const region = { key: 'region', value: 'west' };
  vi.mocked(projectsApi.getTags).mockResolvedValueOnce([env]).mockResolvedValue([env, region]);
  vi.mocked(projectsApi.setTags).mockResolvedValue(undefined);
  if (!responseArrives) vi.mocked(projectsApi.setTags).mockRejectedValueOnce(new Error('Response lost'));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  const effectiveKey = ['workspaceEffectiveTags', 'ws-1'];
  client.setQueryData(effectiveKey, [env]);
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <ProjectTags projectId="prj-1" orgName="acme" />
    </QueryClientProvider>,
  );

  const remove = await screen.findByRole('button', { name: 'Remove tag env' });
  await user.type(screen.getByRole('textbox', { name: 'Tag key' }), region.key);
  await user.type(screen.getByRole('textbox', { name: 'Tag value' }), region.value);
  await user.click(screen.getByRole('button', { name: 'Add tag' }));
  if (!responseArrives) {
    await waitFor(() => { expect(toast.error).toHaveBeenCalledWith('Response lost'); });
    expect(screen.getByRole('textbox', { name: 'Tag key' })).toHaveValue(region.key);
  } else {
    await waitFor(() => { expect(screen.getByRole('textbox', { name: 'Tag key' })).toHaveValue(''); });
  }
  await waitFor(() => { expect(remove).toBeEnabled(); });
  expect.soft(await client.fetchQuery({ queryKey: effectiveKey, queryFn: () => [env, region] })).toEqual([env, region]);
  await user.click(remove);
  expect(projectsApi.setTags).toHaveBeenNthCalledWith(2, 'prj-1', [region]);
});
