// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { describe, expect, it, vi } from 'vitest';
import type { AnsibleCredential, AnsiblePlaybook } from '@/api/ansible';
import { organizationsApi, projectsApi } from '@/api/client';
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
  it('uses the organization relationship after the default project is renamed', async () => {
    const readOrganization = vi.spyOn(organizationsApi, 'get').mockResolvedValueOnce({
      id: 'acme', name: 'acme', default_project_id: 'renamed-project', created_at: '', updated_at: '',
    });
    const readProject = vi.spyOn(projectsApi, 'getById').mockResolvedValueOnce({
      id: 'renamed-project', name: 'renamed', organization_id: 'acme', created_at: '', updated_at: '',
    });
    try {
      await expect(defaultProjectId('acme')).resolves.toBe('renamed-project');
      expect(readOrganization).toHaveBeenCalledWith('acme');
      expect(readProject).toHaveBeenCalledWith('renamed-project');
    } finally {
      readOrganization.mockRestore();
      readProject.mockRestore();
    }
  });

  const failWith = (status: number) => {
    vi.spyOn(organizationsApi, 'get').mockRejectedValueOnce(Object.assign(new Error('refused'), { status }));
  };

  it('is null when the organization has no default project', async () => {
    vi.spyOn(organizationsApi, 'get').mockResolvedValueOnce({ id: 'acme', name: 'acme', created_at: '', updated_at: '' });
    await expect(defaultProjectId('acme')).resolves.toBeNull();
  });

  it('is null when the organization is missing or the caller cannot read it', async () => {
    failWith(404);
    await expect(defaultProjectId('acme')).resolves.toBeNull();
    failWith(403);
    await expect(defaultProjectId('acme')).resolves.toBeNull();
  });

  it.each([403, 404])('is null when reading the stored project returns %i', async (status) => {
    const readOrganization = vi.spyOn(organizationsApi, 'get').mockResolvedValueOnce({
      id: 'acme', name: 'acme', default_project_id: 'proj-default', created_at: '', updated_at: '',
    });
    const readProject = vi.spyOn(projectsApi, 'getById').mockRejectedValueOnce(Object.assign(new Error('refused'), { status }));
    try {
      await expect(defaultProjectId('acme')).resolves.toBeNull();
      expect(readProject).toHaveBeenCalledWith('proj-default');
    } finally {
      readOrganization.mockRestore();
      readProject.mockRestore();
    }
  });

  it('fails when the lookup does, so that a page never mistakes that for no project', async () => {
    failWith(500);
    await expect(defaultProjectId('acme')).rejects.toThrow('refused');
  });
});
