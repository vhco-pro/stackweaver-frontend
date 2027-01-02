// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { describe, it, expect } from 'vitest';
import { buildRecurrence, describeRecurrence, parseRecurrence } from './recurrence';

// The Schedules spec, Recurrence words and builder (AC-12): the words for each listed expression,
// exactly, and the builder round-trip.
describe('describeRecurrence', () => {
  it.each([
    ['0 6-20/2 * * *', 'Every 2 hours, 06:00 to 20:00'],
    ['15 6-20/2 * * *', 'Every 2 hours, 06:15 to 20:15'],
    ['30 6-20/2 * * 1-5', 'Every 2 hours, 06:30 to 20:30, weekdays'],
    ['0 */2 * * *', 'Every 2 hours, round the clock'],
    ['5 */2 * * *', 'Every 2 hours at :05, round the clock'],
    ['*/15 * * * *', 'Every 15 minutes'],
    ['0 * * * *', 'Every hour'],
    ['0 2 * * *', 'Every day at 02:00'],
    ['0 9 * * 1-5', 'Weekdays at 09:00'],
    ['0 3 * * 2', 'Every Tuesday at 03:00'],
    ['0 0 1 * *', 'On day 1 of every month at 00:00'],
  ])('%s reads "%s"', (expression, words) => {
    expect(describeRecurrence(expression)).toBe(words);
  });

  it.each(['0 0 30 2 *', '0 0 * * 7', '0 9 1-7 * 1', '@daily', '0 9 * * MON', 'not cron', '', '0 25 * * *'])(
    'anything the builder cannot produce is custom: %s',
    (expression) => {
      expect(describeRecurrence(expression)).toBe(`Custom: ${expression}`);
    },
  );

  it('ignores surrounding and repeated spaces', () => {
    expect(describeRecurrence('  0   3 * * 2 ')).toBe('Every Tuesday at 03:00');
  });

  it('describes other builder output in the same voice', () => {
    expect(describeRecurrence('* * * * *')).toBe('Every minute');
    // The step starts again at every hour, so the last gap of the hour is shorter.
    expect(describeRecurrence('*/45 * * * *')).toBe('Every 45 minutes, starting over each hour');
    expect(describeRecurrence('5 * * * *')).toBe('Every hour at :05');
    expect(describeRecurrence('0 3 * * 1,3')).toBe('Every Monday and Wednesday at 03:00');
    expect(describeRecurrence('0 3 * * 0,6')).toBe('Weekends at 03:00');
    expect(describeRecurrence('0 6-20/2 * * 1,3,5')).toBe('Every 2 hours, 06:00 to 20:00, Monday, Wednesday and Friday');
    expect(describeRecurrence('30 18 15 * *')).toBe('On day 15 of every month at 18:30');
  });
});

describe('the recurrence builder', () => {
  it.each([
    '0 6-20/2 * * *',
    '15 6-20/2 * * *',
    '30 6-20/2 * * 1-5',
    '0 */2 * * *',
    '5 */2 * * *',
    '*/15 * * * *',
    '* * * * *',
    '0 * * * *',
    '5 * * * *',
    '0 2 * * *',
    '0 9 * * 1-5',
    '0 3 * * 2',
    '0 3 * * 1,3',
    '0 3 * * 0,6',
    '0 0 1 * *',
  ])('round-trips %s', (expression) => {
    const fields = parseRecurrence(expression);
    expect(fields).not.toBeNull();
    expect(buildRecurrence(fields!)).toBe(expression);
  });

  it('opens an expression it cannot build in Cron mode', () => {
    expect(parseRecurrence('0 0 30 2 *')).toBeNull();
    expect(parseRecurrence('0 9 1-7 * 1')).toBeNull();
  });

  it('builds the Hours builder with the same first and last run as that one run, and round-trips it', () => {
    for (const days of [[], [1, 2, 3, 4, 5]]) {
      const expression = buildRecurrence({ mode: 'hours', every: 2, minute: 0, from: 6, to: 6, days });
      expect(expression).toBe(days.length ? '0 6 * * 1-5' : '0 6 * * *');
      const fields = parseRecurrence(expression);
      expect(fields).not.toBeNull();
      expect(buildRecurrence(fields!)).toBe(expression);
    }
  });

  it('builds an Hours range only to a last run the step reaches', () => {
    expect(buildRecurrence({ mode: 'hours', every: 2, minute: 45, from: 6, to: 19, days: [] })).toBe('45 6-18/2 * * *');
    expect(buildRecurrence({ mode: 'hours', every: 3, minute: 0, from: 6, to: 20, days: [] })).toBe('0 6-18/3 * * *');
  });

  it('reads a range whose end the step does not reach as a custom expression, in words and in the builder', () => {
    expect(parseRecurrence('45 6-19/2 * * *')).toBeNull();
    expect(describeRecurrence('45 6-19/2 * * *')).toBe('Custom: 45 6-19/2 * * *');
  });

  it('builds each mode from plain fields', () => {
    expect(buildRecurrence({ mode: 'minutes', every: 10 })).toBe('*/10 * * * *');
    expect(buildRecurrence({ mode: 'hours', every: 2, minute: 0, from: 6, to: 20, days: [1, 2, 3, 4, 5] })).toBe('0 6-20/2 * * 1-5');
    expect(buildRecurrence({ mode: 'hours', every: 3, minute: 30, from: 0, to: 23, days: [] })).toBe('30 */3 * * *');
    expect(buildRecurrence({ mode: 'days', hour: 2, minute: 0 })).toBe('0 2 * * *');
    expect(buildRecurrence({ mode: 'weeks', hour: 3, minute: 0, days: [5, 2] })).toBe('0 3 * * 2,5');
    expect(buildRecurrence({ mode: 'months', day: 1, hour: 0, minute: 0 })).toBe('0 0 1 * *');
    expect(buildRecurrence({ mode: 'cron', expression: ' 0 0 30 2 * ' })).toBe('0 0 30 2 *');
  });
});
