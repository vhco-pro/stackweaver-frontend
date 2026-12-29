// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { afterEach, expect, it, vi } from 'vitest';
import { registryApi } from './client';

afterEach(() => { vi.unstubAllGlobals(); });

it('sends plugin protocols, the signing key and signed checksums with the platform archive', async () => {
  const zip = new File(['archive'], 'terraform-provider-demo_1.0.0_linux_amd64.zip');
  const shasums = new File(['checksums'], 'SHA256SUMS');
  const signature = new File(['signature'], 'SHA256SUMS.sig');
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation((_url, init) => {
    const body = init?.body;
    if (!(body instanceof FormData)) throw new Error('Reading the multipart upload');
    if (!body.has('key_id')) {
      return Promise.resolve(Response.json({
        errors: [{ detail: 'key_id is required (the GPG key that signed SHA256SUMS)' }],
      }, { status: 422 }));
    }
    expect(body.get('key_id')).toBe('ABCD1234');
    expect(body.get('shasums')).toEqual(shasums);
    expect(body.get('shasums_sig')).toEqual(signature);
    expect(body.get('file')).toEqual(zip);
    expect(body.get('os')).toBe('linux');
    expect(body.get('arch')).toBe('amd64');
    expect(body.get('protocols')).toBe('6.0');
    return Promise.resolve(Response.json({}, { status: 201 }));
  });
  vi.stubGlobal('fetch', fetch);

  await expect(registryApi.providers.publishPlatform(
    'acme', 'private', 'acme', 'demo', '1.0.0', 'linux', 'amd64', zip,
    { keyId: 'ABCD1234', shasums, signature, protocols: '6.0' },
  )).resolves.toBeDefined();
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch.mock.calls[0][0]).toMatch(/\/api\/v2\/organizations\/acme\/registry-providers\/private\/acme\/demo\/versions\/1\.0\.0\/platforms$/);
});

it('waits for Retry-After before sending the same archive again', async () => {
  vi.useFakeTimers();
  try {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json({ errors: [{ detail: 'Registry publish limit reached' }] }, {
        status: 503, headers: { 'Retry-After': '5' },
      }))
      .mockResolvedValueOnce(Response.json({}, { status: 201 }));
    vi.stubGlobal('fetch', fetch);
    const onWaiting = vi.fn();
    const upload = registryApi.providers.publishPlatform(
      'acme', 'private', 'acme', 'demo', '1.0.0', 'linux', 'amd64', new File([], 'archive.zip'),
      { keyId: 'ABCD1234', shasums: new File([], 'SHA256SUMS'), signature: new File([], 'SHA256SUMS.sig'), protocols: '5.0' },
      onWaiting,
    );
    const result = expect(upload).resolves.toBeDefined();
    await vi.advanceTimersByTimeAsync(4999);
    expect(fetch).toHaveBeenCalledOnce();
    expect(onWaiting).toHaveBeenCalledWith(5);
    await vi.advanceTimersByTimeAsync(1);
    await result;
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1]).toEqual(fetch.mock.calls[0]);
    expect(onWaiting).toHaveBeenLastCalledWith(null);
  } finally {
    vi.useRealTimers();
  }
});

it.each([
  [503, 'Publishing the provider platform failed'],
  [409, 'platform linux/amd64 already exists for this version'],
])('surfaces HTTP %i with the API detail', async (status, detail) => {
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockResolvedValue(Response.json({ errors: [{ detail }] }, { status }));
  vi.stubGlobal('fetch', fetch);
  await expect(registryApi.providers.publishPlatform(
    'acme', 'private', 'acme', 'demo', '1.0.0', 'linux', 'amd64', new File([], 'archive.zip'),
    { keyId: 'ABCD1234', shasums: new File([], 'SHA256SUMS'), signature: new File([], 'SHA256SUMS.sig'), protocols: '5.0' },
  )).rejects.toMatchObject({ status, message: detail });
  expect(fetch).toHaveBeenCalledOnce();
});

it('preserves the multipart field from a publish validation response', async () => {
  const detail = 'The signature does not match SHA256SUMS';
  vi.stubGlobal('fetch', vi.fn<typeof globalThis.fetch>().mockResolvedValue(
    Response.json({ errors: [{ detail }], meta: { field: 'shasums_sig' } }, { status: 422 }),
  ));
  await expect(registryApi.providers.publishPlatform(
    'acme', 'private', 'acme', 'demo', '1.0.0', 'linux', 'amd64', new File([], 'archive.zip'),
    { keyId: 'ABCD1234', shasums: new File([], 'SHA256SUMS'), signature: new File([], 'SHA256SUMS.sig'), protocols: '5.0' },
  )).rejects.toMatchObject({ status: 422, message: detail, field: 'shasums_sig' });
});
