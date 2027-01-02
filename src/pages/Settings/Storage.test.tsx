// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Storage from './Storage';

const permissions = vi.hoisted(() => ({ isOrganizationOwner: true, loading: false }));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => permissions }));

const measured = {
  'state-bytes': 1024,
  'configuration-bytes': 2048,
  'logs-bytes': 4096,
  'artifacts-bytes': 8192,
  'cache-bytes': 16384,
  'registry-bytes': 32768,
  'total-bytes': 64512,
  'measured-at': '2026-12-27T14:00:00Z',
  complete: true,
  'unsized-count': 0,
  'storage-quota': 80 * 1024,
  'storage-quota-level': 'deployment',
  'over-quota': false,
  'cache-size-limit': 2 * 1024 ** 3,
  'registry-storage-limit': 3 * 1024 ** 3,
};

type SnapshotAttributes = Omit<typeof measured, 'measured-at' | 'storage-quota' | 'cache-size-limit'> & {
  'measured-at': string | null;
  'storage-quota': number | null;
  'cache-size-limit': number | null;
};

function snapshot(attributes: Partial<SnapshotAttributes> | null) {
  if (attributes === null) return new Response('404 page not found', { status: 404 });
  return Response.json({
    data: {
      id: 'acme',
      type: 'storage-usage',
      attributes: { ...measured, ...attributes },
    },
  });
}

