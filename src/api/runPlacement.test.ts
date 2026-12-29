// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The run placement resources read and write their JSON:API shapes (#933, D6, D8, D0): what an
// empty choice puts on the wire, and how a resolved setting and its level read back.

import { createElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useIdentityBindingOptions } from '@/hooks/useRunPlacement';
import {
  effectiveSettingsApi,
  effectiveSettingsFromJsonApi,
  identityBindingFromJsonApi,
  identityBindingsApi,
  runImageFromJsonApi,
  runImagesApi,
} from './runPlacement';

function stubFetch(body: unknown) {
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('run placement resources', () => {
  it('reads a run image, with no credential as null', () => {
    const img = runImageFromJsonApi({
      id: 'ri-1',
      type: 'run-images',
      attributes: { name: 'tofu-aws', kind: 'tofu', image: 'ghcr.io/acme/tofu:1', digest: '', 'registry-credential-id': null },
    });
    expect(img).toMatchObject({ id: 'ri-1', kind: 'tofu', image: 'ghcr.io/acme/tofu:1', registry_credential_id: null });
  });

  it('sends an empty registry credential to pull without one', async () => {
    const fetchMock = stubFetch({ data: { id: 'ri-1', type: 'run-images', attributes: { name: 'x', kind: 'ansible' } } });
    await runImagesApi.create('acme', { name: 'x', kind: 'ansible', image: 'quay.io/ee:1', registry_credential_id: null });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/organizations/acme/run-images');
    const body = JSON.parse(init.body as string) as { data: { type: string; attributes: Record<string, unknown> } };
    expect(body.data.type).toBe('run-images');
    expect(body.data.attributes).toEqual({ name: 'x', kind: 'ansible', image: 'quay.io/ee:1', 'registry-credential-id': '' });
  });

  it('reads an identity binding and its pool', () => {
    const b = identityBindingFromJsonApi({
      id: 'ib-1',
      type: 'identity-bindings',
      attributes: { name: 'deploy', mechanism: 'aws-irsa', 'service-account': 'sw', annotations: { a: 'b', n: 1 }, 'declared-externally': true, 'external-manager': 'argocd' },
      relationships: { 'agent-pool': { data: { id: 'pool-1', type: 'agent-pools' } } },
    });
    expect(b).toMatchObject({ agent_pool_id: 'pool-1', annotations: { a: 'b' }, declared_externally: true, external_manager: 'argocd', object_present: null });
  });

  it("reads a pool's bindings with the attributes the API takes, and sends the subscription (#1600)", async () => {
    const attributes = { name: 'azure', mechanism: 'azure-workload-identity', 'service-account': 'sw', 'azure-subscription-id': 'sub' };
    stubFetch({ data: [{ id: 'ib-1', type: 'identity-bindings', attributes }], meta: { capabilities: ['azure-subscription-id'] } });
    const listed = await identityBindingsApi.list('pool-1');
    expect(listed.capabilities).toEqual(['azure-subscription-id']);
    expect(listed.bindings[0].azure_subscription_id).toBe('sub');

    stubFetch({ data: [], meta: { pagination: {} } });
    expect(await identityBindingsApi.list('pool-1')).toEqual({ bindings: [], capabilities: [] });

    const fetchMock = stubFetch({ data: { id: 'ib-1', type: 'identity-bindings', attributes } });
    await identityBindingsApi.update('ib-1', { azure_subscription_id: '' });
    const body = JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string) as { data: { attributes: Record<string, unknown> } };
    expect(body.data.attributes).toEqual({ 'azure-subscription-id': '' });
  });

  it('reads each effective setting with the level it came from', async () => {
    const fetchMock = stubFetch({
      data: {
        id: 'ws-1',
        type: 'effective-settings',
        attributes: {
          'run-timeout': { value: 5400, level: 'project' },
          'run-image-id': { value: null, level: 'deployment' },
          'identity-binding-id': { value: 'ib-1', level: 'organization' },
        },
      },
    });
    const s = await effectiveSettingsApi.get('inventory-source', 'src-1');
    expect((fetchMock.mock.calls[0] as [string])[0]).toContain('/ansible/inventory-sources/src-1/effective-settings');
    expect(s.run_timeout).toEqual({ value: 5400, level: 'project' });
    expect(effectiveSettingsFromJsonApi({ id: 'x', type: 'effective-settings', attributes: { 'run-timeout': { value: 86400, level: 'maximum' } } }).run_timeout).toEqual({ value: 86400, level: 'maximum' });
    expect(s.run_image_id).toEqual({ value: null, level: 'deployment' });
    expect(s.identity_binding_id).toEqual({ value: 'ib-1', level: 'organization' });
    expect(s.execution_mode).toBeUndefined();
    expect(effectiveSettingsFromJsonApi({ id: 'x', type: 'effective-settings', attributes: { 'run-timeout': { value: 1, level: 'bogus' } } }).run_timeout?.level).toBeNull();
  });

  it.each([
    { value: '1.9.4', level: 'workspace', setting: '~> 1.9.0' },
    { value: null, level: 'workspace', setting: '~> 1.9.0' },
    { value: '1.10.1', level: 'project', setting: null },
    { value: '1.9.2', level: 'workspace' },
  ])('reads the OpenTofu setting $setting with resolved value $value', async (version) => {
    stubFetch({
      data: { id: 'ws-1', type: 'effective-settings', attributes: { 'tofu-version': version } },
    });
    const effective = await effectiveSettingsApi.get('workspace', 'ws-1');
    expect(effective.tofu_version).toEqual(version);
  });

  it('lists an organization\'s bindings, the hosted one marked', async () => {
    const fetchMock = stubFetch({
      data: [
        { id: 'ib-1', type: 'identity-bindings', attributes: { name: 'deploy', hosted: false, 'deployment-managed': false }, relationships: { 'agent-pool': { data: { id: 'pool-1', type: 'agent-pools' } } } },
        { id: 'ib-h', type: 'identity-bindings', attributes: { name: 'hosted-workload-identity', hosted: true, 'deployment-managed': true }, relationships: { 'agent-pool': { data: { id: 'pool-h', type: 'agent-pools' } } } },
      ],
    });
    const list = await identityBindingsApi.listOrganization('acme');
    expect((fetchMock.mock.calls[0] as [string])[0]).toContain('/organizations/acme/identity-bindings');
    expect(list[0]).toMatchObject({ id: 'ib-1', agent_pool_id: 'pool-1', hosted: false, deployment_managed: false });
    expect(list[1]).toMatchObject({ id: 'ib-h', agent_pool_id: 'pool-h', hosted: true, deployment_managed: true });
  });

  it('reads an inventory\'s effective identity binding at the inventory level', async () => {
    const fetchMock = stubFetch({
      data: { id: 'inv-1', type: 'effective-settings', attributes: { 'identity-binding-id': { value: 'ib-1', level: 'inventory' } } },
    });
    const s = await effectiveSettingsApi.get('inventory', 'inv-1');
    expect((fetchMock.mock.calls[0] as [string])[0]).toContain('/ansible/inventories/inv-1/effective-settings');
    expect(s.identity_binding_id).toEqual({ value: 'ib-1', level: 'inventory' });
  });

  it('reads every page of an inventory\'s binding options and keys them by organization and inventory', async () => {
    // Two pages of the organization list, as an editor who cannot manage pools reads it (#1113, D5).
    const binding = (id: string, pool: string, poolName: string, hosted = false) => ({
      id,
      type: 'identity-bindings',
      attributes: { name: id, hosted, 'deployment-managed': hosted, 'agent-pool-name': poolName },
      relationships: { 'agent-pool': { data: { id: pool, type: 'agent-pools' } } },
    });
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn((input: string | URL | Request) => {
      const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      urls.push(decodeURIComponent(href));
      const page = new URL(href, 'http://localhost').searchParams.get('page[number]');
      const body = page === '2'
        ? { data: [binding('ib-h', 'pool-h', 'hosted', true)], meta: { pagination: { 'current-page': 2, 'next-page': null, 'total-count': 3 } } }
        : { data: [binding('ib-1', 'pool-1', 'build-pool'), binding('ib-2', 'pool-2', 'edge-pool')], meta: { pagination: { 'current-page': 1, 'next-page': 2, 'total-count': 3 } } };
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);

    const { result } = renderHook(() => useIdentityBindingOptions('acme', 'inv-1'), { wrapper });
    await waitFor(() => { expect(result.current.isSuccess).toBe(true); });

    expect(result.current.data?.map(o => [o.binding.id, o.poolName])).toEqual([
      ['ib-1', 'build-pool'],
      ['ib-2', 'edge-pool'],
      ['ib-h', 'hosted capacity'],
    ]);
    expect(urls).toHaveLength(2);
    expect(urls.every(u => u.includes('/organizations/acme/identity-bindings') && u.includes('filter[inventory]=inv-1'))).toBe(true);
    expect(urls.some(u => u.includes('page[number]=2'))).toBe(true);
    // The pool names come from the list itself, so no pool read (which needs pool management) is made.
    expect(urls.some(u => u.includes('/agent-pools'))).toBe(false);

    // Another inventory, and the unfiltered list, are cached apart, so no inventory reuses another's choices.
    const other = renderHook(() => useIdentityBindingOptions('acme', 'inv-2'), { wrapper });
    const all = renderHook(() => useIdentityBindingOptions('acme'), { wrapper });
    await waitFor(() => { expect(other.result.current.isSuccess && all.result.current.isSuccess).toBe(true); });
    expect(urls.filter(u => u.includes('filter[inventory]=inv-2'))).toHaveLength(2);
    expect(urls.filter(u => !u.includes('filter[inventory]'))).toHaveLength(2);
    const keys = client.getQueryCache().findAll({ queryKey: ['identityBindingOptions', 'acme'] }).map(q => q.queryKey);
    expect(keys).toHaveLength(3);
  });
});
