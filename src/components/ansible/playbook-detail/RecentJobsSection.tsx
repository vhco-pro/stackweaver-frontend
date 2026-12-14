// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/** Recent jobs: the playbook's newest jobs with how their hosts ended and the commit each ran. */

import { AlertTriangle, Play } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { AnsibleJob } from '@/api/ansible';
import { HostStatusBar, HostStatusRow } from '@/components/ansible/HostStatus';
import { hostStatusTally } from '@/components/ansible/hostStatus';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { Card } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { formatDuration, formatRelativeTime, outcomeOf, shortSha } from './model';
import { RunPill } from './RunStatus';
import { pillBase, pillTone } from './pillStyle';
import { foot, head, row, table, td, tdRight, th, tsub } from './tableStyle';
import { pageText } from './pageText';

export function RecentJobsSection({
  orgName,
  jobs,
  templateName,
}: {
  orgName: string;
  jobs: AnsibleJob[];
  templateName: (job: AnsibleJob) => string;
}) {
  if (jobs.length === 0) {
    return (
      <PageEmptyState
        icon={Play}
        title="No jobs yet"
        description="Jobs appear here once a template that uses this playbook runs."
      />
    );
  }
  // The commit column appears only when the API reports the commit each job ran.
  const showCommit = jobs.some((j) => j.source_commit !== undefined);
  return (
    <Card className="overflow-hidden">
      <Table className={table}>
        <TableHeader className={head}>
          <TableRow>
            <TableHead className={th}>Job</TableHead>
            <TableHead className={th}>Status</TableHead>
            <TableHead className={th}>Hosts</TableHead>
            {showCommit && <TableHead className={th}>Commit</TableHead>}
            <TableHead className={cn(th, 'text-right')}>Started</TableHead>
            <TableHead className={cn(th, 'text-right')}>Duration</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {jobs.map((job) => {
            const live = job.status === 'running' || job.status === 'pending';
            const warnings = job.warnings_count ?? 0;
            return (
              <TableRow key={job.id} data-testid={`recent-job-${job.id}`} className={row}>
                <TableCell className={td}>
                  <Link
                    to={`/app/${orgName}/ansible/jobs/${job.id}`}
                    className={`inline-flex items-center font-mono ${pageText.mono} font-semibold underline-offset-2 hover:underline max-sm:min-h-11 max-sm:min-w-11`}
                  >
                    {job.id.slice(0, 12)}
                  </Link>
                  <div className={tsub}>{templateName(job)}</div>
                </TableCell>
                <TableCell className={td}>
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs text-muted-foreground sm:hidden">Status:</span>
                    <RunPill outcome={outcomeOf(job.status)} />
                    {job.has_warnings && (
                      <span className={cn(pillBase, pillTone.warn)} title={`${warnings} warning${warnings === 1 ? '' : 's'}`}>
                        <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5" />
                        {warnings}
                      </span>
                    )}
                  </span>
                </TableCell>
                <TableCell className={cn(td, 'max-sm:col-span-2 max-sm:order-last max-sm:pt-1.5')}>
                  {live ? (
                    <span className={tsub}>Hosts appear when it finishes</span>
                  ) : (
                    <div className="flex flex-col gap-1">
                      <HostStatusBar counts={hostStatusTally(job)} className="w-[120px] max-sm:w-full" />
                      <HostStatusRow counts={hostStatusTally(job)} />
                    </div>
                  )}
                </TableCell>
                {showCommit && (
                  <TableCell className={cn(td, 'whitespace-nowrap font-mono text-xs')}>
                    {job.source_commit && <span className="font-sans text-xs text-muted-foreground sm:hidden">Commit: </span>}
                    {shortSha(job.source_commit)}
                  </TableCell>
                )}
                <TableCell className={cn(td, tdRight, 'whitespace-nowrap text-right text-xs text-muted-foreground')}>
                  {formatRelativeTime(job.started_at ?? job.created_at)}
                  {/* On a phone the row collapses as the lab draws it: the duration under the start. */}
                  <span className="block sm:hidden">{formatDuration(job.started_at, job.finished_at)}</span>
                </TableCell>
                <TableCell
                  data-testid="recent-job-duration"
                  className={cn(td, 'whitespace-nowrap text-right text-xs text-muted-foreground max-sm:hidden')}
                >
                  {formatDuration(job.started_at, job.finished_at)}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      <div className={foot}>
        The last {jobs.length} job{jobs.length === 1 ? '' : 's'}.
      </div>
    </Card>
  );
}
