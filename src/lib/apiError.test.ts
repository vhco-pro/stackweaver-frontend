// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { afterEach, expect, it, vi } from 'vitest';
import { workspacesApi } from '@/api/client';
import { apiErrorDetail, hasStatus } from './apiError';

afterEach(() => { vi.restoreAllMocks(); });

// Through the real client, so the helpers cannot drift from the errors it throws.
it('reads the reason and the status of an answer the API client refused', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({ errors: [{ status: '409', title: 'Conflict', detail: 'The workspace is locked.' }] }, { status: 409 }),
  );
  const error: unknown = await workspacesApi.unlock('ws-one').catch((caught: unknown) => caught);

  expect(apiErrorDetail(error, 'fallback')).toBe('The workspace is locked.');
  expect(hasStatus(error, 409)).toBe(true);
  expect(hasStatus(error, 422)).toBe(false);
});

it('falls back when there is no reason', () => {
  expect(apiErrorDetail(new Error(''), 'fallback')).toBe('fallback');
  expect(apiErrorDetail(undefined, 'fallback')).toBe('fallback');
  expect(hasStatus(undefined, 409)).toBe(false);
});
