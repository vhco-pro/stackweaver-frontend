// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/**
 * What the job page says about a job's time limit (#1618): how long it may run and who set that, and
 * the notice for a job the limit stopped. Both render nothing against an API without the members.
 */

import { AlertCircle } from 'lucide-react';
import type { AnsibleJob } from '@/api/ansible';

type Limited = Pick<AnsibleJob, 'timeout_seconds' | 'timeout_level' | 'timed_out' | 'timeout_phase'>;

const LEVEL_WORDS: Partial<Record<string, string>> = {
  'job-template': 'the template',
  project: 'the project',
  organization: 'the organization',
  deployment: 'the installation default',
  maximum: "the installation's maximum",
};

/** A time limit as the job's messages write it: "2 h", "1 h 30 m", "30 s". */
function limitText(seconds: number): string {
  const parts: [number, string][] = [[Math.floor(seconds / 3600), 'h'], [Math.floor((seconds % 3600) / 60), 'm'], [seconds % 60, 's']];
  return parts.filter(([n]) => n > 0).map(([n, unit]) => `${n} ${unit}`).join(' ');
}

/** A row of the job's details: how long the job may run and, for a caller who may know, who set it. */
export function JobTimeLimit({ job }: { job: Limited }) {
  if (!job.timeout_seconds) return null;
  const level = LEVEL_WORDS[job.timeout_level ?? ''];
  return (
    <div
      className="col-span-full"
      data-testid="job-time-limit"
      title="The job is stopped when it has run this long, preparation included"
    >
      <dt className="inline text-muted-foreground">Time limit: </dt>
      <dd className="inline">
        {limitText(job.timeout_seconds)} from its start{level && `, set by ${level}`}
      </dd>
    </div>
  );
}

/** The notice of a job its time limit stopped, styled as the page's failure banner, which it replaces. */
export function JobTimedOutNotice({ job }: { job: Limited }) {
  if (!job.timed_out || !job.timeout_seconds) return null;
  const limit = limitText(job.timeout_seconds);
  const level = LEVEL_WORDS[job.timeout_level ?? ''];
  return (
    <div
      role="alert"
      data-testid="job-timed-out"
      className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/5 px-4 py-3 text-sm text-red-700 dark:text-red-400"
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <p className="flex-1">
        <span className="font-medium">
          {job.timeout_phase === 'play'
            ? `This job was stopped when its play had run for its whole time limit of ${limit}.`
            : `This job was stopped when it reached its time limit of ${limit}.`}
        </span>{' '}
        Nothing is rolled back: hosts may be partly changed. Check the output and the hosts before running it again.
        {job.timeout_level === 'maximum'
          ? " The limit is the installation's maximum; only its operator can raise it."
          : level && ` The limit is set by ${level}.`}
      </p>
    </div>
  );
}
