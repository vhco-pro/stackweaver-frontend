// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useQuery } from '@tanstack/react-query';
import { welcomeApi } from '@/api/welcome';

export const WELCOME_QUERY_KEY = ['account-welcome'] as const;

/** Whether the welcome page shows for the signed-in person, and where they are in it. */
export function useWelcomeState() {
  return useQuery({ queryKey: WELCOME_QUERY_KEY, queryFn: () => welcomeApi.get(), staleTime: 60_000, retry: false });
}
