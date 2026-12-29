// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import accessLevels from '@/lib/teamAccessLevels.json';
import { TeamAccessSection } from './TeamAccessSection';

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ session: { id: 'session-id', user: { id: 'session-id' } } }) }));

afterEach(() => vi.unstubAllGlobals());

const workspaceGrant = {
  'team-id': 'operations', 'team-name': 'Operations', 'grant-id': 'grant',
  access: 'custom', source: 'workspace',
  permissions: { runs: 'apply', 'workspace-locking': false, 'sentinel-mocks': 'read' },
};
const projectGrant = {
  'team-id': 'operations', 'team-name': 'Operations', 'grant-id': 'grant',
  access: 'custom', source: 'project', 'project-id': 'project',
  'project-access': { 'variable-sets': 'none' },
  'workspace-access': { runs: 'apply', locking: false },
};
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}
function grants(...rows: object[]) {
  return json({ data: rows.map((attributes, id) => ({ id: String(id), type: 'effective-team-access', attributes })) });
}
function show(scope: 'workspaces' | 'projects', canManage = true, refreshTarget = vi.fn<() => Promise<unknown>>().mockResolvedValue(null)) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <TeamAccessSection scope={scope} id="target" org="acme" canManage={canManage} refreshTarget={refreshTarget} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return refreshTarget;
}
async function openEdit(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Actions for Operations' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Edit' }));
  return screen.getByRole('dialog', { name: 'Edit team access' });
}

it('explains what fixed Plan can do and read as the API rolls out', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(grants(workspaceGrant)));
  show('workspaces');
  const dialog = within(await openEdit(userEvent.setup()));
  expect(dialog.getByText('View the workspace and its runs, variables, and state. Also queues plans, which can read the workspace\'s credentials.')).toBeVisible();
});

it.each(['workspaces', 'projects'] as const)('uses the entries and patches only changed custom values for %s', async scope => {
  const grant = scope === 'workspaces' ? workspaceGrant : projectGrant;
  const stored = structuredClone(grant);
  const patches: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn<typeof fetch>((_, init) => {
    if (init?.method !== 'PATCH') return Promise.resolve(grants(stored));
    if (typeof init.body !== 'string') throw new Error('Expected a JSON patch');
    const { data: { attributes } } = JSON.parse(init.body);
    patches.push(attributes);
    if ('permissions' in stored) Object.assign(stored.permissions, attributes);
    else Object.assign(stored['workspace-access'], attributes['workspace-access']);
    return Promise.resolve(json({}));
  }));
  const user = userEvent.setup();
  const refresh = show(scope);
  const dialog = within(await openEdit(user));
  const offered = accessLevels[scope];
  const level = within(dialog.getByRole('radiogroup', { name: 'Access level' }));
  expect(level.getAllByRole('radio').map(option => option.getAttribute('value'))).toEqual(offered.levels.map(entry => entry.value));
  for (const entry of offered.levels) expect(level.getByText(entry.description)).toBeVisible();
  const groups: Record<string, { description: string }[]>[] = Object.values(offered.custom);
  for (const fields of groups) {
    for (const entries of Object.values(fields)) {
      for (const entry of entries) expect(dialog.getByText(entry.description)).toBeVisible();
    }
  }

  const rolloutLabel = "apply (whoever can plan can read the workspace's variables, credentials and state)";
  expect(dialog.getByText(rolloutLabel)).toBeVisible();
  const locking = within(dialog.getByRole('radiogroup', { name: 'Workspace locking' }));
  await user.click(locking.getByRole('radio', { name: 'Allowed' }));
  await user.click(dialog.getByRole('button', { name: 'Save' }));
  await waitFor(() => { expect(refresh).toHaveBeenCalledTimes(1); });
  expect(patches).toEqual([scope === 'workspaces' ? { 'workspace-locking': true } : { 'workspace-access': { locking: true } }]);

  const reopened = within(await openEdit(user));
  expect(reopened.getByText(rolloutLabel)).toBeVisible();
  await user.click(within(reopened.getByRole('radiogroup', { name: 'Runs' })).getByRole('radio', { name: 'Read' }));
  await user.click(reopened.getByRole('button', { name: 'Save' }));
  await waitFor(() => { expect(refresh).toHaveBeenCalledTimes(2); });
  expect(patches[1]).toEqual(scope === 'workspaces' ? { runs: 'read' } : { 'workspace-access': { runs: 'read' } });
});

