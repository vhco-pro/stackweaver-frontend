// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/**
 * The time zones a schedule may be given: UTC first, then every zone the browser enumerates
 * (`Intl.supportedValuesOf('timeZone')`) and the zone the schedule already holds, in alphabetical
 * order. The held zone, and any other zone passed beside it (the editor's default), is kept even when the browser does not enumerate its spelling (an alias such
 * as `US/Eastern`), so a schedule's zone is never silently replaced. The server stays the
 * authority on what it can load.
 */
export function scheduleTimezones(current?: string | readonly string[], supported: readonly string[] = browserTimezones()): string[] {
  const zones = new Set(supported);
  for (const zone of typeof current === 'string' ? [current] : (current ?? [])) {
    if (zone) zones.add(zone);
  }
  zones.delete('UTC');
  return ['UTC', ...[...zones].sort((a, b) => a.localeCompare(b))];
}

function browserTimezones(): string[] {
  return typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
}

/**
 * The zone a new schedule starts in: the one the user chose on Preferences, else the browser's. The
 * Preferences page saves its default UTC alongside any other change, so a stored zone counts only
 * when its own field set timezoneChosen.
 */
export function defaultScheduleZone(): string {
  try {
    const stored = localStorage.getItem('general-preferences');
    const parsed = stored ? (JSON.parse(stored) as { timezone?: unknown; timezoneChosen?: unknown }) : null;
    if (parsed?.timezoneChosen === true && typeof parsed.timezone === 'string' && parsed.timezone) return parsed.timezone;
  } catch {
    // Unreadable storage: fall back to the browser.
  }
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}
