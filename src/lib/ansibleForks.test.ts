// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { describe, expect, it } from 'vitest';
import { FORKS_UNSET_LABEL, formatForks, forksText, parseForks } from './ansibleForks';

describe('ansibleForks', () => {
  it('formats 0 and unset as the ansible.cfg label, and positive values as numbers', () => {
    expect(formatForks(0)).toBe(FORKS_UNSET_LABEL);
    expect(formatForks(undefined)).toBe(FORKS_UNSET_LABEL);
    expect(formatForks(null)).toBe(FORKS_UNSET_LABEL);
    expect(formatForks(5)).toBe('5');
    expect(formatForks(25)).toBe('25');
  });

  it('converts stored forks to form text', () => {
    expect(forksText(0)).toBe('');
    expect(forksText(undefined)).toBe('');
    expect(forksText(5)).toBe('5');
  });

  it('parses form text and refuses whitespace-only, negative, or non-integer values', () => {
    expect(parseForks('')).toEqual({ forks: 0 });
    expect(parseForks(' ').error).toMatch(/whole number/i);
    expect(parseForks('   ').error).toMatch(/whole number/i);
    expect(parseForks('0')).toEqual({ forks: 0 });
    expect(parseForks('5')).toEqual({ forks: 5 });
    expect(parseForks('-1').error).toMatch(/negative/i);
    expect(parseForks('2.5').error).toMatch(/whole number/i);
    expect(parseForks('abc').error).toMatch(/whole number/i);
  });
});
