// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { Ban, CheckCircle2, Clock, Loader2, XCircle, type LucideIcon } from 'lucide-react';
import { StatusPill } from '@/components/ui/status-pill';
import type { StatusTone } from '@/lib/ramps';
import { normalizeSyncState, type SyncState } from '@/pages/Ansible/syncStatus';

const SYNC_BADGE: Record<SyncState, { label: string; icon: LucideIcon; tone: StatusTone; spin?: boolean }> = {
  success: { label: 'Synced', icon: CheckCircle2, tone: 'ok' },
  syncing: { label: 'Syncing', icon: Loader2, tone: 'run', spin: true },
  failed: { label: 'Failed', icon: XCircle, tone: 'fail' },
  canceled: { label: 'Canceled', icon: Ban, tone: 'warn' },
  never: { label: 'Never synced', icon: Clock, tone: 'idle' },
  unknown: { label: 'Never synced', icon: Clock, tone: 'idle' },
};

/** The state of an inventory or source sync, or of one sync run, as a status pill. */
export function SyncStatusBadge({ status, className }: { status?: string; className?: string }) {
  const { label, icon, tone, spin } = SYNC_BADGE[normalizeSyncState(status)];
  return <StatusPill tone={tone} icon={icon} spin={spin} className={className}>{label}</StatusPill>;
}
