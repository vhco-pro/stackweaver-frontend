// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { afterEach, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ProjectTags } from '@/components/project/ProjectTags';
import { toast } from '@/lib/toast';
import { stubJsonApiFetch } from '@/test/jsonapi-fetch';
import { WorkspaceTags } from './WorkspaceTags';

vi.mock('@/lib/toast', () => ({ toast: { error: vi.fn() } }));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

it.each([
  { path: '/workspaces/ws-1', editor: <WorkspaceTags orgName="acme" workspaceId="ws-1" /> },
  { path: '/projects/prj-1', editor: <ProjectTags orgName="acme" projectId="prj-1" /> },
])('retains the input when editing $path is refused', async ({ path, editor }) => {
  stubJsonApiFetch({
    [`GET ${path}/tag-bindings`]: { body: { data: [] } },
    'GET /workspaces/ws-1/effective-tag-bindings': { body: { data: [] } },
    [`PATCH ${path}`]: { status: 422, body: { errors: [{ detail: 'Tag value is too long' }] } },
  });
  const user = userEvent.setup();
  render(<QueryClientProvider client={new QueryClient()}>{editor}</QueryClientProvider>);
  await user.type(await screen.findByLabelText('Tag key'), 'region');
  await user.type(screen.getByLabelText('Tag value'), 'west');
  await user.click(screen.getByRole('button', { name: /add/i }));
  expect(screen.getByLabelText('Tag key')).toHaveValue('region');
  expect(screen.getByLabelText('Tag value')).toHaveValue('west');
  await waitFor(() => { expect(toast.error).toHaveBeenCalledWith('Tag value is too long'); });
});

it.each([
  { path: '/workspaces/ws-1', editor: <WorkspaceTags orgName="acme" workspaceId="ws-1" /> },
  { path: '/projects/prj-1', editor: <ProjectTags orgName="acme" projectId="prj-1" /> },
])('ignores Enter while a write to $path is pending', async ({ path, editor }) => {
  stubJsonApiFetch({
    [`GET ${path}/tag-bindings`]: { body: { data: [] } },
    'GET /workspaces/ws-1/effective-tag-bindings': { body: { data: [] } },
  });
  const read = globalThis.fetch;
  let finishWrite!: (response: Response) => void;
  const pending = new Promise<Response>(resolve => { finishWrite = resolve; });
  const writes = vi.fn(() => pending);
  vi.stubGlobal('fetch', (input: string, init?: RequestInit) =>
    init?.method === 'PATCH' ? writes() : read(input, init));
  const user = userEvent.setup();
  render(<QueryClientProvider client={new QueryClient()}>{editor}</QueryClientProvider>);
  const key = await screen.findByLabelText('Tag key');
  await user.type(key, 'region{Enter}');
  await waitFor(() => { expect(writes).toHaveBeenCalledTimes(1); });
  expect(screen.getByRole('button', { name: /add/i })).toBeDisabled();
  await user.clear(key);
  await user.type(key, 'environment{Enter}');
  expect(writes).toHaveBeenCalledTimes(1);
  finishWrite(Response.json({ data: [] }));
  await waitFor(() => { expect(screen.getByRole('button', { name: /add/i })).toBeEnabled(); });
  expect(key).toHaveValue('environment');
});

it.each([
  { path: '/workspaces/ws-1', editor: <WorkspaceTags orgName="acme" workspaceId="ws-1" /> },
  { path: '/projects/prj-1', editor: <ProjectTags orgName="acme" projectId="prj-1" /> },
])('keeps the whole draft when the key changes during a write to $path', async ({ path, editor }) => {
  stubJsonApiFetch({
    [`GET ${path}/tag-bindings`]: { body: { data: [] } },
    'GET /workspaces/ws-1/effective-tag-bindings': { body: { data: [] } },
  });
  const read = globalThis.fetch;
  let finishWrite!: (response: Response) => void;
  const pending = new Promise<Response>(resolve => { finishWrite = resolve; });
  vi.stubGlobal('fetch', (input: string, init?: RequestInit) =>
    init?.method === 'PATCH' ? pending : read(input, init));
  const user = userEvent.setup();
  render(<QueryClientProvider client={new QueryClient()}>{editor}</QueryClientProvider>);
  const key = await screen.findByLabelText('Tag key');
  const value = screen.getByLabelText('Tag value');
  const add = screen.getByRole('button', { name: /add/i });
  await user.type(key, 'env');
  await user.type(value, 'prod');
  await user.click(add);
  expect(add).toBeDisabled();
  await user.clear(key);
  await user.type(key, 'region');
  finishWrite(Response.json({ data: [] }));
  await waitFor(() => { expect(add).toBeEnabled(); });
  expect(key).toHaveValue('region');
  expect(value).toHaveValue('prod');
});

