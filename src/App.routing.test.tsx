// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.
import { Children, isValidElement, type ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Outlet, matchRoutes, useRoutes, type RouteObject } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OrganizationProvider, useOrganization } from '@/contexts/OrganizationContext';
import { appRoutes } from './appRoutes';
import { NotFound } from './pages/NotFound';
import contract from './test/route-contract.json';

// Captured from 3d97c58d before refactoring. Preserve product paths, wrapper order and width.
const auth = vi.hoisted<{ session: object | null; loading: boolean }>(() => ({ session: { user: { id: 'person' } }, loading: false }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('@/api/client', () => ({ organizationsApi: { list: vi.fn(() => Promise.resolve({ data: [{ id: 'org-acme', name: 'acme' }] })) } }));
vi.mock('@/components/routes/deferredPage', () => ({ deferredPage: (_loader: unknown, name: string) => {
  function Deferred({ children, width }: { children?: ReactNode; width?: string }) {
    if (name === 'ApplicationProviders') return <OrganizationProvider><Outlet /></OrganizationProvider>;
    if (name === 'Layout') return <LayoutProbe width={width}>{children}</LayoutProbe>;
    // A person who does not get the welcome page: the gate shows what is behind it.
    if (name === 'WelcomeGate') return children;
    if (name === 'OrganizationGuard') return <GuardProbe>{children}</GuardProbe>;
    return <p>{name}</p>;
  }
  Deferred.displayName = name;
  return Deferred;
} }));

function LayoutProbe({ children, width }: { children: ReactNode; width?: string }) {
  const { organizations } = useOrganization();
  return <main data-testid="layout" data-width={width ?? 'default'} data-orgs={organizations.length}>{children}</main>;
}
function GuardProbe({ children }: { children: ReactNode }) { useOrganization(); return children; }
function View() { return useRoutes(appRoutes); }

function wrappers(node: ReactNode): Array<{ name: string; width?: string }> {
  const result: Array<{ name: string; width?: string }> = [];
  Children.forEach(node, (child) => {
    if (!isValidElement<{ children?: ReactNode; width?: string }>(child)) return;
    const component = child.type as { displayName?: string; name?: string };
    result.push({ name: component.displayName ?? component.name ?? String(child.type), ...(child.props.width ? { width: child.props.width } : {}) });
    result.push(...wrappers(child.props.children));
  });
  return result;
}
function flatten(routes: RouteObject[]): RouteObject[] { return routes.flatMap(r => [r, ...flatten(r.children ?? [])]); }
const concrete = (path: string) => path.replace(/:(\w+)/g, (_, name: string) => /org|organization|^name$/i.test(name) ? 'acme' : 'example');

describe('route contract and provider placement', () => {
  afterEach(() => { auth.session = { user: { id: 'person' } }; localStorage.clear(); sessionStorage.clear(); });

  // The public site and the docs left the product for the site image (#1143); the rest of the
  // captured contract stays as it was, and the root became the platform's entry.
  const PUBLIC = ['/landing', '/privacy', '/terms', '/ansible', '/blog', '/blog/:slug', '/compare/:slug', '/contact', '/docs', '/docs/api-reference/explorer', '/docs/*'];

  it('keeps every product route in order, including guards and layout widths', () => {
    // /dev/controls (the control gallery), /dev/toasts (the toast lab) and /dev/generator-tools (the
    // generator lab) are development-only; a production build has no such routes.
    const DEV = new Set(['/dev/controls', '/dev/toasts', '/dev/generator-tools']);
    const all = flatten(appRoutes).filter(r => r.path).map(r => ({ path: r.path, wrappers: wrappers(r.element) }));
    const product = contract.filter(route => !PUBLIC.includes(route.path) && route.path !== '/');
    expect(all.filter(route => route.path !== '/' && route.path !== '*' && !DEV.has(route.path!))).toEqual(product);
    expect(all.filter(route => DEV.has(route.path!))).toEqual([
      { path: '/dev/controls', wrappers: [{ name: 'ControlGallery' }] },
      { path: '/dev/toasts', wrappers: [{ name: 'ToastLab' }] },
      { path: '/dev/generator-tools', wrappers: [{ name: 'GeneratorLab' }] },
    ]);
  });

  it('registers no public page or docs route', () => {
    const paths = flatten(appRoutes).map(r => r.path).filter(Boolean);
    expect(paths.filter(path => PUBLIC.includes(path!))).toEqual([]);
  });

  it('sends / to the dashboard', () => {
    const route = matchRoutes(appRoutes, '/')?.at(-1)?.route;
    expect(route?.path).toBe('/');
    expect(wrappers(route?.element).map(w => w.name)).toEqual(['Navigate']);
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
    client.setQueryData(['organizations'], [{ id: 'org-acme', name: 'acme' }]);
    render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/']}><View /></MemoryRouter></QueryClientProvider>);
    expect(screen.getByText('Dashboard')).toBeInTheDocument();
    client.clear();
  });

  it('sends a signed-out visit to / to sign-in, returning to the dashboard', () => {
    auth.session = null;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/']}><View /></MemoryRouter></QueryClientProvider>);
    expect(screen.getByText('Auth')).toBeInTheDocument();
    expect(sessionStorage.getItem('oauth_return_url')).toBe('/dashboard');
    client.clear();
  });

  it('answers an unknown path with the product not-found page', () => {
    expect(wrappers(matchRoutes(appRoutes, '/no-such-page')?.at(-1)?.route.element).map(w => w.name)).toEqual(['NotFound']);
    // The route loads the page lazily (deferredPage is mocked here), so render the page itself.
    render(<MemoryRouter><NotFound /></MemoryRouter>);
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to the dashboard' })).toHaveAttribute('href', '/dashboard');
  });

  it('matches the protected organization run route before its legacy duplicate', () => {
    const route = matchRoutes(appRoutes, '/app/acme/example/runs/example')?.at(-1)?.route;
    expect(route?.path).toBe('/app/:orgName/:workspaceName/runs/:runId');
    expect(wrappers(route?.element).map(w => w.name)).toContain('OrganizationGuard');
  });

  it('keeps the terraform-versions redirect outside ProtectedRoute', () => {
    const route = matchRoutes(appRoutes, '/app/acme/settings/terraform-versions')?.at(-1)?.route;
    expect(wrappers(route?.element).map(w => w.name)).toEqual(['Navigate']);
  });

  for (const route of contract.filter(r => r.wrappers.some(w => w.name === 'Layout'))) {
    it(`provides organization state for ${route.path}`, () => {
      const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
      client.setQueryData(['organizations'], [{ id: 'org-acme', name: 'acme' }]);
      render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[concrete(route.path)]}><View /></MemoryRouter></QueryClientProvider>);
      expect(screen.getByTestId('layout')).toHaveAttribute('data-orgs', '1');
      client.clear();
    });
  }

  it('preserves basename and the requested return destination for unauthenticated deep links', () => {
    auth.session = null;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><MemoryRouter basename="/prefix" initialEntries={['/prefix/app/acme/workspaces/example?tab=runs#output']}><View /></MemoryRouter></QueryClientProvider>);
    expect(sessionStorage.getItem('oauth_return_url')).toBe('/prefix/app/acme/workspaces/example?tab=runs#output');
    expect(screen.getByText('Auth')).toBeInTheDocument();
    client.clear();
  });
});
