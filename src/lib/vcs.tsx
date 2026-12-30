// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Shared VCS provider utilities - icons, labels, and URL builders.
// All provider-specific logic lives here; consuming components just call these functions.

import { GitBranch } from 'lucide-react';
import type { RepositoryIdentity } from '@/api/client';

export function currentRepository(resource?: (RepositoryIdentity & { vcs_repository?: string }) | null): string {
  return resource?.vcs_repository_current || resource?.vcs_repository || '';
}

export function matchesRepositoryName(provider: VcsProvider | undefined, selected: string, saved?: string): boolean {
  return selected === saved || (provider === 'github' && selected.toLowerCase() === saved?.toLowerCase());
}

export function linkedRepository(resource: RepositoryIdentity & { vcs_repository?: string }): string {
  return resource.vcs_status === 'detached' || resource.vcs_status === 'repository-not-found'
    ? ''
    : currentRepository(resource);
}

// ─── Public icon / label helpers ─────────────────────────────────────────────

// (string & {}) allows arbitrary provider strings without making the known literals redundant.
export type VcsProvider = 'git' | 'github' | 'gitlab' | 'bitbucket' | 'azure_devops' | (string & {});

/** Returns a branded provider icon sized via className (default h-4 w-4). */
export function getVcsProviderIcon(provider: VcsProvider, className = 'h-4 w-4') {
  switch (provider) {
    case 'github':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} xmlns="http://www.w3.org/2000/svg">
          <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12z" />
        </svg>
      );
    case 'azure_devops':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={`${className} text-blue-500`} xmlns="http://www.w3.org/2000/svg">
          <path d="M0 10.204L2.753 6.678l8.094-3.29V.78l6.986 5.124L2.789 8.985v7.67L0 10.204zm24 3.098l-3 3.294-8.094 3.29v2.614L5.906 17.38l13.044-2.182V7.529L24 13.302z" />
        </svg>
      );
    case 'gitlab':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={`${className} text-orange-500`} xmlns="http://www.w3.org/2000/svg">
          <path d="M22.65 14.39L12 22.13 1.35 14.39a.84.84 0 0 1-.3-.94l1.22-3.78 2.44-7.51A.42.42 0 0 1 4.82 2a.43.43 0 0 1 .58 0 .42.42 0 0 1 .11.18l2.44 7.49h8.1l2.44-7.51A.42.42 0 0 1 18.6 2a.43.43 0 0 1 .58 0 .42.42 0 0 1 .11.18l2.44 7.51L23 13.45a.84.84 0 0 1-.35.94z" />
        </svg>
      );
    case 'bitbucket':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={`${className} text-blue-500`} xmlns="http://www.w3.org/2000/svg">
          <path d="M.778 1.213a.768.768 0 0 0-.768.892l3.263 19.81c.084.5.515.868 1.022.873H19.95a.772.772 0 0 0 .77-.646l3.27-20.03a.768.768 0 0 0-.768-.891L.778 1.213zM14.52 15.53H9.522L8.17 8.466h7.561l-1.211 7.064z" />
        </svg>
      );
    default:
      return <GitBranch className={className} />;
  }
}

/**
 * The label a picker shows for one connection. An organization can hold a GitHub App connection
 * and a token connection for the same account (#938), so the label says which one it is.
 */
export function getVcsConnectionLabel(conn: { provider: VcsProvider; account_name: string; installation_id?: string }): string {
  if (conn.provider === 'git') return `Generic Git - ${conn.account_name}`;
  return `${getVcsProviderLabel(conn.provider)} - ${conn.account_name} (${conn.installation_id ? 'App' : 'token'})`;
}

/** Returns a human-readable provider label. */
export function getVcsProviderLabel(provider: VcsProvider): string {
  switch (provider) {
    case 'git':         return 'Generic Git';
    case 'github':      return 'GitHub';
    case 'azure_devops': return 'Azure DevOps';
    case 'gitlab':      return 'GitLab';
    case 'bitbucket':   return 'Bitbucket';
    default:            return provider;
  }
}

