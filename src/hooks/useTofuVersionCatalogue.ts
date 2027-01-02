// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useQuery } from '@tanstack/react-query';
import { terraformVersionsApi } from '@/api/client';
import { compareVersionsDesc } from '@/lib/semver';

/**
 * The versions a workspace may run: the open list (enabled versions), without the deprecated ones, newest
 * first, and the installation default the list's meta names (#1069, D4). Any member may read it, so an
 * owner needs no platform access to choose.
 */
export function useTofuVersionCatalogue() {
  const { data, isPending, isError, isFetching, refetch } = useQuery({
    queryKey: ['enabledTofuVersions'],
    queryFn: async () => {
      const res = await terraformVersionsApi.listEnabled();
      return {
        versions: (res.data ?? [])
          .filter((v) => v.attributes.enabled && !v.attributes.deprecated)
          .map((v) => v.attributes.version)
          .sort(compareVersionsDesc),
        installationDefault: res.meta?.['installation-default-version'] ?? '',
      };
    },
  });
  return {
    versions: data?.versions ?? [],
    installationDefault: data?.installationDefault ?? '',
    isPending,
    /** The list could not be read and no earlier one is shown. */
    failed: isError && !data,
    isFetching,
    retry: () => { void refetch(); },
  };
}
