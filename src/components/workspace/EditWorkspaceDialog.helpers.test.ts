// Copyright (c) 2025 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { describe, it, expect } from 'vitest';
import { getVcsConnectionLabel } from '@/lib/vcs';
import {
  defaultBranchLabel,
  workspaceRepositoryUpdate,
  vcsConnectionExists,
  hasStateInvalidatingChanges,
} from './EditWorkspaceDialog.helpers';
import type { VCSConnection } from '@/api/client';

const conn = (id: string, provider: VCSConnection['provider'], account: string, type: VCSConnection['account_type'] = 'organization'): VCSConnection => ({
  id,
  organization_id: 'org',
  provider,
  account_name: account,
  account_type: type,
  created_at: '',
  updated_at: '',
});

// The pickers used to collapse connections that shared provider, account and type, and this
// block asserted that two ids collapsed into one. An organization can now hold a GitHub App
// connection and a token connection for the same account (#938), and collapsing them hid a
// connection; every picker lists connections by id and a label tells them apart.
describe('connection labels', () => {
  it('marks an App connection and a token connection of one account apart', () => {
    const app = { ...conn('1', 'github', 'acme'), installation_id: '424242' };
    const token = conn('2', 'github', 'acme');
    expect(getVcsConnectionLabel(app)).toBe('GitHub - acme (App)');
    expect(getVcsConnectionLabel(token)).toBe('GitHub - acme (token)');
  });
  it('names the provider', () => {
    expect(getVcsConnectionLabel(conn('3', 'azure_devops', 'contoso'))).toBe('Azure DevOps - contoso (token)');
  });
});

describe('vcsConnectionExists', () => {
  const list = [conn('10', 'github', 'acme')];
  it('matches an id present in the list (string-normalized)', () => {
    expect(vcsConnectionExists(list, '10')).toBe(true);
  });
  it('is false for an empty id', () => {
    expect(vcsConnectionExists(list, '')).toBe(false);
  });
  it('is false for an id not in the list', () => {
    expect(vcsConnectionExists(list, '99')).toBe(false);
  });
});

const original = { vcsConnectionId: 'c1', selectedRepository: 'owner/repo', branch: 'release', ingressSubmodules: false };

describe('hasStateInvalidatingChanges', () => {
  it('is false when nothing changed', () => {
    expect(hasStateInvalidatingChanges(original, original)).toBe(false);
  });

  it.each([{ vcsConnectionId: 'c2' }, { selectedRepository: 'owner/other' }, { branch: '' }])('flags a repository selection change %o', (change) => {
    expect(hasStateInvalidatingChanges({ ...original, ...change }, original)).toBe(true);
  });
});

describe('workspaceRepositoryUpdate', () => {
  it('omits untouched repository settings', () => {
    expect(workspaceRepositoryUpdate(original, original)).toEqual({});
    const followsDefault = { ...original, branch: '' };
    expect(workspaceRepositoryUpdate(followsDefault, followsDefault)).toEqual({});
  });

  it('sends an explicitly selected branch', () => {
    expect(workspaceRepositoryUpdate({ ...original, branch: 'develop' }, original)).toEqual({ vcs_branch: 'develop' });
  });

  it.each([
    { change: { selectedRepository: 'owner/other' }, link: { vcs_repository: 'owner/other' } },
    { change: { vcsConnectionId: 'c2' }, link: { vcs_connection_id: 'c2' } },
  ])('names the kept branch when the repository changes to $change', ({ change, link }) => {
    expect(workspaceRepositoryUpdate({ ...original, ...change }, original)).toEqual({ ...link, vcs_branch: 'release' });
  });

  it('names the kept branch when the repository and its submodules setting change together', () => {
    expect(workspaceRepositoryUpdate({ ...original, selectedRepository: 'owner/other', ingressSubmodules: true }, original))
      .toMatchObject({ vcs_repository: 'owner/other', vcs_branch: 'release' });
  });

  it('keeps the default selection empty while naming the repository default in the picker', () => {
    expect(defaultBranchLabel('trunk')).toBe('Default branch (trunk)');
    expect(workspaceRepositoryUpdate({ ...original, branch: '' }, original)).toEqual({ vcs_branch: '' });
  });
});
