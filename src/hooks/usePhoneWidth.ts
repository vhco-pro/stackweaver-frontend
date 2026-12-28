// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useSyncExternalStore } from 'react';

/** Tailwind's `max-sm` range, for a size that JavaScript has to know (a virtualized row). */
const PHONE = '(width < 40rem)';

const query = () => (typeof window.matchMedia === 'function' ? window.matchMedia(PHONE) : undefined);

function subscribe(onChange: () => void) {
  const media = query();
  media?.addEventListener('change', onChange);
  return () => { media?.removeEventListener('change', onChange); };
}

/** Whether the window is as narrow as a phone, kept current when it is resized or turned. */
export function usePhoneWidth() {
  return useSyncExternalStore(subscribe, () => query()?.matches ?? false);
}
