// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { describe, it, expect, beforeEach } from 'vitest';
import { formatClock, localDay, parseClock, readTimeFormat, GENERAL_PREFERENCES_STORAGE_KEY } from '@/lib/timeFormat';

describe('time format', () => {
  beforeEach(() => { localStorage.clear(); });

  it('defaults to the 24-hour clock and follows the stored preference', () => {
    expect(readTimeFormat()).toBe('24h');
    localStorage.setItem(GENERAL_PREFERENCES_STORAGE_KEY, JSON.stringify({ timeFormat: '12h' }));
    expect(readTimeFormat()).toBe('12h');
  });

  it('formats in either clock', () => {
    expect(formatClock('17:05', '24h')).toBe('17:05');
    expect(formatClock('17:05', '12h')).toBe('5:05 PM');
    expect(formatClock('00:30', '12h')).toBe('12:30 AM');
    expect(formatClock('12:00', '12h')).toBe('12:00 PM');
  });

  it('reads either clock', () => {
    expect(parseClock('9')).toBe('09:00');
    expect(parseClock('0930')).toBe('09:30');
    expect(parseClock('17:00')).toBe('17:00');
    expect(parseClock('5pm')).toBe('17:00');
    expect(parseClock('5:30 PM')).toBe('17:30');
    expect(parseClock('12 am')).toBe('00:00');
    expect(parseClock('12:15 p.m.')).toBe('12:15');
    expect(parseClock('24:00')).toBeNull();
    expect(parseClock('13 pm')).toBeNull();
    expect(parseClock('9:75')).toBeNull();
    expect(parseClock('noon')).toBeNull();
  });
});

describe('date format', () => {
  beforeEach(() => { localStorage.clear(); });

  it('defaults to ISO and follows the stored preference', async () => {
    const { readDateFormat } = await import('@/lib/timeFormat');
    expect(readDateFormat()).toBe('YYYY-MM-DD');
    localStorage.setItem(GENERAL_PREFERENCES_STORAGE_KEY, JSON.stringify({ dateFormat: 'DD/MM/YYYY' }));
    expect(readDateFormat()).toBe('DD/MM/YYYY');
  });

  it('formats and reads each format', async () => {
    const { formatDate, parseDate } = await import('@/lib/timeFormat');
    expect(formatDate('2026-12-24', 'MM/DD/YYYY')).toBe('12/24/2026');
    expect(formatDate('2026-12-24', 'DD/MM/YYYY')).toBe('24/12/2026');
    expect(formatDate('2026-12-24', 'DD MMM YYYY')).toBe('24 Dec 2026');
    expect(parseDate('12/24/2026', 'MM/DD/YYYY')).toBe('2026-12-24');
    expect(parseDate('24/12/2026', 'DD/MM/YYYY')).toBe('2026-12-24');
    expect(parseDate('24 Dec 2026', 'YYYY-MM-DD')).toBe('2026-12-24');
    expect(parseDate('2026-2-3', 'DD/MM/YYYY')).toBe('2026-02-03');
    expect(parseDate('31/02/2026', 'DD/MM/YYYY')).toBeNull();
    expect(parseDate('tomorrow', 'YYYY-MM-DD')).toBeNull();
  });

  it('formats and reads a date and time in either clock', async () => {
    const { formatDateTime, parseDateTime } = await import('@/lib/timeFormat');
    expect(formatDateTime('2026-12-24T17:05', 'DD/MM/YYYY', '24h')).toBe('24/12/2026 17:05');
    expect(formatDateTime('2026-12-24T17:05', 'MM/DD/YYYY', '12h')).toBe('12/24/2026 5:05 PM');
    expect(parseDateTime('24/12/2026 5pm', 'DD/MM/YYYY')).toBe('2026-12-24T17:00');
    expect(parseDateTime('2026-12-24T17:00', 'DD/MM/YYYY')).toBe('2026-12-24T17:00');
    expect(parseDateTime('24 Dec 2026 9:30', 'YYYY-MM-DD')).toBe('2026-12-24T09:30');
    expect(parseDateTime('2026-12-24', 'YYYY-MM-DD')).toBe('2026-12-24T00:00');
    expect(parseDateTime('2026-12-24 25:00', 'YYYY-MM-DD')).toBeNull();
  });
});

it('gives the calendar day of an instant in the browser zone', () => {
  const late = new Date(2026, 11, 31, 23, 30);
  const early = new Date(2027, 0, 1, 0, 30);
  expect(localDay(late.toISOString())).toBe('2026-12-31');
  expect(localDay(early.toISOString())).toBe('2027-01-01');
});
