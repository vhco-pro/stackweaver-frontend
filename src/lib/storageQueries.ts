// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { queryOptions } from '@tanstack/react-query';
import { storageApi } from '@/api/client';
import { retryUnlessNotFound } from '@/components/platform/notFound';

export function storageQuery(orgName: string) {
  return queryOptions({
    queryKey: ['organization-storage', orgName],
    queryFn: () => storageApi.get(orgName),
    enabled: !!orgName,
    staleTime: 30_000,
    retry: retryUnlessNotFound,
  });
}
