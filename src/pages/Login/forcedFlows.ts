// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { getLoginSettings, getSession, getUser, getUserAuthMethods } from '@/api/auth-client';
import { verifyEmailPath } from './verifyEmail.helpers';

/**
 * Checks session factors + login settings to determine if any forced flow
 * must be completed before finalizing the auth request (D7).
 *
 * Returns a redirect path if a forced flow is needed, or null if the
 * session can be finalized immediately. `passwordChanged` skips the password
 * change: it has just been made, and the user record can lag behind it. `emailVerified` skips that
 * and the email verification, which comes after it, for the same reason.
 */
export async function checkForcedFlows(
  sessionId: string,
  authRequestId: string,
  { passwordChanged = false, emailVerified = false }: { passwordChanged?: boolean; emailVerified?: boolean } = {},
): Promise<string | null> {
  // Fetch session first so we can resolve the user's org and ask Zitadel
  // for the org-scoped login policy. Without org scoping, the SPA reads
  // the instance default - orgs with stricter overrides (forceMfa,
  // allowRegister=false, etc.) would be silently bypassed.
  const sessionData = await getSession(sessionId);
  const session = sessionData as {
    session?: {
      factors?: Record<string, unknown> & {
        user?: { id?: string; organizationId?: string };
      };
    };
  };
  const factors = session?.session?.factors ?? {};
  const userFactor = factors.user;
  const userId = userFactor?.id ?? '';
  const orgId = userFactor?.organizationId ?? '';

  const settings = await getLoginSettings(orgId || undefined);
  const params = `authRequest=${authRequestId}&sessionId=${sessionId}`;
  const userParams = `${params}&userId=${userId}`;

  // Check 1: Password change required (F19)
  //
  // Zitadel does NOT include this signal in the session response - the
  // GET /v2/sessions/{id} factors object exposes only verifiedAt
  // timestamps, not the user's `passwordChangeRequired` flag. The
  // flag lives on the user record itself: GET /v2/users/{id} →
  // `user.human.passwordChangeRequired`. The proxy exposes that via
  // `GET /auth/users/:id`, gated by the Round 17 cross-user check
  // (you can only read your own record), so this self-read is safe.
  //
  // We check this FIRST - before MFA / authenticator routing - so a
  // user with both forced rotation AND no MFA enrolled lands on the
  // password-change page rather than getting kicked into MFA setup
  // with a stale password they're about to rotate. Zitadel's hosted
  // login UI orders the same way.
  //
  // The fetch is best-effort: a transient failure here would block
  // login entirely, so on error we fall through to the rest of
  // checkForcedFlows. The worst case of an under-prompt is the user
  // sees Zitadel reject finalize with a clear error; over-prompt
  // (forced rotation when not actually required) requires an
  // affirmative true from the proxy - much harder to fake.
  if (userId && !emailVerified) {
    try {
      const userRecord = await getUser(userId);
      if (!passwordChanged && userRecord.user?.human?.passwordChangeRequired) {
        return `/login/password/change?${userParams}`;
      }

      // Check 1b: Email verification required (D7 row, AC-53).
      //
      // If the user record has an email and Zitadel says it's not
      // verified, gate finalize on verify-email completion. This is
      // a sibling check to F19 - same `getUser` round-trip, same
      // skip-on-error contract. Routes to `/login/verify?forced=true`
      // so Verify.tsx knows to re-finalize the auth request after
      // the code is submitted (vs the default registration flow
      // which bounces through /login/verify/success → /login/loginname).
      //
      // We DON'T trigger a re-send here - the user already received
      // their verification code via Zitadel's onboarding email
      // (`EMAIL_VERIFICATION=true` mode) and is just being prompted
      // to actually enter it before further access. The verify page
      // offers a new code when it is lost or has expired.
      const verifyPath = verifyEmailPath(userRecord, { authRequestId, sessionId, userId });
      if (verifyPath) return verifyPath;
    } catch {
      // Swallow - see comment above. Honest users with a working
      // proxy never hit this branch; the failure mode is transient.
    }
  }

  // Check 2: MFA required but not satisfied. Two routes share this branch:
  //
  //   (a) Org policy enforces MFA (`forceMfa`) AND the user has none enrolled
  //       → /login/mfa/set?force=true to walk them through enrollment.
  //   (b) The user has at least one second-factor enrolled (regardless of
  //       org policy) → prompt for the factor they have. Skipping this when
  //       policy doesn't enforce MFA but the user has TOTP would silently
  //       finalize with only password verified - the user's stated MFA
  //       preference would never gate login. Found via F4 against a
  //       tunnel-deployed stack.
  //
  // The factor-enrollment lookup is gated on having a userId (which we
  // always do post-loginname; createSession surfaces it on the session) so
  // we don't issue a needless round-trip on the rare error path where the
  // session lacks a user factor.
  const hasPassword = !!factors.password;
  const hasTotp = !!factors.totp;
  const hasWebAuthN = !!factors.webAuthN;
  const hasOtpSms = !!factors.otpSms;
  const hasOtpEmail = !!factors.otpEmail;
  const hasSecondFactor = hasTotp || hasWebAuthN || hasOtpSms || hasOtpEmail;

  if (hasPassword && !hasSecondFactor && userId) {
    let enrolledMethods: string[] = [];
    try {
      const auth = await getUserAuthMethods(userId);
      enrolledMethods = auth.authMethodTypes ?? [];
    } catch {
      // Auth-methods lookup failed - fall through to the policy gate below
      // so we still honor `forceMfa: true` even if the per-user check is
      // unavailable. Better to over-prompt for MFA than under-prompt.
    }

    const hasEnrolledTotp = enrolledMethods.includes('AUTHENTICATION_METHOD_TYPE_TOTP');
    const hasEnrolledPasskey = enrolledMethods.includes('AUTHENTICATION_METHOD_TYPE_PASSKEY');
    const hasEnrolledU2F = enrolledMethods.includes('AUTHENTICATION_METHOD_TYPE_U2F');
    const hasEnrolledOtpEmail = enrolledMethods.includes('AUTHENTICATION_METHOD_TYPE_OTP_EMAIL');
    const hasEnrolledOtpSms = enrolledMethods.includes('AUTHENTICATION_METHOD_TYPE_OTP_SMS');
    const enrolledCount =
      Number(hasEnrolledTotp) +
      Number(hasEnrolledPasskey) +
      Number(hasEnrolledU2F) +
      Number(hasEnrolledOtpEmail) +
      Number(hasEnrolledOtpSms);

    if (enrolledCount > 1) {
      // Multiple factors - let the user pick which one to use this session.
      return `/login/mfa?${userParams}`;
    }
    if (hasEnrolledTotp) return `/login/otp/totp?${params}`;
    if (hasEnrolledPasskey) return `/login/passkey?${params}`;
    if (hasEnrolledU2F) return `/login/u2f?${params}`;
    if (hasEnrolledOtpEmail) return `/login/otp/email?${params}`;
    if (hasEnrolledOtpSms) return `/login/otp/sms?${params}`;

    // No enrolled second factor - only force enrollment when policy
    // requires MFA. Without policy enforcement, allow finalize on
    // password alone (matches pre-fix behavior).
    if (settings.forceMfa || settings.forceMfaLocalOnly) {
      return `/login/mfa/set?${userParams}&force=true`;
    }
  }

  return null;
}
