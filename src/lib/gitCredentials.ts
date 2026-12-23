// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import type { VCSConnection } from '@/api/client';
import type { GitCredential, GitCredentialKind } from '@/api/gitCredentials';

export const GIT_CREDENTIAL_KINDS: { value: GitCredentialKind; label: string; hint: string }[] = [
  { value: 'https-token', label: 'HTTPS token', hint: 'A personal or project access token, sent over HTTPS.' },
  { value: 'ssh-key', label: 'SSH key', hint: 'A deploy key for git@ and ssh:// sources.' },
  { value: 'github-app', label: 'GitHub App', hint: 'A read-only token for one repository, minted per fetch through a GitHub App connection.' },
];

export function gitCredentialKindLabel(kind: GitCredentialKind): string {
  return GIT_CREDENTIAL_KINDS.find(k => k.value === kind)?.label ?? kind;
}

/** A GitHub App connection, the only kind that can mint a token for one repository. */
export function isGitHubAppConnection(conn: VCSConnection): boolean {
  return conn.provider === 'github' && !!conn.installation_id;
}

/** Why a credential reaches a workspace, in the order the panel names them. */
export type GitCredentialScope = 'ssh-key' | 'workspace' | 'project' | 'global';

export const GIT_CREDENTIAL_SCOPE_LABELS: Record<GitCredentialScope, string> = {
  'ssh-key': 'Assigned SSH key',
  workspace: 'This workspace',
  project: "This workspace's project",
  global: 'All workspaces',
};

/** The scopes through which a credential reaches a workspace; empty when it does not. */
export function gitCredentialScopes(
  cred: GitCredential,
  workspace: { id: string; project_id: string; ssh_key_id?: string | null },
): GitCredentialScope[] {
  const scopes: GitCredentialScope[] = [];
  if (workspace.ssh_key_id && cred.id === workspace.ssh_key_id) scopes.push('ssh-key');
  if (cred.workspace_ids.includes(workspace.id)) scopes.push('workspace');
  if (workspace.project_id && cred.project_ids.includes(workspace.project_id)) scopes.push('project');
  if (cred.global) scopes.push('global');
  return scopes;
}

/** The ids to add and to remove to go from `current` to `next`. */
export function grantChanges(current: string[], next: string[]): { add: string[]; remove: string[] } {
  return {
    add: next.filter(id => !current.includes(id)),
    remove: current.filter(id => !next.includes(id)),
  };
}
