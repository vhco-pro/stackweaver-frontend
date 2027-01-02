// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { afterEach, expect, it, vi } from 'vitest';
import { projectsApi, teamAccessApi, teamProjectAccessApi, teamsApi, teamWorkspaceAccessApi, workspacesApi } from './client';

function mockResponses(...bodies: unknown[]) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  for (const body of bodies) {
    fetch.mockResolvedValueOnce(body === undefined
      ? new Response(null, { status: 204 })
      : new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } }));
  }
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

afterEach(() => vi.unstubAllGlobals());

function requestPath(input: unknown) {
  if (typeof input !== 'string') throw new Error('Expected a URL string');
  return input;
}

function requestBody(body: unknown) {
  if (typeof body !== 'string') throw new Error('Expected a JSON body');
  return JSON.parse(body);
}

it('searches and pages the organization teams', async () => {
  const fetch = mockResponses({ data: [], meta: { pagination: { 'next-page': 3 } } });
  const result = await teamsApi.list('team/org', { q: 'net & ops', page: 2, pageSize: 100 });
  const url = new URL(requestPath(fetch.mock.calls[0]?.[0]), 'http://localhost');
  expect(url.pathname).toMatch(/\/organizations\/team%2Forg\/teams$/);
  expect(Object.fromEntries(url.searchParams)).toEqual({ q: 'net & ops', 'page[number]': '2', 'page[size]': '100' });
  expect(result.meta?.pagination?.['next-page']).toBe(3);
});

it.each(['workspaces', 'projects'] as const)('reads effective grants and the manage flag for %s', async scope => {
  const attributes = {
    'team-id': 'team-id', 'team-name': 'Operators',
    source: scope === 'workspaces' ? 'workspace' : 'project',
    'grant-id': 'grant', access: 'custom',
    ...(scope === 'workspaces'
      ? { permissions: { runs: 'apply', 'workspace-locking': false } }
      : { 'project-id': 'target', 'project-access': { 'variable-sets': 'write' }, 'workspace-access': { runs: 'apply' } }),
  };
  const fetch = mockResponses(
    { data: [{ id: 'grant', type: 'effective-team-access', attributes }] },
    { data: { id: 'target', type: scope, attributes: { permissions: { 'can-manage-team-access': true } } } },
  );
  expect(await teamAccessApi.list(scope, 'target')).toEqual([{ id: 'grant', ...attributes }]);
  expect(fetch.mock.calls[0]?.[0]).toMatch(new RegExp(`/${scope}/target/effective-team-access$`));
  expect((await (scope === 'workspaces' ? workspacesApi.getById('target') : projectsApi.getById('target'))).permissions)
    .toMatchObject({ 'can-manage-team-access': true });
});

it('reads nested workspace permissions and sends defaults only on create', async () => {
  const fetch = mockResponses({
    data: [{
      id: 'grant', type: 'team-workspaces',
      attributes: { access: 'custom', permissions: { runs: 'apply', 'workspace-locking': false } },
    }],
  }, {}, {}, undefined, {});
  const result = await teamWorkspaceAccessApi.list('target');
  expect(result.data[0]).toMatchObject({ access: 'custom', runs: 'apply', workspace_locking: false });
  await teamWorkspaceAccessApi.create('team', 'target', 'custom', { 'workspace-locking': true });
  await teamWorkspaceAccessApi.update('grant', undefined, { 'workspace-locking': false });
  await teamWorkspaceAccessApi.delete('grant');
  await teamWorkspaceAccessApi.update('grant', 'plan');
  expect(fetch.mock.calls.map(([url, request]) => [requestPath(url).split('/api/v2').at(-1), request?.method])).toEqual([
    ['/team-workspaces?filter[workspace][id]=target', 'GET'],
    ['/team-workspaces', 'POST'], ['/team-workspaces/grant', 'PATCH'], ['/team-workspaces/grant', 'DELETE'],
    ['/team-workspaces/grant', 'PATCH'],
  ]);
  expect(requestBody(fetch.mock.calls[1]?.[1]?.body)).toEqual({
    data: {
      type: 'team-workspaces',
      attributes: {
        access: 'custom', runs: 'read', variables: 'none', 'state-versions': 'none', 'sentinel-mocks': 'none',
        'workspace-locking': true, 'run-tasks': false,
      },
      relationships: { team: { data: { type: 'teams', id: 'team' } }, workspace: { data: { type: 'workspaces', id: 'target' } } },
    },
  });
  expect(requestBody(fetch.mock.calls[2]?.[1]?.body)).toEqual({
    data: { type: 'team-workspaces', id: 'grant', attributes: { 'workspace-locking': false } },
  });
  expect(requestBody(fetch.mock.calls[4]?.[1]?.body).data.attributes).toEqual({ access: 'plan' });
});

it('sends both blocks for custom project creates and only edited fields on a patch', async () => {
  const fetch = mockResponses({}, {}, undefined);
  await teamProjectAccessApi.create('team', 'target', 'custom', { 'workspace-access': { locking: true } });
  await teamProjectAccessApi.update('grant', undefined, { 'workspace-access': { locking: false } });
  await teamProjectAccessApi.delete('grant');
  expect(fetch.mock.calls.map(([url, request]) => [requestPath(url).split('/api/v2').at(-1), request?.method])).toEqual([
    ['/team-projects', 'POST'], ['/team-projects/grant', 'PATCH'], ['/team-projects/grant', 'DELETE'],
  ]);
  expect(requestBody(fetch.mock.calls[0]?.[1]?.body)).toEqual({
    data: {
      type: 'team-projects',
      attributes: {
        access: 'custom',
        'project-access': { settings: 'read', teams: 'none', 'variable-sets': 'none' },
        'workspace-access': {
          runs: 'read', variables: 'none', 'state-versions': 'none', 'sentinel-mocks': 'none',
          locking: true, 'run-tasks': false, create: false, move: false, delete: false,
        },
      },
      relationships: { team: { data: { type: 'teams', id: 'team' } }, project: { data: { type: 'projects', id: 'target' } } },
    },
  });
  expect(requestBody(fetch.mock.calls[1]?.[1]?.body)).toEqual({
    data: { type: 'team-projects', id: 'grant', attributes: { 'workspace-access': { locking: false } } },
  });
});

it('reads both custom project access blocks and preserves false permissions', async () => {
  mockResponses({
    data: [{
      id: 'grant', type: 'team-projects',
      attributes: {
        access: 'custom',
        'project-access': { settings: 'read', 'variable-sets': 'write' },
        'workspace-access': { runs: 'apply', locking: false, 'run-tasks': true },
      },
    }],
  });

  await expect(teamProjectAccessApi.list('target')).resolves.toMatchObject({
    data: [{
      id: 'grant', access: 'custom', project_settings: 'read', project_variable_sets: 'write',
      workspace_runs: 'apply', workspace_locking: false, workspace_run_tasks: true,
    }],
  });
});
