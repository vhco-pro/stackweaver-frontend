// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { describe, it, expect, beforeEach } from 'vitest';
import { parseUpcoming } from './api';
import { upcomingFootnote, upcomingItems } from './upcomingRows';

const run = (at: string, offset: number, abbr: string, adjustment: string | null = null, slot?: string) =>
  ({ at, 'utc-offset-seconds': offset, 'zone-abbreviation': abbr, adjustment, ...(slot ? { slot } : {}) });

// The Schedules spec's AC-02 cases, as S1 answers them.
const spring = parseUpcoming({
  timezone: 'Europe/Brussels', rule: 'wall-clock',
  runs: [
    run('2027-03-27T21:00:00Z', 3600, 'CET'), run('2027-03-27T23:00:00Z', 3600, 'CET'),
    run('2027-03-28T01:00:00Z', 7200, 'CEST', 'moved', '02:00'), run('2027-03-28T02:00:00Z', 7200, 'CEST'),
    run('2027-03-28T04:00:00Z', 7200, 'CEST'),
  ],
  'clock-changes': [{
    at: '2027-03-28T01:00:00Z', 'offset-before-seconds': 3600, 'offset-after-seconds': 7200,
    'abbreviation-before': 'CET', 'abbreviation-after': 'CEST', 'local-from': '02:00', 'local-to': '03:00', kind: 'skipped',
  }],
});
const fall = parseUpcoming({
  timezone: 'Europe/Brussels', rule: 'wall-clock',
  runs: [
    run('2027-10-30T20:00:00Z', 7200, 'CEST'), run('2027-10-30T22:00:00Z', 7200, 'CEST'),
    run('2027-10-31T00:00:00Z', 7200, 'CEST', 'merged', '02:00'), run('2027-10-31T03:00:00Z', 3600, 'CET'),
    run('2027-10-31T05:00:00Z', 3600, 'CET'),
  ],
  'clock-changes': [{
    at: '2027-10-31T01:00:00Z', 'offset-before-seconds': 7200, 'offset-after-seconds': 3600,
    'abbreviation-before': 'CEST', 'abbreviation-after': 'CET', 'local-from': '02:00', 'local-to': '03:00', kind: 'repeated',
  }],
});
const lordHowe = parseUpcoming({
  timezone: 'Australia/Lord_Howe', rule: 'wall-clock',
  runs: [run('2027-10-01T15:30:00Z', 37800, '+1030'), run('2027-10-02T15:30:00Z', 39600, '+11', 'moved', '02:00'), run('2027-10-03T15:00:00Z', 39600, '+11')],
  'clock-changes': [{
    at: '2027-10-02T15:30:00Z', 'offset-before-seconds': 37800, 'offset-after-seconds': 39600,
    'abbreviation-before': '+1030', 'abbreviation-after': '+11', 'local-from': '02:00', 'local-to': '02:30', kind: 'skipped',
  }],
});

beforeEach(() => { localStorage.clear(); });

