// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { describe, expect, it } from 'vitest';
import { hoursText, minutesText, parseTimeoutHours, parseTimeoutMinutes } from './runTimeout';

describe('parseTimeoutMinutes', () => {
  it('reads an empty field as inherit', () => {
    expect(parseTimeoutMinutes('')).toEqual({ seconds: 0 });
    expect(parseTimeoutMinutes('  ')).toEqual({ seconds: 0 });
  });

  it('converts minutes to seconds, fractions included', () => {
    expect(parseTimeoutMinutes('30')).toEqual({ seconds: 1800 });
    expect(parseTimeoutMinutes('1.5')).toEqual({ seconds: 90 });
    expect(parseTimeoutMinutes('1440')).toEqual({ seconds: 86400 });
  });

  it('refuses a negative value instead of saving it as inherit', () => {
    expect(parseTimeoutMinutes('-10').error).toMatch(/negative/);
  });

  it('leaves the largest value to the API, which knows the operator\'s maximum', () => {
    expect(parseTimeoutMinutes('2880')).toEqual({ seconds: 172800 });
  });

  it('refuses text that is not a number', () => {
    expect(parseTimeoutMinutes('abc').error).toBeDefined();
  });
});

describe('parseTimeoutHours', () => {
  it('reads hours with the same rules', () => {
    expect(parseTimeoutHours('')).toEqual({ seconds: 0 });
    expect(parseTimeoutHours('48')).toEqual({ seconds: 172800 });
    expect(parseTimeoutHours('0.5')).toEqual({ seconds: 1800 });
    expect(parseTimeoutHours('-1').error).toMatch(/negative/);
    expect(parseTimeoutHours('abc').error).toMatch(/hours/);
  });

  it('round-trips a stored number of seconds', () => {
    expect(hoursText(0)).toBe('');
    expect(hoursText(7200)).toBe('2');
    for (const s of [1, 30, 100, 2700, 86400, 172800]) expect(parseTimeoutHours(hoursText(s))).toEqual({ seconds: s });
  });
});

describe('minutesText', () => {
  it('shows inherit as empty and keeps seconds that are not whole minutes', () => {
    expect(minutesText(0)).toBe('');
    expect(minutesText(undefined)).toBe('');
    expect(minutesText(3600)).toBe('60');
    expect(minutesText(90)).toBe('1.5');
  });

  it('round-trips any whole number of seconds', () => {
    for (const s of [1, 7, 59, 61, 100, 3599, 7200, 86400]) {
      expect(parseTimeoutMinutes(minutesText(s))).toEqual({ seconds: s });
    }
  });
});
