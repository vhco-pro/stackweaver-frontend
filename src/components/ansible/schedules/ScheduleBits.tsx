// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

/**
 * Small pieces the Schedules pages share (the Schedules lab): the zone chip, a schedule's target
 * with its type icon, its last status, the next-run cell and the failure notice's actions.
 */

import { AlertTriangle, Database, FileCode2, FileText, Globe, Play, SkipForward, Workflow, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { AnsibleSchedule, ScheduleRun, ScheduleRunKind, ScheduleType } from '@/api/ansible';
import { Button } from '@/components/ui/button';
import { TableCell, TableRow } from '@/components/ui/table';
import { RunPill } from '@/components/ansible/playbook-detail/RunStatus';
import type { RunOutcome } from '@/components/ansible/playbook-detail/model';
import { pillBase, pillPlain, pillTone } from '@/components/ansible/playbook-detail/pillStyle';
import { row as labRow, td as labTd, tdRight } from '@/components/ansible/playbook-detail/tableStyle';
import { textScale } from '@/lib/controlStyles';
import { SCHEDULE_TYPE_LABEL, type ScheduleTarget } from '@/lib/schedules/targets';
import { dayLabel, distance, showClock, span, zonedParts } from '@/lib/schedules/time';
import { followedSync, isLastOccurrenceSkipped, isLaunchRefused, lastSkipText, MISSING_RUN_TEXT, missingRunOf, nextRunOf, skipReasonText, zoneAbbreviation, type UpcomingRequest } from '@/lib/schedules/status';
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
        // On a phone the link is 44px tall; the text truncates inside it, so its hit area is not clipped.
        <Link to={target.href} title={label} className="truncate text-slate-700 underline-offset-2 hover:underline max-sm:flex max-sm:min-h-11 max-sm:min-w-11 max-sm:items-center dark:text-slate-300">
          <span className="max-sm:truncate">{label}</span>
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

/** The status of a skipped occurrence, with the reason as its tooltip; the caller shows it as text too. */
function SkippedPill({ reason }: { reason?: string }) {
  return (
    <span className={cn(pillBase, pillTone.idle)} title={reason}>
      <SkipForward aria-hidden="true" className="h-3.5 w-3.5" />
      Skipped
    </span>
  );
}

/**
 * An occurrence the schedule skipped, as a row among its runs: when it was due, how long after that
 * the scheduler reached it, and why it did not launch. `between` is how many columns the table has
 * between Status and Started.
 */
export function SkippedRow({ skip, timezone, now, between }: { skip: ScheduleRun; timezone: string; now: number; between: number }) {
  const due = skip.scheduledFor ? zonedParts(skip.scheduledFor, timezone) : null;
  const today = zonedParts(now, timezone).day;
  const reached = skip.scheduledFor ? span(Date.parse(skip.createdAt) - Date.parse(skip.scheduledFor)) : '';
  const reason = skipReasonText(skip.reason);
  const td = cn(labTd, textScale.control);
  const sub = cn('text-muted-foreground', textScale.meta);
  return (
    <TableRow data-testid={`skipped-${skip.id}`} className={labRow}>
      <TableCell className={td}>
        {due && skip.scheduledFor && (
          <>
            <span>{`due ${due.day === today ? '' : `${dayLabel(due.day, today)} `}${showClock(due.time)} ${zoneAbbreviation(skip.scheduledFor, timezone)}`}</span>
            <div className={sub}>{reached ? `reached ${reached} later` : 'reached within a minute'}</div>
          </>
        )}
      </TableCell>
      <TableCell className={td}>
        <SkippedPill />
        {reason && <div className={cn(sub, 'mt-0.5')}>{reason}</div>}
      </TableCell>
      {between > 0 && <TableCell colSpan={between} className="max-sm:hidden" />}
      {/* As large as the times around it: a job's is a step smaller than a sync's or a workflow run's. */}
      <TableCell className={cn(labTd, tdRight, 'whitespace-nowrap text-right text-muted-foreground', between > 0 ? textScale.meta : textScale.control)}>
        {distance(skip.createdAt, now)}
      </TableCell>
      <TableCell className="max-sm:hidden" />
    </TableRow>
  );
}

/**
 * A schedule's last status: the pill and how long ago, "Launch refused" or "No runs yet", and a
 * "Skipped" mark with the reason while its most recent occurrence is one it skipped. An API that does not
 * say whether it is gets the last skip in words.
 */
export function LastStatus({ schedule, now }: { schedule: AnsibleSchedule; now: number }) {
  const outcome = outcomeOfStatus(schedule.last_run_status);
  const sub = cn('text-muted-foreground', textScale.meta);
  const reason = skipReasonText(schedule.last_skip_reason);
  const lastSkip = schedule.last_occurrence_skipped === undefined ? lastSkipText(schedule, now) : null;
  const skippedLine = schedule.last_skipped_at && isLastOccurrenceSkipped(schedule) ? (
    <div className="flex flex-col items-start gap-0.5">
      <span className="inline-flex flex-wrap items-center gap-1.5">
        <SkippedPill reason={reason} />
        <span className={sub}>{distance(schedule.last_skipped_at, now)}</span>
      </span>
      {reason && <span className={sub}>{reason}</span>}
    </div>
  ) : lastSkip && <span className={sub}>{lastSkip}</span>;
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
      <span className={sub}>
        {followedSync(schedule, now) ? 'Followed a sync already running · ' : ''}
        {distance(schedule.last_run_at, now)}
      </span>
      {skippedLine}
    </div>
  );
}

/** The Next cell: Disabled, a disabled target, the next run with how far away it is, or why none shows. */
export function NextRun({
  schedule,
  target,
  upcoming,
  now,
}: {
  schedule: AnsibleSchedule;
  target: ScheduleTarget;
  upcoming: UpcomingRequest;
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
  const next = nextRunOf(schedule, upcoming.data?.[schedule.id], now, { bounded: true });
  if (!next) {
    const missing = missingRunOf(schedule, upcoming, now);
    return <span className="text-muted-foreground">{missing === 'ended' ? 'No run left' : MISSING_RUN_TEXT[missing]}</span>;
  }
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
