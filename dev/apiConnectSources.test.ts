// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.
// @vitest-environment node

import assert from 'node:assert/strict';
import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
});

const defaultConnectSrc = "connect-src 'self' https: ws: wss:";

it.each([
  ['localhost Compose', 'http://localhost:8022/api/v2', undefined, ' http://localhost:8022'],
  ['tunnel Compose', 'https://stackweaver.vhco.pro/api/v2', undefined, ''],
  ['worktree slot', 'http://localhost:8101/api/v2', 'http://localhost:8101', ' http://localhost:8101'],
  ['explicit override', 'http://localhost:8022/api/v2', 'http://localhost:8101', ' http://localhost:8101'],
  ['remote HTTP API', 'http://localhost.example:8022/api/v2', undefined, ''],
  ['relative API URL', '/api/v2', undefined, ''],
  ['unset API URL', undefined, undefined, ''],
])('sets the API connection policy for %s', async (_mode, apiUrl, extraConnectSrc, expectedSource) => {
  vi.stubEnv('VITE_API_URL', apiUrl);
  vi.stubEnv('VITE_EXTRA_CONNECT_SRC', extraConnectSrc);
  vi.resetModules();
  const { default: config } = await import('../vite.config');
  const { server } = config({ command: 'serve', mode: 'development' });
  const csp = server?.headers?.['Content-Security-Policy'];
  assert(typeof csp === 'string');
  const connectSrc = csp.split('; ').find((directive) =>
    directive.startsWith('connect-src '),
  );

  expect(connectSrc).toBe(defaultConnectSrc + expectedSource);
});
