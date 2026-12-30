// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { VariableSet } from '@/api/client';

export function variableSetAttachmentSummary(set: VariableSet): string {
  if (!set.project_id && set.scope === 'organization') return 'All projects and workspaces';
  const projects = set.projects?.length ?? 0;
  const workspaces = set.workspaces?.length ?? 0;
  const targets: string[] = [];
  if (projects) targets.push(`${projects} project${projects === 1 ? '' : 's'}`);
  if (workspaces) targets.push(`${workspaces} workspace${workspaces === 1 ? '' : 's'}`);
  return targets.join(', ');
}
