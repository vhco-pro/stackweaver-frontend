// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { describe, expect, it } from 'vitest';
import { attributeRefusal } from './attributeRefusal';

describe('attributeRefusal', () => {
  const at = (pointer: unknown) => Object.assign(new Error('refused'), { pointer });

  it('is the message of an error about the attribute or a member of it', () => {
    expect(attributeRefusal(at('/data/attributes/names'), 'names')).toBe('refused');
    expect(attributeRefusal(at('/data/attributes/names/3'), 'names')).toBe('refused');
  });

  it('is undefined for anything else', () => {
    expect(attributeRefusal(at('/data/attributes/names-of'), 'names')).toBeUndefined();
    expect(attributeRefusal(at(undefined), 'names')).toBeUndefined();
    expect(attributeRefusal(new Error('refused'), 'names')).toBeUndefined();
    expect(attributeRefusal(null, 'names')).toBeUndefined();
  });
});
