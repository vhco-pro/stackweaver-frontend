// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// Which history entry this page load started on with the public site's generated HTML on screen.
// main.tsx keeps that page until the route has loaded; a page the visitor was already reading skips
// its entrance animations, which would otherwise hide text that was just visible.

let entry: string | null = null;

/**
 * Records that the generated page was on screen with content when the application started, on the
 * history entry the router will report as `location.key`. The router reads `history.state.key`, or
 * `default` when there is none; that state survives a reload, so the entry is read, not assumed.
 */
export function markGeneratedPageShown(): void {
  const state: unknown = window.history.state;
  const key = typeof state === 'object' && state !== null && 'key' in state && typeof state.key === 'string' ? state.key : '';
  entry = key || 'default';
}

/** True when `locationKey` is the history entry this page load started on, with generated HTML. */
export function startedOnGeneratedPage(locationKey: string): boolean {
  return entry !== null && entry === locationKey;
}
