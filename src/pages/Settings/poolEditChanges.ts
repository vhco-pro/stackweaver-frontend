// What the agent pools edit dialog sends: only the fields the administrator changed since the dialog
// opened, so a policy change another administrator committed meanwhile survives an unrelated save
// (#1261, D3).

export interface PoolEditForm {
  name: string;
  organization_scoped: boolean;
  allowed_workspace_ids: string[];
  allowed_project_ids: string[];
  excluded_workspace_ids: string[];
  keep_failed_minutes: string;
  cpu_limit: string;
  memory_limit: string;
  limits_required: boolean;
  local_readthrough: boolean;
}

export interface PoolEditChanges {
  name?: string;
  organization_scoped?: boolean;
  allowed_workspace_ids?: string[];
  allowed_project_ids?: string[];
  excluded_workspace_ids?: string[];
  keep_failed_jobs_for?: number;
  cpu_limit?: string;
  memory_limit?: string;
  limits_required?: boolean;
  local_readthrough?: boolean;
}

const keepFailedSeconds = (minutes: string) => Math.max(0, Math.round((Number(minutes) || 0) * 60));

// A set is changed when its members differ; the order the dialog lists them in does not count.
const sameSet = (a: string[], b: string[]) => {
  if (a.length !== b.length) return false;
  const members = new Set(a);
  return b.every((id) => members.has(id));
};

// poolEditChanges compares the form with the values the dialog opened with and returns only what
// differs. An emptied set is returned as an empty array, which the API reads as a clear; an untouched
// set is left out, so the API keeps it as stored. An unchanged form returns an empty object.
export function poolEditChanges(opened: PoolEditForm, current: PoolEditForm): PoolEditChanges {
  const changes: PoolEditChanges = {};
  const name = current.name.trim();
  if (name !== opened.name.trim()) changes.name = name;
  if (current.organization_scoped !== opened.organization_scoped) changes.organization_scoped = current.organization_scoped;
  if (!sameSet(current.allowed_workspace_ids, opened.allowed_workspace_ids)) changes.allowed_workspace_ids = current.allowed_workspace_ids;
  if (!sameSet(current.allowed_project_ids, opened.allowed_project_ids)) changes.allowed_project_ids = current.allowed_project_ids;
  if (!sameSet(current.excluded_workspace_ids, opened.excluded_workspace_ids)) changes.excluded_workspace_ids = current.excluded_workspace_ids;
  const keep = keepFailedSeconds(current.keep_failed_minutes);
  if (keep !== keepFailedSeconds(opened.keep_failed_minutes)) changes.keep_failed_jobs_for = keep;
  if (current.cpu_limit.trim() !== opened.cpu_limit.trim()) changes.cpu_limit = current.cpu_limit.trim();
  if (current.memory_limit.trim() !== opened.memory_limit.trim()) changes.memory_limit = current.memory_limit.trim();
  if (current.limits_required !== opened.limits_required) changes.limits_required = current.limits_required;
  if (current.local_readthrough !== opened.local_readthrough) changes.local_readthrough = current.local_readthrough;
  return changes;
}