describe('the Upcoming rows', () => {
  it('reads the night the clocks go forward', () => {
    const items = upcomingItems(spring, Date.parse('2027-03-27T20:10:00Z'));
    expect(items.map((i) => (i.kind === 'run' ? `${i.day} ${i.local} ${i.run.zoneAbbreviation} ${i.utc}` : 'change'))).toEqual([
      'Today 22:00 CET 21:00 UTC', 'Tomorrow 00:00 CET 23:00 UTC', 'change', 'Tomorrow 03:00 CEST 01:00 UTC', 'Tomorrow 04:00 CEST 02:00 UTC', 'Tomorrow 06:00 CEST 04:00 UTC',
    ]);
    const change = items[2];
    expect(change.kind === 'change' && change.text).toBe('Clocks go forward at 02:00: 02:00 to 03:00 does not exist, CET to CEST. Runs keep their local times, so from here each run is 1 h earlier in UTC.');
    const moved = items[3];
    expect(moved.kind === 'run' && moved.note).toEqual({ tone: 'warn', text: '02:00 does not exist on Sun 28 Mar. This run starts at 03:00, the end of the gap.' });
    const after = items[4];
    expect(after.kind === 'run' && after.note).toBeUndefined();
  });

  it('reads the night the clocks go back, with the merged run and the longer gap', () => {
    const items = upcomingItems(fall, Date.parse('2027-10-30T19:10:00Z'));
    const merged = items.find((i) => i.kind === 'run' && i.run.adjustment === 'merged');
    expect(merged?.kind === 'run' && merged.note?.text).toBe('02:00 happens twice on Sun 31 Oct. This run starts once, in the first (CEST).');
    const next = items.find((i) => i.kind === 'run' && i.local === '04:00');
    expect(next?.kind === 'run' && next.note?.text).toBe('3 h after the previous run, not 2 h, because of the clock change.');
    expect(items.findIndex((i) => i.kind === 'change')).toBe(3);
  });

  it('describes the real interval when the next run has an earlier wall time', () => {
    const elapsed = parseUpcoming({
      timezone: 'Europe/Brussels', rule: 'elapsed',
      runs: [run('2027-10-31T00:45:00Z', 7200, 'CEST'), run('2027-10-31T01:00:00Z', 3600, 'CET')],
    });
    const rows = upcomingItems({ ...elapsed, clockChanges: fall.clockChanges }, Date.parse('2027-10-31T00:40:00Z'));
    const next = rows.find((item) => item.kind === 'run' && item.local === '02:00');
    expect(next?.kind === 'run' && next.note?.text).toBe('15 min after the previous run. The local time is 45 min earlier after the clock change.');
  });

  it('places a half-hour change in the zone\'s own times', () => {
    const items = upcomingItems(lordHowe, Date.parse('2027-10-01T12:00:00Z'));
    const change = items.find((i) => i.kind === 'change');
    expect(change?.kind === 'change' && change.text).toBe('Clocks go forward at 02:00: 02:00 to 02:30 does not exist, +1030 to +11. Runs keep their local times, so from here each run is 30 min earlier in UTC.');
    const moved = items.find((i) => i.kind === 'run' && i.run.adjustment === 'moved');
    expect(moved?.kind === 'run' && moved.note?.text).toBe('02:00 does not exist on Sun 3 Oct. This run starts at 02:30, the end of the gap.');
  });

  it('shows a change before the first run of a sparse schedule', () => {
    const weekly = parseUpcoming({
      timezone: 'Europe/Brussels', rule: 'wall-clock',
      runs: [run('2027-03-29T07:00:00Z', 7200, 'CEST'), run('2027-04-05T07:00:00Z', 7200, 'CEST')],
      'clock-changes': spring.clockChanges.map((c) => ({
        at: c.at, 'offset-before-seconds': c.offsetBeforeSeconds, 'offset-after-seconds': c.offsetAfterSeconds,
        'abbreviation-before': c.abbreviationBefore, 'abbreviation-after': c.abbreviationAfter, 'local-from': c.localFrom, 'local-to': c.localTo, kind: c.kind,
      })),
    });
    const items = upcomingItems(weekly, Date.parse('2027-03-27T10:00:00Z'));
    expect(items[0].kind).toBe('change');
    expect(items[1].kind === 'run' && items[1].note).toBeUndefined();
  });

  it('names the next change and its effect on this schedule, in the lab\'s words', () => {
    expect(upcomingFootnote(spring, Date.parse('2027-03-27T20:10:00Z'))).toBe(
      'Next clock change: clocks go forward at 02:00 on Sun 28 Mar 2027: Brussels moves from CET (UTC+1) to CEST (UTC+2). Its run at 02:00 moves to 03:00 that night.',
    );
    const quiet = { ...spring, runs: spring.runs.filter((r) => !r.adjustment) };
    expect(upcomingFootnote(quiet, Date.parse('2027-03-27T20:10:00Z'))).toBe(
      'Next clock change: clocks go forward at 02:00 on Sun 28 Mar 2027: Brussels moves from CET (UTC+1) to CEST (UTC+2). It keeps its local run times, so its runs shift 1 hour in UTC.',
    );
    expect(upcomingFootnote(fall, Date.parse('2027-10-30T19:10:00Z'))).toBe(
      'Next clock change: clocks go back at 03:00 on Sun 31 Oct 2027: Brussels moves from CEST (UTC+2) to CET (UTC+1). Its run at 02:00 starts once, in the first of the two.',
    );
    expect(upcomingFootnote({ ...lordHowe, rule: 'elapsed', runs: [] }, Date.parse('2027-10-01T12:00:00Z'))).toBe(
      'Next clock change: clocks go forward at 02:00 on Sun 3 Oct 2027: Lord Howe moves from +1030 (UTC+10:30) to +11 (UTC+11). It keeps its interval, so its local run times shift 30 minutes.',
    );
    expect(upcomingFootnote({ ...spring, clockChanges: [] }, Date.parse('2027-03-27T20:10:00Z'))).toBeNull();
  });
});
