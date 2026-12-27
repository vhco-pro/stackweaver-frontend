// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.
// @vitest-environment node

import { build, type ConfigEnv, type Rollup } from 'vite';
import { expect, it } from 'vitest';
import config from '../vite.config';

/** The code a build with this repository's build settings makes of a module that logs. */
async function built(mode: string): Promise<string> {
  const env: ConfigEnv = { command: 'build', mode };
  const { build: options } = (config)(env);
  const entry = '\0logs';
  const result = await build({
    configFile: false, logLevel: 'silent', mode,
    build: { ...options, manifest: false, write: false, rolldownOptions: { ...options?.rolldownOptions, input: entry } },
    plugins: [{
      name: 'logs',
      resolveId: (id) => (id === entry ? id : null),
      load: (id) => (id === entry ? "try { globalThis.start(); } catch (e) { console.error('it failed', e); globalThis.recover(e); }" : null),
    }],
  });
  return (result as Rollup.RollupOutput).output.map((chunk) => (chunk.type === 'chunk' ? chunk.code : '')).join('\n');
}

it('drops console calls from a production build and keeps the code around them', async () => {
  const code = await built('production');
  expect(code).toContain('recover');
  expect(code).not.toContain('console');
});

it('keeps console calls in a development build', async () => {
  expect(await built('development')).toContain('console.error');
});
