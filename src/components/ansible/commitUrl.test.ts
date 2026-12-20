// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { describe, expect, it } from 'vitest';
import type { AnsibleJob } from '@/api/ansible';
import { jobCommitUrl } from './commitUrl';

const SHA = '4f2c9e1a7b3d5e8f0a1b2c3d4e5f6a7b8c9d0e1f';
const job = (attrs: Partial<AnsibleJob>): AnsibleJob => ({ id: 'job-1', source_commit: SHA, ...attrs }) as AnsibleJob;

describe('jobCommitUrl', () => {
  it.each([
    ['github', 'acme/infra', '', `https://github.com/acme/infra/commit/${SHA}`],
    ['gitlab', 'acme/infra', '', `https://gitlab.com/acme/infra/-/commit/${SHA}`],
    ['bitbucket', 'acme/infra', '', `https://bitbucket.org/acme/infra/commits/${SHA}`],
    ['azure_devops', 'platform/ansible', 'contoso', `https://dev.azure.com/contoso/platform/_git/ansible/commit/${SHA}`],
  ])('links a %s commit to the repository the job recorded', (provider, repo, account, want) => {
    expect(jobCommitUrl(job({ source_vcs_provider: provider, source_repository: repo, source_vcs_account: account }))).toBe(want);
  });

  it('gives no link when the job recorded no provider, no repository or no commit', () => {
    expect(jobCommitUrl(job({ source_repository: 'acme/infra' }))).toBeNull();
    expect(jobCommitUrl(job({ source_vcs_provider: 'github' }))).toBeNull();
    expect(jobCommitUrl(job({ source_vcs_provider: 'github', source_repository: 'acme/infra', source_commit: '' }))).toBeNull();
    expect(jobCommitUrl(job({ source_vcs_provider: '', source_repository: '', source_commit: SHA }))).toBeNull();
  });
});
