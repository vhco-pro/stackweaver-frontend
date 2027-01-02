// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { expect, it } from 'vitest';

const eslint = new ESLint({ cwd: resolve(dirname(fileURLToPath(import.meta.url)), '../..') });

it.each([
  'src/api/client.ts',
  'src/utils/jsonapi.ts',
  'src/utils/ansible-jsonapi.ts',
])('enforces the unsafe-value rules for %s', async (file) => {
  const config = await eslint.calculateConfigForFile(file);

  expect(config?.rules).toMatchObject({
    '@typescript-eslint/no-unsafe-argument': [2],
    '@typescript-eslint/no-unsafe-assignment': [2],
    '@typescript-eslint/no-unsafe-call': [2],
    '@typescript-eslint/no-unsafe-member-access': [2],
    '@typescript-eslint/no-unsafe-return': [2],
  });
});
