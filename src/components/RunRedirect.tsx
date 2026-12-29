// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useQuery } from '@tanstack/react-query';
import { Navigate, useParams } from 'react-router-dom';
import { FileQuestion } from 'lucide-react';
import { runsApi, workspacesApi } from '@/api/client';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { NotFound } from '@/pages/NotFound';
import { getRunWorkspaceId } from '@/utils/jsonapi';

/** Redirects the run ID URL using the workspace the run belongs to. */
export default function RunRedirect() {
  const { id } = useParams<{ id: string }>();
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['run-redirect', id],
    enabled: !!id,
    retry: false,
    queryFn: async () => {
      if (!id) return null;
      try {
        const { data: run } = await runsApi.get(id);
        const workspaceId = getRunWorkspaceId(run);
        if (!workspaceId) return null;
        const workspace = await workspacesApi.getById(workspaceId);
        if (!workspace.organization_name || !workspace.name) return null;
        return `/app/${encodeURIComponent(workspace.organization_name)}/workspaces/${encodeURIComponent(workspace.name)}/runs/${encodeURIComponent(id)}`;
      } catch (error) {
        if (error instanceof Error && 'status' in error && [401, 403, 404].includes(Number(error.status))) return null;
        throw error;
      }
    },
  });

  if (!id || data === null) return <NotFound />;
  if (data) return <Navigate to={data} replace />;
  if (isPending) return <Skeleton className="m-4 h-24" aria-label="Finding run" />;
  if (isError) {
    return (
      <PageEmptyState
        icon={FileQuestion}
        title="Could not open the run"
        action={<Button variant="outline" onClick={() => { void refetch(); }}>Retry</Button>}
      />
    );
  }
}
