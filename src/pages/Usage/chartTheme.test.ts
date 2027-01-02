// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { expect, it } from 'vitest';
import { formatDuration } from './chartTheme';
import { resolveWindow } from './useAnalytics';

it.each([
  [59.6, '1m'], [119.6, '2m'], [125, '2m 5s'], [3599.7, '1h'], [7190, '2h'], [3660, '1h 1m'],
])('rounds %s seconds to %s', (seconds, text) => {
  expect(formatDuration(seconds)).toBe(text);
});

it('names whole days for a preset and no day count for a month in progress', () => {
  const now = new Date('2027-01-01T08:15:00Z');
  expect(resolveWindow('7d', now).comparisonLabel).toBe('vs previous 7 days');
  expect(resolveWindow('mtd', now).comparisonLabel).toBe('vs the same length of time before it');
});
