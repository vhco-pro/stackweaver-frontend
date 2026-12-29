// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useQuery } from '@tanstack/react-query';
import { organizationInvitationsApi } from '@/api/client';
import { useAuth } from '@/contexts/AuthContext';

export function useOrganizationInvitations() {
  const { session } = useAuth();
  return useQuery({
    queryKey: ['organization-invitations', session?.user.id, session?.user.email],
    queryFn: () => organizationInvitationsApi.list(),
    enabled: !!session,
    refetchOnWindowFocus: true,
  });
}
