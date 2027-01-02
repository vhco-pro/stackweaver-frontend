// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

/** Used by: every job template that runs this playbook, with its recent runs and next run. */

import { CalendarClock, Layers, Loader2, Play, Zap } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { AnsibleJob, AnsibleJobTemplate, AnsibleSchedule } from '@/api/ansible';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { Card } from '@/components/ui/card';
import { GradientButton } from '@/components/ui/gradient-button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { formatRelativeTime, formatWhen, templateNextRun, templateRuns } from './model';
import { RunPill, RunStrip } from './RunStatus';
import { head, row, table, td, tdRight, th, tsub } from './tableStyle';
import { pageText } from './pageText';

const phoneLabel = (text: string) => <span className="text-xs text-muted-foreground sm:hidden">{text}: </span>;

export function UsedBySection({
  orgName,
  templates,
  jobs,
  schedules,
  branch,
  canLaunch,
  launchingIds,
  onLaunch,
}: {
  orgName: string;
  templates: AnsibleJobTemplate[];
  jobs: AnsibleJob[];
  schedules: AnsibleSchedule[];
  branch: string;
  canLaunch: boolean;
  launchingIds: readonly string[];
  onLaunch: (template: AnsibleJobTemplate) => void;
}) {
  if (templates.length === 0) {
    return (
      <PageEmptyState
        icon={Layers}
        title="No job template runs this playbook yet"
        description="A job template pairs it with an inventory, credentials and a schedule."
      />
    );
  }
  // Without P4 (an API that predates `recent-runs`) there is no strip; last status comes from the
  // loaded jobs.
  const hasRunHistory = templates.some((t) => t.recent_runs !== undefined);
  return (
    <Card className="overflow-hidden">
      <Table className={table}>
        <TableHeader className={head}>
          <TableRow>
            <TableHead className={th}>Template</TableHead>
            {hasRunHistory && <TableHead className={th}>Last 8 runs</TableHead>}
            <TableHead className={th}>Last status</TableHead>
            <TableHead className={th}>Next run</TableHead>
            <TableHead className={th}>
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {templates.map((t) => {
            const { runs } = templateRuns(t, jobs);
            const last = runs?.[0];
            const next = templateNextRun(t, schedules);
            return (
              <TableRow key={t.id} data-testid={`used-by-${t.id}`} className={row}>
                <TableCell className={cn(td, 'font-semibold')}>
                  <Link
                    to={`/app/${orgName}/ansible/job-templates/${t.id}`}
                    className="inline-flex items-center underline-offset-2 hover:underline max-sm:min-h-11 max-sm:min-w-11"
                  >
                    {t.name}
                  </Link>
                </TableCell>
                {hasRunHistory && (
                  <TableCell
                    className={cn(td, runs && runs.length > 0 ? 'max-sm:flex max-sm:items-center max-sm:gap-1' : 'max-sm:hidden')}
                  >
                    {runs && runs.length > 0 && phoneLabel('Runs')}
                    {runs && runs.length > 0 ? (
                      <RunStrip outcomes={runs.slice(0, 8).reverse().map((r) => r.outcome)} />
                    ) : (
                      <span className={tsub}>{runs ? 'No runs yet' : ''}</span>
                    )}
                  </TableCell>
                )}
                <TableCell className={cn(td, 'whitespace-nowrap max-sm:flex max-sm:items-center max-sm:gap-1')}>
                  {phoneLabel('Last')}
                  {last ? (
                    <Link
                      to={`/app/${orgName}/ansible/jobs/${last.id}`}
                      title={`Open job ${last.id}`}
                      className="inline-flex flex-col items-start gap-0.5 max-sm:min-h-11 max-sm:min-w-11 max-sm:justify-center"
                    >
                      <RunPill outcome={last.outcome} />
                      <span className={tsub}>{formatRelativeTime(last.created_at)}</span>
                    </Link>
                  ) : (
                    <span className={tsub}>{runs ? 'Never run' : ''}</span>
                  )}
                </TableCell>
                <TableCell className={cn(td, `whitespace-nowrap ${pageText.bodySm}`)}>
                  {phoneLabel('Next')}
                  {!t.enabled ? (
                    <span className="text-muted-foreground">Disabled</span>
                  ) : (
                    <span className="inline-flex flex-col items-start gap-1">
                      {next ? (
                        <span className="inline-flex items-center gap-1.5" title={next.next_run_at}>
                          <CalendarClock aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />
                          {formatWhen(next.next_run_at)}
                          <span className="text-muted-foreground">{next.timezone}</span>
                        </span>
                      ) : t.launch_on_webhook && (
                        <span className="inline-flex items-center gap-1.5">
                          <Zap aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />
                          On push to {branch}
                        </span>
                      )}
                      {t.launch_on_inventory_change && (
                        <span className="inline-flex items-center gap-1.5">
                          <Zap aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />
                          On inventory change
                        </span>
                      )}
                      {!next && !t.launch_on_webhook && !t.launch_on_inventory_change && (
                        <span className="text-muted-foreground">Manual</span>
                      )}
                    </span>
                  )}
                </TableCell>
                <TableCell className={cn(td, tdRight, 'text-right max-sm:row-span-4')}>
                  {canLaunch && (
                    <GradientButton
                      ramp="app"
                      emphasis="secondary"
                      size="sm"
                      className="min-h-11 min-w-11 w-auto px-3 sm:min-h-8"
                      onClick={() => { onLaunch(t); }}
                      disabled={launchingIds.includes(t.id) || !t.enabled}
                      title={!t.enabled ? 'This template is disabled' : undefined}
                      aria-label={`Launch ${t.name}`}
                    >
                      {launchingIds.includes(t.id) ? (
                        <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin sm:mr-2" />
                      ) : (
                        <Play aria-hidden="true" className="h-4 w-4 sm:mr-2" />
                      )}
                      <span className="hidden sm:inline">Launch</span>
                    </GradientButton>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Card>
  );
}
