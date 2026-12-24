// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { describe, expect, it, vi } from 'vitest';
import type { AnsibleCredential, AnsiblePlaybook } from '@/api/ansible';
import { projectsApi } from '@/api/client';
import { credentialsForProject, defaultProjectId, registeredPlaybookLabel } from './playbook-selection';

// A registered playbook file names its playbook through a relationship, not by name, so the
// pickers resolve the name from the organization's playbooks they already hold.
describe('registeredPlaybookLabel', () => {
  const playbooks = [{ id: 'pb-1', name: 'site' }] as AnsiblePlaybook[];

  it('names the playbook the file is registered as', () => {
    expect(registeredPlaybookLabel(playbooks, 'pb-1')).toBe('registered as “site”');
  });

  it('falls back when the playbook is not in the list', () => {
    expect(registeredPlaybookLabel(playbooks, 'pb-2')).toBe('already registered');
    expect(registeredPlaybookLabel(playbooks, undefined)).toBe('already registered');
  });
});

describe('credentialsForProject', () => {
  const all = [{ id: 'shared' }, { id: 'own', project_id: 'p1' }, { id: 'other', project_id: 'p2' }] as AnsibleCredential[];

  it("offers the organization's credentials and the project's own", () => {
    expect(credentialsForProject(all, 'p1').map((c) => c.id)).toEqual(['shared', 'own']);
  });

  it('offers every credential without a project', () => {
    expect(credentialsForProject(all)).toEqual(all);
  });

  it('offers the organization-wide ones alone when the project is unknown', () => {
    expect(credentialsForProject(all, null).map((c) => c.id)).toEqual(['shared']);
  });
});

describe('defaultProjectId', () => {
  const failWith = (status: number) => {
    vi.spyOn(projectsApi, 'get').mockRejectedValueOnce(Object.assign(new Error('refused'), { status }));
  };

  it('is null for an organization without one, or a caller who may not read it', async () => {
    failWith(404);
    await expect(defaultProjectId('acme')).resolves.toBeNull();
    failWith(403);
    await expect(defaultProjectId('acme')).resolves.toBeNull();
  });

  it('fails when the lookup does, so that a page never mistakes that for no project', async () => {
    failWith(500);
    await expect(defaultProjectId('acme')).rejects.toThrow('refused');
  });
});
