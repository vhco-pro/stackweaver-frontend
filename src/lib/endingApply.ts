// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { Placement } from '@/lib/placement';

/** An ended run that keeps its workspace busy, because its apply may still be at work. */
export interface EndingApply {
  run_id: string;
  /** The last sign of its launcher, when that launcher was lost. */
  launcher_silent_since?: string;
  /** When the workspace is free at the latest. Unknown while an online launcher is still to confirm the stop. */
  blocked_until?: string;
  /** Only the recovery of its state frees the workspace: no time and no force-cancel does. */
  recovery_required?: boolean;
}

export function endingApplyFromAttributes(raw: unknown): EndingApply | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const a = raw as Record<string, unknown>;
  const time = (key: string) => (typeof a[key] === 'string' ? a[key] : undefined);
  const runId = time('run-id');
  return runId ? {
    run_id: runId, launcher_silent_since: time('launcher-silent-since'), blocked_until: time('blocked-until'),
    recovery_required: a['recovery-required'] === true || undefined,
  } : undefined;
}

export function endingApplyFromPlacement(p: Placement | undefined): EndingApply | undefined {
  return p?.queue_reason === 'workspace_apply_ending' && p.blocked_by_run
    ? { run_id: p.blocked_by_run, launcher_silent_since: p.launcher_silent_since, blocked_until: p.blocked_until, recovery_required: p.recovery_required }
    : undefined;
}
