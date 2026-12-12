import { describe, expect, it } from 'vitest';
import { poolEditChanges, type PoolEditForm } from './poolEditChanges';

const opened: PoolEditForm = {
  name: 'build-pool',
  organization_scoped: false,
  allowed_workspace_ids: ['ws-a', 'ws-b'],
  allowed_project_ids: ['prj-1'],
  excluded_workspace_ids: [],
  keep_failed_minutes: '30',
  cpu_limit: '1500m',
  memory_limit: '2Gi',
  limits_required: false,
  local_readthrough: true,
};

describe('poolEditChanges (#1261, D3)', () => {
  it('sends nothing for an unchanged form', () => {
    expect(poolEditChanges(opened, { ...opened })).toEqual({});
  });

  it('sends only the name for a rename, leaving every policy set out', () => {
    expect(poolEditChanges(opened, { ...opened, name: '  renamed  ' })).toEqual({ name: 'renamed' });
  });

  it('sends an emptied set as an empty array so the API clears it', () => {
    expect(poolEditChanges(opened, { ...opened, allowed_project_ids: [] })).toEqual({ allowed_project_ids: [] });
  });

  it('does not count a reordered set as a change', () => {
    expect(poolEditChanges(opened, { ...opened, allowed_workspace_ids: ['ws-b', 'ws-a'] })).toEqual({});
  });

  it('sends a changed set whole, and the settings that differ', () => {
    expect(
      poolEditChanges(opened, {
        ...opened,
        excluded_workspace_ids: ['ws-c'],
        keep_failed_minutes: '45',
        cpu_limit: ' 2 ',
        local_readthrough: false,
      }),
    ).toEqual({ excluded_workspace_ids: ['ws-c'], keep_failed_jobs_for: 2700, cpu_limit: '2', local_readthrough: false });
  });

  it('treats a whitespace-only edit of a trimmed field as unchanged', () => {
    expect(poolEditChanges(opened, { ...opened, memory_limit: '2Gi ', keep_failed_minutes: '30.0' })).toEqual({});
  });
});
