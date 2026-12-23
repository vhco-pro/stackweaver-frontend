// Copyright (c) 2025 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// #598: the IdP intent token is single-use. The consume guard used to be a
// per-mount ref, so a remount re-fired completeIdP and the losing call 400ed.
// Pins that a remount for the same intentId reuses the first run's outcome.

import { describe, it, expect, vi, afterEach } from 'vitest';
import type { ReactNode } from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

const mocks = vi.hoisted(() => ({
  completeIdP: vi.fn(),
  getLoginSettings: vi.fn(),
  createSession: vi.fn(),
  finalizeAuthRequest: vi.fn(),
  createUser: vi.fn(),
  getSession: vi.fn(),
  getUser: vi.fn(),
}));

vi.mock('@/api/auth-client', () => mocks);

vi.mock('./LoginLayout', () => ({
  default: ({ title, children }: { title: string; children: ReactNode }) => (
    <div>
      <h1>{title}</h1>
      {children}
    </div>
  ),
}));

import IdpProcess from './IdpProcess';

function VerifyPage() {
  return <p>verify{useLocation().search}</p>;
}

const renderAt = (intentId: string) =>
  render(
    <MemoryRouter initialEntries={[`/login/idp/oidc/process?id=${intentId}&token=tok`]}>
      <Routes>
        <Route path="/login/idp/:provider/process" element={<IdpProcess />} />
        <Route path="/login/verify" element={<VerifyPage />} />
        <Route path="/dashboard" element={<p>dashboard</p>} />
      </Routes>
    </MemoryRouter>,
  );

