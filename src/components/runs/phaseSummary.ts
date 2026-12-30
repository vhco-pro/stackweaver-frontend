// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { managedChanges, type ApplyRow } from './applyOutputParsing';

export interface PhaseCounts {
  add: number;
  change: number;
  destroy: number;
  failed?: number;
  notStarted?: number;
}

const count = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : undefined;

export function planCounts(plan: Record<string, unknown> | null | undefined): PhaseCounts | undefined {
  if (!plan) return;
  const add = count(plan['resource-additions']) ?? count(plan.AddCount);
  const change = count(plan['resource-changes']) ?? count(plan.ChangeCount);
  const destroy = count(plan['resource-destructions']) ?? count(plan.DestroyCount);
  if (add !== undefined || change !== undefined || destroy !== undefined) {
    return { add: add ?? 0, change: change ?? 0, destroy: destroy ?? 0 };
  }
  if (!Array.isArray(plan.resource_changes)) return;
  const counts = { add: 0, change: 0, destroy: 0 };
  for (const resource of managedChanges(plan)) {
    const actions = resource.change?.actions ?? [];
    if (actions.includes('create')) counts.add++;
    if (actions.includes('update')) counts.change++;
    if (actions.includes('delete')) counts.destroy++;
  }
  return counts;
}

export function applyCounts(rows: ApplyRow[], failed: boolean): PhaseCounts | undefined {
  if (rows.length === 0) return;
  const counts = { add: 0, change: 0, destroy: 0, failed: 0, notStarted: 0 };
  for (const row of rows) {
    if (row.status === 'completed') {
      if (row.action === 'create' || row.action === 'replace') counts.add++;
      if (row.action === 'update') counts.change++;
      if (row.action === 'delete' || row.action === 'replace') counts.destroy++;
    }
    if (failed && row.status === 'failed') counts.failed++;
    if (failed && row.status === 'pending') counts.notStarted++;
  }
  return counts;
}
