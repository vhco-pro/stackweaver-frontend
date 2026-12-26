// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useId } from 'react';
import type { AnsibleJob } from '@/api/ansible';
import { CodeBlock } from '@/components/code/CodeBlock';
import { Card, CardContent } from '@/components/ui/card';

/**
 * What a job's play published with set_stats, or why it is not shown. Nothing for a job that published
 * nothing and against an API that does not report it.
 */
export function JobArtifactsPanel({ job }: { job: Pick<AnsibleJob, 'artifacts' | 'artifacts_text' | 'artifacts_hidden' | 'artifacts_dropped'> }) {
  const title = useId();
  const published = job.artifacts && Object.keys(job.artifacts).length > 0;
  if (!published && !job.artifacts_hidden && !job.artifacts_dropped) return null;
  return (
    <Card role="region" aria-labelledby={title}>
      <CardContent className="space-y-2 p-4">
        <h2 id={title} className="text-sm font-medium">Published by this job (set_stats)</h2>
        {job.artifacts_hidden && (
          <p className="text-sm text-muted-foreground">
            This job published data that is not to be logged: its play marked it so, or it holds a secret value of the job.
            It is not shown here. In a workflow it can be passed to later nodes of this project.
          </p>
        )}
        {job.artifacts_dropped && (
          <p className="text-sm text-muted-foreground">
            {published || job.artifacts_hidden ? 'Part of the data' : 'The data'} this play published with set_stats was not kept and is not passed to later workflow nodes. The job&apos;s output says why.
          </p>
        )}
        {published && <CodeBlock code={job.artifacts_text ?? JSON.stringify(job.artifacts, null, 2)} language="json" maxHeight="20rem" label="Published data" />}
      </CardContent>
    </Card>
  );
}
