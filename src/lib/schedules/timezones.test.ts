// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { describe, expect, it } from 'vitest';
import { scheduleTimezones } from './timezones';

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
