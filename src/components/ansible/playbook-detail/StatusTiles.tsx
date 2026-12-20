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
import { tileButton, tileCard, tileKey, tileSub, tileValue } from './tileStyle';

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
          <span className={tileKey}>
            <Play aria-hidden="true" className="h-3.5 w-3.5" />
            {headline?.running ? 'Running now' : 'Last job'}
          </span>
          {headline ? (
            <>
              <span className={tileValue}>
                <RunPill outcome={outcomeOf(headline.job.status)} />
                <span className={`font-mono ${pageText.bodySm} font-normal`}>{headline.job.id.slice(0, 12)}</span>
              </span>
              <span className={tileSub}>
                {templateName(headline.job)} · {formatRelativeTime(headline.job.started_at ?? headline.job.created_at)}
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
          {jobs.length > 0 ? (
            <>
              <span className={tileValue}>
                <RunStrip outcomes={oldestFirst.map((j) => outcomeOf(j.status))} />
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
      <Card className={tileCard}>
        <button type="button" className={tileButton} onClick={() => { onOpen('used'); }} aria-label="Show the templates that use this playbook">
          <span className={tileKey}>
            <CalendarClock aria-hidden="true" className="h-3.5 w-3.5" />
            Next scheduled
          </span>
          {next ? (
            <>
              <span className={tileValue}>{formatWhen(next.schedule.next_run_at)}</span>
              <span className={tileSub}>
                {next.template.name} · {next.schedule.timezone}
              </span>
            </>
          ) : (
            <>
              <span className={cn(tileValue, 'font-normal text-muted-foreground')}>Not scheduled</span>
              <span className={tileSub}>No template has a schedule</span>
            </>
          )}
        </button>
      </Card>
    </div>
  );
}
