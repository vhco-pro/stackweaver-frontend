// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import type { AnsibleJob } from '@/api/ansible';
import { getVcsCommitUrl } from '@/lib/vcs';

/**
 * The page of the commit a job ran, on the provider and in the repository the job recorded with it
 * (GitHub, GitLab, Bitbucket, Azure DevOps). Never the playbook's current repository, which may have
 * changed since. Null when the job recorded no provider, repository or commit.
 */
export function jobCommitUrl(job: AnsibleJob): string | null {
  if (!job.source_vcs_provider || !job.source_repository || !job.source_commit) return null;
  return getVcsCommitUrl(job.source_vcs_provider, job.source_repository, job.source_commit, job.source_vcs_account || null);
}
