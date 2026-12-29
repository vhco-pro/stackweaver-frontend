// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { organizationNamesApi } from '@/api/organizationNames';
import { hasStatus } from '@/lib/apiError';
import { organizationNameFor, organizationNameProblem } from '@/lib/organizationName';

/** How long a person has to stop typing before the API is asked about the name. */
const TYPING_PAUSE_MS = 280;

export type OrganizationNameState =
  | { kind: 'empty' | 'checking' | 'free' | 'unchecked' }
  | { kind: 'problem'; message: string };

/**
 * A new organization's name while a person types it: the name the organization will get, and what is
 * known about it. Creating the organization decides; `refuse` hands its refusal back to the field.
 */
export function useOrganizationName(initial = '') {
  const [typed, setTypedState] = useState(initial);
  const [refused, setRefused] = useState<string>();

  const name = organizationNameFor(typed);
  const problem = organizationNameProblem(typed);
  const check = useQuery({
    queryKey: ['organization-name-check', name],
    // The wait is the pause in typing: a newer name cancels this one through the signal.
    queryFn: async ({ signal }) => {
      await new Promise((resolve) => { window.setTimeout(resolve, TYPING_PAUSE_MS); });
      signal.throwIfAborted();
      return organizationNamesApi.isAvailable(name);
    },
    enabled: !!name && !problem,
    retry: false,
  });

  const unavailable = !!name && (refused === name || check.data === false);
  const state: OrganizationNameState = problem
    ? { kind: 'problem', message: problem }
    : !name
      ? { kind: 'empty' }
      : unavailable
        ? { kind: 'problem', message: `${name} is not available. Try another name.` }
        : check.isFetching
          ? { kind: 'checking' }
          : { kind: check.data === true ? 'free' : 'unchecked' };

  return {
    typed,
    setTyped: (next: string) => { setTypedState(next); },
    /** The name the organization will get; empty while nothing usable is typed. */
    name,
    /** The name differs from what was typed, so the person has to see it. */
    changed: !!name && !problem && name !== typed.trim(),
    state,
    /** A check that still runs does not hold a person up. */
    canSubmit: !!name && state.kind !== 'problem',
    /** Takes the error of a creation and reports whether it was about the name. */
    refuse: (error: unknown): boolean => {
      if (!hasStatus(error, 409) && !hasStatus(error, 422)) return false;
      setRefused(name);
      return true;
    },
  };
}

export type OrganizationName = ReturnType<typeof useOrganizationName>;
