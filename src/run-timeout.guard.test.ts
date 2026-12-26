// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// A time limit of 0 means "use the next level's", never "unlimited" (#1618, AC-11). No page may say
// otherwise.

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const SRC = dirname(fileURLToPath(import.meta.url));
// In two parts, so that this file does not hold it.
const FORBIDDEN = ['No', 'timeout'].join(' ');

it('no source file says that a job has no time limit', () => {
  const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter(f => /\.(ts|tsx)$/.test(f));
  expect(files.length).toBeGreaterThan(100);
  expect(files.filter(f => readFileSync(join(SRC, f), 'utf8').includes(FORBIDDEN))).toEqual([]);
});
