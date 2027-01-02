// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import PlatformOrganizations from '@/pages/Settings/PlatformOrganizations';

const gib = 1024 ** 3;
const capacity = {
  'in-flight': 1, queued: 2, 'launchers-online': 3,
  'pool-id': 'pool', 'max-concurrent-jobs': 5, 'placement-group': 'blue',
};
const settings = { 'hosted-max-concurrent-jobs': 5, 'hosted-placement-group': 'blue', 'cache-size-limit': 2 * gib };

function setup(attributes: Record<string, unknown>, counts = () => Response.json({ data: { attributes: capacity } }), refusal?: string, deploymentQuota = 12 * gib) {
  const org = { data: { id: 'target', type: 'organizations', attributes: { 'registry-storage-limit': gib, ...attributes } } };
  const writes: unknown[] = [];
  const readCounts = vi.fn(counts);
  const respond = (input: string, init?: RequestInit) => {
    const path = new URL(input, 'https://stackweaver.test').pathname;
    if (path.endsWith('/admin/organizations')) return Response.json({ data: [org.data] });
    if (path.endsWith('/admin/organizations/target/hosted-capacity')) return readCounts();
    if (path.endsWith('/admin/organizations/target') && init?.method === 'PATCH') {
      if (typeof init.body !== 'string') throw new Error('Expected a JSON request body');
      writes.push(JSON.parse(init.body));
      if (refusal) return Response.json({ errors: [{ status: '422', detail: refusal }] }, { status: 422 });
      return Response.json(org);
    }
    if (path.endsWith('/platform/settings')) {
      return Response.json({ data: { attributes: { deployment: { 'hosted-default-max-concurrent-jobs': 4, 'cache-size-limit': 3 * gib, 'storage-quota': deploymentQuota } } } });
    }
    return Response.json({ data: [] });
  };
  vi.stubGlobal('fetch', vi.fn((input: string, init?: RequestInit) => Promise.resolve(respond(input, init))));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter><PlatformOrganizations /></MemoryRouter></QueryClientProvider>);
  return { writes, readCounts };
}

async function openDialog() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Actions for target' }));
  await user.click(await screen.findByRole('menuitem', { name: /storage limit|edit limits/i }));
  return { user, dialog: within(await screen.findByRole('dialog')) };
}

afterEach(() => vi.unstubAllGlobals());

