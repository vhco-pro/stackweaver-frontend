// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The SSO provider ID on the team forms, through the real teamsApi with only fetch replaced. The
// field exists only against an API that returns the attribute; against the release before it the
// forms send what they always have. The owners team takes no SSO mapping. A write the older API
// answers during an upgrade is noticed from its response, and an API refusal shows on the form.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import UsersSettings from './Users';

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

type Attributes = Record<string, unknown>;

function team(id: string, name: string, attributes: Attributes = {}) {
  return {
    id,
    type: 'teams',
    attributes: {
      name, visibility: 'secret', 'sso-team-id': null, 'users-count': 0,
      permissions: { 'can-update-visibility': true },
      ...attributes,
    },
  };
}

interface Sent {
  method: string;
  path: string;
  attributes: Attributes;
}

// serve answers the page's reads from teams and each write from write, and records the writes.
function serve(teams: ReturnType<typeof team>[], write: (sent: Sent) => { status: number; body: unknown }): Sent[] {
  const writes: Sent[] = [];
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
  vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
    const target = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const path = new URL(target, 'http://localhost').pathname;
    const method = init.method ?? 'GET';
    if (method === 'GET') {
      if (path.endsWith('/effective-permissions')) {
        return Promise.resolve(json({ data: { attributes: { 'org:manage-teams': true, 'org:access-secret-teams': true } } }));
      }
      return Promise.resolve(json({ data: path.endsWith('/teams') ? teams : [] }));
    }
    const body = JSON.parse(init.body as string) as { data: { attributes: Attributes } };
    const sent = { method, path, attributes: body.data.attributes };
    writes.push(sent);
    const answer = write(sent);
    return Promise.resolve(json(answer.body, answer.status));
  }));
  return writes;
}

async function openTeams() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/settings/users']}>
        <Routes>
          <Route path="/app/:orgName/settings/users" element={<UsersSettings />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  await user.click(await screen.findByRole('tab', { name: 'Teams' }));
  await screen.findByText('owners');
  return user;
}

