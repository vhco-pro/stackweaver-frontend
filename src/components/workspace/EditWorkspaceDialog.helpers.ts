// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { VCSConnection } from '@/api/client';

// A colon cannot occur in a Git branch name. Radix reserves the empty string for clearing.
export const defaultBranchOption = ':default';

export function defaultBranchLabel(branch?: string): string {
  return branch ? `Default branch (${branch})` : 'Default branch';
}

/** Whether `id` matches a connection present in the list (string-normalized). */
export function vcsConnectionExists(connections: VCSConnection[], id: string): boolean {
  return !!id && connections.some((conn) => String(conn.id) === String(id));
}

export interface WorkspaceVcsSelection {
  vcsConnectionId: string;
  selectedRepository: string;
  repositoryId?: string;
  branch: string;
  ingressSubmodules: boolean;
}

export function hasStateInvalidatingChanges(current: WorkspaceVcsSelection, original: WorkspaceVcsSelection): boolean {
  return current.vcsConnectionId !== original.vcsConnectionId ||
    current.selectedRepository !== original.selectedRepository ||
    (!!current.repositoryId && current.repositoryId !== original.repositoryId) ||
    current.branch !== original.branch;
}

export function workspaceRepositoryUpdate(current: WorkspaceVcsSelection, original: WorkspaceVcsSelection) {
  if (!current.vcsConnectionId || !current.selectedRepository) return {};
  const repositoryChanged = current.vcsConnectionId !== original.vcsConnectionId ||
    current.selectedRepository !== original.selectedRepository;
  const submodulesChanged = current.ingressSubmodules !== original.ingressSubmodules;
  return {
    ...(current.vcsConnectionId !== original.vcsConnectionId || submodulesChanged
      ? { vcs_connection_id: current.vcsConnectionId } : {}),
    ...(current.selectedRepository !== original.selectedRepository || current.repositoryId
      ? { vcs_repository: current.selectedRepository } : {}),
    ...(current.repositoryId ? { vcs_repository_id: current.repositoryId } : {}),
    // The API reads a new repository without a branch as following its default branch.
    ...(repositoryChanged || current.branch !== original.branch ? { vcs_branch: current.branch } : {}),
    ...(submodulesChanged ? {
      vcs_repo: { identifier: current.selectedRepository, 'ingress-submodules': current.ingressSubmodules },
    } : {}),
  };
}
