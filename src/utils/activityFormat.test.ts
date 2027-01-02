// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { describe, it, expect } from 'vitest';
import { formatActivityDescription, formatActivityNotification } from './activityFormat';

describe('formatActivityNotification', () => {
  it('formats create with a resource name', () => {
    expect(formatActivityNotification({
      action: 'create',
      resource_type: 'workspace',
      details: { resource_name: 'prod-vpc' },
    })).toEqual({ title: 'Workspace created', message: '"prod-vpc" was created', type: 'success' });
  });

  it('never quotes the resource type as if it were the name', () => {
    expect(formatActivityNotification({ action: 'create', resource_type: 'workspace' }))
      .toEqual({ title: 'Workspace created', message: 'New workspace created', type: 'success' });
  });

  it('reads an empty resource type as "resource"', () => {
    expect(formatActivityNotification({ action: 'create', resource_type: '' }))
      .toEqual({ title: 'Resource created', message: 'New resource created', type: 'success' });
  });

  it('writes the resource type as words, in sentence case', () => {
    expect(formatActivityNotification({ action: 'create', resource_type: 'organization', details: { resource_name: 'activity-demo' } }).title)
      .toBe('Organization created');
    expect(formatActivityNotification({ action: 'update', resource_type: 'agent_pool' }).title).toBe('Agent pool updated');
    expect(formatActivityNotification({ action: 'delete', resource_type: 'vcs_connection' }).title).toBe('VCS connection deleted');
  });

  it('formats update', () => {
    expect(formatActivityNotification({
      action: 'update', resource_type: 'variable', details: { resource_name: 'TF_LOG' },
    })).toEqual({ title: 'Variable updated', message: '"TF_LOG" was updated', type: 'info' });
  });

  it('formats update without a recorded name', () => {
    expect(formatActivityNotification({ action: 'update', resource_type: 'variable' }))
      .toEqual({ title: 'Variable updated', message: 'Variable updated', type: 'info' });
  });

  it('formats delete as a warning', () => {
    expect(formatActivityNotification({
      action: 'delete', resource_type: 'api_key', details: { resource_name: 'ci-key' },
    })).toEqual({ title: 'API key deleted', message: '"ci-key" was deleted', type: 'warning' });
  });

  it('formats a run that is started (info)', () => {
    expect(formatActivityNotification({
      action: 'run_apply', resource_type: 'run', details: { operation: 'apply', status: 'started' },
    })).toEqual({ title: 'Run started', message: 'Apply run started', type: 'info' });
  });

  it('formats a completed run as success', () => {
    expect(formatActivityNotification({
      action: 'run_plan', resource_type: 'run', details: { operation: 'plan', status: 'completed' },
    })).toEqual({ title: 'Run started', message: 'Plan run completed', type: 'success' });
  });

  it('falls back to the action when operation/status are missing on a run', () => {
    expect(formatActivityNotification({ action: 'run_destroy', resource_type: 'run' }))
      .toEqual({ title: 'Run started', message: 'Destroy run started', type: 'info' });
  });

  it('uses the default branch for an unknown action', () => {
    expect(formatActivityNotification({ action: 'archived', resource_type: 'project' }))
      .toEqual({ title: 'Activity', message: 'Archived project', type: 'info' });
  });

  it('prefers details.resource_name over resource_type for the name', () => {
    expect(formatActivityNotification({
      action: 'delete', resource_type: 'workspace', details: { resource_name: 'my-ws' },
    }).message).toBe('"my-ws" was deleted');
  });

  it('coerces a non-string resource name via String() (matches original behaviour)', () => {
    expect(formatActivityNotification({
      action: 'create', resource_type: 'token', details: { resource_name: 42 },
    }).message).toBe('"42" was created');
  });

  it('treats an object resource name as no usable name (stringifies to [object Object], which is truthy → quoted)', () => {
    // Mirrors the original: object resourceNameRaw hits the String() else-branch.
    const out = formatActivityNotification({
      action: 'create', resource_type: 'token', details: { resource_name: { id: 1 } },
    });
    expect(out.message).toBe('"[object Object]" was created');
  });
});

describe('formatActivityDescription', () => {
  it.each([
    ['team_sync.membership_removed', 'team', 'Team membership removed by SSO sync'],
    ['team_sync.org_membership_removed', 'organization', 'Organization membership removed by SSO sync'],
  ])('describes %s', (action, resource_type, description) => {
    expect(formatActivityDescription({ action, resource_type })).toBe(description);
  });

  it('formats the CRUD actions with the resource name', () => {
    expect(formatActivityDescription({
      action: 'create', resource_type: 'workspace', details: { resource_name: 'prod-vpc' },
    })).toBe('Created workspace "prod-vpc"');
    expect(formatActivityDescription({
      action: 'update', resource_type: 'variable', details: { resource_name: 'TF_LOG' },
    })).toBe('Updated variable "TF_LOG"');
    expect(formatActivityDescription({
      action: 'delete', resource_type: 'project', details: { resource_name: 'platform' },
    })).toBe('Deleted project "platform"');
  });

  it('names only the type when no name is recorded, as words', () => {
    expect(formatActivityDescription({ action: 'create', resource_type: 'workspace' })).toBe('Created workspace');
    expect(formatActivityDescription({ action: 'create', resource_type: 'agent_pool' })).toBe('Created agent pool');
    expect(formatActivityDescription({ action: 'delete', resource_type: 'api_key', details: { resource_name: 'ci' } })).toBe('Deleted API key "ci"');
    expect(formatActivityDescription({ action: 'create', resource_type: '' })).toBe('Created resource');
  });

  it('formats run activity from the operation and status details', () => {
    expect(formatActivityDescription({
      action: 'run_apply', resource_type: 'run', details: { operation: 'apply', status: 'completed' },
    })).toBe('Apply run completed');
    // Absent status reads as "started" rather than "undefined".
    expect(formatActivityDescription({ action: 'run_plan', resource_type: 'run' }))
      .toBe('Plan run started');
  });

  it('names the workspace suffix only when the activity carries one', () => {
    expect(formatActivityDescription({
      action: 'run_destroy', resource_type: 'run', details: { operation: 'destroy', workspace_id: 'ws-1' },
    })).toBe('Destroy run started for workspace');
  });

  it('falls back to "<action> <type>" for an unrecognised action', () => {
    expect(formatActivityDescription({ action: 'archived', resource_type: 'change-request' }))
      .toBe('Archived change request');
  });

  it('JSON-encodes an object detail rather than printing [object Object]', () => {
    expect(formatActivityDescription({
      action: 'create', resource_type: 'token', details: { resource_name: { id: 1 } },
    })).toBe('Created token "{"id":1}"');
  });
});
