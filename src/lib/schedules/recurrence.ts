// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// A schedule's recurrence in plain words, and the builder that makes a cron expression from plain
// fields (the Schedules spec, Recurrence words and builder). An expression the builder cannot
// produce reads "Custom: <expression>" and opens in Cron mode. The words name no time zone; pages
// add it where the design shows one.

/** Weekdays in cron numbering: 0 is Sunday, 6 is Saturday. */
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEKDAYS = [1, 2, 3, 4, 5];
const WEEKEND = [0, 6];

/** The fields of each builder mode. Hours run from `from` to `to` (inclusive, 0 to 23). */
export type RecurrenceFields =
  | { mode: 'minutes'; every: number }
  | { mode: 'hours'; every: number; minute: number; from: number; to: number; days: number[] }
  | { mode: 'days'; hour: number; minute: number }
  | { mode: 'weeks'; hour: number; minute: number; days: number[] }
  | { mode: 'months'; day: number; hour: number; minute: number }
  | { mode: 'cron'; expression: string };

const pad = (n: number): string => String(n).padStart(2, '0');
const clock = (hour: number, minute: number): string => `${pad(hour)}:${pad(minute)}`;

/** A plain non-negative integer field within [min, max], or null. */
function int(field: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(field)) return null;
  const n = Number(field);
  return n >= min && n <= max ? n : null;
}

/** Sorted, distinct weekdays, or null when the field is not a plain list, a range or `*`. */
function parseDays(field: string): number[] | null {
  if (field === '*') return [];
  if (field === '1-5') return [...WEEKDAYS];
  const days: number[] = [];
  for (const part of field.split(',')) {
    const day = int(part, 0, 6);
    if (day === null || days.includes(day)) return null;
    days.push(day);
  }
  return days.sort((a, b) => a - b);
}

/** The cron day-of-week field for days: `*` for none or all, `1-5` for weekdays, else a list. */
function formatDays(days: number[]): string {
  const sorted = [...new Set(days)].sort((a, b) => a - b);
  if (sorted.length === 0 || sorted.length === 7) return '*';
  if (sorted.join(',') === WEEKDAYS.join(',')) return '1-5';
  return sorted.join(',');
}

const sameDays = (days: number[], set: number[]): boolean => days.join(',') === set.join(',');

