// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useQuery } from '@tanstack/react-query';
import { organizationsApi } from '@/api/client';

export function useDeletionRetention(orgName: string | undefined, enabled: boolean) {
  const { data } = useQuery({
    queryKey: ['orgSettings', orgName],
    queryFn: () => organizationsApi.get(orgName ?? ''),
    enabled: enabled && !!orgName,
  });
  return data?.deletion_retention_days;
}
