// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { describe, expect, it } from 'vitest';
import { shownVariables, storedVariables } from './variables';

describe('the variables of a step', () => {
  it.each([
    ['YAML', 'region: eu-west-1\nports:\n  - 80\n  - 443', '{"region":"eu-west-1","ports":[80,443]}'],
    ['JSON', '{"region": "eu-west-1"}', '{"region":"eu-west-1"}'],
    ['a number beyond what a browser counts exactly', 'account: 12345678901234567890', '{"account":12345678901234567890}'],
    ['text that looks like something else', 'answer: "yes"\nversion: "1.10"', '{"answer":"yes","version":"1.10"}'],
    ['only space', ' \n', ''],
  ])('stores %s as JSON', (_, typed, stored) => {
    expect(storedVariables(typed)).toBe(stored);
  });

  it.each(['{"a":{"b":[1,2.50,"1.10","yes",null,true]}}', '{"n":12345678901234567890}', '{"<<":{"a":1},"text":"two\\nlines # no comment"}'])(
    'shows %s as YAML that means the same', (stored) => {
      expect(storedVariables(shownVariables(stored))).toBe(stored);
    });

  it.each(['', '{}', 'null'])('shows no variables (%s) as an empty field', (stored) => {
    expect(shownVariables(stored)).toBe('');
  });

  it.each(['- a list', 'just text', 'a: b: c', '# only a remark'])('refuses %s in one line', (typed) => {
    expect(() => storedVariables(typed)).toThrow(/^[^\n]+\.$/);
  });
});
