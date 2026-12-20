// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/**
 * The latest-failure notice's dismissal: per user, per playbook or job template, kept in the browser. The stored
 * value is the dismissed job's id, so a newer failure shows again. A browser that refuses storage
 * keeps the dismissal for the page's lifetime. It is presentational state, which CLAUDE.md's API
 * First rule exempts from the API, UI and provider triple.
 */

import { useState } from 'react';

/** Whose notice it is: the playbook page's, or the job template page's. */
export type DismissalScope = 'playbook' | 'job-template';

export function dismissalKey(userId: string, recordId: string, scope: DismissalScope = 'playbook'): string {
  return `${scope}-failure-dismissed:${userId}:${recordId}`;
}

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** The dismissed failure's job id, and how to dismiss one. */
export function useFailureDismissal(
  userId: string,
  recordId: string,
  scope: DismissalScope = 'playbook',
): [string | null, (jobId: string) => void] {
  const key = dismissalKey(userId, recordId, scope);
  const [inMemory, setInMemory] = useState<{ key: string; jobId: string } | null>(null);
  const dismissed = inMemory?.key === key ? inMemory.jobId : read(key);
  const dismiss = (jobId: string) => {
    setInMemory({ key, jobId });
    try {
      window.localStorage.setItem(key, jobId);
    } catch {
      // Storage refused: the dismissal lasts for this page only.
    }
  };
  return [dismissed, dismiss];
}
