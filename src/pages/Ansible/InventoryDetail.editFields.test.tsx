// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ansibleCredentialsApi, ansibleGroupsApi, ansibleHostsApi, ansibleInventoriesApi, ansibleInventorySourcesApi } from '@/api/ansible';
import { azureOIDCConfigApi, permissionsApi, vcsConnectionsApi, type EffectivePermissions } from '@/api/client';
import * as ansibleJsonApi from '@/utils/ansible-jsonapi';
import InventoryDetail from './InventoryDetail';

vi.mock('@/api/ansible', () => ({
  ansibleInventoriesApi: { get: vi.fn(), list: vi.fn(), update: vi.fn() },
  ansibleHostsApi: { list: vi.fn() },
  ansibleGroupsApi: { list: vi.fn() },
  ansibleInventorySourcesApi: { list: vi.fn() },
  ansibleCredentialsApi: { list: vi.fn() },
}));
vi.mock('@/api/client', () => ({
  vcsConnectionsApi: { list: vi.fn() },
  azureOIDCConfigApi: { list: vi.fn() },
  permissionsApi: { getEffective: vi.fn() },
}));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const page = (data: unknown[]) => ({ data, meta: { pagination: { 'total-count': data.length, 'total-pages': 1 } } }) as never;

async function openEdit(type: string, attributes: Record<string, unknown>) {
  const inventory = { id: 'inv-1', type: 'ansible-inventories', attributes: { name: 'web', 'inventory-type': type, ...attributes } };
  vi.mocked(ansibleInventoriesApi.get).mockResolvedValue({ data: inventory });
  vi.mocked(ansibleInventoriesApi.update).mockResolvedValue({ data: inventory });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/app/acme/ansible/inventories/inv-1']}>
        <Routes><Route path="/app/:orgName/ansible/inventories/:inventoryId" element={<InventoryDetail />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Edit' }));
  return { user, dialog: within(await screen.findByRole('dialog', { name: 'Edit Inventory' })) };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(ansibleInventoriesApi.list).mockResolvedValue(page([]));
  vi.mocked(ansibleHostsApi.list).mockResolvedValue(page([]));
  vi.mocked(ansibleGroupsApi.list).mockResolvedValue(page([]));
  vi.mocked(ansibleInventorySourcesApi.list).mockResolvedValue(page([]));
  vi.mocked(ansibleCredentialsApi.list).mockResolvedValue({ data: [] });
  vi.mocked(vcsConnectionsApi.list).mockResolvedValue([] as never);
  vi.mocked(azureOIDCConfigApi.list).mockResolvedValue({ data: [] });
  vi.mocked(permissionsApi.getEffective).mockResolvedValue({} as EffectivePermissions);
});

describe('InventoryDetail: cache timeout of a constructed inventory', { timeout: 15_000 }, () => {
  it('shows the stored timeout and sends a new one alone', async () => {
    const { user, dialog } = await openEdit('constructed', { 'constructed-cache-timeout': 300 });
    const timeout = dialog.getByLabelText('Cache timeout (seconds)');
    expect(timeout).toHaveValue(300);
    await user.clear(timeout);
    await user.type(timeout, '900');
    await user.click(dialog.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => { expect(ansibleInventoriesApi.update).toHaveBeenCalledWith('inv-1', { constructed_cache_timeout: 900 }); });
  });

  it('is not offered on another inventory', async () => {
    const { dialog } = await openEdit('static', {});
    expect(dialog.queryByLabelText('Cache timeout (seconds)')).toBeNull();
  });
});