describe('IdpProcess', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('consumes the intent once across a remount and shows the outcome on the new instance', async () => {
    let reject: (err: Error) => void = () => {};
    mocks.completeIdP.mockReturnValue(
      new Promise((_resolve, rej) => { reject = rej; }),
    );

    const first = renderAt('intent-remount');
    first.unmount();
    renderAt('intent-remount');

    expect(mocks.completeIdP).toHaveBeenCalledTimes(1);

    reject(new Error('Identity provider login failed'));
    expect(await screen.findByText('Login failed')).toBeInTheDocument();
    expect(mocks.completeIdP).toHaveBeenCalledTimes(1);
  });

  it('consumes a different intent independently', async () => {
    mocks.completeIdP.mockRejectedValue(new Error('Identity provider login failed'));

    renderAt('intent-other');

    expect(await screen.findByText('Login failed')).toBeInTheDocument();
    expect(mocks.completeIdP).toHaveBeenCalledTimes(1);
    expect(mocks.completeIdP).toHaveBeenCalledWith('intent-other', 'tok');
  });

  // #829 D5: auto-registration sends only the intent; the proxy builds the user from Zitadel.
  it('auto-registers an unlinked identity by sending only the intent', async () => {
    mocks.completeIdP.mockResolvedValue({
      idpInformation: { idpId: 'idp-1', rawInformation: {} },
      addHumanUser: { email: { email: 'ada@corp.example' }, idpLinks: [{ idpId: 'idp-1', userId: 'sub-1' }] },
    });
    mocks.createUser.mockResolvedValue({ userId: 'u-1' });
    mocks.createSession.mockResolvedValue({ sessionId: 's-1', sessionToken: 't-1' });

    renderAt('intent-create');

    await vi.waitFor(() => { expect(mocks.createUser).toHaveBeenCalledTimes(1); });
    expect(mocks.createUser).toHaveBeenCalledWith({ idpIntentId: 'intent-create', idpIntentToken: 'tok' });
  });

  // #829 Q13: an email that already has an account must sign in with its password first.
  it('tells the user to sign in with their password when the email already has an account', async () => {
    mocks.completeIdP.mockResolvedValue({
      idpInformation: { idpId: 'idp-1', rawInformation: {} },
      addHumanUser: { email: { email: 'ada@corp.example' } },
    });
    mocks.createUser.mockRejectedValue(Object.assign(new Error('conflict'), { code: 409 }));

    renderAt('intent-conflict');

    expect(await screen.findByText(/sign in with your password first/i)).toBeInTheDocument();
  });

  // An account whose address the provider did not vouch for enters the mailed code before the
  // sign-in is finalized, whether it was just created, was linked before, or was found by email.
  describe('when the email address is not verified', () => {
    const unverified = { user: { userId: 'u-1', human: { email: { email: 'ada@corp.example' } } } };
    const intentWithSuggestion = {
      idpInformation: { idpId: 'idp-1', rawInformation: {} },
      addHumanUser: { email: { email: 'ada@corp.example' } },
    };
    const verifyParams = async () => {
      const shown = await screen.findByText(/^verify\?/);
      return new URLSearchParams(shown.textContent.slice('verify'.length));
    };

    afterEach(() => { sessionStorage.clear(); });

    it.each([
      ['a new account', 'intent-unverified-new', intentWithSuggestion],
      ['a linked account', 'intent-unverified-linked', { userId: 'u-1', idpInformation: { idpId: 'idp-1' } }],
      ['an account found by email', 'intent-unverified-email', { idpInformation: { idpId: 'idp-1', rawInformation: { email: 'ada@corp.example' } } }],
    ])('asks %s for the code instead of finalizing', async (_name, intentId, intent) => {
      sessionStorage.setItem('pending_auth_request', 'V2_1');
      mocks.completeIdP.mockResolvedValue(intent);
      mocks.createUser.mockResolvedValue({ userId: 'u-1' });
      mocks.createSession.mockResolvedValue({ sessionId: 's-1', sessionToken: 't-1' });
      mocks.getSession.mockResolvedValue({ session: { factors: { user: { id: 'u-1' } } } });
      mocks.getUser.mockResolvedValue(unverified);

      renderAt(intentId);

      const params = await verifyParams();
      expect(Object.fromEntries(params)).toEqual({
        authRequest: 'V2_1', sessionId: 's-1', userId: 'u-1', email: 'ada@corp.example', forced: 'true',
      });
      expect(mocks.getUser).toHaveBeenCalledWith('u-1');
      expect(mocks.finalizeAuthRequest).not.toHaveBeenCalled();
    });

    // The code is mailed to nobody in return_code mode, so losing it would strand the new account.
    it.each([
      ['the address reads as unverified', 'intent-unverified-code', () => mocks.getUser.mockResolvedValue(unverified)],
      ['the address cannot be read', 'intent-unread-code', () => mocks.getUser.mockRejectedValue(new Error('unavailable'))],
    ])('passes on the code that return_code mode hands back when %s', async (_name, intentId, arrange) => {
      arrange();
      sessionStorage.setItem('pending_auth_request', 'V2_1');
      mocks.completeIdP.mockResolvedValue(intentWithSuggestion);
      mocks.createUser.mockResolvedValue({ userId: 'u-1', emailCode: 'ABC123' });
      mocks.createSession.mockResolvedValue({ sessionId: 's-1', sessionToken: 't-1' });

      renderAt(intentId);

      expect(Object.fromEntries(await verifyParams())).toEqual({
        authRequest: 'V2_1', sessionId: 's-1', userId: 'u-1', email: 'ada@corp.example', forced: 'true', code: 'ABC123',
      });
      expect(mocks.finalizeAuthRequest).not.toHaveBeenCalled();
    });
  });

  it.each([
    ['verified', 'intent-verified', () => mocks.getUser.mockResolvedValue({ user: { userId: 'u-1', human: { email: { email: 'ada@corp.example', isVerified: true } } } })],
    ['unknown because the read failed', 'intent-unread', () => mocks.getUser.mockRejectedValue(new Error('unavailable'))],
  ])('finalizes the sign-in when the address is %s', async (_name, intentId, arrange) => {
    arrange();
    sessionStorage.setItem('pending_auth_request', 'V2_1');
    mocks.completeIdP.mockResolvedValue({ userId: 'u-1', idpInformation: { idpId: 'idp-1' } });
    mocks.createSession.mockResolvedValue({ sessionId: 's-1', sessionToken: 't-1' });
    mocks.finalizeAuthRequest.mockResolvedValue({ callbackUrl: '#signed-in' });

    renderAt(intentId);

    await vi.waitFor(() => { expect(window.location.hash).toBe('#signed-in'); });
    expect(mocks.finalizeAuthRequest).toHaveBeenCalledWith({ authRequestId: 'V2_1', sessionId: 's-1', sessionToken: 't-1' });
    expect(sessionStorage.getItem('pending_auth_request')).toBeNull();
    window.location.hash = '';
  });
});
