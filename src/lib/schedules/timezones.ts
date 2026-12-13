// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/**
 * The time zones a schedule may be given: UTC first, then every zone the browser enumerates
 * (`Intl.supportedValuesOf('timeZone')`) and the zone the schedule already holds, in alphabetical
 * order. The held zone is kept even when the browser does not enumerate its spelling (an alias such
 * as `US/Eastern`), so a schedule's zone is never silently replaced. The server stays the
 * authority on what it can load.
 */
export function scheduleTimezones(current?: string, supported: readonly string[] = browserTimezones()): string[] {
  const zones = new Set(supported);
  if (current) zones.add(current);
  zones.delete('UTC');
  return ['UTC', ...[...zones].sort((a, b) => a.localeCompare(b))];
}

function browserTimezones(): string[] {
  return typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
}
