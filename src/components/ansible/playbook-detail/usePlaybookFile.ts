// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { currentRepository } from '@/lib/vcs';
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

export function isMissingPlaybookSnapshot(err: unknown): err is Error & { code: 'playbook-snapshot-missing' } {
  return err instanceof Error && 'code' in err && err.code === 'playbook-snapshot-missing';
}

/**
 * Reads the playbook file once on every visit to the page, for Source, Variables and the selector. The published
 * snapshot comes first and can be read during a provider outage. A playbook without a snapshot
 * answers 404 and the file is read live at the branch head. An API without the snapshot-file route
 * answers 404 with no error document, and the file is read live at `cached_commit`, else at the
 * branch head. If storage lost a published snapshot, the page shows the API's sync guidance.
 * A busy API is asked again a few times to give it time to return the same file that jobs run.
 */
export function usePlaybookFile(playbook: AnsiblePlaybook | null) {
  return useQuery({
    // Every part of the source is in the key: a playbook pointed at another one shows that file.
    queryKey: [
      'playbook-snapshot-file', playbook?.id, playbook?.cached_commit,
      playbook?.vcs_connection_id, currentRepository(playbook), playbook?.vcs_repository_id, playbook?.vcs_branch, playbook?.playbook_path,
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
        if (snapshotBusy(err) || isMissingPlaybookSnapshot(err)) throw err;
        withoutRoute = routeAbsent(err);
        if (statusOf(err) !== 404) snapshotProblem = err instanceof Error ? err.message : 'the snapshot could not be read';
      }
      const [owner, repo] = currentRepository(pb).split('/');
      if (!pb.vcs_connection_id || !owner || !repo) {
        throw new Error(snapshotProblem || 'this playbook has no snapshot and is not connected to version control');
      }
      const branch = pb.vcs_branch || 'main';
      const commit = withoutRoute ? pb.cached_commit : undefined;
      try {
        if (commit) {
          const res = await vcsConnectionsApi.getFileContent(pb.vcs_connection_id, owner, repo, pb.playbook_path, commit, pb.vcs_repository_id);
          return { content: res.content, source: 'snapshot', commit };
        }
        const res = await vcsConnectionsApi.getFileContent(pb.vcs_connection_id, owner, repo, pb.playbook_path, branch, pb.vcs_repository_id);
        return { content: res.content, source: 'head', ref: branch };
      } catch (err: unknown) {
        throw new Error(err instanceof Error ? err.message : 'the file could not be read', { cause: err });
      }
    },
    enabled: !!playbook,
    retry: (failures, err) => snapshotBusy(err) && failures < 5,
    retryDelay: 1000,
    // One read per visit: storage can lose the snapshot without the commit in the key changing.
    staleTime: Infinity,
    refetchOnMount: 'always',
  });
}
