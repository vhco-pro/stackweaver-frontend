// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// The session token a password check returned, for the page that finishes the sign-in after a step
// in between. It is a credential, so it is kept in this module's memory alone: a URL or the
// navigation state would leave it in the browser's history. A reload forgets it, and the API then
// uses the session cookie's.
let handedOver: { sessionId: string; sessionToken: string } | null = null;

/** Keeps the token of sessionId, in place of any other. */
export function handOverToken(sessionId: string, sessionToken: string): void {
  handedOver = { sessionId, sessionToken };
}

/** Returns the token kept for sessionId, if any, and forgets it. */
export function takeHandedOverToken(sessionId: string): string | undefined {
  if (handedOver?.sessionId !== sessionId) return undefined;
  const { sessionToken } = handedOver;
  handedOver = null;
  return sessionToken;
}
