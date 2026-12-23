// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useQuery } from '@tanstack/react-query';
import { organizationsApi, type Organization } from '@/api/client';
import { gitCredentialsApi } from '@/api/gitCredentials';

/**
 * Whether the caller may manage the organization's Git credentials. The single-organization read
 * carries `can-manage-git-credentials`; an API without Git credentials does not send the key, so
 * only its presence with the value true shows the feature. It shares the organization settings
 * query, so every page reads one cache entry.
 */
export function useCanManageGitCredentials(orgName: string) {
  const query = useQuery({
    queryKey: ['orgSettings', orgName],
    queryFn: async (): Promise<Organization> => organizationsApi.get(orgName),
    enabled: !!orgName,
  });
  return {
    allowed: query.data?.permissions?.['can-manage-git-credentials'] === true,
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: query.refetch,
  };
}

/** The Git credentials of an organization, read only when `enabled`. */
export function useGitCredentials(orgName: string, enabled: boolean) {
  return useQuery({
    queryKey: ['gitCredentials', orgName],
    queryFn: () => gitCredentialsApi.list(orgName),
    enabled: !!orgName && enabled,
  });
}
