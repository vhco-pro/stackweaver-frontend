// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useQuery } from '@tanstack/react-query';
import { ansiblePlaybooksApi, type AnsiblePlaybook } from '@/api/ansible';
import { vcsConnectionsApi } from '@/api/client';

/** The playbook file the page shows, and where it was read from. */
export interface PlaybookFileView {
  content: string;
  /** `snapshot`: the published snapshot jobs run; `head`: the branch head, read live. */
  source: 'snapshot' | 'head';
  /** The snapshot's commit, for a snapshot read. */
  commit?: string;
  /** The branch, for a head read. */
  ref?: string;
}

function statusOf(err: unknown): number | undefined {
  return err instanceof Error ? (err as Error & { status?: number }).status : undefined;
}

/** A 404 without a JSON:API error body: the API predates the snapshot-file route (P5). */
function routeAbsent(err: unknown): boolean {
  return statusOf(err) === 404 && (err as Error & { errorDocument?: boolean }).errorDocument === false;
}

/** The API reads one snapshot at a time and answers 503 meanwhile; its message asks to retry. */
function snapshotBusy(err: unknown): boolean {
  return statusOf(err) === 503;
}

/**
 * Reads the playbook file once on page load, for Source, Variables and the selector. The published
 * snapshot comes first (it answers for a GitHub token connection and during a provider outage). A
 * playbook without a snapshot answers 404 and the file is read live at the branch head. An API
 * without the snapshot-file route answers 404 with no error document, and the file is read live at
 * `cached_commit`, else at the branch head. When both fail the error names why. A busy API is asked
 * again a few times: the branch head is not the file jobs run.
 */
export function usePlaybookFile(playbook: AnsiblePlaybook | null) {
  return useQuery({
    // Every part of the source is in the key: a playbook pointed at another one shows that file.
    queryKey: [
      'playbook-snapshot-file', playbook?.id, playbook?.cached_commit,
      playbook?.vcs_connection_id, playbook?.vcs_repository, playbook?.vcs_branch, playbook?.playbook_path,
    ],
    queryFn: async (): Promise<PlaybookFileView> => {
      const pb = playbook!;
      let snapshotProblem = '';
      let withoutRoute = false;
      try {
        const res = await ansiblePlaybooksApi.snapshotFile(pb.id);
        const file = res.meta?.['snapshot-file'];
        if (file) return { content: file.content, source: 'snapshot', commit: file.commit };
      } catch (err: unknown) {
        if (snapshotBusy(err)) throw err;
        withoutRoute = routeAbsent(err);
        if (statusOf(err) !== 404) snapshotProblem = err instanceof Error ? err.message : 'the snapshot could not be read';
      }
      const [owner, repo] = (pb.vcs_repository ?? '').split('/');
      if (!pb.vcs_connection_id || !owner || !repo) {
        throw new Error(snapshotProblem || 'this playbook has no snapshot and is not connected to version control');
      }
      const branch = pb.vcs_branch || 'main';
      const commit = withoutRoute ? pb.cached_commit : undefined;
      try {
        if (commit) {
          const res = await vcsConnectionsApi.getFileContent(pb.vcs_connection_id, owner, repo, pb.playbook_path, commit);
          return { content: res.content, source: 'snapshot', commit };
        }
        const res = await vcsConnectionsApi.getFileContent(pb.vcs_connection_id, owner, repo, pb.playbook_path, branch);
        return { content: res.content, source: 'head', ref: branch };
      } catch (err: unknown) {
        throw new Error(err instanceof Error ? err.message : 'the file could not be read', { cause: err });
      }
    },
    enabled: !!playbook,
    retry: (failures, err) => snapshotBusy(err) && failures < 5,
    retryDelay: 1000,
    staleTime: Infinity,
  });
}
