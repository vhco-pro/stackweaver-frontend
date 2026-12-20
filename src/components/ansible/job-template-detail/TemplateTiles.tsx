// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/**
 * The job template's status tiles, the playbook page's tiles applied to one template: the last run,
 * the recent statuses and the next scheduled run. A sliced launch is one run. A caller who may not
 * read the template's jobs gets only the schedule tile.
 */

import { CalendarClock, CheckCircle2, Play } from 'lucide-react';
import type { AnsibleTemplateRun } from '@/api/ansible';
import { Card } from '@/components/ui/card';
import { formatRelativeTime, formatWhen, outcomeOf } from '@/components/ansible/playbook-detail/model';
import { RunPill, RunStrip } from '@/components/ansible/playbook-detail/RunStatus';
import { tileButton, tileCard, tileKey, tileSub, tileValue } from '@/components/ansible/playbook-detail/tileStyle';
import { cn } from '@/lib/utils';
import type { NextRun } from './model';
import { textScale } from '@/lib/controlStyles';

export function TemplateTiles({
  runs,
  next,
  onOpen,
}: {
  /** Newest first; null when the caller may not read the template's jobs. */
  runs: AnsibleTemplateRun[] | null;
  next: NextRun;
  onOpen: (section: 'jobs' | 'schedules') => void;
}) {
  const last = runs?.[0];
  const finished = (runs ?? []).filter((r) => !['running', 'pending'].includes(outcomeOf(r.status)));
  const okN = finished.filter((r) => outcomeOf(r.status) === 'successful').length;
  const failN = finished.filter((r) => outcomeOf(r.status) === 'failed').length;
  const oldestFirst = [...(runs ?? [])].reverse();

  return (
    <div className={cn('grid grid-cols-1 gap-3.5 max-sm:gap-0', runs ? 'sm:grid-cols-3' : 'sm:grid-cols-1')} data-testid="status-tiles">
      {runs && (
        <>
          <Card className={tileCard}>
            <button type="button" className={tileButton} onClick={() => { onOpen('jobs'); }} aria-label="Show recent jobs">
              <span className={tileKey}>
                <Play aria-hidden="true" className="h-3.5 w-3.5" />
                Last job
              </span>
              {last ? (
                <>
                  <span className={tileValue}>
                    <RunPill outcome={outcomeOf(last.status)} />
                    <span className={cn("font-mono font-normal", textScale.bodySm)}>{last.id.slice(0, 12)}</span>
                  </span>
                  <span className={tileSub}>
                    {formatRelativeTime(last.created_at)}
                    {last.job_count > 1 && ` · ${last.job_count} slices`}
                  </span>
                </>
              ) : (
                <span className={cn(tileValue, 'font-normal text-muted-foreground')}>No jobs yet</span>
              )}
            </button>
          </Card>
          <Card className={tileCard}>
            <button type="button" className={tileButton} onClick={() => { onOpen('jobs'); }} aria-label="Show recent jobs">
              <span className={tileKey}>
                <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />
                Recent statuses
              </span>
              {runs.length > 0 ? (
                <>
                  <span className={tileValue}>
                    <RunStrip outcomes={oldestFirst.map((r) => outcomeOf(r.status))} />
                  </span>
                  <span className={tileSub}>
                    {okN} of {finished.length} successful{failN ? `, ${failN} failed` : ''}
                  </span>
                </>
              ) : (
                <span className={cn(tileValue, 'font-normal text-muted-foreground')}>No runs yet</span>
              )}
            </button>
          </Card>
        </>
      )}
      <Card className={tileCard}>
        <button type="button" className={tileButton} onClick={() => { onOpen('schedules'); }} aria-label="Show the template's schedules">
          <span className={tileKey}>
            <CalendarClock aria-hidden="true" className="h-3.5 w-3.5" />
            Next scheduled
          </span>
          {next.kind === 'next' ? (
            <>
              <span className={tileValue}>{formatWhen(next.schedule.next_run_at)}</span>
              <span className={tileSub}>
                {next.schedule.name} · {next.schedule.timezone}
              </span>
            </>
          ) : (
            <>
              <span className={cn(tileValue, 'font-normal text-muted-foreground')}>
                {next.kind === 'template-disabled' ? 'Template disabled' : next.kind === 'not-available' ? 'Not available' : 'Not scheduled'}
              </span>
              <span className={tileSub}>
                {next.kind === 'template-disabled'
                  ? 'Schedules start no jobs'
                  : next.kind === 'not-available'
                    ? 'You cannot read the schedules'
                    : 'No enabled schedule'}
              </span>
            </>
          )}
        </button>
      </Card>
    </div>
  );
}
