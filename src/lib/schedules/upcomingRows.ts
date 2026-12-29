// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The schedule detail's Upcoming section (the Schedules spec, Pages): a row per run with its day,
// local time and abbreviation, UTC time and distance; a clock-change row before the first run that
// follows each change; the moved, merged and gap notes; and the footnote. Every time and sentence
// comes from the scheduler's answer (S1), never from fixed times.

import type { ClockChange, Upcoming, UpcomingRun } from './api';
import { clockChangeDay, clockChangeSentence, dayLabel, distance, longDay, showClock, utcOffsetLabel, wallDayAt, wallTimeAt, zonedParts } from './time';

export type UpcomingItem =
  | { kind: 'change'; key: string; change: ClockChange; text: string }
  | { kind: 'run'; key: string; run: UpcomingRun; day: string; local: string; utc: string; distance: string; note?: { tone: 'warn' | 'info'; text: string } };

/** "1 h", "3 h", "30 min", "1 h 30 min". */
function span(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** How a change moves each later run in UTC (wall-clock) or locally (elapsed). */
function shiftText(change: ClockChange, rule: Upcoming['rule']): string {
  const diff = Math.abs(change.offsetAfterSeconds - change.offsetBeforeSeconds) / 60;
  if (rule === 'elapsed') return `Runs keep their interval, so their local times shift ${span(diff)}.`;
  const way = change.offsetAfterSeconds > change.offsetBeforeSeconds ? 'earlier' : 'later';
  return `Runs keep their local times, so from here each run is ${span(diff)} ${way} in UTC.`;
}

/** The local wall time in minutes since the epoch day, for gap arithmetic. */
function wallMinutes(run: UpcomingRun): number {
  return Math.round((Date.parse(run.at) + run.utcOffsetSeconds * 1000) / 60_000);
}

export function upcomingItems(upcoming: Upcoming, now: number): UpcomingItem[] {
  const today = zonedParts(now, upcoming.timezone).day;
  const pending = upcoming.clockChanges.filter((c) => Date.parse(c.at) > now);
  const items: UpcomingItem[] = [];
  let previous: UpcomingRun | undefined;
  for (const run of upcoming.runs) {
    while (pending.length && Date.parse(pending[0].at) <= Date.parse(run.at)) {
      const change = pending.shift()!;
      items.push({ kind: 'change', key: `c-${change.at}`, change, text: `${clockChangeSentence(change)} ${shiftText(change, upcoming.rule)}` });
    }
    const day = wallDayAt(run.at, run.utcOffsetSeconds);
    const local = showClock(wallTimeAt(run.at, run.utcOffsetSeconds));
    const shortDay = longDay(day).replace(/ \d{4}$/, '');
    let note: { tone: 'warn' | 'info'; text: string } | undefined;
    if (run.adjustment === 'moved' && run.slot) {
      note = { tone: 'warn', text: `${showClock(run.slot)} does not exist on ${shortDay}. This run starts at ${local}, the end of the gap.` };
    } else if (run.adjustment === 'merged' && run.slot) {
      note = { tone: 'warn', text: `${showClock(run.slot)} happens twice on ${shortDay}. This run starts once, in the first (${run.zoneAbbreviation}).` };
    } else if (previous) {
      const elapsed = Math.round((Date.parse(run.at) - Date.parse(previous.at)) / 60_000);
      const wall = wallMinutes(run) - wallMinutes(previous);
      if (wall < 0) {
        note = { tone: 'info', text: `${span(elapsed)} after the previous run. The local time is ${span(-wall)} earlier after the clock change.` };
      } else if (elapsed !== wall) {
        note = { tone: 'info', text: `${span(elapsed)} after the previous run, not ${span(wall)}, because of the clock change.` };
      }
    }
    items.push({
      kind: 'run',
      key: `r-${run.at}`,
      run,
      day: dayLabel(day, today),
      local,
      utc: `${new Date(run.at).toISOString().slice(11, 16)} UTC`,
      distance: run.due ? 'due now' : distance(run.at, now),
      note,
    });
    previous = run;
  }
  return items;
}

/** "1 hour", "2 hours", "30 minutes", "1 hour 30 minutes". */
function spanWords(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const hours = h ? `${h} hour${h === 1 ? '' : 's'}` : '';
  const mins = m ? `${m} minute${m === 1 ? '' : 's'}` : '';
  return [hours, mins].filter(Boolean).join(' ');
}

/** The place a zone names: "Brussels" for Europe/Brussels, "Lord Howe" for Australia/Lord_Howe. */
function placeOf(timezone: string): string {
  return (timezone.split('/').pop() ?? timezone).replace(/_/g, ' ');
}

/**
 * The footnote, in the lab's words: "Next clock change: clocks go forward at 02:00 on Sun 28 Mar
 * 2027: Brussels moves from CET (UTC+1) to CEST (UTC+2)." and what that does to this schedule. Null
 * when the zone has no change ahead.
 */
export function upcomingFootnote(upcoming: Upcoming, now: number): string | null {
  const change = upcoming.clockChanges.find((c) => Date.parse(c.at) > now);
  if (!change) return null;
  const forward = change.kind === 'skipped';
  const at = showClock(forward ? change.localFrom : change.localTo);
  const lead = `Next clock change: clocks go ${forward ? 'forward' : 'back'} at ${at} on ${longDay(clockChangeDay(change))}: ${placeOf(upcoming.timezone)} moves from ${change.abbreviationBefore} (${utcOffsetLabel(change.offsetBeforeSeconds)}) to ${change.abbreviationAfter} (${utcOffsetLabel(change.offsetAfterSeconds)}).`;
  const shift = spanWords(Math.abs(change.offsetAfterSeconds - change.offsetBeforeSeconds) / 60);
  const adjusted = upcoming.runs.find((r) => r.adjustment && r.slot && wallDayAt(r.at, r.utcOffsetSeconds) === clockChangeDay(change));
  if (adjusted?.slot) {
    return forward
      ? `${lead} Its run at ${showClock(adjusted.slot)} moves to ${showClock(change.localTo)} that night.`
      : `${lead} Its run at ${showClock(adjusted.slot)} starts once, in the first of the two.`;
  }
  return upcoming.rule === 'elapsed'
    ? `${lead} It keeps its interval, so its local run times shift ${shift}.`
    : `${lead} It keeps its local run times, so its runs shift ${shift} in UTC.`;
}