// ─── URL builders ─────────────────────────────────────────────────────────────
//
// repo      - the VCS repository path stored in the workspace/playbook/inventory:
//               GitHub / GitLab / Bitbucket → "owner/repo"
//               Azure DevOps                → "project/repo"
// accountName - the VCS connection's account_name field:
//               GitHub      → GitHub org or user name (not needed for URL building - owner is in repo)
//               Azure DevOps → ADO organisation name (required for URL building)
//               GitLab      → not used
//               Bitbucket   → not used
//
// All functions return null when the required information is missing.

function parseADOParts(repo: string, accountName?: string | null): { org: string; project: string; repoName: string } | null {
  if (!accountName) return null;
  const slashIdx = repo.indexOf('/');
  if (slashIdx === -1) return null;
  return { org: accountName, project: repo.slice(0, slashIdx), repoName: repo.slice(slashIdx + 1) };
}

/** Repository root URL. */
export function getVcsRepoUrl(provider: VcsProvider, repo: string, accountName?: string | null): string | null {
  if (!repo) return null;
  switch (provider) {
    case 'github':
      return `https://github.com/${repo}`;
    case 'gitlab':
      return `https://gitlab.com/${repo}`;
    case 'bitbucket':
      return `https://bitbucket.org/${repo}`;
    case 'azure_devops': {
      const parts = parseADOParts(repo, accountName);
      if (!parts) return null;
      return `https://dev.azure.com/${parts.org}/${parts.project}/_git/${parts.repoName}`;
    }
    default:
      return null;
  }
}

function encodeVcsPath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

/** Branch browse URL. */
export function getVcsBranchUrl(provider: VcsProvider, repo: string, branch: string, accountName?: string | null): string | null {
  if (!repo || !branch) return null;
  switch (provider) {
    case 'github':
      return `https://github.com/${repo}/tree/${encodeVcsPath(branch)}`;
    case 'gitlab':
      return `https://gitlab.com/${repo}/-/tree/${encodeVcsPath(branch)}`;
    case 'bitbucket':
      return `https://bitbucket.org/${repo}/src/${encodeVcsPath(branch)}`;
    case 'azure_devops': {
      const parts = parseADOParts(repo, accountName);
      if (!parts) return null;
      return `https://dev.azure.com/${parts.org}/${parts.project}/_git/${parts.repoName}?version=GB${encodeURIComponent(branch)}`;
    }
    default:
      return null;
  }
}

/** File blob URL, at the commit when one is given and otherwise at the branch head. */
export function getVcsFileUrl(
  provider: VcsProvider,
  repo: string,
  branch: string,
  filePath: string,
  accountName?: string | null,
  commit?: string | null,
): string | null {
  if (!repo || !filePath) return null;
  const br = commit || branch || 'main';
  switch (provider) {
    case 'github':
      return `https://github.com/${repo}/blob/${encodeVcsPath(br)}/${encodeVcsPath(filePath)}`;
    case 'gitlab':
      return `https://gitlab.com/${repo}/-/blob/${encodeVcsPath(br)}/${encodeVcsPath(filePath)}`;
    case 'bitbucket':
      return `https://bitbucket.org/${repo}/src/${encodeVcsPath(br)}/${encodeVcsPath(filePath)}`;
    case 'azure_devops': {
      const parts = parseADOParts(repo, accountName);
      if (!parts) return null;
      const path = filePath.startsWith('/') ? filePath : `/${filePath}`;
      const version = commit ? `GC${encodeURIComponent(commit)}` : `GB${encodeURIComponent(br)}`;
      return `https://dev.azure.com/${parts.org}/${parts.project}/_git/${parts.repoName}?path=${encodeURIComponent(path)}&version=${version}`;
    }
    default:
      return null;
  }
}

/** The provider's comparison of two commits, base to head. Null when it cannot be constructed. */
export function getVcsCompareUrl(provider: VcsProvider, repo: string, base: string, head: string, accountName?: string | null): string | null {
  if (!repo || !base || !head) return null;
  switch (provider) {
    case 'github':
      return `https://github.com/${repo}/compare/${base}...${head}`;
    case 'gitlab':
      return `https://gitlab.com/${repo}/-/compare/${base}...${head}`;
    case 'bitbucket':
      return `https://bitbucket.org/${repo}/branches/compare/${head}%0D${base}`;
    case 'azure_devops': {
      const parts = parseADOParts(repo, accountName);
      if (!parts) return null;
      return `https://dev.azure.com/${parts.org}/${parts.project}/_git/${parts.repoName}/branchCompare?baseVersion=GC${base}&targetVersion=GC${head}`;
    }
    default:
      return null;
  }
}

