// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/**
 * The newest failed job, as the design lab's failure row: one line between the section bar and the
 * section on a desktop, and a compact grid with 44 px icon actions on a phone.
 */

import { CircleX, FileText, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { AnsibleJob } from '@/api/ansible';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { formatRelativeTime, shortSha } from './model';
import { pageText } from './pageText';

function reason(job: AnsibleJob): string {
  if (job.hosts_unreachable > 0) return `${job.hosts_unreachable} host${job.hosts_unreachable === 1 ? '' : 's'} unreachable`;
  if (job.hosts_failed > 0) return `${job.hosts_failed} host${job.hosts_failed === 1 ? '' : 's'} failed`;
  return job.error_message ? job.error_message : 'the job failed';
}

export function LatestFailureNotice({
  job,
  orgName,
  templateName,
  onDismiss,
}: {
  job: AnsibleJob;
  orgName: string;
  templateName: string;
  onDismiss: () => void;
}) {
  const output = `/app/${orgName}/ansible/jobs/${job.id}`;
  return (
    <div
      role="status"
      aria-label="Latest failure"
      data-testid="latest-failure"
      className={cn(
        'flex items-center gap-2.5 rounded-xl border border-[rgb(239_68_68/0.3)] bg-[rgb(239_68_68/0.06)] py-2 pl-3.5 pr-2 dark:border-red-500/30 dark:bg-red-500/[0.06]',
        'max-sm:grid max-sm:grid-cols-[auto_minmax(0,1fr)_44px] max-sm:grid-rows-[auto_auto] max-sm:items-start max-sm:gap-x-2 max-sm:gap-y-0 max-sm:py-1.5 max-sm:pl-3 max-sm:pr-0.5',
      )}
    >
      <CircleX aria-hidden="true" className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400 max-sm:col-start-1 max-sm:row-start-1 max-sm:mt-2" />
      <div className={`flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-0.5 ${pageText.control} max-sm:col-start-2 max-sm:row-span-2 max-sm:row-start-1 max-sm:flex-col max-sm:items-start max-sm:gap-px max-sm:pt-1.5`}>
        <span className="font-[650]">
          Latest failure{' '}
          <Link to={output} className={`inline-flex items-center font-mono ${pageText.mono} hover:underline underline-offset-2 max-sm:min-h-11 max-sm:min-w-11`}>
            {job.id.slice(0, 12)}
          </Link>
        </span>
        <span className={`text-muted-foreground ${pageText.phoneMono}`}>
          {templateName} · {formatRelativeTime(job.finished_at ?? job.created_at)}
        </span>
        <span className={`text-muted-foreground ${pageText.phoneMono}`}>
          <span className="text-slate-700 dark:text-slate-300">{reason(job)}</span>
          {job.source_commit && (
            <>
              {' · ran '}
              <span className="font-mono text-xs">{shortSha(job.source_commit)}</span>
            </>
          )}
        </span>
      </div>
      <Button
        variant="outline"
        size="sm"
        className="h-8 shrink-0 max-sm:col-start-3 max-sm:row-start-2 max-sm:h-11 max-sm:w-11 max-sm:border-transparent max-sm:bg-transparent max-sm:p-0"
        asChild
      >
        <Link to={output} aria-label={`Open the output of job ${job.id}`}>
          <FileText aria-hidden="true" className="h-4 w-4 sm:mr-2" />
          <span className="max-sm:hidden">Open output</span>
        </Link>
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="h-8 w-8 shrink-0 text-muted-foreground max-sm:col-start-3 max-sm:row-start-1 max-sm:h-11 max-sm:w-11"
        onClick={onDismiss}
        aria-label={`Dismiss the failure notice for job ${job.id}`}
        title="Dismiss until a newer job fails"
      >
        <X aria-hidden="true" className="h-4 w-4" />
      </Button>
    </div>
  );
}
