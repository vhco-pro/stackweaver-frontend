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
