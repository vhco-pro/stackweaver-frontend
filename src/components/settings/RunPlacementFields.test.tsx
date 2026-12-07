// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// The inherited-value hint names the level a setting comes from, and stays away when the object
// sets the value itself (#933, D0, D15).

import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { IdentityBindingSelect, InheritedBindingHint, InheritedHint } from './RunPlacementFields';
import { bindingsForPool } from '@/lib/runPlacement';
import { formatSeconds } from '@/lib/runPlacement';

describe('InheritedHint', () => {
  it('names the level and value an object inherits', () => {
    render(<InheritedHint setting={{ value: 5400, level: 'project' }} ownLevel="workspace" describe={formatSeconds} testId="hint" />);
    expect(screen.getByTestId('hint')).toHaveTextContent('Inherited from the project: 1h 30m');
  });

  it('calls the deployment level the platform default', () => {
    render(<InheritedHint setting={{ value: 7200, level: 'deployment' }} ownLevel="job-template" describe={formatSeconds} testId="hint" />);
    expect(screen.getByTestId('hint')).toHaveTextContent('Inherited from the platform default: 2h');
  });

  it('shows nothing when the object sets the value itself', () => {
    const { container } = render(<InheritedHint setting={{ value: 60, level: 'workspace' }} ownLevel="workspace" describe={formatSeconds} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('bindingsForPool', () => {
  const opt = (id: string, pool: string) => ({ binding: { id, name: id, agent_pool_id: pool }, poolName: pool });
  const options = [opt('a', 'pool-1'), opt('b', 'pool-2'), opt('c', 'pool-1')];

  it('offers only the bindings of the pool the object runs on', () => {
    expect(bindingsForPool(options, 'pool-1').map(o => o.binding.id)).toEqual(['a', 'c']);
  });

  it('offers every binding while the pool is not chosen here (inherited)', () => {
    expect(bindingsForPool(options, undefined)).toHaveLength(3);
  });
});

// The organization's binding list as the API answers it: every binding unfiltered, and only the
// ones the inventory's pools may use under filter[inventory] (#1113, D5).
function stubBindings(filtered: string[]) {
  const all = [
    { id: 'ib-1', name: 'deploy', pool: 'pool-1', poolName: 'build-pool' },
    { id: 'ib-2', name: 'restricted', pool: 'pool-2', poolName: 'edge-pool' },
  ];
  const urls: string[] = [];
  vi.stubGlobal('fetch', vi.fn((input: string | URL | Request) => {
    const href = decodeURIComponent(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    urls.push(href);
    const rows = href.includes('filter[inventory]') ? all.filter(b => filtered.includes(b.id)) : all;
    const body = {
      data: rows.map(b => ({
        id: b.id,
        type: 'identity-bindings',
        attributes: { name: b.name, hosted: false, 'deployment-managed': false, 'agent-pool-name': b.poolName },
        relationships: { 'agent-pool': { data: { id: b.pool, type: 'agent-pools' } } },
      })),
      meta: { pagination: { 'current-page': 1, 'next-page': null, 'total-count': rows.length } },
    };
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }));
  }));
  return urls;
}

function withQueries(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe('IdentityBindingSelect on an inventory', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('passes filter[inventory] for an inventoryId', async () => {
    const urls = stubBindings(['ib-1']);
    render(withQueries(<IdentityBindingSelect id="b" orgName="acme" inventoryId="inv-1" value="" onChange={vi.fn()} />));
    await waitFor(() => { expect(urls.length).toBeGreaterThan(0); });
    expect(urls.every(u => u.includes('/organizations/acme/identity-bindings') && u.includes('filter[inventory]=inv-1'))).toBe(true);
  });

  it('sends no filter for its other callers', async () => {
    const urls = stubBindings(['ib-1']);
    render(withQueries(<IdentityBindingSelect id="b" orgName="acme" value="" onChange={vi.fn()} />));
    await waitFor(() => { expect(urls.length).toBeGreaterThan(0); });
    expect(urls.some(u => u.includes('filter[inventory]'))).toBe(false);
  });
});

describe('InheritedBindingHint', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('names an inherited binding the pool restriction excludes, by name and pool, with the restriction note', async () => {
    stubBindings(['ib-1']);
    render(withQueries(
      <InheritedBindingHint orgName="acme" inventoryId="inv-1" setting={{ value: 'ib-2', level: 'project' }} ownLevel="inventory" testId="hint" />,
    ));
    const hint = await screen.findByTestId('hint');
    await waitFor(() => { expect(hint).toHaveTextContent('Inherited from the project: restricted (edge-pool)'); });
    await waitFor(() => { expect(hint).toHaveTextContent("The inventory's pool restriction does not let it use this binding."); });
  });

  it('adds no note when the inventory may use the inherited binding', async () => {
    stubBindings(['ib-1', 'ib-2']);
    render(withQueries(
      <InheritedBindingHint orgName="acme" inventoryId="inv-1" setting={{ value: 'ib-2', level: 'organization' }} ownLevel="inventory" testId="hint" />,
    ));
    const hint = await screen.findByTestId('hint');
    await waitFor(() => { expect(hint).toHaveTextContent('Inherited from the organization: restricted (edge-pool)'); });
    expect(hint).not.toHaveTextContent('pool restriction');
  });

  it('says an inherited binding no longer exists instead of blaming the pool restriction', async () => {
    stubBindings(['ib-1', 'ib-2']);
    render(withQueries(
      <InheritedBindingHint orgName="acme" inventoryId="inv-1" setting={{ value: 'ib-gone', level: 'project' }} ownLevel="inventory" testId="hint" />,
    ));
    const hint = await screen.findByTestId('hint');
    await waitFor(() => { expect(hint).toHaveTextContent('This binding no longer exists; clear the selection where it is set.'); });
    expect(hint).not.toHaveTextContent('pool restriction');
  });
});

