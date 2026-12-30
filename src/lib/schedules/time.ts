// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Times on the Schedules pages: a run's local time in its schedule's zone, how far away it is, and
// the clock-change sentences (the Schedules spec, Pages). Upcoming runs carry their own offset
// from the scheduler (S1); a past instant is placed in the zone with Intl.

import { formatClock, readTimeFormat } from '@/lib/timeFormat';
import type { ClockChange } from './api';

const MINUTE = 60_000;

/** The wall time "HH:MM" of an instant at a UTC offset. */
export function wallTimeAt(iso: string, offsetSeconds: number): string {
  return new Date(Date.parse(iso) + offsetSeconds * 1000).toISOString().slice(11, 16);
}

/** The local day "YYYY-MM-DD" of an instant at a UTC offset. */
export function wallDayAt(iso: string, offsetSeconds: number): string {
  return new Date(Date.parse(iso) + offsetSeconds * 1000).toISOString().slice(0, 10);
}

/** An instant's local day, wall time and minutes since local midnight in a time zone. */
export function zonedParts(iso: string | number, timeZone: string): { day: string; time: string; minutes: number } {
  const date = typeof iso === 'number' ? new Date(iso) : new Date(iso);
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-GB', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(date);
  } catch {
    parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(date);
  }
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  const hour = get('hour') === '24' ? '00' : get('hour');
  return { day: `${get('year')}-${get('month')}-${get('day')}`, time: `${hour}:${get('minute')}`, minutes: Number(hour) * 60 + Number(get('minute')) };
}

/** A wall time "HH:MM" as the user's clock preference shows it. */
export function showClock(hhmm: string): string {
  return formatClock(hhmm, readTimeFormat());
}

/** "in 14 min", "in 2 h 14 min", "1 h 46 min ago", "in 3 days", "just now". */
export function distance(iso: string, now: number = Date.now()): string {
  const diff = Date.parse(iso) - now;
  const future = diff >= 0;
  const text = span(Math.abs(diff));
  if (!text) return future ? 'in under a minute' : 'just now';
  return future ? `in ${text}` : `${text} ago`;
}

/** A length of time as "14 min", "2 h 14 min" or "3 days"; empty under a minute. */
export function span(ms: number): string {
  const mins = Math.round(ms / MINUTE);
  if (mins < 1) return '';
  if (mins < 60) return `${mins} min`;
  if (mins >= 48 * 60) return `${Math.round(mins / (24 * 60))} days`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Today", "Tomorrow" or "Sun 28 Mar" for a local day "YYYY-MM-DD", against today's local day. */
export function dayLabel(day: string, today: string): string {
  if (day === today) return 'Today';
  const next = new Date(Date.parse(`${today}T00:00:00Z`) + 24 * 60 * MINUTE).toISOString().slice(0, 10);
  if (day === next) return 'Tomorrow';
  const d = new Date(`${day}T00:00:00Z`);
  return `${DAY_NAMES[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** "Sun 28 Mar 2027" for a local day "YYYY-MM-DD". */
export function longDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  return `${DAY_NAMES[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** The zone's offset from UTC in seconds at an instant, to the minute. */
export function utcOffsetSecondsAt(at: number, timeZone: string): number {
  const { day, time } = zonedParts(at, timeZone);
  return (Date.parse(`${day}T${time}:00Z`) - Math.floor(at / 60_000) * 60_000) / 1000;
}

/** The first instant for a schedule wall time, or null if the clocks skip it. */
export function scheduleWindowInstant(value: string, timeZone: string): string | null {
  const wall = Date.parse(`${value}Z`);
  if (!Number.isFinite(wall)) return null;
  const day = 86_400_000;
  for (const sample of [wall - day, wall + day]) {
    const instant = wall - utcOffsetSecondsAt(sample, timeZone) * 1000;
    const local = zonedParts(instant, timeZone);
    if (`${local.day.padStart(10, '0')}T${local.time}` === value) return new Date(instant).toISOString();
  }
  return null;
}

/** "UTC+1", "UTC+10:30", "UTC" for an offset in seconds. */
export function utcOffsetLabel(offsetSeconds: number): string {
  if (offsetSeconds === 0) return 'UTC';
  const sign = offsetSeconds < 0 ? '-' : '+';
  const abs = Math.abs(offsetSeconds);
  const h = Math.floor(abs / 3600);
  const m = Math.round((abs % 3600) / 60);
  return `UTC${sign}${h}${m ? `:${String(m).padStart(2, '0')}` : ''}`;
}

/**
 * The clock-change sentence the spec gives, built from the change itself, never from fixed times:
 * "Clocks go forward at 02:00: 02:00 to 03:00 does not exist, CET to CEST." or "Clocks go back at
 * 03:00: 02:00 to 03:00 happens twice, CEST to CET."
 */
export function clockChangeSentence(change: ClockChange): string {
  const from = showClock(change.localFrom);
  const to = showClock(change.localTo);
  return change.kind === 'skipped'
    ? `Clocks go forward at ${from}: ${from} to ${to} does not exist, ${change.abbreviationBefore} to ${change.abbreviationAfter}.`
    : `Clocks go back at ${to}: ${from} to ${to} happens twice, ${change.abbreviationBefore} to ${change.abbreviationAfter}.`;
}

/** The local day of a clock change: the day of the instant just before it, at its old offset. */
export function clockChangeDay(change: ClockChange): string {
  return wallDayAt(change.at, change.offsetBeforeSeconds);
}
