// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The API behind the welcome page, for component tests: it keeps the state the real one keeps and
// refuses what the real one refuses, so a page that skips a request or sends a stale one shows it.

import { vi } from 'vitest';
import { apiClient } from '@/api/client';
import type { WelcomeStep, WelcomeTool, WelcomeVariant } from '@/api/welcome';

export const statusError = (status: number, message = `HTTP ${status}`) => Object.assign(new Error(message), { status });

export interface WelcomeServer {
  mayCreate: boolean;
  variant: WelcomeVariant;
  started: boolean;
  tools: WelcomeTool[];
  step: WelcomeStep;
  organization: string | null;
  memberOf: string[];
  taken: string[];
  invitations: { id: string; organization: string }[];
  connections: { id: string; provider: string; account: string }[];
  invited: string[];
  /** Every write, as `METHOD path`, with what it carried. */
  writes: { route: string; attributes: Record<string, unknown>; organization?: string }[];
  /** Routes that fail, with the status each answers. */
  failing: Record<string, number>;
}

interface Body { data?: { attributes?: Record<string, unknown>; relationships?: { organization?: { data: { id: string } } } } }

export function serveWelcome(initial: Partial<WelcomeServer> = {}): WelcomeServer {
  const server: WelcomeServer = {
    mayCreate: true, variant: 'combined', started: false, tools: [], step: 'name', organization: null, memberOf: [], taken: [],
    invitations: [], connections: [], invited: [], writes: [], failing: {}, ...initial,
  };
  const state = () => ({ data: {
    id: 'user-ada', type: 'account-welcomes',
    attributes: {
      active: server.memberOf.length === 0 || (server.organization !== null && server.step !== 'done'),
      variant: server.started ? server.variant : null, step: server.started ? server.step : null, tools: server.tools,
    },
    relationships: { organization: { data: server.organization ? { type: 'organizations', id: server.organization } : null } },
  } });
  const list = (data: unknown[], meta = {}) => ({ data, meta: { pagination: { 'current-page': 1, 'total-pages': 1, 'total-count': data.length }, ...meta } });

  const answer = (method: string, endpoint: string, body: Body = {}): unknown => {
    const [path, query] = endpoint.split('?');
    const route = `${method} ${path}`;
    const attributes = body.data?.attributes ?? {};
    const organization = body.data?.relationships?.organization?.data.id;
    if (method !== 'GET') server.writes.push({ route, attributes, ...(organization && { organization }) });
    if (server.failing[route]) throw statusError(server.failing[route]);

    switch (route) {
      case 'GET /account/details':
        return { data: { id: 'user-ada', type: 'users', attributes: { email: 'ada@example.com', permissions: { 'can-create-organizations': server.mayCreate } } } };
      case 'GET /account/welcome': return state();
      case 'POST /account/welcome':
        if (!server.mayCreate) throw statusError(403);
        if (server.memberOf.length > 0 && !server.organization) throw statusError(409);
        server.started = true;
        return state();
      case 'PATCH /account/welcome':
        if (attributes.tools) server.tools = attributes.tools as WelcomeTool[];
        if (attributes.step) {
          if (organization !== server.organization || server.step === 'done') throw statusError(409);
          server.step = attributes.step as WelcomeStep;
        }
        return state();
      case 'GET /account/organization-name-check':
        return { data: { attributes: { available: !server.taken.includes((new URLSearchParams(query).get('name') ?? '').toLowerCase()) } } };
      case 'GET /account/organization-invitations':
        return list(server.invitations.map((invitation) => ({
          id: invitation.id, type: 'organization-invitations',
          attributes: { 'organization-name': invitation.organization, 'created-at': '2026-12-22T09:30:00Z' },
        })));
      case 'POST /organizations': {
        const name = String(attributes.name);
        if (server.taken.includes(name.toLowerCase())) throw statusError(409);
        Object.assign(server, { organization: name, step: 'git', memberOf: [...server.memberOf, name] });
        return { data: { id: name, type: 'organizations', attributes: { name } } };
      }
    }
    const invitation = /^POST \/account\/organization-invitations\/([^/]+)\/actions\/(accept|decline)$/.exec(route);
    if (invitation) {
      const found = server.invitations.find(({ id }) => id === invitation[1]);
      if (!found) throw statusError(404);
      server.invitations = server.invitations.filter((entry) => entry !== found);
      if (invitation[2] === 'accept') server.memberOf.push(found.organization);
      return {};
    }
    if (/^GET \/organizations\/[^/]+\/vcs-connections$/.test(route)) {
      return list(server.connections.map(({ id, provider, account }) => ({ id, type: 'vcs-connections', attributes: { provider, account_name: account } })), { 'supported-providers': ['git'] });
    }
    if (/^GET \/organizations\/[^/]+\/organization-memberships$/.test(route)) {
      return {
        ...list(server.invited.map((_email, index) => ({
          id: `ou-${index}`, type: 'organization-memberships', attributes: { status: 'invited' }, relationships: { user: { data: { type: 'users', id: `user-${index}` } } },
        }))),
        included: server.invited.map((email, index) => ({ id: `user-${index}`, type: 'users', attributes: { email } })),
      };
    }
    if (/^POST \/organizations\/[^/]+\/organization-memberships$/.test(route)) {
      server.invited.push(String(attributes.email));
      return { data: { id: 'ou-new', type: 'organization-memberships', attributes: {} } };
    }
    throw statusError(404, `The test API has no ${route}`);
  };

  const reply = (method: string) => (endpoint: string, body?: unknown) => {
    // eslint-disable-next-line @typescript-eslint/require-await -- a refusal has to reject, not throw
    const run = async () => answer(method, endpoint, body as Body);
    return run();
  };
  vi.spyOn(apiClient, 'get').mockImplementation(reply('GET'));
  vi.spyOn(apiClient, 'post').mockImplementation(reply('POST'));
  vi.spyOn(apiClient, 'patch').mockImplementation(reply('PATCH'));
  return server;
}
