// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/**
 * Small pieces the Schedules pages share (the Schedules lab): the zone chip, a schedule's target
 * with its type icon, its last status, the next-run cell and the failure notice's actions.
 */

import { AlertTriangle, Database, FileCode2, FileText, Globe, Play, Workflow, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { AnsibleSchedule, ScheduleRunKind, ScheduleType } from '@/api/ansible';
import { Button } from '@/components/ui/button';
import { RunPill } from '@/components/ansible/playbook-detail/RunStatus';
import type { RunOutcome } from '@/components/ansible/playbook-detail/model';
import { pillBase, pillPlain, pillTone } from '@/components/ansible/playbook-detail/pillStyle';
import { textScale } from '@/lib/controlStyles';
import type { Upcoming } from '@/lib/schedules/api';
import { SCHEDULE_TYPE_LABEL, type ScheduleTarget } from '@/lib/schedules/targets';
import { distance, showClock } from '@/lib/schedules/time';
import { followedSync, isLaunchRefused, lastSkipText, nextRunOf } from '@/lib/schedules/status';
import { cn } from '@/lib/utils';

/** A schedule's zone as a small chip with a globe. */
export function ZoneChip({ timezone, className }: { timezone: string; className?: string }) {
  return (
    <span className={cn(pillBase, pillPlain, 'gap-1 font-normal', textScale.meta, className)}>
      <Globe aria-hidden="true" className="h-3 w-3" />
      {timezone}
    </span>
  );
}

function TypeIcon({ type }: { type: ScheduleType }) {
  const cls = 'h-3.5 w-3.5 shrink-0';
  switch (type) {
    case 'job_template':
      return <Play aria-hidden="true" className={cls} />;
    case 'inventory_source':
    case 'inventory_sync':
      return <Database aria-hidden="true" className={cls} />;
    case 'playbook_sync':
      return <FileCode2 aria-hidden="true" className={cls} />;
    case 'workflow':
      return <Workflow aria-hidden="true" className={cls} />;
  }
}

/** What a schedule runs, with its type icon, linked to the page that owns it. */
export function TargetLine({ type, target, className }: { type: ScheduleType; target: ScheduleTarget; className?: string }) {
  const label = target.missing ? 'Deleted target' : target.name || '…';
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1.5 text-muted-foreground', textScale.meta, className)} title={SCHEDULE_TYPE_LABEL[type]}>
      <TypeIcon type={type} />
      <span className="sr-only">{SCHEDULE_TYPE_LABEL[type]}: </span>
      {target.href && !target.missing ? (
        <Link to={target.href} title={label} className="truncate text-slate-700 underline-offset-2 hover:underline dark:text-slate-300">
          {label}
        </Link>
      ) : (
        <span className="truncate" title={label}>{label}</span>
      )}
    </span>
  );
}

function outcomeOfStatus(status: string | undefined): RunOutcome | null {
  switch (status) {
    case 'successful':
    case 'failed':
    case 'running':
    case 'pending':
    case 'canceled':
      return status;
    default:
      return null;
  }
}

/** A schedule's last status: the pill and how long ago, "Launch refused" or "No runs yet". */
export function LastStatus({ schedule, now }: { schedule: AnsibleSchedule; now: number }) {
  const outcome = outcomeOfStatus(schedule.last_run_status);
  const skipped = lastSkipText(schedule, now);
  const skippedLine = skipped && <span className={cn('text-muted-foreground', textScale.meta)}>{skipped}</span>;
  if (!outcome || !schedule.last_run_at) {
    const none = <span className={cn(pillBase, pillTone.idle, textScale.meta)}>No runs yet</span>;
    return skippedLine ? <div className="flex flex-col items-start gap-0.5">{none}{skippedLine}</div> : none;
  }
  return (
    <div className="flex flex-col items-start gap-0.5">
      {isLaunchRefused(schedule) ? (
        <span className={cn(pillBase, pillTone.fail)}>
          <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5" />
          Launch refused
        </span>
      ) : (
        <RunPill outcome={outcome} />
      )}
      <span className={cn('text-muted-foreground', textScale.meta)}>
        {followedSync(schedule, now) ? 'Followed a sync already running · ' : ''}
        {distance(schedule.last_run_at, now)}
      </span>
      {skippedLine}
    </div>
  );
}

/** The Next cell: Disabled, a disabled target, or the next run with how far away it is. */
export function NextRun({
  schedule,
  target,
  upcoming,
  now,
}: {
  schedule: AnsibleSchedule;
  target: ScheduleTarget;
  upcoming: Upcoming | null | undefined;
  now: number;
}) {
  if (schedule.status === 'disabled') return <span className="text-muted-foreground">Disabled</span>;
  if (target.disabled) {
    const what = schedule.type === 'job_template' ? 'Template disabled' : 'Source disabled';
    return (
      <div>
        <span className={cn('inline-flex items-center gap-1.5 font-[550] text-amber-600 dark:text-amber-400', textScale.meta)}>
          <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5" />
          {what}
        </span>
        <div className={cn('text-muted-foreground', textScale.meta)}>starts nothing</div>
      </div>
    );
  }
  const next = nextRunOf(schedule, upcoming, now);
  if (!next) return <span className="text-muted-foreground">No run left</span>;
  return (
    <div className="whitespace-nowrap">
      <span className={cn('font-semibold tabular-nums', textScale.control)}>
        {next.day ? `${next.day} ` : ''}
        {next.time}
      </span>{' '}
      <span className={cn('text-muted-foreground', textScale.meta)}>{next.abbreviation}</span>
      <div className={cn('text-muted-foreground', textScale.meta)}>
        {distance(next.at, now)}
        {next.movedFrom ? ` · moved from ${showClock(next.movedFrom)}` : ''}
      </div>
    </div>
  );
}

/** The failure notice's actions: open the failed job's output or the failed workflow run, and dismiss. */
export function FailureActions({ failure, href, onDismiss }: { failure?: { kind: ScheduleRunKind; id: string }; href?: string; onDismiss: () => void }) {
  const isJob = failure?.kind === 'job';
  return (
    <>
      {failure && href && (
        <Button asChild variant="outline" size="sm">
          <Link to={href} aria-label={isJob ? `Open the output of job ${failure.id}` : `Open workflow run ${failure.id}`}>
            <FileText className="h-4 w-4" />
            <span className="max-sm:sr-only">{isJob ? 'Open output' : 'Open run'}</span>
          </Link>
        </Button>
      )}
      <Button variant="ghost" size="icon" aria-label="Dismiss the failure notice" title="Dismiss until a newer run fails" onClick={onDismiss}>
        <X className="h-4 w-4" />
      </Button>
    </>
  );
}
