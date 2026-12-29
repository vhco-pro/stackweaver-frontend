// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// A status is a soft tinted pill (components/ui/status-pill.tsx, tones in STATUS_TONES in lib/ramps.ts),
// never a solid fill. This reads every page and component and fails on a Badge painted solid green,
// red, blue, amber or yellow, or on the solid destructive variant. A count, a tag or a button may
// stay as it is; a Badge that is truly not a status says so with `// status-badge: not a status`
// on the line before it.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = dirname(fileURLToPath(import.meta.url));

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return name.endsWith('.tsx') && !name.includes('.test.') ? [path] : [];
  });
}

const SOLID_COLOUR = /\bbg-(green|red|blue|amber|yellow|emerald|orange)-\d{3}(?![\d/])/;

describe('status badges', () => {
  it('are never a solid fill', () => {
    const offenders: string[] = [];
    for (const file of sources(SRC)) {
      const text = readFileSync(file, 'utf8');
      for (const match of text.matchAll(/<Badge\b[^>]*>/g)) {
        const before = text.slice(0, match.index).trimEnd().split('\n').pop() ?? '';
        if (before.includes('status-badge: not a status')) continue;
        if (/variant="destructive"/.test(match[0]) || SOLID_COLOUR.test(match[0])) {
          offenders.push(`${relative(SRC, file)}: ${match[0].slice(0, 80)}`);
        }
      }
    }
    expect(offenders, 'use StatusPill for a status').toEqual([]);
  });
});
