// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useQuery } from '@tanstack/react-query';
import { preparationApi, type Preparation } from '@/api/client';

const active = (p: Preparation | undefined) => p?.status === 'pending' || p?.status === 'running';

/** The preparation of a run, read again while it works. */
export function usePreparation(preparationId: string | undefined, runSettled: boolean) {
  return useQuery({
    queryKey: ['preparation', preparationId, runSettled],
    queryFn: () => preparationApi.get(preparationId!),
    enabled: !!preparationId,
    refetchInterval: query => !runSettled && active(query.state.data) ? 2000 : false,
  });
}
