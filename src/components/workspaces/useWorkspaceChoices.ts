// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useInfiniteQuery } from '@tanstack/react-query';
import { workspacesApi } from '@/api/client';

export function useWorkspaceChoices(org: string, q = '', enabled = true, projectId?: string) {
  return useInfiniteQuery({
    queryKey: ['workspaces', org, 'picker', q, ...(projectId ? [projectId] : [])],
    queryFn: async ({ pageParam }) => {
      const result = await workspacesApi.search(org, { q, page: pageParam, pageSize: 100, ...(projectId && { projectId }) });
      if (result.meta['fleet-search'] || q) return result;
      const legacy = await workspacesApi.list(org, 1);
      const data = [...legacy.data];
      let currentPage = 1;
      let nextPage = legacy.meta.pagination?.['next-page'] ?? null;
      while (nextPage !== null && nextPage > currentPage) {
        currentPage = nextPage;
        const next = await workspacesApi.list(org, currentPage);
        data.push(...next.data);
        nextPage = next.meta.pagination?.['next-page'] ?? null;
      }
      return {
        ...result,
        data: projectId ? data.filter(workspace => workspace.project_id === projectId) : data,
        meta: { ...result.meta, pagination: legacy.meta.pagination },
      };
    },
    initialPageParam: 1,
    getNextPageParam: page => page.meta['fleet-search'] ? page.meta.pagination?.['next-page'] ?? undefined : undefined,
    enabled: !!org && enabled,
  });
}
