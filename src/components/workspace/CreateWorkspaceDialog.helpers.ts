// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { Project } from '@/api/client';

/**
 * The project the workspace is created in: the one the user picked while it is still one of the
 * organization's projects, otherwise the project of the page the dialog was opened from,
 * otherwise the organization's default project if visible, otherwise the first; `''` while there is none.
 *
 * Derived during render and never stored. The Project select sits in a form, so Radix keeps a
 * hidden native select beside it, and when the selected value changes in the same render that
 * brings the project list, that element has no option for the value yet and reports `''` back
 * through `onValueChange`. A default written into state is erased by that report; a derived one
 * is not, because the report only clears a choice the user never made.
 */
export function resolveProjectId(
  selectedProjectId: string,
  pageProjectId: string | undefined,
  projects: Pick<Project, 'id'>[],
  defaultProjectId?: string,
): string {
  if (selectedProjectId && projects.some((p) => p.id === selectedProjectId)) return selectedProjectId;
  if (pageProjectId) return pageProjectId;
  if (defaultProjectId && projects.some((p) => p.id === defaultProjectId)) return defaultProjectId;
  return projects[0]?.id ?? '';
}

/**
 * Decide the workspace name to auto-fill when a repository is selected.
 *
 * Returns the repo's short name (the part after `owner/`) only when the name
 * field is still empty, so typed input is never overwritten; otherwise `null`
 * (leave the name as-is). Pure so the auto-fill behaviour can be unit-tested
 * without rendering the dialog.
 */
export function autoFillWorkspaceName(currentName: string, repoFullName: string): string | null {
  if (currentName.trim()) return null;
  // Extract repo name from full name (e.g., "owner/repo-name" -> "repo-name")
  const [, repoName] = repoFullName.split('/');
  return repoName ? repoName : null;
}
