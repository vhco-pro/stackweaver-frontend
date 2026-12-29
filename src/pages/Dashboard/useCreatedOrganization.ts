// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useQuery } from '@tanstack/react-query';
import { organizationMembershipsApi, vcsConnectionsApi } from '@/api/client';
import { useWelcomeState } from '@/hooks/useWelcomeState';
import type { CreatedOrganization } from './onboarding';

/**
 * The welcome page's state, and what the organization created on it has by now. A list the API refuses
 * or cannot give leaves its answer undefined, and the checklist then has no step for it.
 */
export function useCreatedOrganization() {
  const welcome = useWelcomeState().data;
  const name = welcome?.organization ?? undefined;
  const git = useQuery({
    queryKey: ['created-organization', name, 'git'],
    queryFn: async () => (await vcsConnectionsApi.list(name ?? '')).length > 0,
    enabled: !!name, retry: false,
  });
  const people = useQuery({
    queryKey: ['created-organization', name, 'people'],
    queryFn: async () => (await organizationMembershipsApi.list(name ?? '')).data.length > 1,
    enabled: !!name, retry: false,
  });
  const created: CreatedOrganization | undefined = name ? { name, hasGit: git.data, hasPeople: people.data } : undefined;
  return { welcome, created };
}
