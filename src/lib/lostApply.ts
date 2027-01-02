// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

/**
 * The reasons the API records on a run whose apply was lost with its launcher (decision 16). Runs
 * that lost their launcher before the standard names stored the older wording and keep it, so
 * both are recognised.
 */
const LOST_APPLY_PREFIXES = ['launcher lost during apply', 'runner lost during apply'];

/** The advice at the end of that reason, which the API refuses while the lost apply may still be at work. */
const REQUEUE_ADVICE = /; re-queue the apply\b.*$/s;

export function withoutRequeueAdvice(reason: string | undefined): string | undefined {
  return reason?.replace(REQUEUE_ADVICE, '.');
}

/** Whether a plan waits for a person because the apply before it delivered no state. */
export function missesAnApply(statusDetail: string | undefined): boolean {
  return statusDetail?.startsWith('An apply before this one may have made changes that the state does not show') ?? false;
}

/** Whether a run ended because its launcher was lost during the apply phase. */
export function isLostApply(run: { status?: string; error_message?: string }): boolean {
  const reason = run.error_message ?? '';
  return run.status === 'errored' && LOST_APPLY_PREFIXES.some((prefix) => reason.startsWith(prefix));
}
