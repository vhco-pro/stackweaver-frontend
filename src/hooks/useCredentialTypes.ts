// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useQuery } from '@tanstack/react-query';
import { ansibleCredentialTypesApi, type AnsibleCredentialType } from '@/api/ansible';
import { credentialTypesKey } from '@/lib/credentialQueries';
import { fetchAllPages } from '@/lib/pagination';
import { getAnsibleCredentialTypeFromJsonApi } from '@/utils/ansible-jsonapi';

/**
 * The credential types an organization defines (#991). types is null from an API without them and for
 * someone who may not read them, whom denied tells apart. Both are answers and no failed read, so that
 * they take the place of types that were read before.
 */
export function useCredentialTypes(orgName: string) {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: credentialTypesKey(orgName),
    queryFn: async (): Promise<{ types: AnsibleCredentialType[] | null; denied?: boolean }> => {
      try {
        const { items } = await fetchAllPages((page, pageSize) => ansibleCredentialTypesApi.list(orgName, { page, pageSize }));
        return { types: items.map(getAnsibleCredentialTypeFromJsonApi) };
      } catch (error: unknown) {
        const status = (error as { status?: number } | null)?.status;
        if (status === 404 || status === 403) return { types: null, denied: status === 403 };
        throw error;
      }
    },
    enabled: !!orgName,
  });
  return { types: data?.types, denied: data?.denied ?? false, isLoading, isError, refetch };
}
