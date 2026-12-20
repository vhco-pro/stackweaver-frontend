// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/** Recent jobs: the playbook's newest jobs with how their hosts ended and the commit each ran. */

import { Play } from 'lucide-react';
import type { AnsibleJob } from '@/api/ansible';
import { RecentJobsTable } from '@/components/ansible/RecentJobsTable';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { Card } from '@/components/ui/card';
import { foot } from './tableStyle';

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
  return (
    <Card className="overflow-hidden">
      <RecentJobsTable orgName={orgName} jobs={jobs} secondLine={templateName} />
      <div className={foot}>
        The last {jobs.length} job{jobs.length === 1 ? '' : 's'}.
      </div>
    </Card>
  );
}
