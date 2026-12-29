// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { describe, expect, it } from 'vitest';
import { organizationNameFor, organizationNameProblem } from './organizationName';

// The API's rule, written out here on purpose: the function must satisfy it, not define it.
const accepted = (name: string) => /^[A-Za-z0-9_-]{1,200}$/.test(name) && /[A-Za-z0-9]/.test(name);

describe('organizationNameFor', () => {
  it.each([
    ['Acme Cloud', 'Acme-Cloud'],
    ['  Acme   Cloud  ', 'Acme-Cloud'],
    ['Café', 'Cafe'],
    ['Ærø', 'AEro'],
    ["O'Neil & Sons", 'ONeil-Sons'],
    ['O’Neil', 'ONeil'],
    ['a/b?c#d%e:f', 'a-b-c-d-e-f'],
    ['Acme (EU)', 'Acme-EU'],
    ['Acme - Cloud', 'Acme-Cloud'],
    ['東京', ''],
    ['東京 1', '1'],
    ['..', ''],
    ['-', ''],
    ['__', ''],
    ['', ''],
  ])('turns %j into %j', (typed, name) => {
    expect(organizationNameFor(typed)).toBe(name);
  });

  // 5,000 strings of up to 60 characters, from a fixed seed so that a failure repeats.
  const signs = [...'abzABZ019_-  ./\\?#%:&()\'"+@’éüñßæØłđ東京🚀́\t'];
  const generated = () => {
    let seed = 1685;
    const next = (below: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor((seed / 2147483648) * below);
    };
    return Array.from({ length: 5000 }, () => Array.from({ length: next(61) }, () => signs[next(signs.length)]).join(''));
  };

  it('gives nothing or a name the API accepts', () => {
    const names = generated().map((typed) => ({ typed, name: organizationNameFor(typed) }));
    expect(names.filter(({ name }) => name !== '' && !accepted(name))).toEqual([]);
    // Both outcomes occur, so the check above is not empty.
    expect(names.some(({ name }) => name === '')).toBe(true);
    expect(names.filter(({ name }) => name !== '').length).toBeGreaterThan(1000);
  });

  it('leaves a name that follows the rule as it is', () => {
    const names = [...generated().map(organizationNameFor).filter(Boolean), 'Acme', 'acme-1', 'a_b', '7', '-a-', 'a--b', 'x'.repeat(200)];
    expect(names.filter((name) => organizationNameFor(name) !== name)).toEqual([]);
  });
});

describe('organizationNameProblem', () => {
  it('says nothing about an empty field or a usable name', () => {
    expect(organizationNameProblem('')).toBeUndefined();
    expect(organizationNameProblem('   ')).toBeUndefined();
    expect(organizationNameProblem('Acme Cloud')).toBeUndefined();
    expect(organizationNameProblem('x'.repeat(200))).toBeUndefined();
  });

  it('names what is missing', () => {
    expect(organizationNameProblem('東京')).toBe('Use at least one letter from a to z or a number.');
  });

  it('counts the characters of the final name', () => {
    expect(organizationNameProblem('x'.repeat(201))).toMatch(/too long/);
    expect(organizationNameProblem('ß'.repeat(101))).toMatch(/too long/);
  });
});