describe('InventoryDetail: variables of the whole inventory', { timeout: 15_000 }, () => {
  const stored = '{"data":{"id":"inv-1","type":"ansible-inventories","attributes":{"name":"web","inventory-type":"static","variables":{"account":9007199254740993,"ntp":"old"}}}}';
  const storedAttributes = () =>
    (ansibleJsonApi.parseInventoryDocument(stored) as { data: { attributes: Record<string, unknown> } }).data.attributes;

  it('keeps every digit of a number that was left alone', async () => {
    const { user, dialog } = await openEdit('static', storedAttributes());
    const variables = dialog.getByLabelText<HTMLTextAreaElement>('Variables (JSON)');
    expect(variables.value).toContain('9007199254740993');
    const edited = variables.value.replace('old', 'new');
    await user.clear(variables);
    await user.click(variables);
    await user.paste(edited);
    await user.click(dialog.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => { expect(ansibleInventoriesApi.update).toHaveBeenCalledTimes(1); });
    expect(JSON.stringify(vi.mocked(ansibleInventoriesApi.update).mock.calls[0][1]))
      .toBe('{"variables":{"account":9007199254740993,"ntp":"new"},"expected_variables":{"account":9007199254740993,"ntp":"old"}}');
  });

  it('removes every variable with an empty field', async () => {
    const { user, dialog } = await openEdit('constructed', { variables: { ntp: 'old' } });
    await user.clear(dialog.getByLabelText('Variables (JSON)'));
    await user.click(dialog.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => { expect(ansibleInventoriesApi.update).toHaveBeenCalledWith('inv-1', { variables: {}, expected_variables: { ntp: 'old' } }); });
  });

  it('keeps the draft when somebody else changed them meanwhile', async () => {
    const { user, dialog } = await openEdit('static', { variables: { ntp: 'old' } });
    vi.mocked(ansibleInventoriesApi.update).mockRejectedValue(Object.assign(new Error('conflict'), { status: 409, code: 'edit_conflict' }));
    vi.mocked(ansibleInventoriesApi.get).mockResolvedValue({
      data: { id: 'inv-1', type: 'ansible-inventories', attributes: { name: 'web', 'inventory-type': 'static', variables: { ntp: 'theirs' } } },
    });
    const variables = dialog.getByLabelText('Variables (JSON)');
    await user.clear(variables);
    await user.click(variables);
    await user.paste('{"ntp":"mine"}');
    await user.click(dialog.getByRole('button', { name: 'Save Changes' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent('Someone changed these variables after you opened this form.');
    await waitFor(() => { expect(ansibleInventoriesApi.get).toHaveBeenCalledTimes(2); });
    expect(variables).toHaveValue('{"ntp":"mine"}');

    await user.click(dialog.getByRole('button', { name: 'Cancel' }));
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    expect(await screen.findByLabelText<HTMLTextAreaElement>('Variables (JSON)')).toHaveValue('{\n  "ntp": "theirs"\n}');
  });

  it('leaves them out of another edit', async () => {
    const { user, dialog } = await openEdit('static', storedAttributes());
    await user.type(dialog.getByLabelText('Description'), 'text');
    await user.click(dialog.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => { expect(ansibleInventoriesApi.update).toHaveBeenCalledWith('inv-1', { description: 'text' }); });
  });

  it.each(['{"ntp":', '["ntp"]', '12'])('refuses %s at the field', async (text) => {
    const { user, dialog } = await openEdit('static', {});
    const variables = dialog.getByLabelText('Variables (JSON)');
    await user.click(variables);
    await user.paste(text);
    await user.click(dialog.getByRole('button', { name: 'Save Changes' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent('Enter a JSON object, such as {"ntp_server": "10.0.0.1"}.');
    expect(variables).toHaveAttribute('aria-invalid', 'true');
    expect(dialog.getAllByRole('alert')).toHaveLength(1);
    expect(ansibleInventoriesApi.update).not.toHaveBeenCalled();
  });

  describe('in a browser that would round numbers', () => {
    beforeEach(() => {
      const parse = vi.spyOn(ansibleJsonApi, 'parseExactNumbers').mockImplementation((text): unknown => JSON.parse(text));
      return () => { parse.mockRestore(); };
    });

    // 1e400 reads as Infinity there, which the form would write as null.
    it.each([8080, Infinity])('leaves variables with the stored number %s alone, and edits the rest', async (port) => {
      const { user, dialog } = await openEdit('static', { variables: { nested: { port }, ntp: 'old' } });
      const variables = dialog.getByLabelText('Variables (JSON)');
      expect(variables).toBeDisabled();
      expect(variables).toHaveAccessibleDescription(/Use a browser that preserves exact numbers to edit them\./);
      await user.type(dialog.getByLabelText('Description'), 'text');
      await user.click(dialog.getByRole('button', { name: 'Save Changes' }));
      await waitFor(() => { expect(ansibleInventoriesApi.update).toHaveBeenCalledWith('inv-1', { description: 'text' }); });
    });

    it('refuses a new number', async () => {
      const { user, dialog } = await openEdit('static', { variables: { ntp: 'old' } });
      const variables = dialog.getByLabelText('Variables (JSON)');
      await user.clear(variables);
      await user.click(variables);
      await user.paste('{"port": 8080}');
      await user.click(dialog.getByRole('button', { name: 'Save Changes' }));
      expect(await dialog.findByRole('alert')).toHaveTextContent('Use a browser that preserves exact numbers to save these variables.');
      expect(ansibleInventoriesApi.update).not.toHaveBeenCalled();
    });
  });
});

describe('InventoryDetail: code fields of a constructed inventory', { timeout: 15_000 }, () => {
  it.each([
    ['Variables (JSON)', { variables: { ntp: 'old' } }, '{'],
    ['Constructed rules (YAML)', { 'source-vars': 'groups:\n  web: true' }, 'groups:'],
  ])('shows %s in colour with line numbers', async (label, attributes, first) => {
    const { dialog } = await openEdit('constructed', attributes);
    const lines = dialog.getByLabelText(label).nextElementSibling;
    expect(lines).toHaveAttribute('aria-hidden', 'true');
    expect(lines?.firstElementChild).toHaveTextContent(`1${first}`);
  });
});
