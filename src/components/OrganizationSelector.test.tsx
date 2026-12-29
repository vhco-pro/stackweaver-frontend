// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Organization } from '@/api/client';
import { OrganizationContext } from '@/contexts/OrganizationContext';
import { Navbar } from '@/components/Navbar';
import { Dialog } from '@/components/ui/dialog';

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'ada' } }, logout: vi.fn() }) }));
vi.mock('@/components/NotificationBell', () => ({ NotificationBell: () => null }));
vi.mock('@/components/ThemeToggle', () => ({ ThemeToggle: () => null }));

const acme = { id: 'org-acme', name: 'acme' } as Organization;
const globex = { id: 'org-globex', name: 'globex' } as Organization;

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({ data: [] }))));
});
afterEach(() => vi.unstubAllGlobals());

function renderAt(path: string, switchOrganization = vi.fn(), organizations: Organization[] = [acme, globex]) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } })}>
      <OrganizationContext.Provider
        value={{
          currentOrg: acme,
          organizations,
          loading: false,
          setCurrentOrg: vi.fn(),
          switchOrganization,
          hasAccess: () => true,
          refreshOrganizations: () => Promise.resolve(),
        }}
      >
        <MemoryRouter initialEntries={[path]}>
          <Dialog>
            <Navbar />
          </Dialog>
          <Routes><Route path="*" element={<Where />} /></Routes>
        </MemoryRouter>
      </OrganizationContext.Provider>
    </QueryClientProvider>,
  );
  return { switchOrganization };
}

describe('organization selector on user-level views (#629)', () => {
  for (const path of ['/dashboard', '/organizations', '/activities', '/settings/profile']) {
    it(`renders on ${path} and reads "All organizations"`, () => {
      renderAt(path);
      expect(screen.getByTestId('org-selector-label')).toHaveTextContent('All organizations');
    });
  }

  it('names the organization inside an org-scoped route', () => {
    renderAt('/app/acme/workspaces');
    expect(screen.getByTestId('org-selector-label')).toHaveTextContent('acme');
  });

  it('offers "All organizations" and opens the dashboard from an organization', async () => {
    const user = userEvent.setup();
    renderAt('/app/acme/workspaces');
    await user.click(screen.getByRole('button', { name: /acme/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: /All organizations/ }));
    expect(screen.getByTestId('where')).toHaveTextContent('/dashboard');
  });

  it('switches to an organization chosen on a user-level view', async () => {
    const user = userEvent.setup();
    const { switchOrganization } = renderAt('/dashboard');
    await user.click(screen.getByRole('button', { name: /All organizations/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: /globex/ }));
    expect(switchOrganization).toHaveBeenCalledWith('globex');
  });

  // ORG-03: the chosen entry is announced, not only drawn.
  it('marks "All organizations" as the chosen entry on a user-level view', async () => {
    const user = userEvent.setup();
    renderAt('/dashboard');
    await user.click(screen.getByRole('button', { name: /All organizations/ }));
    expect(await screen.findByRole('menuitemradio', { name: /All organizations/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('menuitemradio', { name: /acme/ })).toHaveAttribute('aria-checked', 'false');
  });

  it('marks the organization as the chosen entry inside it', async () => {
    const user = userEvent.setup();
    renderAt('/app/acme/workspaces');
    await user.click(screen.getByRole('button', { name: /acme/ }));
    expect(await screen.findByRole('menuitemradio', { name: /acme/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('menuitemradio', { name: /All organizations/ })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('menuitem', { name: /Manage Organizations/ })).toBeInTheDocument();
  });

  // ORG-02: with no organizations (none yet, none allowed, or the list failed to load) the
  // selector is a neutral link to the organization list, not a promise to create one.
  it('links to the organization list when there are no organizations', () => {
    renderAt('/dashboard', vi.fn(), []);
    expect(screen.getByRole('link', { name: 'Organizations' })).toHaveAttribute('href', '/organizations');
    expect(screen.queryByText(/Create Organization/)).toBeNull();
  });
});

it('shows the pending count and links to the invitation section', async () => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({
    data: [
      { id: 'one', attributes: { 'organization-name': 'Other', 'created-at': '2026-07-12T12:00:00Z' } },
      { id: 'two', attributes: { 'organization-name': 'Second', 'created-at': '2026-07-12T12:00:00Z' } },
    ],
  }))));
  const user = userEvent.setup();
  renderAt('/app/acme/workspaces');
  await user.click(await screen.findByRole('button', { name: /acme.*2 pending invitations/i }));
  await user.click(await screen.findByRole('menuitem', { name: /2 pending invitations/i }));
  expect(screen.getByTestId('where')).toHaveTextContent('/organizations');
});

it('keeps the selector when the list endpoint returns 404', async () => {
  const request = vi.fn(() => Promise.resolve(new Response(null, { status: 404 })));
  vi.stubGlobal('fetch', request);
  const user = userEvent.setup();
  renderAt('/app/acme/workspaces');
  await waitFor(() => { expect(request).toHaveBeenCalledWith(expect.stringContaining('/account/organization-invitations'), expect.anything()); });
  await user.click(screen.getByRole('button', { name: 'acme' }));
  expect(await screen.findByRole('menuitem', { name: 'Manage Organizations' })).toBeInTheDocument();
  expect(screen.queryByRole('menuitem', { name: /pending invitation/ })).not.toBeInTheDocument();
});

it('refreshes the pending count when returning to the tab', async () => {
  let data = [{ id: 'one', attributes: { 'organization-name': 'Other', 'created-at': '2026-07-12T12:00:00Z' } }];
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({ data }))));
  renderAt('/app/acme/workspaces');
  await screen.findByRole('button', { name: /acme.*1 pending invitation/i });

  data = [...data, { id: 'two', attributes: { 'organization-name': 'Second', 'created-at': '2026-07-12T12:00:00Z' } }];
  fireEvent(window, new Event('visibilitychange'));

  expect(await screen.findByRole('button', { name: /acme.*2 pending invitations/i })).toBeInTheDocument();
});
