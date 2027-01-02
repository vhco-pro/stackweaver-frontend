// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// A team's SSO provider ID on the wire. The API of this release returns the key on every team,
// null when unset; the release before it returns no such key. The page tells the two apart by the
// key alone, so each projection must hand it on exactly as it came: absent stays absent, null stays
// null, a value stays the value. Requests name the attribute only when the caller sets it.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { teamsApi } from './client';

function teamResource(attributes: Record<string, unknown>) {
  return {
    id: 'team-1',
    type: 'teams',
    attributes: { name: 'devs', visibility: 'secret', 'sso-team-id': 'grp-devs', ...attributes },
  };
}

// The same team as the previous release, this release without a provider and with one answer it.
const previous = teamResource({});
const unset = teamResource({ 'sso-provider-id': null });
const set = teamResource({ 'sso-provider-id': 'idp-1' });

function respond(body: unknown, status = 200) {
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return () => {
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    return { url, method: init.method ?? 'GET', body: init.body ? (JSON.parse(init.body as string) as { data: { attributes: Record<string, unknown> } }) : undefined };
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('teamsApi and sso-provider-id', () => {
  it.each([
    ['the previous release', previous, false, undefined],
    ['this release, unset', unset, true, null],
    ['this release, set', set, true, 'idp-1'],
  ])('list keeps the key as %s returns it', async (_name, resource, present, value) => {
    respond({ data: [resource] });
    const { data } = await teamsApi.list('acme');
    expect('sso-provider-id' in data[0]).toBe(present);
    expect(data[0]['sso-provider-id']).toBe(value);
  });

  it.each([
    ['the previous release', previous, false, undefined],
    ['this release, unset', unset, true, null],
    ['this release, set', set, true, 'idp-1'],
  ])('get, create and update keep the key as %s returns it', async (_name, resource, present, value) => {
    respond({ data: resource });
    const got = await teamsApi.get('team-1');
    respond({ data: resource }, 201);
    const created = await teamsApi.create('acme', { name: 'devs' });
    respond({ data: resource });
    const updated = await teamsApi.update('team-1', { name: 'devs' });
    for (const team of [got, created, updated]) {
      expect('sso-provider-id' in team).toBe(present);
      expect(team['sso-provider-id']).toBe(value);
    }
  });

  it('create sends the provider only when the caller sets one', async () => {
    let sent = respond({ data: unset }, 201);
    await teamsApi.create('acme', { name: 'devs', 'sso-team-id': 'grp-devs' });
    expect('sso-provider-id' in sent().body!.data.attributes).toBe(false);

    sent = respond({ data: set }, 201);
    await teamsApi.create('acme', { name: 'devs', 'sso-provider-id': 'idp-1' });
    expect(sent().body!.data.attributes['sso-provider-id']).toBe('idp-1');
  });

  it('update sends the provider only when the caller sets it, an empty string to clear it', async () => {
    let sent = respond({ data: set });
    await teamsApi.update('team-1', { name: 'devs' });
    expect('sso-provider-id' in sent().body!.data.attributes).toBe(false);

    sent = respond({ data: unset });
    await teamsApi.update('team-1', { 'sso-provider-id': '' });
    expect(sent().body!.data.attributes).toEqual({ 'sso-provider-id': '' });

    sent = respond({ data: unset });
    await teamsApi.update('team-1', { 'sso-team-id': '' });
    expect(sent().body!.data.attributes).toEqual({ 'sso-team-id': '' });
  });
});

describe('teamsApi.listMembers', () => {
  it('returns everyone in the team, with and without an organization membership', async () => {
    const user = (id: string) => ({ id, type: 'users', attributes: { username: id, email: `${id}@example.com`, name: id } });
    const request = respond({
      data: teamResource({ 'users-count': 2 }),
      included: [
        {
          id: 'ou-ann', type: 'organization-memberships', attributes: { role: 'member' },
          relationships: { user: { data: { id: 'ann', type: 'users' } }, organization: { data: { id: 'acme', type: 'organizations' } } },
        },
        user('ann'),
        user('cleo'),
      ],
    });

    const { data, withoutMembership } = await teamsApi.listMembers('team-1');

    expect(request().url).toMatch(/\/teams\/team-1\?include=users,organization-memberships$/);
    expect(data).toMatchObject([{ id: 'ou-ann', user_id: 'ann', role: 'member', user: { email: 'ann@example.com', name: 'ann' } }]);
    expect(withoutMembership).toEqual([{ id: 'cleo', email: 'cleo@example.com', name: 'cleo' }]);
  });
});

describe('teamsApi.removeUsers', () => {
  it('names the people by their address', async () => {
    const request = respond(null);
    await teamsApi.removeUsers('team-1', ['cleo@example.com']);

    expect(request().url).toMatch(/\/teams\/team-1\/relationships\/users$/);
    expect(request().method).toBe('DELETE');
    expect(request().body).toEqual({ data: [{ type: 'users', id: 'cleo@example.com' }] });
  });
});
