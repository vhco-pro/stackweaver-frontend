// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Net for the CreateWorkspaceDialog `set-state-in-effect` fix: the auto-fill-name
// effect (fired on repository selection) was replaced by a selection handler that
// calls this pure decision. Pins the "fill only when empty" + name-extraction rules.

import { describe, it, expect } from 'vitest';
import { autoFillWorkspaceName, resolveProjectId } from './CreateWorkspaceDialog.helpers';

describe('resolveProjectId', () => {
  const projects = [
    { id: 'p-platform', name: 'platform' },
    { id: 'p-default', name: 'default' },
  ];

  it('prefers the project the user picked', () => {
    expect(resolveProjectId('p-platform', 'p-default', projects)).toBe('p-platform');
  });

  it('falls back to the project of the page when the user picked none', () => {
    expect(resolveProjectId('', 'p-platform', projects)).toBe('p-platform');
  });

  it('keeps the project of the page while the list is still loading', () => {
    expect(resolveProjectId('', 'p-platform', [])).toBe('p-platform');
  });

  it('chooses the organization default by ID', () => {
    expect(resolveProjectId('', undefined, projects, 'p-default')).toBe('p-default');
  });

  it('uses the first visible project when the default is unavailable', () => {
    expect(resolveProjectId('', undefined, projects, 'hidden')).toBe('p-platform');
  });

  it('chooses the first project when no default is specified', () => {
    expect(resolveProjectId('', undefined, projects)).toBe('p-platform');
  });

  it('is empty while there are no projects', () => {
    expect(resolveProjectId('', undefined, [])).toBe('');
  });

  it('drops a picked project that is not in the list, such as one from another organization', () => {
    expect(resolveProjectId('p-elsewhere', undefined, projects, 'p-default')).toBe('p-default');
  });
});

describe('autoFillWorkspaceName', () => {
  it('returns the repo short name when the name field is empty', () => {
    expect(autoFillWorkspaceName('', 'owner/my-repo')).toBe('my-repo');
  });

  it('treats whitespace-only as empty', () => {
    expect(autoFillWorkspaceName('   ', 'owner/my-repo')).toBe('my-repo');
  });

  it('does not overwrite a name the user already typed', () => {
    expect(autoFillWorkspaceName('custom', 'owner/my-repo')).toBeNull();
  });

  it('returns null when the full name has no owner/ segment', () => {
    expect(autoFillWorkspaceName('', 'no-slash')).toBeNull();
  });

  it('returns null for an empty repo full name', () => {
    expect(autoFillWorkspaceName('', '')).toBeNull();
  });
});
