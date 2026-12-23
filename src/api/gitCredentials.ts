// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// The Git credentials of an organization: the credentials an OpenTofu `init` uses to fetch private
// module sources, each the client of its /api/v2 route, and the TFE SSH key relationship of a
// workspace. A token or private key is write-only: the API never returns one.

import { apiClient } from './client';
import type { JsonApiResource } from '@/utils/jsonapi';

/** How a credential authenticates a Git fetch. Fixed once the credential exists. */
export type GitCredentialKind = 'github-app' | 'https-token' | 'ssh-key';

/** A Git credential as the API reads it back, without its secret. */
export interface GitCredential {
  id: string;
  name: string;
  kind: GitCredentialKind;
  host: string;
  path_prefix: string;
  username: string;
  known_hosts: string;
  /** Every workspace of the organization may use it. */
  global: boolean;
  /** A token or private key is stored. */
  secret_set: boolean;
  /** The GitHub App connection a `github-app` credential mints its token through. */
  vcs_connection_id: string | null;
  workspace_ids: string[];
  /** Project UUIDs. */
  project_ids: string[];
  created_at: string;
  updated_at: string;
}

/**
 * The writable attributes of a Git credential. An omitted field is left as it is. `kind` is read
 * on create only, and the grants (`workspace_ids`, `project_ids`) too: an existing credential
 * changes its grants through the relationship routes.
 */
export interface GitCredentialInput {
  name?: string;
  kind?: GitCredentialKind;
  host?: string;
  path_prefix?: string;
  username?: string;
  known_hosts?: string;
  global?: boolean;
  token?: string;
  private_key?: string;
  vcs_connection_id?: string | null;
  workspace_ids?: string[];
  project_ids?: string[];
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function kindOf(v: unknown): GitCredentialKind {
  return v === 'github-app' || v === 'ssh-key' ? v : 'https-token';
}

function relationshipIds(item: JsonApiResource, name: string): string[] {
  const data: unknown = item.relationships?.[name]?.data;
  if (!Array.isArray(data)) return [];
  return data.flatMap((d: unknown) =>
    d && typeof d === 'object' && 'id' in d && typeof d.id === 'string' ? [d.id] : [],
  );
}

function relationshipId(item: JsonApiResource, name: string): string | null {
  const data: unknown = item.relationships?.[name]?.data;
  return data && typeof data === 'object' && 'id' in data && typeof data.id === 'string' && data.id !== '' ? data.id : null;
}

export function gitCredentialFromJsonApi(item: JsonApiResource): GitCredential {
  const a = item.attributes ?? {};
  return {
    id: item.id,
    name: str(a['name']),
    kind: kindOf(a['kind']),
    host: str(a['host']),
    path_prefix: str(a['path-prefix']),
    username: str(a['username']),
    known_hosts: str(a['known-hosts']),
    global: a['global'] === true,
    secret_set: a['secret-set'] === true,
    vcs_connection_id: relationshipId(item, 'vcs-connection'),
    workspace_ids: relationshipIds(item, 'workspaces'),
    project_ids: relationshipIds(item, 'projects'),
    created_at: str(a['created-at']),
    updated_at: str(a['updated-at']),
  };
}

function gitCredentialDocument(input: GitCredentialInput, id?: string) {
  const attributes: Record<string, unknown> = {};
  if (input.name !== undefined) attributes['name'] = input.name;
  if (input.kind !== undefined) attributes['kind'] = input.kind;
  if (input.host !== undefined) attributes['host'] = input.host;
  if (input.path_prefix !== undefined) attributes['path-prefix'] = input.path_prefix;
  if (input.username !== undefined) attributes['username'] = input.username;
  if (input.known_hosts !== undefined) attributes['known-hosts'] = input.known_hosts;
  if (input.global !== undefined) attributes['global'] = input.global;
  if (input.token !== undefined) attributes['token'] = input.token;
  if (input.private_key !== undefined) attributes['private-key'] = input.private_key;
  const relationships: Record<string, unknown> = {};
  if (input.vcs_connection_id !== undefined) {
    relationships['vcs-connection'] = { data: input.vcs_connection_id ? { type: 'vcs-connections', id: input.vcs_connection_id } : null };
  }
  if (input.workspace_ids !== undefined) {
    relationships['workspaces'] = { data: input.workspace_ids.map(wid => ({ type: 'workspaces', id: wid })) };
  }
  if (input.project_ids !== undefined) {
    relationships['projects'] = { data: input.project_ids.map(pid => ({ type: 'projects', id: pid })) };
  }
  return {
    data: {
      type: 'git-credentials',
      ...(id ? { id } : {}),
      attributes,
      ...(Object.keys(relationships).length > 0 ? { relationships } : {}),
    },
  };
}

function grantDocument(type: 'workspaces' | 'projects', ids: string[]) {
  return { data: ids.map(id => ({ type, id })) };
}

const credentialPath = (id: string) => `/git-credentials/${encodeURIComponent(id)}`;

export const gitCredentialsApi = {
  list: (organizationName: string): Promise<GitCredential[]> =>
    apiClient
      .get<{ data: JsonApiResource[] }>(`/organizations/${encodeURIComponent(organizationName)}/git-credentials`)
      .then(res => (res.data ?? []).map(gitCredentialFromJsonApi)),
  get: (id: string): Promise<GitCredential> =>
    apiClient.get<{ data: JsonApiResource }>(credentialPath(id)).then(res => gitCredentialFromJsonApi(res.data)),
  create: (organizationName: string, input: GitCredentialInput): Promise<GitCredential> =>
    apiClient
      .post<{ data: JsonApiResource }>(`/organizations/${encodeURIComponent(organizationName)}/git-credentials`, gitCredentialDocument(input))
      .then(res => gitCredentialFromJsonApi(res.data)),
  update: (id: string, input: GitCredentialInput): Promise<GitCredential> =>
    apiClient
      .patch<{ data: JsonApiResource }>(credentialPath(id), gitCredentialDocument({ ...input, kind: undefined, workspace_ids: undefined, project_ids: undefined }, id))
      .then(res => gitCredentialFromJsonApi(res.data)),
  delete: (id: string) => apiClient.delete(credentialPath(id)),
  grantWorkspaces: (id: string, workspaceIds: string[]) =>
    apiClient.post(`${credentialPath(id)}/relationships/workspaces`, grantDocument('workspaces', workspaceIds)),
  revokeWorkspaces: (id: string, workspaceIds: string[]) =>
    apiClient.delete(`${credentialPath(id)}/relationships/workspaces`, grantDocument('workspaces', workspaceIds)),
  grantProjects: (id: string, projectIds: string[]) =>
    apiClient.post(`${credentialPath(id)}/relationships/projects`, grantDocument('projects', projectIds)),
  revokeProjects: (id: string, projectIds: string[]) =>
    apiClient.delete(`${credentialPath(id)}/relationships/projects`, grantDocument('projects', projectIds)),
};

export const workspaceSshKeyApi = {
  /** Assigns an `ssh-key` credential to the workspace, or clears the assignment with null (go-tfe `AssignSSHKey`, `UnassignSSHKey`). */
  assign: async (workspaceId: string, sshKeyId: string | null): Promise<void> => {
    await apiClient.patch(`/workspaces/${encodeURIComponent(workspaceId)}/relationships/ssh-key`, {
      data: { type: 'workspaces', attributes: { id: sshKeyId } },
    });
  },
};