const providerField = () => screen.queryByPlaceholderText('sso-provider-id');
const groupField = () => screen.queryByPlaceholderText('sso-team-id');

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('team forms against the API of this release', () => {
  const owners = team('t-owners', 'owners', { 'sso-provider-id': null });
  const devs = team('t-devs', 'devs', { 'sso-team-id': 'grp-devs', 'sso-provider-id': 'idp-1' });

  it('creates a team with both fields, also where the owners team is the only one', async () => {
    const writes = serve([owners], (sent) => ({ status: 201, body: { data: team('t-new', 'ops', { ...sent.attributes }) } }));
    const user = await openTeams();
    await user.click(screen.getByRole('button', { name: /Create Team/ }));
    await user.type(screen.getByPlaceholderText('engineering-team'), 'ops');
    await user.type(groupField()!, 'grp-ops');
    await user.type(providerField()!, 'idp-1');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Create Team' }));

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].method).toBe('POST');
    expect(writes[0].attributes).toMatchObject({ name: 'ops', 'sso-team-id': 'grp-ops', 'sso-provider-id': 'idp-1' });
  });

  it('sends the provider only when it changed, and "" to clear it or the group ID', async () => {
    const writes = serve([owners, devs], (sent) => ({ status: 200, body: { data: team('t-devs', 'devs', { 'sso-team-id': 'grp-devs', 'sso-provider-id': null, ...sent.attributes }) } }));
    const user = await openTeams();

    await user.click(screen.getByRole('button', { name: 'Edit team devs' }));
    expect(providerField()).toHaveValue('idp-1');
    await user.click(screen.getByRole('button', { name: 'Update team organization access' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect('sso-provider-id' in writes[0].attributes).toBe(false);
    expect('sso-team-id' in writes[0].attributes).toBe(false);

    await user.click(await screen.findByRole('button', { name: 'Edit team devs' }));
    await user.clear(providerField()!);
    await user.clear(groupField()!);
    await user.click(screen.getByRole('button', { name: 'Update team organization access' }));
    await waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1].attributes).toMatchObject({ 'sso-provider-id': '', 'sso-team-id': '' });
  });

  it('leaves a stored ID with surrounding spaces alone when the field is not touched', async () => {
    // Sync matches the stored string exactly, so an unrelated save must not rewrite it.
    const spaced = team('t-devs', 'devs', { 'sso-team-id': ' grp-devs ', 'sso-provider-id': ' idp-1 ' });
    const writes = serve([owners, spaced], () => ({ status: 200, body: { data: spaced } }));
    const user = await openTeams();
    await user.click(screen.getByRole('button', { name: 'Edit team devs' }));
    await user.click(screen.getByRole('button', { name: 'Update team organization access' }));

    await waitFor(() => expect(writes).toHaveLength(1));
    expect('sso-provider-id' in writes[0].attributes).toBe(false);
    expect('sso-team-id' in writes[0].attributes).toBe(false);
  });

  it('hides both fields for the owners team and sends neither, whatever it loaded', async () => {
    const mapped = team('t-owners', 'owners', { 'sso-team-id': 'legacy', 'sso-provider-id': 'idp-old' });
    const writes = serve([mapped], () => ({ status: 200, body: { data: mapped } }));
    const user = await openTeams();
    await user.click(screen.getByRole('button', { name: 'Edit team owners' }));

    expect(providerField()).toBeNull();
    expect(groupField()).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Update team organization access' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect('sso-provider-id' in writes[0].attributes).toBe(false);
    expect('sso-team-id' in writes[0].attributes).toBe(false);
  });

  it('shows the refusal of the API on the form', async () => {
    serve([owners, devs], () => ({ status: 422, body: { errors: [{ status: '422', title: 'Unprocessable Entity', detail: 'sso-provider-id must be at most 255 characters' }] } }));
    const user = await openTeams();
    await user.click(screen.getByRole('button', { name: 'Edit team devs' }));
    await user.type(providerField()!, 'x');
    await user.click(screen.getByRole('button', { name: 'Update team organization access' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('sso-provider-id must be at most 255 characters');
    expect(providerField()).toHaveValue('idp-1x');
  });

  it('shows a message when the team update error has no detail', async () => {
    serve([owners, devs], () => { throw new Error(''); });
    const user = await openTeams();
    await user.click(screen.getByRole('button', { name: 'Edit team devs' }));
    await user.type(providerField()!, 'x');
    await user.click(screen.getByRole('button', { name: 'Update team organization access' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not update team');
    expect(providerField()).toHaveValue('idp-1x');
  });
});

describe('team forms during an upgrade, when the older API answers a write', () => {
  const owners = team('t-owners', 'owners', { 'sso-provider-id': null });
  const devs = team('t-devs', 'devs', { 'sso-provider-id': null });
  // The older API stores what it knows and answers without the key.
  const older = (id: string, name: string) => (sent: Sent) => {
    const kept = { ...sent.attributes };
    delete kept['sso-provider-id'];
    return { status: sent.method === 'POST' ? 201 : 200, body: { data: team(id, name, kept) } };
  };

  it('keeps the edit open with the input and says the provider was not saved', async () => {
    const writes = serve([owners, devs], older('t-devs', 'devs'));
    const user = await openTeams();
    await user.click(screen.getByRole('button', { name: 'Edit team devs' }));
    await user.type(providerField()!, 'idp-1');
    await user.click(screen.getByRole('button', { name: 'Update team organization access' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('The SSO provider ID was not saved');
    expect(providerField()).toHaveValue('idp-1');
    await user.click(screen.getByRole('button', { name: 'Update team organization access' }));
    await waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1].method).toBe('PATCH');
    expect(writes[1].attributes['sso-provider-id']).toBe('idp-1');
  });

  it('after a create, edits the created team and saves the provider with one PATCH and no second create', async () => {
    const writes = serve([owners], older('t-new', 'ops'));
    const user = await openTeams();
    await user.click(screen.getByRole('button', { name: /Create Team/ }));
    await user.type(screen.getByPlaceholderText('engineering-team'), 'ops');
    await user.type(providerField()!, 'idp-1');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Create Team' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('The team was created, but its SSO provider ID was not saved');
    expect(providerField()).toHaveValue('idp-1');
    await user.click(screen.getByRole('button', { name: 'Update team organization access' }));
    await waitFor(() => expect(writes).toHaveLength(2));
    expect(writes.map((w) => w.method)).toEqual(['POST', 'PATCH']);
    expect(writes[1].path).toMatch(/\/teams\/t-new$/);
    expect(writes[1].attributes).toEqual({ 'sso-provider-id': 'idp-1' });
  });
});

describe('team forms against the API of the previous release', () => {
  const owners = team('t-owners', 'owners');
  const devs = team('t-devs', 'devs', { 'sso-team-id': 'grp-devs' });

  it('has no provider field and sends a cleared group ID as null, the owners team included', async () => {
    const writes = serve([owners, devs], (sent) => ({ status: sent.method === 'POST' ? 201 : 200, body: { data: team('t-devs', 'devs') } }));
    const user = await openTeams();

    await user.click(screen.getByRole('button', { name: /Create Team/ }));
    expect(providerField()).toBeNull();
    await user.type(screen.getByPlaceholderText('engineering-team'), 'ops');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Create Team' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].attributes['sso-team-id']).toBeNull();
    expect('sso-provider-id' in writes[0].attributes).toBe(false);

    await user.click(await screen.findByRole('button', { name: 'Edit team devs' }));
    expect(providerField()).toBeNull();
    await user.clear(groupField()!);
    await user.click(screen.getByRole('button', { name: 'Update team organization access' }));
    await waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1].attributes['sso-team-id']).toBeNull();
    expect('sso-provider-id' in writes[1].attributes).toBe(false);

    await user.click(await screen.findByRole('button', { name: 'Edit team owners' }));
    expect(groupField()).not.toBeNull();
  });
});
