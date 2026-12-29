// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

export function changedFields<T extends object>(before: T, after: T): Partial<T> {
  const changes: Partial<T> = {};
  for (const key of Object.keys(after) as (keyof T)[]) {
    const previous = before[key];
    const next = after[key];
    const same = Array.isArray(previous) && Array.isArray(next)
      ? previous.length === next.length && previous.every((item, index) => item === next[index])
      : previous === next;
    if (!same) changes[key] = next;
  }
  return changes;
}