/** "Monday", "Monday and Wednesday", "Monday, Wednesday and Friday". */
function dayList(days: number[]): string {
  const names = days.map((d) => DAY_NAMES[d]);
  return names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Splits an expression into its five fields, or null. */
function fieldsOf(expression: string): string[] | null {
  const fields = expression.trim().split(/\s+/);
  return fields.length === 5 ? fields : null;
}

/**
 * The builder fields for an expression the builder produces, or null for anything else. An
 * expression opens in the builder only when buildRecurrence(parseRecurrence(x)) returns x.
 */
export function parseRecurrence(expression: string): Exclude<RecurrenceFields, { mode: 'cron' }> | null {
  const fields = fieldsOf(expression);
  if (!fields) return null;
  const [minuteField, hourField, domField, monthField, dowField] = fields;
  if (monthField !== '*') return null;

  // Minutes: */N * * * *, or every minute.
  if (hourField === '*' && domField === '*' && dowField === '*') {
    if (minuteField === '*') return { mode: 'minutes', every: 1 };
    const every = /^\*\/(\d+)$/.exec(minuteField);
    if (every) {
      const n = int(every[1], 2, 59);
      return n === null ? null : { mode: 'minutes', every: n };
    }
  }

  const minute = int(minuteField, 0, 59);
  if (minute === null) return null;

  if (domField === '*') {
    const days = parseDays(dowField);
    if (days === null) return null;

    // Hours: every hour, */N, or a range with a step.
    if (hourField === '*') return { mode: 'hours', every: 1, minute, from: 0, to: 23, days };
    const roundTheClock = /^\*\/(\d+)$/.exec(hourField);
    if (roundTheClock) {
      const every = int(roundTheClock[1], 2, 23);
      return every === null ? null : { mode: 'hours', every, minute, from: 0, to: 23, days };
    }
    const range = /^(\d+)-(\d+)\/(\d+)$/.exec(hourField);
    if (range) {
      const from = int(range[1], 0, 23);
      const to = int(range[2], 0, 23);
      const every = int(range[3], 1, 23);
      // The builder makes only a range whose end the step reaches: its last hour is a run.
      if (from === null || to === null || every === null || from >= to || (to - from) % every !== 0) return null;
      return { mode: 'hours', every, minute, from, to, days };
    }

    const hour = int(hourField, 0, 23);
    if (hour === null) return null;
    return days.length === 0 ? { mode: 'days', hour, minute } : { mode: 'weeks', hour, minute, days };
  }

  // Months: a day of every month, any weekday.
  const day = int(domField, 1, 31);
  const hour = int(hourField, 0, 23);
  if (day === null || hour === null || dowField !== '*') return null;
  return { mode: 'months', day, hour, minute };
}

/** The last hour from `from` to `to` that a step of `every` hours reaches. */
export function lastReachedHour(from: number, to: number, every: number): number {
  // An interval being typed (empty or zero) reaches only the first hour.
  if (to <= from || !(every >= 1)) return from;
  return from + Math.floor((to - from) / every) * every;
}

/** The cron expression the builder fields describe. */
export function buildRecurrence(fields: RecurrenceFields): string {
  switch (fields.mode) {
    case 'minutes':
      return fields.every <= 1 ? '* * * * *' : `*/${fields.every} * * * *`;
    case 'hours': {
      const allDay = fields.from === 0 && fields.to === 23;
      let hours: string;
      if (allDay) hours = fields.every <= 1 ? '*' : `*/${fields.every}`;
      else {
        // The range ends at the last hour the step reaches, so its end is a run. The same first
        // and last run is that one run a day; a one-hour range would not reopen in the builder.
        const last = lastReachedHour(fields.from, fields.to, fields.every);
        hours = last === fields.from ? String(fields.from) : `${fields.from}-${last}/${fields.every}`;
      }
      return `${fields.minute} ${hours} * * ${formatDays(fields.days)}`;
    }
    case 'days':
      return `${fields.minute} ${fields.hour} * * *`;
    case 'weeks':
      return `${fields.minute} ${fields.hour} * * ${formatDays(fields.days)}`;
    case 'months':
      return `${fields.minute} ${fields.hour} ${fields.day} * *`;
    case 'cron':
      return fields.expression.trim().split(/\s+/).join(' ');
  }
}

/** A schedule's recurrence in plain words, such as "Every 2 hours, 06:00 to 20:00". */
export function describeRecurrence(expression: string): string {
  const normalized = expression.trim().split(/\s+/).join(' ');
  const fields = parseRecurrence(normalized);
  if (!fields || buildRecurrence(fields) !== normalized) return `Custom: ${expression}`;

  switch (fields.mode) {
    case 'minutes':
      if (fields.every === 1) return 'Every minute';
      // The step counts from the top of each hour, so one that does not divide it leaves a shorter gap.
      return `Every ${fields.every} minutes${60 % fields.every === 0 ? '' : ', starting over each hour'}`;
    case 'hours': {
      const allDay = fields.from === 0 && fields.to === 23;
      const interval = fields.every === 1 ? 'Every hour' : `Every ${fields.every} hours`;
      let words: string;
      if (allDay) {
        const at = fields.minute === 0 ? '' : ` at :${pad(fields.minute)}`;
        words = fields.every === 1 ? `${interval}${at}` : `${interval}${at}, round the clock`;
      } else {
        words = `${interval}, ${clock(fields.from, fields.minute)} to ${clock(fields.to, fields.minute)}`;
      }
      if (fields.days.length === 0) return words;
      if (sameDays(fields.days, WEEKDAYS)) return `${words}, weekdays`;
      if (sameDays(fields.days, WEEKEND)) return `${words}, weekends`;
      return `${words}, ${dayList(fields.days)}`;
    }
    case 'days':
      return `Every day at ${clock(fields.hour, fields.minute)}`;
    case 'weeks': {
      const at = clock(fields.hour, fields.minute);
      if (sameDays(fields.days, WEEKDAYS)) return `Weekdays at ${at}`;
      if (sameDays(fields.days, WEEKEND)) return `Weekends at ${at}`;
      return `Every ${dayList(fields.days)} at ${at}`;
    }
    case 'months':
      return `On day ${fields.day} of every month at ${clock(fields.hour, fields.minute)}`;
  }
}
