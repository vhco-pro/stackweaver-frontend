// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { describe, it, expect, beforeEach } from 'vitest';
import { clockChangeDay, clockChangeSentence, dayLabel, distance, utcOffsetLabel, wallDayAt, wallTimeAt, zonedParts } from './time';
import type { ClockChange } from './api';

const spring: ClockChange = {
  at: '2027-03-28T01:00:00Z', offsetBeforeSeconds: 3600, offsetAfterSeconds: 7200,
  abbreviationBefore: 'CET', abbreviationAfter: 'CEST', localFrom: '02:00', localTo: '03:00', kind: 'skipped',
};
const fall: ClockChange = {
  at: '2027-10-31T01:00:00Z', offsetBeforeSeconds: 7200, offsetAfterSeconds: 3600,
  abbreviationBefore: 'CEST', abbreviationAfter: 'CET', localFrom: '02:00', localTo: '03:00', kind: 'repeated',
};

beforeEach(() => { localStorage.clear(); });

describe('schedule times', () => {
  it('places an instant at its offset', () => {
    expect(wallTimeAt('2027-03-28T01:00:00Z', 7200)).toBe('03:00');
    expect(wallDayAt('2027-03-27T23:30:00Z', 3600)).toBe('2027-03-28');
  });

  it('places an instant in a time zone', () => {
    expect(zonedParts('2027-03-28T01:00:00Z', 'Europe/Brussels')).toEqual({ day: '2027-03-28', time: '03:00', minutes: 180 });
    expect(zonedParts('2027-03-28T01:00:00Z', 'Not/AZone').time).toBe('01:00');
  });

  it('says how far away an instant is', () => {
    const now = Date.parse('2027-01-01T09:46:00Z');
    expect(distance('2027-01-01T10:00:00Z', now)).toBe('in 14 min');
    expect(distance('2027-01-01T12:00:00Z', now)).toBe('in 2 h 14 min');
    expect(distance('2027-01-01T08:00:00Z', now)).toBe('1 h 46 min ago');
    expect(distance('2027-01-01T09:46:10Z', now)).toBe('in under a minute');
    expect(distance('2027-01-04T09:46:00Z', now)).toBe('in 3 days');
  });

  it('names days and offsets', () => {
    expect(dayLabel('2027-03-28', '2027-03-28')).toBe('Today');
    expect(dayLabel('2027-03-29', '2027-03-28')).toBe('Tomorrow');
    expect(dayLabel('2027-03-31', '2027-03-28')).toBe('Wed 31 Mar');
    expect(utcOffsetLabel(3600)).toBe('UTC+1');
    expect(utcOffsetLabel(37800)).toBe('UTC+10:30');
    expect(utcOffsetLabel(0)).toBe('UTC');
  });

  it('builds the clock-change sentences from the change', () => {
    expect(clockChangeSentence(spring)).toBe('Clocks go forward at 02:00: 02:00 to 03:00 does not exist, CET to CEST.');
    expect(clockChangeSentence(fall)).toBe('Clocks go back at 03:00: 02:00 to 03:00 happens twice, CEST to CET.');
    expect(clockChangeDay(spring)).toBe('2027-03-28');
  });

  it('follows the 12-hour preference', () => {
    localStorage.setItem('general-preferences', JSON.stringify({ timeFormat: '12h' }));
    expect(clockChangeSentence(spring)).toBe('Clocks go forward at 2:00 AM: 2:00 AM to 3:00 AM does not exist, CET to CEST.');
  });
});
