// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { queryOptions } from '@tanstack/react-query';
import { adminUsageApi, usageApi } from '@/api/client';
import { retryUnlessNotFound } from '@/components/platform/notFound';

export function usageSummaryQuery(scope: 'organization' | 'platform', organization: string, month?: string) {
  const api = scope === 'platform' ? adminUsageApi : usageApi;
  return queryOptions({
    queryKey: ['usage-summary', scope, organization, month],
    queryFn: () => api.get(organization, month),
    enabled: !!organization,
    staleTime: 30_000,
    retry: retryUnlessNotFound,
  });
}
