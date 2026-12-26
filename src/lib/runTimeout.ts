// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/** A timeout field as entered: its value in seconds (0 inherits), or why it cannot be saved. */
export type TimeoutField = { seconds: number; error?: undefined } | { seconds?: undefined; error: string };

/** What every timeout field says under it: 0 is not "unlimited". */
export const TIMEOUT_HINT = "Empty uses the next level's limit. There is no unlimited.";

function parseTimeout(text: string, unit: 'minutes' | 'hours'): TimeoutField {
  const t = text.trim();
  if (t === '') return { seconds: 0 };
  const n = Number(t);
  if (!Number.isFinite(n)) return { error: `Enter a number of ${unit}.` };
  if (n < 0) return { error: 'A timeout cannot be negative. Leave the field empty to inherit.' };
  return { seconds: Math.round(n * (unit === 'hours' ? 3600 : 60)) };
}

/**
 * Reads a run timeout field entered in minutes. Empty inherits (0); fractions are allowed, so a
 * timeout stored as seconds that are not whole minutes is kept on save. A negative value or text that
 * is not a number is refused with a reason, never saved as inherit. The largest value is the
 * operator's setting, so the API judges it and its refusal points at the attribute: see attributeRefusal.
 */
export function parseTimeoutMinutes(text: string): TimeoutField {
  return parseTimeout(text, 'minutes');
}

/** parseTimeoutMinutes for a field entered in hours. */
export function parseTimeoutHours(text: string): TimeoutField {
  return parseTimeout(text, 'hours');
}

/** A stored timeout in seconds as the minutes a field shows; 0 or unset (inherit) is empty. */
export function minutesText(seconds: number | null | undefined): string {
  return seconds ? String(Number((seconds / 60).toFixed(2))) : '';
}

/** minutesText for a field shown in hours. */
export function hoursText(seconds: number | null | undefined): string {
  return seconds ? String(Number((seconds / 3600).toFixed(4))) : '';
}
