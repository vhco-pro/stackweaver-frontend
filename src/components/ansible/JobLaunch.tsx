// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ansibleWorkflowsApi, type AnsibleJob } from '@/api/ansible';
import { workflowRunHref } from '@/lib/schedules/targets';

// A map, so that a value named like a member every object has is unknown too.
const LAUNCH_WORDS = new Map<string, string>([
  ['manual', 'Launched manually'],
  ['relaunch', 'Relaunched'],
  ['scheduled', 'Launched by a schedule'],
  ['workflow', 'Launched by a workflow'],
  ['webhook', 'Launched by a push'],
  ['inventory-change', 'Launched by an inventory change'],
  ['callback', 'Launched by a provisioning callback'],
]);

/**
 * How a job was launched, as an entry of its details, with a link to the workflow run it belongs to.
 * Nothing against an API that does not report it. A reader who may not read the workflow gets no link.
 */
export function JobLaunch({ job, orgName }: { job: Pick<AnsibleJob, 'launch_type' | 'workflow_job_id'>; orgName: string }) {
  const runId = job.workflow_job_id;
  const run = useQuery({
    queryKey: ['workflowJob', runId],
    queryFn: async () => (await ansibleWorkflowsApi.getJob(runId!)).data,
    enabled: job.launch_type !== undefined && !!runId,
    retry: false,
    staleTime: 60_000,
  });
  if (job.launch_type === undefined) return null;
  const workflow = run.data?.relationships?.workflow?.data;
  const workflowId = workflow && !Array.isArray(workflow) ? workflow.id : undefined;
  const name: unknown = run.data?.attributes?.name;
  return (
    <div data-testid="job-launch">
      <dt className="text-muted-foreground">Launch</dt>
      <dd className="mt-0.5">
        {LAUNCH_WORDS.get(job.launch_type) ?? 'Unknown'}
        {runId && workflowId && (
          <Link to={workflowRunHref(orgName, workflowId, runId)} className="block text-primary hover:underline max-sm:flex max-sm:min-h-11 max-sm:items-center">
            {typeof name === 'string' && name ? name : 'Workflow run'}
          </Link>
        )}
      </dd>
    </div>
  );
}
