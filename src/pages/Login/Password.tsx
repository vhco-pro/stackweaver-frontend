// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2 } from 'lucide-react';
import { createSession, updateSession, finalizeAuthRequest, getLoginSettings } from '@/api/auth-client';
import { toFriendlyError } from '@/lib/auth-errors';
import LoginLayout from './LoginLayout';
import { handOverToken } from './handedOverToken';
import { checkForcedFlows } from './forcedFlows';
import { GradientButton } from '@/components/ui/gradient-button';

export default function Password() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const authRequestId = searchParams.get('authRequest') ?? '';
  const sessionId = searchParams.get('sessionId') ?? '';
  const loginName = searchParams.get('loginName') ?? '';

  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // "Forgot password?" follows the login policy and fails closed (#829): without SMTP the
  // policy hides it, because a reset code could never arrive. zitadel-init gives every org the
  // same value, so the unscoped read is the right one.
  const { data: loginSettings } = useQuery({
    queryKey: ['login-settings', 'password-page'],
    queryFn: () => getLoginSettings(),
    gcTime: 0,
  });
  const showPasswordReset = loginSettings !== undefined && loginSettings.hidePasswordReset !== true;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) {
      setError('Please enter your password');
      return;
    }

    setLoading(true);
    setError('');

    try {
      let currentSessionId = sessionId;

      // If we don't have a session yet (anti-enumeration route), create one now
      if (!currentSessionId) {
        const createResp = await createSession({
          checks: {
            user: { loginName },
          },
        });
        currentSessionId = createResp.sessionId;
      }

      // Update session with password check
      const updateResp = await updateSession(currentSessionId, {
        checks: {
          password: { password },
        },
      });

      // C18 + F19: Check forced flows before finalizing.
      const forcedRedirect = await checkForcedFlows(currentSessionId, authRequestId);
      if (forcedRedirect) {
        // The email verification finishes this sign-in with the token. The other steps end with a
        // check of their own, which returns a newer one.
        if (authRequestId && forcedRedirect.startsWith('/login/verify?')) handOverToken(currentSessionId, updateResp.sessionToken);
        void navigate(forcedRedirect);
        return;
      }

      // All checks passed - finalize the auth request
      if (authRequestId) {
        const finalizeResp = await finalizeAuthRequest({
          authRequestId,
          sessionId: currentSessionId,
          sessionToken: updateResp.sessionToken,
        });

        window.location.href = finalizeResp.callbackUrl;
      } else {
        void navigate('/dashboard');
      }
    } catch (err: unknown) {
      const authErr = err as Error & { code?: number };
      // Wrong-password / wrong-loginName: the proxy normalises both real
      // and decoy rejections to gRPC code 7 (FailedPrecondition) with
      // the canonical message "Password is invalid (COMMAND-…)" - see
      // `buildDecoyPasswordInvalidResponse` in auth_proxy.go and the
      // F-sec-7 anti-enumeration contract. `authErr.code` is the HTTP
      // status (see authFetch); the message regex also matches because
      // Zitadel answers wrong-password with 400 or 401 depending on
      // its version.
      const isInvalidCredentials =
        /password is invalid|invalid credentials|invalid.*password/i.test(authErr.message ?? '') ||
        authErr.code === 400 || authErr.code === 401 || authErr.code === 403;
      if (isInvalidCredentials) {
        setError('Invalid username or password');
      } else {
        // Round 26 Wave 10 (Wave 7 gap): route through toFriendlyError
        // so Zitadel internal-code shapes (`COMMAND-3n77z`,
        // `INSTANCE-x6Gh3`, etc.) don't leak into the user-facing
        // banner. Wave 7's mass-replacement missed this file because
        // the type assertion `as Error & { code?: number }` differs
        // from the bare `as Error` pattern the sed targeted.
        setError(toFriendlyError(err, 'An error occurred. Please try again.'));
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <LoginLayout title="Enter password" subtitle={loginName || undefined}>
      <form onSubmit={(e) => { void handleSubmit(e); }} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="password">Password</Label>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            autoFocus
            value={password}
            onChange={(e) => { setPassword(e.target.value); }}
            placeholder="Enter your password"
            disabled={loading}
          />
        </div>

        {error && (
          <p role="alert" className="text-sm text-destructive">{error}</p>
        )}

        <GradientButton type="submit" disabled={loading}>
          {loading ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Signing in...
            </>
          ) : (
            'Sign in'
          )}
        </GradientButton>

        <div className="flex justify-between text-sm">
          <Button
            variant="link"
            className="p-0 h-auto text-muted-foreground"
            onClick={() => { void navigate(`/login/loginname?authRequest=${authRequestId}`); }}
          >
            Use a different account
          </Button>
          {showPasswordReset && (
            <Button
              variant="link"
              className="p-0 h-auto text-muted-foreground"
              onClick={() => { void navigate(`/login/password-reset?authRequest=${authRequestId}`); }}
            >
              Forgot password?
            </Button>
          )}
        </div>
      </form>
    </LoginLayout>
  );
}
