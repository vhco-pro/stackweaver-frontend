// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/**
 * The rendering half of the shared host-status vocabulary (`hostStatus.ts`).
 * Import these rather than assembling an icon and a colour by hand - that is
 * how the four different versions of this row came about.
 */

import { Server } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ANSIBLE_HOST_STATUSES, HOST_STATUS_META, type HostStatus, type HostStatusTally } from './hostStatus';


/** One status icon, coloured, with its label available to assistive tech. */
export function HostStatusIcon({
  status,
  className,
  labelled = true,
}: {
  status: HostStatus;
  className?: string;
  /** Set false when a visible label sits next to it, to avoid saying it twice. */
  labelled?: boolean;
}) {
  const { Icon, text, label } = HOST_STATUS_META[status];
  return (
    <>
      <Icon aria-hidden="true" className={cn('h-3.5 w-3.5 shrink-0', text, className)} />
      {labelled && <span className="sr-only">{label}</span>}
    </>
  );
}

/** Icon + count for one status. Lists render it through `HostStatusRow`. */
export function HostStatusCount({
  status,
  count,
  className,
}: {
  status: HostStatus;
  count: number;
  className?: string;
}) {
  const meta = HOST_STATUS_META[status];
  return (
    <span
      title={`${count} ${meta.label}`}
      className={cn('flex items-center gap-1', className)}
    >
      <HostStatusIcon status={status} labelled={false} />
      <span className={cn('text-xs font-medium tabular-nums', meta.text)}>{count}</span>
      <span className="sr-only">{meta.label}</span>
    </span>
  );
}

/** Icon + visible label in a tinted pill - for a legend, a filter, or a header. */
export function HostStatusChip({
  status,
  className,
  children,
}: {
  status: HostStatus;
  className?: string;
  children?: React.ReactNode;
}) {
  const meta = HOST_STATUS_META[status];
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs', meta.cell, className)}>
      <meta.Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
      {children ?? meta.label}
    </span>
  );
}

/**
 * The row every Ansible list uses to summarise a run: one count per status that
 * has hosts, in the shared order. Statuses with no hosts are left out, and a
 * run with no hosts at all says so.
 */
export function HostStatusRow({ counts, className }: { counts: HostStatusTally; className?: string }) {
  const shown = ANSIBLE_HOST_STATUSES.filter((s) => (counts[s] ?? 0) > 0);
  if (shown.length === 0) {
    return (
      <span className={cn('flex items-center gap-1 text-xs text-muted-foreground', className)}>
        <Server aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
        No hosts
      </span>
    );
  }
  return (
    <span className={cn('flex flex-wrap items-center gap-x-3 gap-y-1', className)}>
      {shown.map((s) => (
        <HostStatusCount key={s} status={s} count={counts[s] ?? 0} />
      ))}
    </span>
  );
}

/** The statuses a host ends a run in; changed hosts are part of ok. */
const BAR_STATUSES: readonly HostStatus[] = ['ok', 'changed', 'failed', 'unreachable', 'skipped'];

/**
 * A thin proportional bar of how a run's hosts ended, each segment in its
 * status's dot colour so it matches the icons beside it.
 */
export function HostStatusBar({ counts, className }: { counts: HostStatusTally; className?: string }) {
  const n = (s: HostStatus) => counts[s] ?? 0;
  const changed = Math.min(n('changed'), n('ok'));
  const widths: Record<string, number> = {
    ok: n('ok') - changed,
    changed,
    failed: n('failed'),
    unreachable: n('unreachable'),
    skipped: n('skipped'),
  };
  const total = n('ok') + n('failed') + n('unreachable') + n('skipped') || 1;
  const label = BAR_STATUSES.map((s) => `${n(s)} ${HOST_STATUS_META[s].label}`).join(', ');
  return (
    <span
      role="img"
      aria-label={label}
      className={cn('flex h-1.5 w-32 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10', className)}
    >
      {BAR_STATUSES.filter((s) => widths[s] > 0).map((s) => (
        <span
          key={s}
          data-status={s}
          className={cn('block h-full', HOST_STATUS_META[s].dot)}
          style={{ width: `${((widths[s] / total) * 100).toFixed(1)}%` }}
        />
      ))}
    </span>
  );
}