function setup(read: () => Response, measure = () => snapshot({}), cacheLimit = { bytes: 0 }) {
  const requestMeasurement = vi.fn(measure);
  const fetch = vi.fn((input: string, init?: RequestInit) => {
    const path = new URL(input, 'https://stackweaver.test').pathname;
    if (path.endsWith('/storage/actions/measure')) return Promise.resolve(requestMeasurement());
    if (path.endsWith('/registry/storage')) return Promise.resolve(Response.json({
      data: { attributes: { 'used-bytes': requestMeasurement.mock.calls.length === 0 ? 32768 : 5 * 1024 ** 2, 'limit-bytes': 3 * 1024 ** 3, 'limit-level': 'organization' } },
    }));
    if (path.endsWith('/organizations/acme/storage')) return Promise.resolve(read());
    if (path.endsWith('/organizations/acme')) {
      if (init?.method === 'PATCH' && typeof init.body === 'string') {
        const document = JSON.parse(init.body) as { data: { attributes: { 'cache-size-limit': number } } };
        cacheLimit.bytes = document.data.attributes['cache-size-limit'];
      }
      return Promise.resolve(Response.json({
        data: { id: 'acme', attributes: { name: 'acme', 'registry-storage-limit': 3 * 1024 ** 3, 'cache-size-limit': cacheLimit.bytes } },
      }));
    }
    return Promise.resolve(Response.json({ data: { attributes: {} } }));
  });
  vi.stubGlobal('fetch', fetch);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { unmount } = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/settings/storage']}>
        <Routes><Route path="/app/:orgName/settings/storage" element={<Storage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { requestMeasurement, fetch, unmount };
}

afterEach(() => {
  permissions.isOrganizationOwner = true;
  vi.unstubAllGlobals();
});

describe('Organization storage', () => {
  it('shows the quota, six sized bars and the separate limits', async () => {
    setup(() => snapshot({}));
    expect(await screen.findByRole('heading', { name: 'Storage' })).toBeVisible();
    expect(screen.getByText('63 KiB')).toBeVisible();
    expect(screen.getByRole('region', { name: 'Measured storage' }).querySelector('time')).toHaveAttribute('datetime', measured['measured-at']);
    expect(screen.getByText('Storage quota')).toBeVisible();
    expect(screen.getByText('80 KiB')).toBeVisible();
    expect(screen.getByText('Deployment default')).toBeVisible();
    for (const [label, size] of [
      ['State', '1 KiB'], ['Configuration', '2 KiB'], ['Logs', '4 KiB'],
      ['Artifacts', '8 KiB'], ['Cache', '16 KiB'], ['Registry', '32 KiB'],
    ]) {
      const meter = screen.getByRole('meter', { name: label });
      expect(meter).toHaveAttribute('aria-valuetext', size);
    }
    expect(screen.getByText('2 GiB')).toBeVisible();
    expect(await within(screen.getByRole('region', { name: 'Registry Storage' })).findByText(/3 GiB/)).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Over quota' })).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/\bDisk\b|\bSpace limit\b/i);
  });

  it('shows the amount left at 80 percent and the incomplete note', async () => {
    setup(() => snapshot({ 'total-bytes': 64 * 1024, complete: false, 'unsized-count': 2 }));
    expect(await screen.findByText('16 KiB remaining')).toBeVisible();
    expect(screen.getByText(/2 runs or configuration versions are waiting to be sized/)).toBeVisible();
  });

  it('uses the over-quota flag and describes the work it refuses', async () => {
    setup(() => snapshot({ 'storage-quota': 64512, 'over-quota': true }));
    expect(await screen.findByRole('heading', { name: 'Over quota' })).toBeVisible();
    expect(screen.getByText('Creating configuration versions and publishing to the registry are paused until the organization is below quota.')).toBeVisible();
    expect(screen.getByText('Runs in progress finish and their state is saved.')).toBeVisible();
  });

  it('reopens a saved fractional cache limit and accepts a different fractional limit', async () => {
    const cacheLimit = { bytes: 0 };
    const read = () => snapshot({ 'cache-size-limit': cacheLimit.bytes || measured['cache-size-limit'] });
    const first = setup(read, undefined, cacheLimit);
    const user = userEvent.setup();
    const label = 'Cache size limit (GiB)';
    const save = 'Save cache limit';
    await user.type(await screen.findByRole('spinbutton', { name: label }), '0.25');
    await user.click(screen.getByRole('button', { name: save }));
    await waitFor(() => { expect(cacheLimit.bytes).toBe(256 * 1024 ** 2); });
    first.unmount();

    const second = setup(read, undefined, cacheLimit);
    expect(await screen.findByText('256 MiB')).toBeVisible();
    const reopened = await screen.findByRole('spinbutton', { name: label });
    expect(reopened).toHaveValue(0.25);
    expect(screen.getByRole('button', { name: save })).toBeDisabled();
    await user.clear(reopened);
    await user.type(reopened, '0.3');
    await user.click(screen.getByRole('button', { name: save }));
    await waitFor(() => { expect(cacheLimit.bytes).toBe(Math.round(0.3 * 1024 ** 3)); });
    await waitFor(() => { expect(screen.getByRole('button', { name: save })).toBeDisabled(); });
    second.unmount();

    setup(read, undefined, cacheLimit);
    const saved = await screen.findByRole('spinbutton', { name: label });
    await waitFor(() => { expect(saved).toHaveValue(0.3); });
    expect(screen.getByRole('button', { name: save })).toBeDisabled();
  });

  it('says that cleanup empties the cache over quota instead of showing a limit of zero', async () => {
    setup(() => snapshot({ 'cache-size-limit': 0, 'over-quota': true }));
    const cache = within(await screen.findByRole('region', { name: 'Cache Storage' }));
    expect(cache.getByText('Cleanup empties the cache while the organization is over quota.')).toBeVisible();
    expect(cache.queryByText('Effective limit')).not.toBeInTheDocument();
  });

  it('shows that cache cleanup is off when there is no enforced limit', async () => {
    setup(() => snapshot({ 'cache-size-limit': null, 'over-quota': true }));
    const cache = within(await screen.findByRole('region', { name: 'Cache Storage' }));
    expect(cache.getByText('Cache cleanup is off.')).toBeVisible();
    expect(cache.queryByText('Effective limit')).not.toBeInTheDocument();
  });

  it('shows the first-snapshot state without a quota or owner action', async () => {
    permissions.isOrganizationOwner = false;
    setup(() => snapshot({
      'total-bytes': 0, 'measured-at': null, complete: false, 'storage-quota': null, 'storage-quota-level': 'none',
    }));
    expect(await screen.findByText('Storage has not been measured yet')).toBeVisible();
    expect(screen.getByText('No quota')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Measure now' })).not.toBeInTheDocument();
  });

  it.each([
    { status: 429, detail: 'An owner can request a storage measurement once every ten minutes', headers: { 'Retry-After': '60' } },
    { status: 503, detail: 'Storage is temporarily unavailable. Try measuring again later.' },
  ])('shows the fresh snapshot and keeps it when measure now returns $status', async ({ status, detail, headers }) => {
    const refreshedAt = '2026-12-29T13:00:00Z';
    const { requestMeasurement, fetch } = setup(() => snapshot({}), () => snapshot({
      'total-bytes': 32 * 1024, 'measured-at': refreshedAt, complete: false, 'unsized-count': 1,
    }));
    const user = userEvent.setup();
    const button = await screen.findByRole('button', { name: 'Measure now' });
    await user.click(button);
    const measuredStorage = within(screen.getByRole('region', { name: 'Measured storage' }));
    expect(await measuredStorage.findByText('32 KiB', { selector: 'dd' })).toBeVisible();
    expect(measuredStorage.getByText(/1 run or configuration version is waiting to be sized/)).toBeVisible();
    expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/storage\/actions\/measure$/), expect.objectContaining({ method: 'POST' }));

    requestMeasurement.mockReturnValueOnce(Response.json(
      { errors: [{ detail }] }, { status, headers },
    ));
    await user.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent(detail);
    expect(measuredStorage.getByText('32 KiB', { selector: 'dd' })).toBeVisible();
    expect(measuredStorage.getByText('Measured', { exact: false, selector: 'p' }).querySelector('time')).toHaveAttribute('datetime', refreshedAt);
    expect(requestMeasurement).toHaveBeenCalledTimes(2);
  });

  it.each([
    { retryAfter: '60', wait: 'Try again in 1 minute.' },
    { retryAfter: '541', wait: 'Try again in 10 minutes.' },
  ])('says how long to wait when the API answers Retry-After $retryAfter', async ({ retryAfter, wait }) => {
    setup(() => snapshot({}), () => Response.json(
      { errors: [{ detail: 'An owner can request a storage measurement once every ten minutes' }] },
      { status: 429, headers: { 'Retry-After': retryAfter } },
    ));
    await userEvent.click(await screen.findByRole('button', { name: 'Measure now' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(`once every ten minutes. ${wait}`);
  });

  it('refreshes the registry card with a new measurement', async () => {
    const { fetch } = setup(() => snapshot({}));
    const registryReads = () => fetch.mock.calls.filter(([input]) => input.endsWith('/registry/storage')).length;
    await vi.waitFor(() => { expect(registryReads()).toBe(1); });
    await userEvent.click(await screen.findByRole('button', { name: 'Measure now' }));
    await vi.waitFor(() => { expect(registryReads()).toBe(2); });
    expect(await screen.findByText(/5(\.0+)? MiB/)).toBeVisible();
  });

  it('shows no storage page when the API lacks the route', async () => {
    const { fetch } = setup(() => snapshot(null));
    await vi.waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/organizations\/acme\/storage$/), expect.anything());
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('heading', { name: 'Storage' })).not.toBeInTheDocument();
  });
});
