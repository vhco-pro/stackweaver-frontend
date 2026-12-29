// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useQuery } from '@tanstack/react-query';
import { organizationsApi, projectsApi } from '@/api/client';

// Match the project and organization walk in EffectiveExecution and EffectiveJobPool.
// A null project is organization-scoped. An empty ID means the project is not known yet.
export function useDefaultExecutionPool(orgName: string, projectId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ['defaultExecutionPool', orgName, projectId],
    enabled: enabled && !!orgName && projectId !== '',
    staleTime: 0,
    queryFn: async () => {
      if (projectId) {
        const project = await projectsApi.getById(projectId);
        if (project.default_execution_mode === 'agent' && project.default_agent_pool_id) {
          return project.default_agent_pool_id;
        }
        if (project.settings_overwritten) return null;
      }
      const org = await organizationsApi.get(orgName);
      return org.default_execution_mode === 'agent' ? org.default_agent_pool_id || null : null;
    },
  });
}
