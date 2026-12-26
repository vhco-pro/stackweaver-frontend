// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { describe, expect, it } from 'vitest';
import { formatTimeout, inheritedFrom } from './model';

describe('formatTimeout', () => {
  it.each([[0, 'Inherited'], [undefined, 'Inherited'], [30, '30s'], [90, '1m 30s'], [2700, '45m'], [3600, '1h'], [5400, '1h 30m']])(
    'writes %s seconds as %s',
    (seconds, text) => { expect(formatTimeout(seconds)).toBe(text); },
  );
});

describe('inheritedFrom', () => {
  it('names the operator\'s maximum', () => {
    expect(inheritedFrom('maximum')).toBe("the installation's maximum");
  });
});
