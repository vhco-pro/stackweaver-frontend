// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

/**
 * Values of a plan as a reader may see them.
 *
 * OpenTofu's plan JSON keeps what is unknown and what is sensitive in documents beside the values
 * (after_unknown, before_sensitive, after_sensitive). Only `true` in them marks a value. A known map,
 * list or block is named there too, with an empty or partly empty container, so the presence of a key
 * says nothing.
 */

export const UNKNOWN_TEXT = 'unknown (computed at apply time)';
const SENSITIVE_TEXT = '(sensitive value)';
const SENSITIVE_CHANGED_TEXT = '(sensitive value, changed)';

// Markers stand in for values until they are formatted. A NUL character keeps them apart from any
// string a provider can return.
export const UNKNOWN = '\u0000unknown';
const SENSITIVE = '\u0000sensitive';
const SENSITIVE_CHANGED = '\u0000sensitive-changed';

const MARKER_TEXT: Array<[string, string]> = [
  [JSON.stringify(UNKNOWN), UNKNOWN_TEXT],
  [JSON.stringify(SENSITIVE), SENSITIVE_TEXT],
  [JSON.stringify(SENSITIVE_CHANGED), SENSITIVE_CHANGED_TEXT],
];

/** What one plan change says about its values. */
export interface PlanValueMarks {
  afterUnknown?: unknown;
  beforeSensitive?: unknown;
  afterSensitive?: unknown;
}

type Container = Record<string, unknown> | unknown[];

function isContainer(value: unknown): value is Container {
  return typeof value === 'object' && value !== null;
}

function at(value: unknown, key: string): unknown {
  return isContainer(value) && Object.hasOwn(value, key) ? (value as Record<string, unknown>)[key] : undefined;
}

/** Whether a mark document marks anything: `true` itself, or `true` somewhere inside. */
function marksAny(mark: unknown): boolean {
  return mark === true || (isContainer(mark) && Object.values(mark).some(marksAny));
}

export function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function presentSensitive(before: unknown, after: unknown, unknown: unknown): [unknown, unknown] {
  const hiddenBefore = before === undefined || before === null ? before : SENSITIVE;
  if (unknown === true) return [hiddenBefore, UNKNOWN];
  if (after === undefined || after === null) return [hiddenBefore, after];
  const changed = hiddenBefore === SENSITIVE && (marksAny(unknown) || !sameValue(before, after));
  return [hiddenBefore, changed ? SENSITIVE_CHANGED : SENSITIVE];
}

/**
 * The before and after values with every unknown and sensitive value replaced by a marker. A value
 * that is sensitive on either side is hidden on both, and a change of it stays visible as a change.
 */
export function presentPlanValues(before: unknown, after: unknown, marks: PlanValueMarks): [unknown, unknown] {
  const { afterUnknown, beforeSensitive, afterSensitive } = marks;
  if (beforeSensitive === true || afterSensitive === true) return presentSensitive(before, after, afterUnknown);
  if (afterUnknown === true) return [presentPlanValues(before, undefined, { beforeSensitive })[0], UNKNOWN];

  // A map or list whose values are all unknown can be missing from after.
  const next = !isContainer(after) && marksAny(afterUnknown) ? (Array.isArray(afterUnknown) ? [] : {}) : after;
  if (isContainer(before) && isContainer(next) && Array.isArray(before) !== Array.isArray(next)) {
    return [
      presentPlanValues(before, undefined, { beforeSensitive })[0],
      presentPlanValues(undefined, next, { afterUnknown, afterSensitive })[1],
    ];
  }
  if (!isContainer(before) && !isContainer(next)) return [before, next];

  const outBefore: Record<string, unknown> = {};
  const outAfter: Record<string, unknown> = {};
  const unknownKeys = isContainer(next) && isContainer(afterUnknown) ? Object.keys(afterUnknown).filter((key) => marksAny(at(afterUnknown, key))) : [];
  const keys = new Set([...Object.keys(isContainer(before) ? before : {}), ...Object.keys(isContainer(next) ? next : {}), ...unknownKeys]);
  for (const key of keys) {
    const [b, a] = presentPlanValues(at(before, key), at(next, key), {
      afterUnknown: isContainer(next) ? at(afterUnknown, key) : undefined,
      beforeSensitive: at(beforeSensitive, key),
      afterSensitive: at(afterSensitive, key),
    });
    if (b !== undefined) outBefore[key] = b;
    if (a !== undefined) outAfter[key] = a;
  }
  const rebuild = (source: unknown, values: Record<string, unknown>) =>
    !isContainer(source) ? source : Array.isArray(source) ? Object.values(values) : values;
  return [rebuild(before, outBefore), rebuild(next, outAfter)];
}

/** JSON of a presented value, with the markers as text. */
export function planValueJson(value: unknown): string {
  const json = JSON.stringify(value, null, 2) ?? 'undefined';
  return MARKER_TEXT.reduce((text, [marker, shown]) => text.replaceAll(marker, shown), json);
}
