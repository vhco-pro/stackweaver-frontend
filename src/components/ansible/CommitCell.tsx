// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { shortSha } from '@/components/ansible/playbook-detail/model';

/** The commit a job is bound to: a link to its provider's page when there is one, as the source card links it. */
export function CommitCell({ commit, url }: { commit?: string; url: string | null }) {
  if (!commit) return null;
  if (!url) return <>{shortSha(commit)}</>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      title={`Commit ${commit}`}
      className="underline-offset-2 hover:underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center"
    >
      {shortSha(commit)}
    </a>
  );
}
