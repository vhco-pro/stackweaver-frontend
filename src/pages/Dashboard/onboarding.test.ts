// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { describe, it, expect } from 'vitest';
import type { WelcomeState } from '@/api/welcome';
import { dashboardStats, orgStats } from './dashboard.fixtures';
import { onboardingState, onboardingSteps, shouldShowGettingStarted } from './onboarding';

const NOTHING = { hasOrganization: false, hasWorkspace: false, hasPlaybook: false };
const MEMBER = { ...NOTHING, hasOrganization: true };

describe('onboardingState', () => {
  it('reads every step as incomplete before the stats arrive', () => {
    expect(onboardingState(undefined)).toEqual(NOTHING);
  });

  it('derives each step from its own count', () => {
    const stats = dashboardStats({ organizations: [orgStats()], projects: 2, terraform_workspaces: 0, ansible_playbooks: 1 });
    expect(onboardingState(stats)).toEqual({ hasOrganization: true, hasWorkspace: false, hasPlaybook: true });
  });
});

describe('shouldShowGettingStarted', () => {
  it('shows the checklist until there is a workspace or a playbook', () => {
    expect(shouldShowGettingStarted(NOTHING)).toBe(true);
    expect(shouldShowGettingStarted(MEMBER)).toBe(true);
  });

  it('stands down with one workspace, and for a person who uses only Ansible with one playbook', () => {
    expect(shouldShowGettingStarted({ ...MEMBER, hasWorkspace: true })).toBe(false);
    expect(shouldShowGettingStarted({ ...MEMBER, hasPlaybook: true })).toBe(false);
  });
});

describe('onboardingSteps', () => {
  const welcome = (tools: WelcomeState['tools']): WelcomeState => ({ active: false, variant: 'combined', step: 'done', tools, organization: 'mine' });
  const titles = (steps: { title: string }[]) => steps.map(({ title }) => title);

  it('offers a member who did not create the organization a workspace and a playbook', () => {
    expect(titles(onboardingSteps(MEMBER, { firstOrgName: 'acme', welcome: null }))).toEqual(['Create an organization', 'Create a workspace', 'Add a playbook']);
  });

  it('follows what the person starts with', () => {
    expect(titles(onboardingSteps(MEMBER, { welcome: welcome(['ansible']), created: { name: 'mine', hasGit: false, hasPeople: false } })))
      .toEqual(['Create an organization', 'Connect Git', 'Add a playbook', 'Invite people']);
    expect(titles(onboardingSteps(MEMBER, { welcome: welcome(['opentofu']) }))).toEqual(['Create an organization', 'Create a workspace']);
  });

  it('is about the organization the person created, not the first in their list', () => {
    const steps = onboardingSteps(MEMBER, { firstOrgName: 'acme', welcome: welcome(['opentofu']), created: { name: 'mine', hasGit: true, hasPeople: false } });
    expect(steps.slice(1).map(({ to, done }) => [to, done])).toEqual([
      ['/app/mine/settings/vcs-connections', true], ['/app/mine/workspaces', false], ['/app/mine/settings/users', false],
    ]);
  });

  it('has no step for what the API does not say', () => {
    expect(titles(onboardingSteps(MEMBER, { welcome: welcome(['opentofu']), created: { name: 'mine' } }))).toEqual(['Create an organization', 'Create a workspace']);
  });
});
