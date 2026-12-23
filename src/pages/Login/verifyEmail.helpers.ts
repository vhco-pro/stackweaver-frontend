// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import type { UserRecord } from '@/api/auth-client';

interface SignInInProgress {
  authRequestId: string;
  sessionId: string;
  userId: string;
  /** The code itself, which the API returns only in return_code mode (development). */
  code?: string;
}

/**
 * The page a sign-in continues on when the account's email address is not verified, or null when it
 * is. The API refuses such an account, so the code has to be entered before the auth request is
 * finalized; `forced=true` tells Verify.tsx to finalize it afterwards.
 *
 * The session token stays out of the URL: it travels with the navigation, and the API falls back to
 * the session cookie.
 *
 * Zitadel leaves `isVerified` out when it is false, so an absent value means not verified.
 */
export function verifyEmailPath(record: UserRecord, signIn: SignInInProgress): string | null {
  const email = record.user?.human?.email;
  if (!email?.email || email.isVerified === true) return null;

  const params = new URLSearchParams({
    authRequest: signIn.authRequestId,
    sessionId: signIn.sessionId,
    userId: signIn.userId,
    email: email.email,
    forced: 'true',
  });
  if (signIn.code) params.set('code', signIn.code);
  return `/login/verify?${params.toString()}`;
}
