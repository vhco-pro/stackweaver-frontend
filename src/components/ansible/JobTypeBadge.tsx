// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import type { AnsibleJobType } from '@/api/ansible';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

interface BadgeText {
  label: string;
  title: string;
  className: string;
}

const CHECK: BadgeText = {
  label: 'Check',
  title: 'Check job: launched with --check',
  className: 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300',
};

const LABELS: Partial<Record<AnsibleJobType, BadgeText>> = {
  check: CHECK,
  syntax: {
    label: 'Syntax',
    title: 'Syntax check: the playbook was parsed and not run',
    className: 'border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300',
  },
};

const AD_HOC_CHECK: BadgeText = { ...CHECK, title: 'Check mode: launched with --check' };

/**
 * JobTypeBadge marks a job by the mode that was requested for it: a check job, a syntax check
 * (#1376) or an ad hoc command in check mode (#1400), also while it is pending and when it was
 * refused. It does not say that no host was changed: a module that ignores check mode can change hosts. Other jobs get no badge. The job list and the job page share it.
 */
export function JobTypeBadge({ jobType, checkMode, className }: { jobType?: AnsibleJobType; checkMode?: boolean; className?: string }) {
  const adHocCheck = jobType === 'adhoc' && checkMode;
  const type = adHocCheck ? AD_HOC_CHECK : jobType && LABELS[jobType];
  if (!type) return null;
  return (
    <Badge variant="outline" data-slot="job-type-badge" title={type.title} className={cn(type.className, className)}>
      {type.label}
    </Badge>
  );
}
