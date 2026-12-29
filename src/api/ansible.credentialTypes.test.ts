// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The wire shapes of credential types and of credentials of a custom type (#991). The members of a
// type's two documents are AWX's and pass through unchanged in both directions.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { ansibleCredentialsApi, ansibleCredentialTypesApi } from './ansible';
import { getAnsibleCredentialFromJsonApi, getAnsibleCredentialTypeFromJsonApi } from '../utils/ansible-jsonapi';

/** Answers every request with a document, and returns what was sent. */
function capture(answer: unknown = { data: { id: 'x', type: 'x', attributes: {} } }) {
  const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(
    new Response(JSON.stringify(answer), { status: 200, headers: { 'Content-Type': 'application/json' } }),
  ));
  vi.stubGlobal('fetch', fetchMock);
  return () => {
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    return {
      path: url.replace(/^.*\/api\/v2/, ''),
      method: init.method ?? 'GET',
      body: typeof init.body === 'string' ? JSON.parse(init.body) as { data: Record<string, unknown> } : undefined,
    };
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const inputs = { fields: [{ id: 'api_token', label: 'API Token', help_text: 'From the console', secret: true }], required: ['api_token'] };
const injectors = { env: { CLOUD_TOKEN: '{{api_token}}' }, extra_vars: { some_var: '{{api_token}}' }, file: { 'template.cert': '{{api_token}}' } };

describe('ansibleCredentialTypesApi', () => {
  it('lists the types of an organization page by page', async () => {
    const sent = capture({ data: [] });
    await ansibleCredentialTypesApi.list('acme', { page: 2, pageSize: 100 });
    const url = new URL(sent().path, 'http://localhost');
    expect(url.pathname).toBe('/organizations/acme/ansible/credential-types');
    expect(url.searchParams.get('page[number]')).toBe('2');
    expect(url.searchParams.get('page[size]')).toBe('100');
  });

  it('creates a type with the two documents as they are', async () => {
    const sent = capture();
    await ansibleCredentialTypesApi.create('acme', { name: 'Cloud', description: 'A cloud', inputs, injectors });
    expect(sent()).toEqual({
      path: '/organizations/acme/ansible/credential-types',
      method: 'POST',
      body: { data: { type: 'ansible-credential-types', attributes: { name: 'Cloud', description: 'A cloud', inputs, injectors } } },
    });
  });

  it('changes only the attributes it is given', async () => {
    const sent = capture();
    await ansibleCredentialTypesApi.update('type-1', { injectors });
    expect(sent()).toEqual({
      path: '/ansible/credential-types/type-1',
      method: 'PATCH',
      body: { data: { type: 'ansible-credential-types', attributes: { injectors } } },
    });
  });

  it('deletes a type', async () => {
    const sent = capture({});
    await ansibleCredentialTypesApi.delete('type-1');
    expect(sent()).toMatchObject({ path: '/ansible/credential-types/type-1', method: 'DELETE' });
  });

  it('reads a type', () => {
    expect(getAnsibleCredentialTypeFromJsonApi({
      id: 'type-1',
      type: 'ansible-credential-types',
      attributes: { name: 'Cloud', description: '', inputs, injectors, 'credential-count': 3 },
    })).toMatchObject({ id: 'type-1', name: 'Cloud', description: '', inputs, injectors, credential_count: 3 });
  });

  it('reads a type whose documents are empty', () => {
    const read = getAnsibleCredentialTypeFromJsonApi({ id: 'type-1', type: 'ansible-credential-types', attributes: { name: 'Empty' } });
    expect(read).toMatchObject({ inputs: {}, injectors: {}, credential_count: 0 });
  });
});

describe('ansibleCredentialsApi with a custom type', () => {
  it('sends the type and a value per field on create', async () => {
    const sent = capture();
    await ansibleCredentialsApi.create('acme', {
      name: 'cloud', type: 'custom', project_id: null, credential_type_id: 'type-1',
      inputs: { api_token: 's3cret', verify: false, region: null },
    });
    const data = sent().body!.data as { attributes: Record<string, unknown>; relationships: unknown };
    expect(data.attributes['credential-type']).toBe('custom');
    expect(data.attributes.inputs).toEqual({ api_token: 's3cret', verify: false, region: null });
    expect(data.relationships).toEqual({
      project: { data: null },
      'credential-type': { data: { id: 'type-1', type: 'ansible-credential-types' } },
    });
  });

  it('sends no custom member for a built-in type', async () => {
    const sent = capture();
    await ansibleCredentialsApi.create('acme', { name: 'key', type: 'ssh', credential_type_id: 'type-1', inputs: { a: 'b' } });
    const data = sent().body!.data as { attributes: Record<string, unknown>; relationships?: unknown };
    expect(data.attributes).not.toHaveProperty('inputs');
    expect(data.relationships).toBeUndefined();
  });

  it('sends only the changed fields on update, and none when none changed', async () => {
    let sent = capture();
    await ansibleCredentialsApi.update('cred-1', { name: 'cloud', inputs: { api_token: null } });
    expect((sent().body!.data as { attributes: unknown }).attributes).toEqual({ name: 'cloud', inputs: { api_token: null } });
    sent = capture();
    await ansibleCredentialsApi.update('cred-1', { name: 'cloud' });
    expect((sent().body!.data as { attributes: unknown }).attributes).toEqual({ name: 'cloud' });
  });

  it('reads the type, the values and which secrets are stored', () => {
    expect(getAnsibleCredentialFromJsonApi({
      id: 'cred-1',
      type: 'ansible-credentials',
      attributes: {
        name: 'cloud', 'credential-type': 'custom', 'credential-type-name': 'Cloud', inputs: { region: 'eu' }, 'secret-inputs-set': ['api_token'],
      },
      relationships: { 'credential-type': { data: { id: 'type-1', type: 'ansible-credential-types' } } },
    })).toMatchObject({
      type: 'custom', credential_type_id: 'type-1', credential_type_name: 'Cloud', inputs: { region: 'eu' }, secret_inputs_set: ['api_token'],
    });
  });
});
