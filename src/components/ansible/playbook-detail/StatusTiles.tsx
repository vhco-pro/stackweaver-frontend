// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/**
 * Three status tiles under the source card, as the design lab draws them; each opens the section that
 * holds its detail. On a phone they become one compact list.
 */

import { CalendarClock, CheckCircle2, Play } from 'lucide-react';
import type { AnsibleJob, AnsibleJobTemplate, AnsibleSchedule } from '@/api/ansible';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { formatRelativeTime, formatWhen, headlineJob, nextScheduled, outcomeOf } from './model';
import { RunPill, RunStrip } from './RunStatus';
import { pageText } from './pageText';

const tileCard = 'p-0 max-sm:-mt-px max-sm:rounded-none max-sm:shadow-none max-sm:first:mt-0 max-sm:first:rounded-t-2xl max-sm:last:rounded-b-2xl';
const tileButton = cn(
  'flex w-full flex-col items-start gap-1.5 rounded-xl px-[15px] py-[13px] text-left transition-colors duration-150 hover:bg-slate-900/[0.03] dark:hover:bg-white/[0.04]',
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
  'max-sm:grid max-sm:min-h-14 max-sm:grid-cols-[auto_minmax(0,1fr)] max-sm:grid-rows-[auto_auto] max-sm:items-center max-sm:gap-x-3 max-sm:gap-y-0.5 max-sm:rounded-none max-sm:px-3.5 max-sm:py-[9px]',
);
const key = `flex items-center gap-1.5 ${pageText.meta} font-semibold text-muted-foreground max-sm:row-span-2 ${pageText.phoneMono}`;
const value = `flex flex-wrap items-center gap-[7px] ${pageText.value} font-[650] max-sm:justify-end max-sm:text-sm`;
const sub = `${pageText.mono} text-muted-foreground max-sm:truncate max-sm:text-right max-sm:text-xs`;

export function StatusTiles({
  jobs,
  templates,
  schedules,
  templateName,
  onOpen,
}: {
  jobs: AnsibleJob[];
  templates: AnsibleJobTemplate[];
  schedules: AnsibleSchedule[];
  templateName: (job: AnsibleJob) => string;
  onOpen: (section: 'used' | 'jobs') => void;
}) {
  const headline = headlineJob(jobs);
  const finished = jobs.filter((j) => !['running', 'pending'].includes(j.status));
  const okN = finished.filter((j) => j.status === 'successful').length;
  const failN = finished.filter((j) => outcomeOf(j.status) === 'failed').length;
  const next = nextScheduled(templates, schedules);
  const oldestFirst = [...jobs].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));

  return (
    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3 max-sm:gap-0" data-testid="status-tiles">
      <Card className={tileCard}>
        <button type="button" className={tileButton} onClick={() => { onOpen('jobs'); }} aria-label="Show recent jobs">
          <span className={key}>
            <Play aria-hidden="true" className="h-3.5 w-3.5" />
            {headline?.running ? 'Running now' : 'Last job'}
          </span>
          {headline ? (
            <>
              <span className={value}>
                <RunPill outcome={outcomeOf(headline.job.status)} />
                <span className={`font-mono ${pageText.bodySm} font-normal`}>{headline.job.id.slice(0, 12)}</span>
              </span>
              <span className={sub}>
                {templateName(headline.job)} · {formatRelativeTime(headline.job.started_at ?? headline.job.created_at)}
              </span>
            </>
          ) : (
            <span className={cn(value, 'font-normal text-muted-foreground')}>No jobs yet</span>
          )}
        </button>
      </Card>
      <Card className={tileCard}>
        <button type="button" className={tileButton} onClick={() => { onOpen('jobs'); }} aria-label="Show recent jobs">
          <span className={key}>
            <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />
            Recent statuses
          </span>
          {jobs.length > 0 ? (
            <>
              <span className={value}>
                <RunStrip outcomes={oldestFirst.map((j) => outcomeOf(j.status))} />
              </span>
              <span className={sub}>
                {okN} of {finished.length} successful{failN ? `, ${failN} failed` : ''}
              </span>
            </>
          ) : (
            <span className={cn(value, 'font-normal text-muted-foreground')}>No runs yet</span>
          )}
        </button>
      </Card>
      <Card className={tileCard}>
        <button type="button" className={tileButton} onClick={() => { onOpen('used'); }} aria-label="Show the templates that use this playbook">
          <span className={key}>
            <CalendarClock aria-hidden="true" className="h-3.5 w-3.5" />
            Next scheduled
          </span>
          {next ? (
            <>
              <span className={value}>{formatWhen(next.schedule.next_run_at)}</span>
              <span className={sub}>
                {next.template.name} · {next.schedule.timezone}
              </span>
            </>
          ) : (
            <>
              <span className={cn(value, 'font-normal text-muted-foreground')}>Not scheduled</span>
              <span className={sub}>No template has a schedule</span>
            </>
          )}
        </button>
      </Card>
    </div>
  );
}
