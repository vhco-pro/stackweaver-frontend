// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

/**
 * The Recent jobs rows the playbook page, the job template page and the Jobs list share, as the
 * design labs draw them (docs/internal/design/prototypes/job-template-detail-lab): the job and its
 * second line, Status and warnings, the host bar and host-status row, the commit it is bound to, when it
 * started and its duration in a column of its own (owner direction of 2026-12-13). The Jobs list adds its row actions. A
 * check or syntax job carries its job type badge beside the link (#1376).
 */

import { Fragment, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { AnsibleJob } from '@/api/ansible';
import { HostStatusBar, HostStatusRow } from '@/components/ansible/HostStatus';
import { hostStatusTally } from '@/components/ansible/hostStatus';
import { formatDuration, formatRelativeTime, outcomeOf } from '@/components/ansible/playbook-detail/model';
import { RunPill } from '@/components/ansible/playbook-detail/RunStatus';
import { pillBase, pillTone } from '@/components/ansible/playbook-detail/pillStyle';
import { head, row, table, td, tdRight, th, tsub } from '@/components/ansible/playbook-detail/tableStyle';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatSeconds } from '@/lib/runPlacement';
import { cn } from '@/lib/utils';
import { textScale } from '@/lib/controlStyles';
import { CommitCell } from './CommitCell';
import { jobCommitUrl } from './commitUrl';
import { JobTypeBadge } from './JobTypeBadge';

/** A row that is no job, such as an occurrence a schedule skipped. */
export interface OtherRow {
  id: string;
  /** Its place among the jobs, by their creation. */
  at: string;
  /** Renders the row; `between` is how many columns the table has between Status and Started. */
  render: (between: number) => ReactNode;
}

export interface RecentJobsTableProps {
  orgName: string;
  jobs: AnsibleJob[];
  /** The link text; the short job id in monospace when absent. */
  name?: (job: AnsibleJob) => string;
  /** The muted line under the link. */
  secondLine: (job: AnsibleJob) => ReactNode;
  /** The page of the job's commit on its provider; the commit stays plain text without one. */
  /** Rows placed among the jobs by time, newest first. */
  otherRows?: OtherRow[];
  /** A row's actions; adds a last column, kept visible at the bottom right of a row on a phone. */
  rowActions?: (job: AnsibleJob) => ReactNode;
}

/**
 * Row text sizes. Modern takes the shared type scale; Classic keeps the sizes the playbook page's
 * rows had, because Classic renders exactly as before. Each class is written out for Tailwind.
 */
const rowText = {
  id: `${textScale.mono} [[data-control-style=classic]_&]:text-[12.5px]`,
  meta: `${textScale.meta} [[data-control-style=classic]_&]:text-xs`,
} as const;

export function RecentJobsTable({ orgName, jobs, name, secondLine, otherRows, rowActions }: RecentJobsTableProps) {
  // The commit column appears only when the API reports the commit each job ran.
  const showCommit = jobs.some((j) => j.source_commit !== undefined);
  // The jobs keep the order they came in unless other rows go between them.
  const timeOf = (entry: AnsibleJob | OtherRow) => Date.parse('render' in entry ? entry.at : entry.created_at);
  const entries: (AnsibleJob | OtherRow)[] = otherRows?.length ? [...jobs, ...otherRows].sort((a, b) => timeOf(b) - timeOf(a)) : jobs;
  return (
    <Table className={table}>
      <TableHeader className={head}>
        <TableRow>
          <TableHead className={th}>Job</TableHead>
          <TableHead className={th}>Status</TableHead>
          <TableHead className={th}>Hosts</TableHead>
          {showCommit && <TableHead className={th}>Commit</TableHead>}
          <TableHead className={cn(th, 'text-right')}>Started</TableHead>
          <TableHead className={cn(th, 'text-right')}>Duration</TableHead>
          {rowActions && (
            <TableHead className={th}>
              <span className="sr-only">Actions</span>
            </TableHead>
          )}
        </TableRow>
      </TableHeader>
      <TableBody>
        {entries.map((entry) => {
          if ('render' in entry) return <Fragment key={entry.id}>{entry.render(showCommit ? 2 : 1)}</Fragment>;
          const job = entry;
          const live = job.status === 'running' || job.status === 'pending';
          const warnings = job.warnings_count ?? 0;
          const elapsed = formatDuration(job.started_at, job.finished_at);
          // A running job shows how long it may run beside how long it has (#1618).
          const duration = job.status === 'running' && job.timeout_seconds
            ? <>{elapsed} <span className="whitespace-nowrap">limit {formatSeconds(job.timeout_seconds)}</span></>
            : elapsed;
          return (
            <TableRow key={job.id} data-testid={`recent-job-${job.id}`} className={row}>
              <TableCell className={cn(td, 'min-w-0 sm:min-w-48 [overflow-wrap:anywhere]')}>
                <span className="flex max-w-full flex-wrap items-center gap-2">
                  <Link
                    to={`/app/${orgName}/ansible/jobs/${job.id}`}
                    className={cn(
                      'inline-flex max-w-full items-center font-semibold underline-offset-2 hover:underline max-sm:min-h-11 max-sm:min-w-11',
                      name ? undefined : 'font-mono', rowText.id,
                    )}
                  >
                    {name ? name(job) : job.id.slice(0, 12)}
                  </Link>
                  <JobTypeBadge jobType={job.job_type} checkMode={job.check_mode} />
                </span>
                <div className={tsub}>{secondLine(job)}</div>
              </TableCell>
              <TableCell className={td}>
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className={cn("text-muted-foreground sm:hidden", rowText.meta)}>Status:</span>
                  <RunPill outcome={outcomeOf(job.status)} label={job.status === 'failed' && job.timed_out ? 'Timed out' : undefined} />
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
                <TableCell className={cn(td, 'whitespace-nowrap font-mono', rowText.meta)}>
                  {job.source_commit && <span className={cn("font-sans text-muted-foreground sm:hidden", rowText.meta)}>Commit: </span>}
                  <CommitCell commit={job.source_commit} url={jobCommitUrl(job)} />
                </TableCell>
              )}
              <TableCell
                data-testid="recent-job-started"
                className={cn(td, tdRight, 'whitespace-nowrap text-right text-muted-foreground', rowText.meta)}
              >
                {formatRelativeTime(job.started_at ?? job.created_at)}
                {/* A phone row has no columns: the duration sits under the start, as the labs draw it. */}
                <span className="block sm:hidden">{duration}</span>
              </TableCell>
              <TableCell
                data-testid="recent-job-duration"
                className={cn(td, 'whitespace-nowrap text-right text-muted-foreground max-sm:hidden', rowText.meta)}
              >
                {duration}
              </TableCell>
              {rowActions && (
                <TableCell className={cn(td, 'w-0 text-right max-sm:col-start-2 max-sm:row-start-[99] max-sm:justify-self-end')}>
                  {rowActions(job)}
                </TableCell>
              )}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
