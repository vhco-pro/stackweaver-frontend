// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2 } from 'lucide-react';
import { config } from '@/config';
import { useCodePaste } from '@/hooks/useCodePaste';
import { finalizeAuthRequest } from '@/api/auth-client';
import { startSignIn } from '@/contexts/authSession';
import LoginLayout from './LoginLayout';
import { checkForcedFlows } from './forcedFlows';
import { takeHandedOverToken } from './handedOverToken';
import ReturnCodePanel from './ReturnCodePanel';
import { GradientButton } from '@/components/ui/gradient-button';
import { toFriendlyError } from '@/lib/auth-errors';

const AUTH_BASE = config.apiUrl.replace(/\/api\/v2\/?$/, '/auth');

/**
 * Verify email code OR accept invitation (dual-purpose via `invite=true`).
 *
 * Three entry-modes drive what happens after a successful verify:
 *
 *   1. Registration (default) - POST /auth/users/{id}/email with the
 *      code, then navigate to /login/verify/success (one-shot page
 *      with a "Continue to sign in" CTA back to /login/loginname).
 *
 *   2. Invitation (`invite=true`) - the code is an invite code, checked
 *      at POST /auth/users/{id}/invite-code/verify (which also marks the
 *      email verified), and the copy says "Accept invitation" rather than
 *      "Verify email". Post-verify navigation is identical.
 *
 *   3. Forced verification mid-login (`forced=true`, AC-53 D7 row,
 *      Wave 14) - the user is mid auth-request (sessionId + auth-
 *      RequestId in query string). They have already entered their
 *      password but Zitadel won't issue tokens until their email is
 *      verified. After the verify succeeds, re-finalize the
 *      auth-request with the same session and follow Zitadel's
 *      callback URL instead of bouncing back to /login/loginname,
 *      which would force a re-password and re-trigger the same
 *      forced-flow check (infinite loop).
 *
 * When the verified user has no authentication method yet, the auth
 * proxy answers with `authenticatorSetupRequired` and the user goes on to
 * /login/authenticator/set to choose one.
 */
