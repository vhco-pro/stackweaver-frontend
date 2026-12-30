// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { afterEach, expect, it, vi } from 'vitest';
import { agentPoolsApi, changeRequestsApi, organizationMembershipsApi, projectsApi, registryApi, runnersApi, runTasksApi, teamsApi, workspacesApi } from './client';

afterEach(() => { vi.unstubAllGlobals(); });

function servePages(path: string, type = 'rows') {
  return vi.stubGlobal('fetch', vi.fn((href: string) => {
    const url = new URL(href);
    expect(url.pathname).toBe(`/api/v2${path}`);
    const page = Number(url.searchParams.get('page[number]') ?? 1);
    const id = `row-${page}`;
    return Promise.resolve(new Response(JSON.stringify({
      data: [{
        type, id, attributes: { name: id },
        relationships: { user: { data: { type: 'users', id: `user-${page}` } } },
      }],
      included: [{ type: 'users', id: `user-${page}`, attributes: { email: `${id}@example.com` } }],
      meta: { pagination: { 'current-page': page, 'next-page': page === 1 ? 2 : null, 'total-count': 2 } },
    }), { headers: { 'Content-Type': 'application/json' } }));
  }));
}

it.each<[string, () => Promise<{ data: { id: string }[] } | { id: string }[]>]>([
  ['/organizations/acme/projects', () => projectsApi.list('acme')],
  ['/organizations/acme/workspaces', () => workspacesApi.list('acme')],
  ['/organizations/acme/teams', () => teamsApi.list('acme')],
  ['/organizations/acme/agent-pools', () => agentPoolsApi.list('acme')],
  ['/organizations/acme/runners', () => runnersApi.list('acme', { agentPoolId: 'pool-1' })],
  ['/organizations/acme/registry/modules', () => registryApi.modules.list('acme')],
  ['/organizations/acme/change-requests', () => changeRequestsApi.listByOrg('acme')],
  ['/workspaces/ws-1/change-requests', () => changeRequestsApi.list('ws-1', true)],
  ['/task-results/tr-1/outcomes', () => runTasksApi.listOutcomes('tr-1')],
])('reads both pages of %s', async (path, list) => {
  servePages(path);
  const result = await list();
  const rows = Array.isArray(result) ? result : result.data;
  expect(rows.map(({ id }) => id)).toEqual(['row-1', 'row-2']);
});

it('resolves included users from the page that contains each membership', async () => {
  servePages('/organizations/acme/organization-memberships', 'organization-memberships');
  const result = await organizationMembershipsApi.list('acme');
  expect(result.data.map((membership) => membership.user?.email)).toEqual(['row-1@example.com', 'row-2@example.com']);
});
