// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { afterEach, expect, it, vi } from 'vitest';
import { requestsTo, stubJsonApiFetch } from '@/test/jsonapi-fetch';
import {
  agentPoolsApi, changeRequestsApi, organizationMembershipsApi, projectsApi, registryApi,
  runnersApi, teamsApi, workspacesApi,
} from './client';

afterEach(() => { vi.unstubAllGlobals(); });

const organization = '/organizations/acme';
const pagedLists: Array<[path: string, type: string, read: () => Promise<{ id: string }[]>, filter?: string]> = [
  [`${organization}/projects`, 'projects', async () => (await projectsApi.list('acme')).data],
  [`${organization}/workspaces`, 'workspaces', async () => (await workspacesApi.list('acme')).data],
  [`${organization}/organization-memberships`, 'organization-memberships', async () => (await organizationMembershipsApi.list('acme')).data],
  [`${organization}/teams`, 'teams', async () => (await teamsApi.list('acme')).data],
  [`${organization}/agent-pools`, 'agent-pools', async () => (await agentPoolsApi.list('acme')).data],
  [`${organization}/runners`, 'runners', async () => (await runnersApi.list('acme', { agentPoolId: 'pool' })).data, 'filter[agent_pool_id]'],
  [`${organization}/registry/modules`, 'registry-modules', () => registryApi.modules.list('acme')],
  [`${organization}/change-requests`, 'change-requests', () => changeRequestsApi.listByOrg('acme')],
  ['/workspaces/ws-1/change-requests', 'change-requests', () => changeRequestsApi.list('ws-1', true), 'filter[archived]'],
];

it.each(pagedLists)('reads both pages of %s', async (path, type, list, filter) => {
  const route = `GET ${path}`;
  const sent = stubJsonApiFetch({
    [route]: (_body, query) => {
      const first = query.get('page[number]') !== '2';
      if (filter) expect(query.get(filter)).toBe(filter === 'filter[archived]' ? 'true' : 'pool');
      return { body: {
        data: [{ id: first ? 'first' : 'second', type, attributes: { name: 'row' } }],
        meta: { pagination: {
          'current-page': first ? 1 : 2, 'page-size': 1, 'prev-page': first ? null : 1,
          'next-page': first ? 2 : null, 'total-pages': 2, 'total-count': 2,
        } },
      } };
    },
  });
  const result = await list();
  expect(result.map(row => row.id)).toEqual(['first', 'second']);
  expect(requestsTo(sent(), route)).toHaveLength(2);
});

it('keeps the users included with later pages of memberships', async () => {
  stubJsonApiFetch({
    [`GET ${organization}/organization-memberships`]: (_body, query) => {
      const first = query.get('page[number]') !== '2';
      const id = first ? 'one' : 'two';
      return { body: {
        data: [{
          id, type: 'organization-memberships', attributes: {},
          relationships: { user: { data: { id, type: 'users' } } },
        }],
        included: [{ id, type: 'users', attributes: { email: `${id}@example.test` } }],
        meta: { pagination: { 'next-page': first ? 2 : null } },
      } };
    },
  });
  const { data } = await organizationMembershipsApi.list('acme');
  expect(data.map(row => row.user?.email)).toEqual(['one@example.test', 'two@example.test']);
});
