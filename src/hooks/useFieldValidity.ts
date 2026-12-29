// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useCallback, type ForwardedRef } from 'react';

function forwardInput(ref: ForwardedRef<HTMLInputElement>, input: HTMLInputElement | null) {
  if (typeof ref === 'function') return ref(input);
  if (ref) ref.current = input;
}

/** Set native form validity on a formatted text input and preserve its forwarded ref. */
export function useFieldValidity(message: string, ref: ForwardedRef<HTMLInputElement>) {
  return useCallback((input: HTMLInputElement | null) => {
    input?.setCustomValidity(message);
    return forwardInput(ref, input);
  }, [message, ref]);
}
