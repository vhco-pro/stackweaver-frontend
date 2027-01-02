// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import VCSConnections from './VCSConnections';

const prefix = '/organizations/acme/vcs-connections';
const lines = 'git.example.test ssh-ed25519 fixture';
const connection = {
  id: 'git-one',
  type: 'vcs-connections',
  attributes: { provider: 'git', account_name: 'Internal', account_type: 'server', 'auth-method': 'ssh_key',
    url: 'ssh://git@git.example.test', 'public-key': 'ssh-ed25519 deployed', 'verified-at': null },
};

function serve(supportsGit: boolean, existing = false) {
  const calls: { path: string; method: string; body: string }[] = [];
  let saved = existing;
  let verified = false;
  let staged = false;
  let activation = 0;
  vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString(), 'http://localhost');
    const path = url.pathname.replace(/^\/api\/v2/, '');
    const method = init?.method ?? 'GET';
    calls.push({ path, method, body: typeof init?.body === 'string' ? init.body : '' });
    let body: unknown = { data: { id: 'acme', type: 'organizations', attributes: {} } };
    if (path === prefix && method === 'GET') body = {
      data: saved ? [{ ...connection, attributes: {
        ...connection.attributes, 'pending-public-key': staged ? 'ssh-ed25519 staged' : '',
        'verified-at': verified ? '2026-12-22T10:00:00Z' : null, 'health-status': 'unknown',
      } }] : [], ...(supportsGit && { meta: { 'supported-providers': ['git'] } }),
    };
    if (path === prefix && method === 'POST') {
      saved = true;
      body = { data: connection };
    }
    if (path.endsWith('/scan-host-keys')) body = {
      data: { attributes: { 'known-hosts': lines, keys: [{ type: 'ssh-ed25519', fingerprint: 'SHA256:fixture' }] } },
    };
    if (path === '/vcs-connections/git-one' && method === 'PATCH') {
      staged = true;
      body = { data: { ...connection, attributes: { ...connection.attributes, 'pending-public-key': 'ssh-ed25519 staged' } } };
    }
    if (path.endsWith('/actions/activate-key')) {
      activation++;
      staged = activation === 1;
      body = { data: { attributes: { status: staged ? 'failed' : 'ok', 'error-class': staged ? 'auth' : '' } } };
    }
    if (path.endsWith('/actions/test')) {
      verified = true;
      body = { data: { attributes: { status: 'ok', 'branch-count': 2, 'default-branch': 'main' } } };
    }
    if (path.endsWith('/health')) body = { data: { attributes: {
      status: 'unknown', 'rate-limit': null, 'rate-remaining': null, 'last-error-class': null,
      'last-poll-at': null, 'last-success-at': null, 'last-webhook-at': null,
      'polling-enabled': true, 'poll-target-count': 0,
    } } };
    if (path.endsWith('/poll-states')) body = { data: [], meta: { pagination: { 'total-pages': 1 } } };
    return Promise.resolve(new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } }));
  }));
  return calls;
}

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/app/acme/settings/vcs-connections']}>
        <Routes>
          <Route path="/app/:orgName/settings/vcs-connections" element={<VCSConnections />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Generic Git connection settings', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('keeps the existing providers on an API without Generic Git', async () => {
    serve(false);
    renderPage();
    await screen.findByText('No VCS Connections');
    expect(screen.queryByRole('button', { name: 'Connect Generic Git' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Connect GitHub' })).toBeVisible();
  });


  it('shows an unverified SSH connection without the connected styling', async () => {
    serve(true, true);
    renderPage();
    const badge = await screen.findByText('Not verified');
    expect(badge).not.toHaveClass('bg-green-500');
    expect(badge.querySelector('svg')).toBeNull();
  });

  it('labels the token field for a new HTTPS connection', async () => {
    serve(true);
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Connect Generic Git' }));
    expect(within(screen.getByRole('dialog')).getByLabelText('Token', { exact: true })).toHaveAttribute('type', 'password');
  });

  it('requires confirmation of fetched SSH fingerprints before generating a key and offers a test after saving', async () => {
    const calls = serve(true);
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Connect Generic Git' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.type(dialog.getByLabelText('Name'), 'Internal');
    const url = dialog.getByLabelText('Git server address');
    await user.click(url);
    await user.paste('ssh://git@git.example.test/team/nested.git');
    expect(url).toHaveValue('ssh://git@git.example.test');
    await user.click(dialog.getByRole('button', { name: 'Fetch host keys' }));
    expect(await dialog.findByText('SHA256:fixture')).toBeVisible();
    expect(dialog.getByRole('button', { name: 'Save connection' })).toBeDisabled();
    await user.click(dialog.getByRole('checkbox', { name: 'The fingerprints match' }));
    await user.click(dialog.getByRole('button', { name: 'Save connection' }));
    expect(await dialog.findByText('ssh-ed25519 deployed')).toBeVisible();
    expect(dialog.getByLabelText('Repository to test')).toHaveValue('team/nested.git');
    const sent = calls.find(call => call.path === prefix && call.method === 'POST')?.body ?? '';
    expect(sent).toContain('"generate-key":true');
    expect(sent).not.toContain('test-repository');
    await user.click(dialog.getByRole('button', { name: 'Test connection' }));
    expect(await dialog.findByText('Connected. Found 2 branches.')).toBeVisible();

    await user.keyboard('{Escape}');
    expect(await screen.findByText('Connected', { exact: true })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Health of Internal' }));
    const health = within(await screen.findByRole('dialog', { name: 'Connection health' }));
    expect(await health.findByText('No health data yet')).toBeVisible();
    expect(health.getByText('Stackweaver has not recorded provider health data for this connection.')).toBeVisible();
  });
  it('stages a generated replacement and keeps the current key active until its test passes', async () => {
    const calls = serve(true, true);
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Actions for Internal' }));
    await user.click(screen.getByRole('menuitem', { name: 'Replace credential' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.click(dialog.getByRole('button', { name: 'Generate new key' }));
    expect(await dialog.findByText('ssh-ed25519 staged')).toBeVisible();
    expect(calls.find(call => call.method === 'PATCH')?.body).toContain('"generate-key":true');
    await user.type(dialog.getByLabelText('Repository to test'), 'team/nested.git');
    await user.click(dialog.getByRole('button', { name: 'Activate' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent('The current key is still in use.');
    await user.click(dialog.getByRole('button', { name: 'Activate' }));
    expect(await dialog.findByText('SSH key activated.')).toBeVisible();
  });

});
