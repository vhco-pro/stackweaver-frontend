// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { ansiblePlaybooksApi, type AnsibleCredential, type AnsiblePlaybook } from '@/api/ansible';
import { organizationsApi, projectsApi } from '@/api/client';
import { getAnsiblePlaybookFromJsonApi } from '@/utils/ansible-jsonapi';

/**
 * Labels a repository file that is already registered. The file names its playbook through a
 * relationship rather than by name, so the name comes from the organization's playbooks the
 * caller already holds; a playbook outside that list is simply "already registered".
 */
export function registeredPlaybookLabel(playbooks: AnsiblePlaybook[], playbookId?: string): string {
  const name = playbooks.find((pb) => pb.id === playbookId)?.name;
  return name ? `registered as “${name}”` : 'already registered';
}

/**
 * What the user picked in the playbook field: an already-registered playbook,
 * or a repository file that will be registered (find-or-create) when the
 * parent form is saved - so cancelling the form never creates anything.
 */
export type PlaybookSelection =
  | { kind: 'registered'; playbookId: string }
  | { kind: 'file'; connectionId: string; repository: string; repositoryId?: string; branch: string; path: string }
  | null;

/**
 * Resolves a selection to a playbook and its project, registering the picked repository
 * file via find-or-create when needed. Call this from the parent form's save
 * handler.
 */
export async function resolvePlaybookSelection(
  organizationName: string,
  selection: PlaybookSelection,
  projectId?: string,
): Promise<{ playbookId: string; projectId?: string }> {
  if (!selection) {
    throw new Error('No playbook selected');
  }
  if (selection.kind === 'registered') {
    return { playbookId: selection.playbookId, projectId };
  }
  const res = await ansiblePlaybooksApi.findOrCreate(organizationName, {
    project_id: projectId,
    vcs_connection_id: selection.connectionId,
    repository: selection.repository,
    ...(selection.repositoryId && { repository_id: selection.repositoryId }),
    branch: selection.branch,
    path: selection.path,
  });
  return { playbookId: res.data.id, projectId: getAnsiblePlaybookFromJsonApi(res.data).project_id || projectId };
}

/**
 * The credentials a project may use: the organization's own and the project's. Without a project
 * (an organization-wide inventory source, or none picked yet) every credential is offered; for a
 * project that is not known (null), the organization's own, which every project may use.
 */
export function credentialsForProject(credentials: AnsibleCredential[], projectId?: string | null): AnsibleCredential[] {
  return projectId === undefined
    ? credentials
    : credentials.filter((c) => !c.project_id || c.project_id === projectId);
}

/**
 * The organization's default project, where work that names no project of its own goes: a playbook
 * registered from a repository file, a command on an organization-wide inventory. Null when the
 * organization has none, or the caller may not read it; any other failure is the caller's to handle.
 */
export async function defaultProjectId(organizationName: string): Promise<string | null> {
  try {
    const { default_project_id: projectId } = await organizationsApi.get(organizationName);
    if (!projectId) return null;

    await projectsApi.getById(projectId);
    return projectId;
  } catch (err: unknown) {
    if (typeof err === 'object' && err !== null && 'status' in err && (err.status === 403 || err.status === 404)) {
      return null;
    }
    throw err;
  }
}
