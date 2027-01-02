// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useEffect } from 'react';
import type { RefetchOptions } from '@tanstack/react-query';

export function useRefetchOnWindowFocus(refetch: (options: RefetchOptions) => Promise<unknown>, enabled = true) {
  // Switching back from another app can focus the window without changing tab visibility.
  // Subscribe only while the query is enabled.
  useEffect(() => {
    if (!enabled) return;
    const onFocus = () => { void refetch({ cancelRefetch: false }); };
    window.addEventListener('focus', onFocus);
    return () => { window.removeEventListener('focus', onFocus); };
  }, [enabled, refetch]);
}