it('keeps a newly added tag when the user removes another tag', async () => {
  const binding = (key: string) => ({ type: 'tag-bindings', attributes: { key, value: '' } });
  let stored = [binding('old')];
  let finishWrite = () => {};
  const firstWrite = new Promise<void>(resolve => { finishWrite = resolve; });
  let finishRefresh = () => {};
  const firstRefresh = new Promise<void>(resolve => { finishRefresh = resolve; });
  let finishEffectiveRefresh = () => {};
  const effectiveRefresh = new Promise<void>(resolve => { finishEffectiveRefresh = resolve; });
  let writes = 0;
  const refreshes = new Set<string>();
  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      if (typeof init.body !== 'string') throw new Error('Expected a JSON body');
      const body = JSON.parse(init.body) as { data: { relationships: { 'tag-bindings': { data: typeof stored } } } };
      expect(input).toMatch(/\/workspaces\/ws-1$/);
      writes++;
      if (writes === 1) {
        await firstWrite;
      }
      stored = body.data.relationships['tag-bindings'].data;
      return Response.json({ data: { type: 'workspaces', id: 'ws-1', attributes: {} } });
    } else if (stored.some(tag => tag.attributes.key === 'new')) {
      refreshes.add(input);
      await (input.endsWith('/effective-tag-bindings') ? effectiveRefresh : firstRefresh);
    }
    return Response.json({ data: stored });
  });
  vi.stubGlobal('fetch', fetchMock);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <WorkspaceTags workspaceId="ws-1" orgName="example" />
    </QueryClientProvider>,
  );

  const remove = await screen.findByRole('button', { name: 'Remove tag old' });
  const key = screen.getByRole('textbox', { name: 'Tag key' });
  await user.type(key, 'new');
  await user.click(screen.getByRole('button', { name: 'Add tag' }));
  try {
    await waitFor(() => { expect(writes).toBe(1); });
    await user.click(remove);
    expect(writes).toBe(1);
    await user.clear(key);
    await user.type(key, 'another{Enter}');
    expect(writes).toBe(1);

    finishWrite();
    await waitFor(() => { expect(refreshes.size).toBe(2); });
    finishRefresh();
    await waitFor(() => { expect(client.isFetching({ queryKey: ['workspaceTags', 'ws-1'] })).toBe(0); });
    expect(remove).toBeDisabled();
    await user.click(remove);
    expect(writes).toBe(1);
  } finally {
    finishWrite();
    finishRefresh();
    finishEffectiveRefresh();
  }

  await screen.findByRole('button', { name: 'Remove tag new' });
  await waitFor(() => { expect(remove).toBeEnabled(); });
  await user.click(remove);
  await waitFor(() => { expect(screen.queryByRole('button', { name: 'Remove tag old' })).not.toBeInTheDocument(); });
  expect(stored).toEqual([binding('new')]);
});

it('keeps the saved tags after the tag refresh exhausts its retry', async () => {
  const binding = (key: string) => ({ type: 'tag-bindings', attributes: { key, value: '' } });
  let stored = [binding('old')];
  let writes = 0;
  let failedReads = 0;
  let readAvailable = false;
  vi.stubGlobal('fetch', vi.fn((input: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      if (typeof init.body !== 'string') throw new Error('Expected a JSON body');
      const body = JSON.parse(init.body) as { data: { relationships: { 'tag-bindings': { data: typeof stored } } } };
      expect(input).toMatch(/\/workspaces\/ws-1$/);
      stored = body.data.relationships['tag-bindings'].data;
      writes++;
      return Promise.resolve(Response.json({ data: { type: 'workspaces', id: 'ws-1', attributes: {} } }));
    } else if (writes === 1 && !readAvailable && input.endsWith('/tag-bindings')) {
      failedReads++;
      return Promise.resolve(Response.json({ errors: [{ detail: 'Tag list is unavailable' }] }, { status: 503 }));
    }
    return Promise.resolve(Response.json({ data: stored }));
  }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: 1, retryDelay: 0 } } });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <WorkspaceTags workspaceId="ws-1" orgName="example" />
    </QueryClientProvider>,
  );

  const remove = await screen.findByRole('button', { name: 'Remove tag old' });
  const key = screen.getByRole('textbox', { name: 'Tag key' });
  const add = screen.getByRole('button', { name: 'Add tag' });
  await user.type(key, 'new');
  await user.click(add);
  expect(await screen.findByText('Could not load tags')).toBeVisible();
  expect(failedReads).toBe(2);
  expect(screen.getByRole('button', { name: 'Remove tag new' })).toBeVisible();
  expect(remove).toBeDisabled();
  await user.click(remove);
  await user.clear(key);
  await user.type(key, 'another{Enter}');
  expect(add).toBeDisabled();
  expect(writes).toBe(1);

  readAvailable = true;
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => { expect(remove).toBeEnabled(); });
  await user.click(remove);
  await waitFor(() => { expect(writes).toBe(2); });
  expect(stored).toEqual([binding('new')]);
});