/** Commit URL. Returns null when the URL cannot be constructed (e.g. ADO without accountName). */
export function getVcsCommitUrl(provider: VcsProvider, repo: string, commit: string, accountName?: string | null): string | null {
  if (!repo || !commit) return null;
  switch (provider) {
    case 'github':
      return `https://github.com/${repo}/commit/${commit}`;
    case 'gitlab':
      return `https://gitlab.com/${repo}/-/commit/${commit}`;
    case 'bitbucket':
      return `https://bitbucket.org/${repo}/commits/${commit}`;
    case 'azure_devops': {
      const parts = parseADOParts(repo, accountName);
      if (!parts) return null;
      return `https://dev.azure.com/${parts.org}/${parts.project}/_git/${parts.repoName}/commit/${commit}`;
    }
    default:
      return null;
  }
}

/** Pull request / merge request URL. */
export function getVcsPullRequestUrl(provider: VcsProvider, repo: string, prNumber: number, accountName?: string | null): string | null {
  if (!repo || !prNumber) return null;
  switch (provider) {
    case 'github':
      return `https://github.com/${repo}/pull/${prNumber}`;
    case 'gitlab':
      return `https://gitlab.com/${repo}/-/merge_requests/${prNumber}`;
    case 'bitbucket':
      return `https://bitbucket.org/${repo}/pull-requests/${prNumber}`;
    case 'azure_devops': {
      const parts = parseADOParts(repo, accountName);
      if (!parts) return null;
      return `https://dev.azure.com/${parts.org}/${parts.project}/_git/${parts.repoName}/pullrequest/${prNumber}`;
    }
    default:
      return null;
  }
}

/** What the page a provider returns to reads from the state the server issued at the start. */
export interface InstallState {
  orgName: string;
  /** In-app path to return to, or null when the start named none. */
  returnPath: string | null;
}

/**
 * Reads the organization and return path out of the `state` the server issued when a GitHub App
 * installation was started. Its payload is `orgName|returnPath|userID|nonce`. Returns null for
 * anything that is not such a state, as for an installation started on github.com, which GitHub
 * returns without one.
 */
export function readGitHubInstallState(state: string | null | undefined): InstallState | null {
  const fields = readStateFields(state, 4);
  return fields ? installState(fields, 1) : null;
}

/**
 * Reads the organization and return path out of the `state` of an authorization that lists the
 * accounts a person can connect. Its payload is `orgName|returnPath|userID|choose|nonce`.
 */
export function readGitHubChooseState(state: string | null | undefined): InstallState | null {
  const fields = readStateFields(state, 5);
  return fields && fields[3] === 'choose' ? installState(fields, 1) : null;
}

/** A GitHub account the signed-in person administers and can connect. */
export interface GitHubAccountChoice {
  /** The installation id of the GitHub App on the account. */
  id: string;
  name: string;
  type: string;
}

/** What the App's callback page hands the page a connection was started from, in history state. */
export interface GitHubInstallationChoices {
  organization: string;
  installations: GitHubAccountChoice[];
  /** The state the authorize step takes for any of the installations. */
  state: string;
  installUrl: string;
  /** Installations GitHub would not say the person's role for. They are not listed. */
  unchecked: number;
}

/** What the App's callback page reads from the state a GitHub App authorization comes back with. */
export interface GitHubAuthorizeState extends InstallState {
  installationId: string;
}

/**
 * Reads the organization, return path and installation out of the `state` the server issued
 * when it sent the browser to GitHub to authorize the App. Its payload is
 * `orgName|returnPath|userID|installationID|nonce`.
 */
export function readGitHubAuthorizeState(state: string | null | undefined): GitHubAuthorizeState | null {
  const fields = readStateFields(state, 5);
  if (!fields || !/^[1-9][0-9]*$/.test(fields[3] ?? '')) return null;
  return { ...installState(fields, 1), installationId: fields[3] ?? '' };
}

/**
 * Reads the organization and return path out of the `state` the server issued when an Azure
 * DevOps authorization was started. Its payload is `orgName|adoOrg|returnPath|userID.nonce`.
 */
