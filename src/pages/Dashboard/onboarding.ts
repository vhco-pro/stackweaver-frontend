// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { DashboardStats } from '@/api/client';
import type { WelcomeState, WelcomeTool } from '@/api/welcome';

/** How far through first-run setup the signed-in user is, derived from the cross-org counts. */
export interface OnboardingState {
  hasOrganization: boolean;
  hasWorkspace: boolean;
  hasPlaybook: boolean;
}

export function onboardingState(stats: DashboardStats | undefined): OnboardingState {
  return {
    // Optional chain on a non-optional field on purpose: `stats` is a cast over an untyped JSON:API
    // attributes bag, so the type is a claim about the server, not a guarantee about the payload.
    hasOrganization: (stats?.organizations?.length ?? 0) > 0,
    hasWorkspace: (stats?.terraform_workspaces ?? 0) > 0,
    hasPlaybook: (stats?.ansible_playbooks ?? 0) > 0,
  };
}

/**
 * Whether the estate is still empty enough for the onboarding checklist to be the most useful thing
 * on the page, in which case it replaces the operational sections rather than sitting beside them.
 *
 * A first workspace or a first playbook ends it. Git and people do not hold it: a person who works
 * alone never invites anybody and would otherwise keep the checklist for ever.
 */
export function shouldShowGettingStarted(state: OnboardingState): boolean {
  return !(state.hasOrganization && (state.hasWorkspace || state.hasPlaybook));
}

export interface OnboardingStep {
  title: string;
  body: string;
  cta: string;
  to: string;
  done: boolean;
}

/** What the organization the person created on the welcome page has; undefined where the API does not say. */
export interface CreatedOrganization {
  name: string;
  hasGit?: boolean;
  hasPeople?: boolean;
}

/**
 * The steps of the checklist. The person who created an organization on the welcome page also gets the
 * two they could skip there, for that organization, whatever organization is first in their list.
 */
export function onboardingSteps(
  state: OnboardingState,
  { firstOrgName, welcome, created }: { firstOrgName?: string; welcome?: WelcomeState | null; created?: CreatedOrganization },
): OnboardingStep[] {
  const organization = created?.name ?? firstOrgName;
  const at = (path: string) => (organization ? `/app/${encodeURIComponent(organization)}/${path}` : '/organizations');
  const tools: WelcomeTool[] = welcome?.tools.length ? welcome.tools : ['opentofu', 'ansible'];
  return [
    {
      title: 'Create an organization', body: 'It holds your projects, workspaces and playbooks.',
      cta: 'Create organization', to: '/organizations', done: state.hasOrganization,
    },
    ...(created?.hasGit !== undefined ? [{
      title: 'Connect Git', body: 'Workspaces and playbooks read from your repositories.',
      cta: 'Connect Git', to: at('settings/vcs-connections'), done: created.hasGit,
    }] : []),
    ...(tools.includes('opentofu') ? [{
      title: 'Create a workspace', body: 'A workspace holds one OpenTofu state and the runs that change it.',
      cta: 'Create workspace', to: at('workspaces'), done: state.hasWorkspace,
    }] : []),
    ...(tools.includes('ansible') ? [{
      title: 'Add a playbook', body: 'A playbook comes from a repository, so it needs a Git connection.',
      cta: 'Add playbook', to: at('ansible/playbooks'), done: state.hasPlaybook,
    }] : []),
    ...(created?.hasPeople !== undefined ? [{
      title: 'Invite people', body: 'They join after they sign in and accept.',
      cta: 'Invite people', to: at('settings/users'), done: created.hasPeople,
    }] : []),
  ];
}
