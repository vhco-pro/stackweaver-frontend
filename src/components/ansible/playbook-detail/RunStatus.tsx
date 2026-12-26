// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/**
 * A run's status as the design lab draws it (docs/internal/design/prototypes/playbook-detail-lab):
 * a tinted pill with its icon, and a strip of small blocks for a run history.
 */

import { Ban, CheckCircle2, CircleX, Clock, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { RunOutcome } from './model';
import { pillBase, pillTone } from './pillStyle';

const OUTCOME: Record<RunOutcome, { label: string; pill: string; block: string }> = {
  running: { label: 'Running', pill: pillTone.run, block: 'bg-blue-500' },
  pending: { label: 'Pending', pill: pillTone.warn, block: 'bg-amber-500' },
  successful: { label: 'Successful', pill: pillTone.ok, block: 'bg-emerald-500' },
  failed: {
    label: 'Failed',
    pill: pillTone.fail,
    block: 'bg-[repeating-linear-gradient(135deg,#ef4444_0_3px,#dc2626_3px_5px)]',
  },
  canceled: { label: 'Canceled', pill: pillTone.idle, block: 'bg-slate-400' },
};

function OutcomeIcon({ outcome }: { outcome: RunOutcome }) {
  const cls = 'h-3.5 w-3.5 shrink-0';
  switch (outcome) {
    case 'running':
      return <Loader2 aria-hidden="true" className={cn(cls, 'animate-spin')} />;
    case 'pending':
      return <Clock aria-hidden="true" className={cls} />;
    case 'successful':
      return <CheckCircle2 aria-hidden="true" className={cls} />;
    case 'failed':
      return <CircleX aria-hidden="true" className={cls} />;
    case 'canceled':
      return <Ban aria-hidden="true" className={cls} />;
  }
}

/** A run's status as a small tinted pill with its icon; `label` says more than the outcome's own word. */
export function RunPill({ outcome, label, className }: { outcome: RunOutcome; label?: string; className?: string }) {
  const meta = OUTCOME[outcome];
  return (
    <span className={cn(pillBase, meta.pill, className)}>
      <OutcomeIcon outcome={outcome} />
      {label ?? meta.label}
    </span>
  );
}

/** A row of small blocks, oldest left: the shape of a run history at a glance. */
export function RunStrip({ outcomes, label, className }: { outcomes: RunOutcome[]; label?: string; className?: string }) {
  const summary = label ?? outcomes.map((o) => OUTCOME[o].label.toLowerCase()).join(', ');
  return (
    <span role="img" aria-label={summary} className={cn('inline-flex items-center gap-[3px]', className)}>
      {outcomes.map((o, i) => (
        <span
          // The strip is positional: one block per run, in order.
          key={i}
          data-outcome={o}
          className={cn('block h-[18px] w-2.5 rounded-[3px]', OUTCOME[o].block)}
        />
      ))}
    </span>
  );
}
