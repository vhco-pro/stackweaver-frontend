// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The checklist offers what the person skipped on the welcome page, for the organization they created.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { serveWelcome, type WelcomeServer } from '@/test/welcomeApi';
import { GettingStarted } from './GettingStarted';

afterEach(() => { vi.restoreAllMocks(); });

function show(server: Partial<WelcomeServer>) {
  const api = serveWelcome(server);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <GettingStarted state={{ hasOrganization: true, hasWorkspace: false, hasPlaybook: false }} firstOrgName="another" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return api;
}
const step = async (title: string) => within((await screen.findByText(title)).closest('li')!);

const FINISHED: Partial<WelcomeServer> = { started: true, step: 'done', tools: ['opentofu'], organization: 'mine', memberOf: ['another', 'mine'] };

describe('GettingStarted', () => {
  it('offers Git and people, for the organization created on the welcome page', async () => {
    show(FINISHED);
    expect((await step('Connect Git')).getByRole('link')).toHaveAttribute('href', '/app/mine/settings/vcs-connections');
    expect((await step('Invite people')).getByRole('link')).toHaveAttribute('href', '/app/mine/settings/users');
    expect((await step('Create a workspace')).getByRole('link')).toHaveAttribute('href', '/app/mine/workspaces');
    expect(screen.queryByText('Add a playbook')).not.toBeInTheDocument();
  });

  it('marks them done when that organization has them', async () => {
    show({ ...FINISHED, connections: [{ id: 'vcs-1', provider: 'github', account: 'ada' }], invited: ['ada@example.com', 'grace@example.com'] });
    expect((await step('Connect Git')).getByText('Done')).toBeInTheDocument();
    expect((await step('Invite people')).getByText('Done')).toBeInTheDocument();
  });

  it('offers neither to a member who did not create the organization', async () => {
    show({ memberOf: ['another'] });
    expect((await step('Add a playbook')).getByRole('link')).toHaveAttribute('href', '/app/another/ansible/playbooks');
    expect(screen.queryByText('Connect Git')).not.toBeInTheDocument();
    expect(screen.queryByText('Invite people')).not.toBeInTheDocument();
  });

  it('leaves out a step whose list the API refuses, and works with an API without a welcome page', async () => {
    show({ ...FINISHED, failing: { 'GET /organizations/mine/vcs-connections': 403 } });
    expect(await screen.findByText('Invite people')).toBeInTheDocument();
    expect(screen.queryByText('Connect Git')).not.toBeInTheDocument();
    vi.restoreAllMocks();
    document.body.replaceChildren();
    show({ failing: { 'GET /account/welcome': 404 } });
    expect(await screen.findByText('Create a workspace')).toBeInTheDocument();
  });
});
