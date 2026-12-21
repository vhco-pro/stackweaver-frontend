// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { beforeEach, describe, expect, it } from 'vitest';
import { defaultScheduleZone, scheduleTimezones } from './timezones';

describe('scheduleTimezones', () => {
  it('offers every zone the browser knows, Europe/Brussels among them, with UTC first', () => {
    const zones = scheduleTimezones();
    expect(zones[0]).toBe('UTC');
    expect(zones).toContain('Europe/Brussels');
    expect(zones).toEqual(expect.arrayContaining(Intl.supportedValuesOf('timeZone')));
    expect(zones.filter((z) => z === 'UTC')).toHaveLength(1);
  });

  it('keeps a held zone the browser does not enumerate, once', () => {
    expect(scheduleTimezones('US/Eastern', ['Europe/Brussels', 'America/New_York'])).toEqual([
      'UTC',
      'America/New_York',
      'Europe/Brussels',
      'US/Eastern',
    ]);
    expect(scheduleTimezones('Europe/Brussels', ['Europe/Brussels'])).toEqual(['UTC', 'Europe/Brussels']);
  });

  it('offers UTC when the browser cannot enumerate zones', () => {
    expect(scheduleTimezones(undefined, [])).toEqual(['UTC']);
  });
});

describe('defaultScheduleZone', () => {
  const browser = Intl.DateTimeFormat().resolvedOptions().timeZone;
  beforeEach(() => { localStorage.clear(); });

  it("is the browser's zone in a fresh browser", () => {
    expect(defaultScheduleZone()).toBe(browser);
  });

  it("is the browser's zone after an unrelated preference was saved with the default UTC", () => {
    localStorage.setItem('general-preferences', JSON.stringify({ timezone: 'UTC', timeFormat: '12h' }));
    expect(defaultScheduleZone()).toBe(browser);
  });

  it('is the zone the user chose on Preferences, a deliberate UTC included', () => {
    localStorage.setItem('general-preferences', JSON.stringify({ timezone: 'UTC', timezoneChosen: true }));
    expect(defaultScheduleZone()).toBe('UTC');
    localStorage.setItem('general-preferences', JSON.stringify({ timezone: 'Europe/Brussels', timezoneChosen: true }));
    expect(defaultScheduleZone()).toBe('Europe/Brussels');
  });

  it('offers the stored and default zones beside the enumerated ones', () => {
    expect(scheduleTimezones(['US/Eastern', 'Etc/GMT-3'], ['Europe/Brussels'])).toEqual(['UTC', 'Etc/GMT-3', 'Europe/Brussels', 'US/Eastern']);
  });
});
