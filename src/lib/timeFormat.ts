// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

/**
 * The user's clock preference (Settings, Preferences, Time Format), kept in browser storage by
 * the Preferences page under `general-preferences`. 24-hour unless 12-hour was chosen.
 */
export type TimeFormat = '12h' | '24h';

export const GENERAL_PREFERENCES_STORAGE_KEY = 'general-preferences';

export function readTimeFormat(): TimeFormat {
  try {
    const stored = localStorage.getItem(GENERAL_PREFERENCES_STORAGE_KEY);
    const parsed = stored ? (JSON.parse(stored) as { timeFormat?: unknown }) : null;
    return parsed?.timeFormat === '12h' ? '12h' : '24h';
  } catch {
    return '24h';
  }
}

/** "17:05" as the preference shows it: "17:05" or "5:05 PM". Empty for an empty value. */
export function formatClock(value: string, format: TimeFormat): string {
  const m = /^(\d{2}):(\d{2})$/.exec(value);
  if (!m) return value;
  if (format === '24h') return value;
  const hour = Number(m[1]);
  return `${hour % 12 === 0 ? 12 : hour % 12}:${m[2]} ${hour < 12 ? 'AM' : 'PM'}`;
}

/**
 * Reads what a person typed as a time of day, in either clock: "9", "0930", "9:30", "17:00",
 * "5pm", "5:30 PM", "12 am". Returns "HH:MM" (24-hour) or null when it is not a time.
 */
export function parseClock(text: string): string | null {
  const m = /^\s*(\d{1,2})(?::?(\d{2}))?\s*([ap])?\.?\s*m?\.?\s*$/i.exec(text);
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = m[2] === undefined ? 0 : Number(m[2]);
  const meridiem = m[3]?.toLowerCase();
  if (minute > 59) return null;
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (meridiem === 'p' ? 12 : 0);
  } else if (hour > 23) {
    return null;
  }
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/** The user's date format (Settings, Preferences, Date Format). ISO unless another was chosen. */
export type DateFormat = 'YYYY-MM-DD' | 'MM/DD/YYYY' | 'DD/MM/YYYY' | 'DD MMM YYYY';
const DATE_FORMATS: DateFormat[] = ['YYYY-MM-DD', 'MM/DD/YYYY', 'DD/MM/YYYY', 'DD MMM YYYY'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function readDateFormat(): DateFormat {
  try {
    const stored = localStorage.getItem(GENERAL_PREFERENCES_STORAGE_KEY);
    const parsed = stored ? (JSON.parse(stored) as { dateFormat?: unknown }) : null;
    return DATE_FORMATS.includes(parsed?.dateFormat as DateFormat) ? (parsed?.dateFormat as DateFormat) : 'YYYY-MM-DD';
  } catch {
    return 'YYYY-MM-DD';
  }
}

/** "2026-12-24" as the preference shows it. Anything that is not an ISO date is returned as is. */
export function formatDate(value: string, format: DateFormat): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return value;
  const [, y, mo, d] = m;
  switch (format) {
    case 'MM/DD/YYYY': return `${mo}/${d}/${y}`;
    case 'DD/MM/YYYY': return `${d}/${mo}/${y}`;
    case 'DD MMM YYYY': return `${d} ${MONTHS[Number(mo) - 1]} ${y}`;
    default: return value;
  }
}

/** The calendar day of an instant in the browser's zone, as "YYYY-MM-DD", which formatDate shows. */
export function localDay(instant: string): string {
  const at = new Date(instant);
  if (Number.isNaN(at.getTime())) return instant;
  return `${String(at.getFullYear()).padStart(4, '0')}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
}

function validDate(y: number, mo: number, d: number): string | null {
  if (mo < 1 || mo > 12 || d < 1) return null;
  const days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  if (d > days) return null;
  return `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * Reads a typed date in the user's format, or ISO ("2026-12-24"), or with a month name
 * ("24 Dec 2026"). Returns "YYYY-MM-DD" or null when it is not a date.
 */
export function parseDate(text: string, format: DateFormat): string | null {
  const t = text.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (m) return validDate(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?\s+(\d{4})$/.exec(t);
  if (m) {
    const mo = MONTHS.findIndex((x) => x.toLowerCase() === m![2].toLowerCase()) + 1;
    return mo ? validDate(Number(m[3]), mo, Number(m[1])) : null;
  }
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    return format === 'MM/DD/YYYY' ? validDate(Number(m[3]), a, b) : validDate(Number(m[3]), b, a);
  }
  return null;
}

/** "2026-12-24T17:00" as the preferences show it: the date format and the clock. */
export function formatDateTime(value: string, dateFormat: DateFormat, timeFormat: TimeFormat): string {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(value);
  if (!m) return value;
  return `${formatDate(m[1], dateFormat)} ${formatClock(m[2], timeFormat)}`;
}

/**
 * Reads a typed date and time ("2026-12-24 17:00", "24/12/2026 5pm", "2026-12-24T17:00"), the
 * date in the user's format or ISO, the time in either clock. A date alone is midnight. Returns
 * "YYYY-MM-DDTHH:MM" or null.
 */
export function parseDateTime(text: string, dateFormat: DateFormat): string | null {
  const t = text.trim().replace('T', ' ');
  const m = /^(\S+(?:\s+[A-Za-z]{3,}\.?\s+\d{4})?)(?:\s+(.+))?$/.exec(t);
  if (!m) return null;
  const date = parseDate(m[1], dateFormat);
  if (!date) return null;
  const clock = m[2] === undefined ? '00:00' : parseClock(m[2]);
  return clock ? `${date}T${clock}` : null;
}