describe('Organization limits dialog', () => {
  it('sends only edited fields, with null for an emptied hosted limit', async () => {
    const { writes } = setup(settings);
    const { user, dialog } = await openDialog();
    const limit = dialog.getByRole('spinbutton', { name: 'Concurrent job limit' });
    expect(limit).toHaveValue(5);
    expect(await dialog.findByPlaceholderText('4')).toBe(limit);
    expect(await dialog.findByPlaceholderText('3')).toBe(dialog.getByLabelText('Cache size limit (GiB)'));
    await user.clear(limit);
    await user.type(dialog.getByLabelText('Placement group'), '-east');
    await user.click(dialog.getByRole('button', { name: 'Save limits' }));
    await waitFor(() => {
      expect(writes).toEqual([{ data: { type: 'organizations', attributes: {
        'hosted-max-concurrent-jobs': null, 'hosted-placement-group': 'blue-east',
      } } }]);
    });
  });

  it.each([
    [null, '4', 4 * gib],
    [gib, '0', 0],
    [gib, '', null],
  ])('updates storage quota from %s with input %j', async (stored, input, quota) => {
    const { writes } = setup({ ...settings, 'storage-quota': stored });
    const { user, dialog } = await openDialog();
    const field = dialog.getByLabelText('Storage quota (GiB)');
    expect(field).toHaveValue(stored === null ? '' : '1');
    expect(await dialog.findByPlaceholderText('12')).toBe(field);
    await user.clear(field);
    if (input) await user.type(field, input);
    await user.click(dialog.getByRole('button', { name: 'Save limits' }));
    await waitFor(() => {
      expect(writes).toEqual([{ data: { type: 'organizations', attributes: { 'storage-quota': quota } } }]);
    });
  });

  it.each([
    ['storage-quota', 'Storage quota (GiB)', '1.00048828125'],
    ['cache-size-limit', 'Cache size limit (GiB)', '1.000488281'],
  ])('shows a fractional %s exactly and accepts the round value beside it', async (attribute, label, shown) => {
    const { writes } = setup({ ...settings, [attribute]: gib + 512 * 1024 });
    const { user, dialog } = await openDialog();
    const field = dialog.getByLabelText(label);
    expect(field).toHaveValue(shown);
    await user.clear(field);
    await user.type(field, '1');
    await user.click(dialog.getByRole('button', { name: 'Save limits' }));
    await waitFor(() => {
      expect(writes).toEqual([{ data: { type: 'organizations', attributes: { [attribute]: gib } } }]);
    });
  });

  it('shows the reason the API refused an edit', async () => {
    const refusal = 'The placement group is reserved.';
    setup(settings, undefined, refusal);
    const { user, dialog } = await openDialog();
    await user.type(dialog.getByLabelText('Placement group'), '-east');
    await user.click(dialog.getByRole('button', { name: 'Save limits' }));
    expect(await dialog.findByText(refusal)).toBeVisible();
  });

  it('labels an unlimited deployment default', async () => {
    setup({ ...settings, 'storage-quota': null }, undefined, undefined, 0);
    const { dialog } = await openDialog();
    expect(await dialog.findByPlaceholderText('No default quota')).toBe(dialog.getByLabelText('Storage quota (GiB)'));
  });

  it('preserves a small quota until the administrator clears it', async () => {
    const { writes } = setup({ ...settings, 'storage-quota': 1024 });
    const { user, dialog } = await openDialog();
    expect(dialog.getByLabelText('Storage quota (GiB)')).toHaveValue('');
    expect(dialog.getByText(`Current quota is ${(1024).toLocaleString()} bytes.`)).toBeVisible();
    const save = dialog.getByRole('button', { name: 'Save limits' });
    expect(save).toBeDisabled();
    await user.click(dialog.getByRole('button', { name: 'Use default storage quota' }));
    await user.click(save);
    await waitFor(() => {
      expect(writes).toEqual([{ data: { type: 'organizations', attributes: { 'storage-quota': null } } }]);
    });
  });

  it('retries the live counts', async () => {
    const counts = vi.fn(() => Response.json({ data: { attributes: capacity } }))
      .mockReturnValueOnce(new Response(null, { status: 400 }));
    setup(settings, counts);
    const { user, dialog } = await openDialog();
    expect(await dialog.findByText('Could not load hosted capacity.')).toBeVisible();
    await user.click(dialog.getByRole('button', { name: 'Retry' }));
    expect(await dialog.findByText('Launchers online')).toBeVisible();
    expect(counts).toHaveBeenCalledTimes(2);
  });

  it('leaves the fields editable when there is no hosted pool', async () => {
    const { writes } = setup(settings, () => new Response(null, { status: 404 }));
    const { user, dialog } = await openDialog();
    expect(await dialog.findByText('No hosted work yet')).toBeVisible();
    const cache = dialog.getByLabelText('Cache size limit (GiB)');
    await user.clear(cache);
    await user.click(dialog.getByRole('button', { name: 'Save limits' }));
    await waitFor(() => {
      expect(writes).toEqual([{ data: { type: 'organizations', attributes: { 'cache-size-limit': 0 } } }]);
    });
  });

  it('shows a saved fractional cache limit and accepts a change to its rounded value', async () => {
    const { writes } = setup({ ...settings, 'cache-size-limit': Math.round(0.2501 * gib) });
    const { user, dialog } = await openDialog();
    const cache = dialog.getByLabelText('Cache size limit (GiB)');
    expect(cache).toHaveValue('0.2501');
    await user.clear(cache);
    await user.type(cache, '0.25');
    await user.click(dialog.getByRole('button', { name: 'Save limits' }));
    await waitFor(() => {
      expect(writes).toEqual([{ data: { type: 'organizations', attributes: { 'cache-size-limit': 0.25 * gib } } }]);
    });
  });

  it.each([1, 1024 ** 2, 1.5 * gib])('preserves %s bytes when the cache field is untouched', async (bytes) => {
    const { writes } = setup({ ...settings, 'cache-size-limit': bytes });
    const { user, dialog } = await openDialog();
    const cache = dialog.getByLabelText('Cache size limit (GiB)');
    if (bytes < 0.001 * gib) {
      expect(cache).toHaveValue('');
      const unit = bytes === 1 ? 'byte' : 'bytes';
      expect(cache).toHaveAccessibleDescription(`Current limit is ${bytes.toLocaleString()} ${unit}.`);
    } else {
      expect(cache).toHaveValue('1.5');
    }
    await user.type(dialog.getByLabelText('Placement group'), '-east');
    await user.click(dialog.getByRole('button', { name: 'Save limits' }));
    await waitFor(() => {
      expect(writes).toEqual([{ data: { type: 'organizations', attributes: { 'hosted-placement-group': 'blue-east' } } }]);
    });
  });

  it('keeps the registry-only dialog when the response omits hosted placement group', async () => {
    const { readCounts } = setup({});
    const { dialog } = await openDialog();
    expect(dialog.getByRole('heading', { name: 'Registry storage limit for target' })).toBeVisible();
    expect(dialog.getByLabelText('Storage limit (GiB)')).toBeVisible();
    expect(dialog.queryByLabelText('Storage quota (GiB)')).not.toBeInTheDocument();
    expect(dialog.queryByText('Hosted capacity')).not.toBeInTheDocument();
    expect(dialog.queryByLabelText('Cache size limit (GiB)')).not.toBeInTheDocument();
    expect(readCounts).not.toHaveBeenCalled();
  });
});