export function readAzureDevOpsInstallState(state: string | null | undefined): InstallState | null {
  const fields = readStateFields(state, 4);
  return fields ? installState(fields, 2) : null;
}

/**
 * Reads the payload of a state the server issued for a VCS installation: a signed envelope,
 * `<base64url payload>.<expiry>.<sig>`, whose payload has `count` `|`-separated fields, the first
 * the organization. Only the server can verify the state, so this only reads it; the state itself
 * is passed back unchanged. Returns null for anything else.
 */
function readStateFields(state: string | null | undefined, count: number): string[] | null {
  if (!state) return null;
  const encoded = state.split('.')[0] ?? '';
  let payload: string;
  try {
    const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
    payload = new TextDecoder().decode(Uint8Array.from(binary, (ch) => ch.charCodeAt(0)));
  } catch {
    return null;
  }
  const parts = payload.split('|');
  return parts.length === count && parts[0] ? parts : null;
}

/** The organization and the in-app return path at `returnIndex` of a state's fields. */
function installState(fields: string[], returnIndex: number): InstallState {
  const decoded = decodeQueryValue(fields[returnIndex] ?? '');
  // Only an in-app path: never another origin.
  const returnPath = decoded.startsWith('/') && !decoded.startsWith('//') ? decoded : null;
  return { orgName: fields[0] ?? '', returnPath };
}

/** Decodes a value the server escaped as a query value, where '+' stands for a space; '' if malformed. */
function decodeQueryValue(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '));
  } catch {
    return '';
  }
}

/** GitHub App installation management URL (GitHub only - other providers do not have this concept). */
export function getVcsManageUrl(provider: VcsProvider, installationId: string, accountName: string, accountType: string): string | null {
  if (provider !== 'github' || !installationId) return null;
  return accountType === 'organization' && accountName
    ? `https://github.com/organizations/${accountName}/settings/installations/${installationId}`
    : `https://github.com/settings/installations/${installationId}`;
}

// A clone address pasted into the connect form supplies the server and its relative repository.
export function splitGitCloneAddress(value: string) {
  const match = /^(https:\/\/[^/@\s]+|ssh:\/\/[^/:@\s]+@[^/@\s]+)\/([A-Za-z0-9._~/-]+)$/.exec(value)
    ?? /^([A-Za-z0-9._-]+@[A-Za-z0-9.-]+:)([A-Za-z0-9._~/-]+)$/.exec(value);
  return match?.[1] && match[2] ? { address: match[1], repository: match[2] } : null;
}

export function gitCloneAddress(address: string | undefined, repository: string): string {
  if (!address || !repository.trim()) return '';
  const base = address.replace(/\/$/, '');
  return `${base}${base.endsWith(':') ? '' : '/'}${repository.trim()}`;
}

// An older API omits capabilities. Its existing pickers keep their original behavior.
export function vcsCanBrowse(connection: { capabilities?: string[] } | undefined, capability: 'repository-listing' | 'file-browsing'): boolean {
  return connection?.capabilities?.includes(capability) ?? true;
}

export const gitTrustErrors = {
  host_key: 'the server did not present a trusted SSH host key',
  certificate: 'the server certificate could not be verified',
  address_refused: 'the server address was refused',
};

const comparisonReasons: Partial<Record<string, string>> = {
  head_not_found: 'the observed commit could not be fetched',
  base_not_reachable: 'the previous commit was outside the fetched history',
  submodule_changed: 'a submodule changed',
  unrepresentable_path: 'a file name is not valid UTF-8',
  too_many_files: 'the list of changed files exceeded its limit',
  too_large: 'the comparison exceeded its disk limit',
  timeout: 'the comparison timed out',
  auth: 'the server refused the credential',
  network: 'the server could not be reached',
  rate_limited: 'the server is rate limiting requests',
  ...gitTrustErrors,
  not_found: 'the repository or branch was not found',
  server: 'the server response could not be used',
  busy: 'the organization had four comparisons in progress',
  branch_deleted: 'the branch was deleted',
  branch_recreated: 'the branch was recreated',
  failed: 'the comparison job ended without a finding',
  invalid_report: 'the comparison report was invalid',
};

export function vcsComparisonReason(reason?: string): string {
  return (reason && comparisonReasons[reason]) || 'the comparison could not be completed';
}
