// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { WelcomeTool } from '@/api/welcome';
import { brandById } from '@/lib/brands';

/** The one easing of the welcome page: a strong ease-out. */
export const EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export const TOOLS = [
  { value: 'opentofu' as const, label: 'OpenTofu', text: 'Plan and apply infrastructure', brand: brandById('opentofu', 'all') },
  { value: 'ansible' as const, label: 'Ansible', text: 'Run playbooks on your hosts', brand: brandById('ansible', 'all') },
];

export const gitReason = (tools: WelcomeTool[]) =>
  tools.length === 2
    ? 'Workspaces and playbooks both read from your repositories.'
    : tools[0] === 'ansible' ? 'Your playbooks are read from your repositories.' : 'A workspace plans and applies from your repository.';

export interface FirstAction { label: string; path: string }

/**
 * Where a finished welcome leads: one action per chosen tool, each of which can be done at once. A
 * playbook needs a Git connection, so without one Ansible starts at the inventory.
 */
export function firstActions(tools: WelcomeTool[], hasGit: boolean, organization: string): FirstAction[] {
  const base = `/app/${encodeURIComponent(organization)}`;
  return [
    ...(tools.includes('opentofu') ? [{ label: 'Create a workspace', path: `${base}/workspaces` }] : []),
    ...(tools.includes('ansible')
      ? [hasGit ? { label: 'Add a playbook', path: `${base}/ansible/playbooks` } : { label: 'Create an inventory', path: `${base}/ansible/inventories` }]
      : []),
  ];
}

/** What the picture of the organization shows. */
export interface PictureState {
  name: string;
  tools: WelcomeTool[];
  created: boolean;
  git: string[];
  people: string[];
  you: string;
}
