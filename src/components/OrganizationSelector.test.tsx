// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { Organization } from '@/api/client';
import { OrganizationContext } from '@/contexts/OrganizationContext';
import { Navbar } from '@/components/Navbar';

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ session: null, logout: vi.fn() }) }));
vi.mock('@/components/NotificationBell', () => ({ NotificationBell: () => null }));
vi.mock('@/components/ThemeToggle', () => ({ ThemeToggle: () => null }));

const acme = { id: 'org-acme', name: 'acme' } as Organization;
const globex = { id: 'org-globex', name: 'globex' } as Organization;

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function renderAt(path: string, switchOrganization = vi.fn(), organizations: Organization[] = [acme, globex]) {
  render(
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
        <Navbar />
        <Routes><Route path="*" element={<Where />} /></Routes>
      </MemoryRouter>
    </OrganizationContext.Provider>,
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
