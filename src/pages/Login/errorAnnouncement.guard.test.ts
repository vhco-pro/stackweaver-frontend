// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { describe, expect, it } from 'vitest';

const pages = import.meta.glob<string>('./*.tsx', { query: '?raw', import: 'default', eager: true });

// The error of a sign-in page appears after the person pressed something, so a screen reader reads
// it only when its element is an alert. This covers the pages that render `{error}` in a paragraph. A page
// that is opened to show a failure, such as IdpFailure, has it in its content from the start.
describe('errors shown after an action on a sign-in page', () => {
  const errors = Object.entries(pages)
    .filter(([file]) => !file.endsWith('.test.tsx'))
    .flatMap(([file, source]) => (source.match(/<p\b[^>]*>\s*\{error\}/g) ?? []).map((element) => ({ file, element })));

  it('finds the error elements', () => {
    expect(errors.length).toBeGreaterThan(10);
  });

  it.each(errors)('$file announces its error', ({ element }) => {
    expect(element).toContain('role="alert"');
  });
});
