// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import type { AnsibleJobType } from '@/api/ansible';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

const LABELS: Partial<Record<AnsibleJobType, { label: string; title: string; className: string }>> = {
  check: {
    label: 'Check',
    title: 'Check job: ran with --check and changed nothing',
    className: 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300',
  },
  syntax: {
    label: 'Syntax',
    title: 'Syntax check: the playbook was parsed and not run',
    className: 'border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300',
  },
};

/**
 * JobTypeBadge marks a job that changed nothing on its hosts: a check job or a syntax check
 * (#1376). Run and ad hoc jobs get no badge. The job list and the job page share it.
 */
export function JobTypeBadge({ jobType, className }: { jobType?: AnsibleJobType; className?: string }) {
  const type = jobType ? LABELS[jobType] : undefined;
  if (!type) return null;
  return (
    <Badge variant="outline" data-slot="job-type-badge" title={type.title} className={cn(type.className, className)}>
      {type.label}
    </Badge>
  );
}
