// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { expect, it } from 'vitest';
import { keptStateReason } from './keptStateReason';

it('says a known reason in words and names one this build does not know', () => {
  expect(keptStateReason('state-superseded')).toMatch(/^The state of the workspace changed/);
  expect(keptStateReason('unknown')).toBe('The state was refused for a reason that was not recorded.');
  expect(keptStateReason('state-new-code')).toBe('The state was refused (state-new-code).');
});
