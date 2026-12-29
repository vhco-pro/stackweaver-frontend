// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { afterEach, expect, it, vi } from 'vitest';
import { projectsApi, workspacesApi } from './client';

function mockResponses(...responses: unknown[]) {
  const mock = vi.fn<typeof fetch>();
  for (const body of responses) {
    mock.mockResolvedValueOnce(new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } }));
  }
  vi.stubGlobal('fetch', mock);
  return mock;
}

afterEach(() => vi.unstubAllGlobals());

function requestURL(input: unknown): URL {
  if (typeof input !== 'string') throw new Error('Expected the client to send a URL string');
  return new URL(input, 'http://localhost');
}

it('lists every page of projects the caller can administer', async () => {
  const fetch = mockResponses(
    { data: [{ id: 'one', type: 'projects', attributes: { name: 'Source' } }], meta: { pagination: { 'next-page': 2 } } },
    { data: [{ id: 'two', type: 'projects', attributes: { name: 'Destination' } }] },
  );
  expect((await projectsApi.listAdministered('team/org')).map(project => project.name)).toEqual(['Source', 'Destination']);
  for (const [index, [path]] of fetch.mock.calls.entries()) {
    const url = requestURL(path);
    expect(url.pathname).toMatch(/\/organizations\/team%2Forg\/projects$/);
    expect(url.searchParams.get('filter[permissions][update]')).toBe('true');
    expect(url.searchParams.get('page[number]')).toBe(String(index + 1));
  }
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('reads the preview and submits its workspace version with the project relationship', async () => {
  const attributes = {
    'source-project-id': 'source',
    'destination-project-id': 'destination',
    'workspace-version': 'source/2026-12-27T00:00:00Z',
    blockers: [{ code: 'pool', detail: 'Choose a different pool.' }],
    variables: [{ key: 'REGION', category: 'env', sensitive: false }],
  };
  const fetch = mockResponses(
    { data: { id: 'ws-1', type: 'workspace-project-moves', attributes } },
    { data: {
      id: 'ws-1', type: 'workspaces', attributes: { permissions: { 'can-move': true, 'can-update': false } },
      relationships: { project: { data: { type: 'projects', id: 'destination' } } },
    } },
  );
  const preview = await workspacesApi.previewProjectMove('ws-1', 'destination');
  expect(preview).toEqual(attributes);
  const previewURL = requestURL(fetch.mock.calls[0]?.[0]);
  expect(previewURL.pathname).toMatch(/\/workspaces\/ws-1\/project-move$/);
  expect(previewURL.searchParams.get('filter[project]')).toBe('destination');
  expect(fetch.mock.calls[0]?.[1]?.method).toBe('GET');

  const workspace = await workspacesApi.moveToProject('ws-1', preview);
  expect(workspace).toMatchObject({ id: 'ws-1', project_id: 'destination', permissions: { 'can-move': true, 'can-update': false } });
  const moveURL = requestURL(fetch.mock.calls[1]?.[0]);
  expect(moveURL.pathname).toMatch(/\/workspaces\/ws-1$/);
  expect(moveURL.searchParams.get('expected-workspace-version')).toBe(attributes['workspace-version']);
  const request = fetch.mock.calls[1]?.[1];
  expect(request?.method).toBe('PATCH');
  if (typeof request?.body !== 'string') throw new Error('Expected the client to send a JSON body');
  expect(JSON.parse(request.body)).toEqual({
    data: { type: 'workspaces', id: 'ws-1', relationships: { project: { data: { type: 'projects', id: 'destination' } } } },
  });
});
