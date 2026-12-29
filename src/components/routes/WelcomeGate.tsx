// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Navigate, useSearchParams } from 'react-router-dom';
import { useMountEffect } from '@/hooks/useMountEffect';
import { useOrganizationInvitations } from '@/hooks/useOrganizationInvitations';
import { useWelcomeState } from '@/hooks/useWelcomeState';
import { dashboardStatsQuery } from '@/pages/Dashboard/useDashboardData';
import { deferredPage } from './deferredPage';

const Welcome = deferredPage(() => import('@/pages/Welcome'), 'Welcome');

/**
 * Shows the welcome page in place of its children to a person who has no organization, or who has not
 * finished setting up their first one. When the API cannot say, the children show: this page never
 * keeps anybody out.
 */
export default function WelcomeGate({ children }: { children?: ReactNode }) {
  const queryClient = useQueryClient();
  const [search] = useSearchParams();
  const welcome = useWelcomeState();
  // The welcome page and the organization selector both read the invitations, so they start here too.
  useOrganizationInvitations();
  // Almost everybody goes on to the dashboard, so its code and its first request do not wait for the answer.
  useMountEffect(() => {
    void queryClient.prefetchQuery(dashboardStatsQuery);
    import('@/pages/Dashboard').catch(() => undefined);
  });

  // GitHub may return an installation here instead of to the App's Setup URL. That page connects it.
  if (search.get('installation_id')) return <Navigate to={`/vcs/github/installed?${search}`} replace />;
  if (welcome.isPending) {
    return (
      <div role="status" aria-label="Loading" className="flex min-h-screen items-center justify-center">
        <div className="size-12 animate-spin rounded-full border-b-2 border-primary" />
      </div>
    );
  }
  return welcome.data?.active ? <Welcome state={welcome.data} /> : children;
}