export default function Verify() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const authRequestId = searchParams.get('authRequest') ?? '';
  const sessionId = searchParams.get('sessionId') ?? '';
  const userId = searchParams.get('userId') ?? '';
  const isInvite = searchParams.get('invite') === 'true';
  const isForced = searchParams.get('forced') === 'true';
  const prefillCode = searchParams.get('code') ?? '';

  const [code, setCode] = useState(prefillCode);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  // Why this sign-in cannot go on, when only a new one can.
  const [signInAgain, setSignInAgain] = useState('');
  // Set when the request was refused because this browser holds a sign-in of another account.
  const [otherAccount, setOtherAccount] = useState(false);
  // What asking for a new code led to. `code` is only ever set in return_code mode (development).
  const [resent, setResent] = useState<{ code: string } | null>(null);
  const [resending, setResending] = useState(false);
  // Set while a code is being checked or a new one requested, so the two never overlap.
  const submittingRef = useRef(false);
  const codeInputRef = useRef<HTMLInputElement>(null);

  // The browser holds a sign-in of other accounts only, so the same request is refused again until
  // that changes. In the middle of a sign-in, a new one changes it; otherwise the other account
  // has to be signed out, because an invited person may have nothing to sign in with yet.
  const refusedForAnotherAccount = () => {
    if (isForced) {
      takeHandedOverToken(sessionId);
      setSignInAgain('This sign-in has ended. Sign in again to verify your email.');
      return;
    }
    setOtherAccount(true);
  };

  const submitCode = async (raw: string) => {
    const codeValue = raw.trim();
    setOtherAccount(false);
    if (!codeValue) { setError('Please enter the verification code'); return; }
    if (!userId) { setError('Missing user information - please start over'); return; }
    if (submittingRef.current) return;
    submittingRef.current = true;

    setLoading(true);
    setError('');
    try {
      // An invite code is checked at its own endpoint: the email one does not accept it.
      const endpoint = isInvite ? 'invite-code/verify' : 'email';
      const response = await fetch(`${AUTH_BASE}/users/${userId}/${endpoint}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ verificationCode: codeValue }),
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({})) as { message?: string; errors?: { code?: string }[] };
        if (errData.errors?.[0]?.code === 'sign_in_ended') {
          refusedForAnotherAccount();
          return;
        }
        throw new Error(errData.message ?? 'Verification failed');
      }
      const verified = await response.json().catch(() => ({})) as { authenticatorSetupRequired?: boolean };

      // Mid-login forced-flow: re-finalize the auth request with the
      // session we were already in. Zitadel now issues tokens because
      // the email is verified.
      if (isForced && authRequestId && sessionId) {
        const sessionToken = takeHandedOverToken(sessionId);
        try {
          // A second factor can still stand between this and the end. Its check returns a newer token.
          const nextStep = await checkForcedFlows(sessionId, authRequestId, { emailVerified: true });
          if (nextStep) {
            void navigate(nextStep);
            return;
          }
          const finalize = await finalizeAuthRequest({ authRequestId, sessionId, sessionToken });
          window.location.href = finalize.callbackUrl;
        } catch (err: unknown) {
          // The code is spent, so this form cannot be sent again; the session may have ended or
          // been displaced by other sign-ins in this browser.
          console.error('Finishing the sign-in after verifying the email failed:', err);
          setSignInAgain('Your email is verified, but this sign-in could not be completed.');
        }
        return;
      }

      // A user with no way to sign in yet (an invited user, or one created
      // without a password) sets one up next. The auth proxy says so, and
      // has recorded this verification as the proof for the first password.
      if (verified.authenticatorSetupRequired) {
        const next = new URLSearchParams({ userId, authRequest: authRequestId });
        void navigate(`/login/authenticator/set?${next.toString()}`);
        return;
      }

      // Default (registration / invitation) - bounce through the
      // success page so the user can hit "Continue to sign in".
      void navigate(`/login/verify/success?authRequest=${authRequestId}`);
    } catch (err: unknown) {
      setError(toFriendlyError(err, 'Verification failed'));
    } finally {
      setLoading(false);
      submittingRef.current = false;
    }
  };

  const requestNewCode = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setResending(true);
    setError('');
    setOtherAccount(false);
    try {
      const response = await fetch(`${AUTH_BASE}/users/${encodeURIComponent(userId)}/email/resend`, {
        method: 'POST',
        credentials: 'include',
      });
      if (response.status === 429) {
        setError('Too many codes requested. Please try again later.');
        return;
      }
      if (!response.ok) {
        const errData = await response.json().catch(() => ({})) as { errors?: { code?: string }[] };
        if (errData.errors?.[0]?.code === 'sign_in_ended') {
          refusedForAnotherAccount();
          return;
        }
        throw new Error();
      }
      const answer = await response.json().catch(() => ({})) as { verificationCode?: string };
      // The earlier code stops working once a new one is issued.
      setCode(answer.verificationCode ?? '');
      setResent({ code: answer.verificationCode ?? '' });
      // The button that was pressed is disabled by now; the field is where the user goes on.
      codeInputRef.current?.focus();
    } catch (err: unknown) {
      setError(toFriendlyError(err, 'A new code could not be requested. Please try again.'));
    } finally {
      setResending(false);
      submittingRef.current = false;
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitCode(code);
  };

  const handlePaste = useCodePaste((pasted) => {
    setCode(pasted);
    void submitCode(pasted);
  });

  if (signInAgain) {
    return (
      <LoginLayout title="Sign in again">
        <p role="alert" className="mb-4 text-center text-sm text-muted-foreground">{signInAgain}</p>
        <GradientButton type="button" onClick={() => { void startSignIn(); }}>
          Sign in
        </GradientButton>
      </LoginLayout>
    );
  }

  return (
    <LoginLayout title={isInvite ? 'Accept invitation' : 'Verify email'} subtitle="Enter the verification code">
      <form onSubmit={(e) => { void handleSubmit(e); }} className="space-y-4">
        <ReturnCodePanel code={resent ? resent.code : prefillCode} label="email verification code" />
        <div className="space-y-2">
          <Label htmlFor="verify-code">Code</Label>
          {/* These codes hold capital letters as well as digits. Read-only rather than disabled while a new code is requested, so the field can take the focus back. */}
          <Input ref={codeInputRef} id="verify-code" type="text" inputMode="text" autoCapitalize="characters" autoComplete="one-time-code" maxLength={6} autoFocus value={code} onChange={(e) => { setCode(e.target.value); }} onPaste={handlePaste} placeholder="ABC123" disabled={loading} readOnly={resending} size="code" />
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {otherAccount && (
          <div className="space-y-1 text-sm">
            <p role="alert" className="text-destructive">This browser still remembers another account. Sign out of it first, then continue here.</p>
            <Link to="/login/logout" target="_blank" rel="noopener" className="text-foreground underline underline-offset-4">
              Sign out of the other account (opens in a new tab)
            </Link>
          </div>
        )}
        {/* The answer is the same for every account, so the message promises no more than it says. */}
        <p role="status" className={resent && !error && !otherAccount ? 'text-sm text-muted-foreground' : 'sr-only'}>
          {resent && !error && !otherAccount ? 'If a code was waiting for this account, a new one is on its way and the earlier one no longer works.' : ''}
        </p>
        <GradientButton type="submit" disabled={loading || resending}>
          {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Verifying...</> : 'Verify'}
        </GradientButton>
        {!isInvite && userId && (
          <div className="text-center text-sm">
            <Button
              type="button"
              variant="link"
              className="p-0 h-auto text-muted-foreground"
              disabled={loading || resending}
              onClick={() => { void requestNewCode(); }}
            >
              {resending ? 'Requesting a new code...' : 'Send a new code'}
            </Button>
          </div>
        )}
      </form>
    </LoginLayout>
  );
}
