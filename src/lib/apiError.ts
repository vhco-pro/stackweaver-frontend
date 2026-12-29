// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

/**
 * What to tell the user about a failed request: the reason the API gave, which the API client makes
 * the error's message, else the fallback.
 */
export function apiErrorDetail(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

/** Whether a failed request was answered with this HTTP status. */
export function hasStatus(error: unknown, status: number): error is Error & { status: number } {
  return error instanceof Error && 'status' in error && error.status === status;
}