it.each(['workspaces', 'projects'] as const)('explains stored runs Plan on %s during rollout', async scope => {
  const grant = scope === 'workspaces'
    ? { ...workspaceGrant, permissions: { ...workspaceGrant.permissions, runs: 'plan' } }
    : { ...projectGrant, 'workspace-access': { ...projectGrant['workspace-access'], runs: 'plan' } };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(grants(grant)));
  show(scope);
  const label = "plan (whoever can plan can read the workspace's variables, credentials and state)";
  const table = within(await screen.findByRole('region', { name: 'Granted here' }));
  expect(await table.findByText(label, { exact: false })).toBeVisible();
  const dialog = within(await openEdit(userEvent.setup()));
  expect(dialog.getByText(label)).toBeVisible();
});

it.each(['workspaces', 'projects'] as const)('shows that stored variables write allows reads for %s', async scope => {
  const grant = scope === 'workspaces'
    ? { ...workspaceGrant, permissions: { ...workspaceGrant.permissions, variables: 'write' } }
    : { ...projectGrant, 'workspace-access': { ...projectGrant['workspace-access'], variables: 'write' } };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(grants(grant)));
  show(scope);
  const table = within(await screen.findByRole('region', { name: 'Granted here' }));
  expect.soft(await table.findByText('Operations')).toBeVisible();
  expect.soft(table.queryByText(/variables: write \(stored, works as read\)/)).toBeVisible();
  const dialog = within(await openEdit(userEvent.setup()));
  expect(dialog.getByText('write (stored, works as read)')).toBeVisible();
});

it.each(['manage', 'read'] as const)('shows the effect of stored project teams %s', async teams => {
  const grant = { ...projectGrant, 'project-access': { ...projectGrant['project-access'], teams } };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(grants(grant)));
  show('projects');
  const table = within(await screen.findByRole('region', { name: 'Granted here' }));
  await table.findByText('Operations');
  const label = teams === 'manage'
    ? "Teams manage (with organization team management, can manage this project's team access)"
    : 'Teams read (stored, no effect)';
  if (teams === 'manage') expect.soft(table.queryByText(label, { exact: false })).toBeVisible();
  const dialog = within(await openEdit(userEvent.setup()));
  expect(dialog.getByText(label)).toBeVisible();
});

it('shows readers both lists with the grant sources and without management controls', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(grants(workspaceGrant,
    { ...projectGrant, 'grant-id': undefined, 'team-name': 'Project reviewers' },
    { 'team-id': 'owners', 'team-name': 'owners', source: 'organization', 'organization-access': {} },
  )));
  show('workspaces', false);
  expect(within(await screen.findByRole('region', { name: 'Granted here' })).getByText('Operations')).toBeVisible();
  const inherited = within(screen.getByRole('region', { name: 'Also applies' }));
  expect(inherited.getByText('Project reviewers')).toBeVisible();
  expect(inherited.getByRole('link', { name: 'Project' })).toHaveAttribute('href', expect.stringContaining('#team-access'));
  expect(inherited.getByRole('link', { name: 'owners' })).toHaveAttribute('href', '/app/acme/settings/teams/owners');
  expect(screen.queryByRole('button', { name: 'Add team' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Actions for Operations' })).not.toBeInTheDocument();
});

it('keeps form input after a refusal and refreshes the list on conflict or deletion', async () => {
  let reads = 0;
  let writes = 0;
  vi.stubGlobal('fetch', vi.fn<typeof fetch>((_, init) => {
    if (init?.method !== 'PATCH') {
      reads += 1;
      return Promise.resolve(writes === 3 ? grants() : grants(projectGrant));
    }
    writes += 1;
    const status = [403, 409, 404][writes - 1];
    return Promise.resolve(json({ errors: [{ detail: ['Outside the grant cap', 'Grant already exists', 'Grant not found'][writes - 1] }] }, status));
  }));
  const user = userEvent.setup();
  show('projects');
  const dialog = within(await openEdit(user));
  await user.click(within(dialog.getByRole('radiogroup', { name: 'Access level' })).getByRole('radio', { name: 'Write' }));
  const save = dialog.getByRole('button', { name: 'Save' });
  await user.click(save);
  expect(await dialog.findByRole('alert')).toHaveTextContent('Outside the grant cap');
  expect(dialog.getByRole('radio', { name: 'Write' })).toBeChecked();
  await user.click(save);
  expect(await dialog.findByRole('alert')).toHaveTextContent('Grant already exists');
  await waitFor(() => { expect(reads).toBe(2); });
  await user.click(save);
  expect(await screen.findByText('No direct team access')).toBeVisible();
  expect(screen.getByRole('alert')).toHaveTextContent('Grant not found');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('shows loading and retries an unreadable list', async () => {
  let respond: (response: Response) => void = () => {};
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockReturnValueOnce(new Promise<Response>(resolve => { respond = resolve; }))
    .mockResolvedValueOnce(grants());
  vi.stubGlobal('fetch', fetch);
  const user = userEvent.setup();
  show('projects', false);
  expect(screen.getByLabelText('Loading team access')).toBeVisible();
  respond(json({ errors: [{ detail: 'Unavailable' }] }, 403));
  await user.click(await screen.findByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('No direct team access')).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('retains the selected team and refreshes the list when someone grants it access first', async () => {
  let created = false;
  let reads = 0;
  vi.stubGlobal('fetch', vi.fn<typeof fetch>((input, request) => {
    if (typeof input !== 'string') throw new Error('Expected a URL string');
    if (request?.method === 'POST' && input.endsWith('/team-workspaces')) {
      created = true;
      return Promise.resolve(json({ errors: [{ detail: 'Team has already been assigned to this workspace' }] }, 422));
    }
    if (input.endsWith('/effective-team-access')) {
      reads += 1;
      return Promise.resolve(created ? grants(workspaceGrant) : grants());
    }
    return Promise.resolve(json({ data: [{ id: 'operations', type: 'teams', attributes: { name: 'Operations' } }] }));
  }));
  const user = userEvent.setup();
  show('workspaces');
  await user.click(await screen.findByRole('button', { name: 'Add team' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Add team access' }));
  await user.click(dialog.getByRole('button', { name: 'Select a team' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Operations' }));
  await user.click(dialog.getByRole('radio', { name: 'Write' }));
  await user.click(dialog.getByRole('button', { name: 'Save' }));
  expect(await dialog.findByRole('alert')).toHaveTextContent('Team has already been assigned to this workspace');
  expect(dialog.getByRole('button', { name: 'Operations' })).toBeVisible();
  expect(dialog.getByRole('radio', { name: 'Write' })).toBeChecked();
  await waitFor(() => { expect(reads).toBe(2); });
});

it('warns before removing the caller’s team grant and reloads the grant and target', async () => {
  let removed = false;
  const fetch = vi.fn<typeof globalThis.fetch>((input, request) => {
    if (typeof input !== 'string') throw new Error('Expected a URL string');
    if (request?.method === 'DELETE' && input.endsWith('/team-projects/grant')) {
      removed = true;
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    if (input.endsWith('/effective-team-access')) return Promise.resolve(removed ? grants() : grants(projectGrant));
    if (input.endsWith('/account/details')) {
      return Promise.resolve(json({ data: { id: 'me', type: 'users', attributes: {} } }));
    }
    return Promise.resolve(json({ data: [
      { id: 'membership', type: 'organization-memberships', relationships: { user: { data: { id: 'me', type: 'users' } } } },
    ] }));
  });
  vi.stubGlobal('fetch', fetch);
  const user = userEvent.setup();
  const refresh = show('projects');
  await user.click(await screen.findByRole('button', { name: 'Actions for Operations' }));
  await user.click(screen.getByRole('menuitem', { name: 'Remove' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Remove team access' }));
  expect(await dialog.findByText(/You belong to this team/)).toBeVisible();
  await user.click(dialog.getByRole('button', { name: 'Remove access' }));
  expect(await screen.findByText('No direct team access')).toBeVisible();
  await waitFor(() => { expect(refresh).toHaveBeenCalledTimes(1); });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
