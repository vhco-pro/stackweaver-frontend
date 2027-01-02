// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// After a verified email, a user who has no way to sign in yet (the auth proxy answers with
// `authenticatorSetupRequired`) goes on to set one up; everyone else goes to the success page.

import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { finalizeAuthRequest, getLoginSettings, getSession, getUserAuthMethods } from '@/api/auth-client';
import { startSignIn } from '@/contexts/authSession';
import { handOverToken, takeHandedOverToken } from './handedOverToken';
import Verify from './Verify';

vi.mock('@/api/auth-client', () => ({
  finalizeAuthRequest: vi.fn(),
  getLoginSettings: vi.fn(),
  getSession: vi.fn(),
  getUser: vi.fn().mockResolvedValue({ user: { human: { email: { email: 'ada@example.com' } } } }),
  getUserAuthMethods: vi.fn(),
}));

vi.mock('@/contexts/authSession', () => ({ startSignIn: vi.fn() }));

vi.mock('./LoginLayout', () => ({
  default: ({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) => (
    <div><h1>{title}</h1><p>{subtitle}</p>{children}</div>
  ),
}));

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname + location.search}</p>;
}

function answerVerify(body: Record<string, unknown>) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status: 200 })));
}

async function verify() {
  render(
    <MemoryRouter initialEntries={['/login/verify?userId=u1&authRequest=req1&invite=true']}>
      <Routes>
        <Route path="/login/verify" element={<Verify />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Code'), '123456');
  await user.click(screen.getByRole('button', { name: /verify/i }));
}

describe('Verify', () => {
  beforeEach(() => {
    vi.mocked(finalizeAuthRequest).mockClear();
    vi.mocked(getSession).mockResolvedValue({ session: { factors: { user: { id: 'u1' }, password: {} } } });
    vi.mocked(getLoginSettings).mockResolvedValue({});
    vi.mocked(getUserAuthMethods).mockResolvedValue({ authMethodTypes: [] });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends a user without an authentication method on to set one up', async () => {
    answerVerify({ details: {}, authenticatorSetupRequired: true });
    await verify();

    const where = await screen.findByTestId('where');
    expect(where.textContent).toMatch(/^\/login\/authenticator\/set\?/);
    const params = new URLSearchParams(where.textContent?.split('?')[1]);
    expect(params.get('userId')).toBe('u1');
    expect(params.get('authRequest')).toBe('req1');
  });

  it('checks an invite code at the invite-code endpoint and an email code at the email one', async () => {
    answerVerify({ details: {}, authenticatorSetupRequired: true });
    await verify();
    const [inviteURL, inviteInit] = vi.mocked(fetch).mock.calls[0] as [string, RequestInit];
    expect(inviteURL).toMatch(/\/auth\/users\/u1\/invite-code\/verify$/);
    expect(JSON.parse(inviteInit.body as string)).toEqual({ verificationCode: '123456' });
    vi.unstubAllGlobals();

    answerVerify({ details: {} });
    render(
      <MemoryRouter initialEntries={['/login/verify?userId=u2&authRequest=req2']}>
        <Routes>
          <Route path="/login/verify" element={<Verify />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>,
    );
    const user = userEvent.setup();
    await user.type(screen.getAllByLabelText('Code').at(-1) as HTMLElement, '654321');
    await user.click(screen.getAllByRole('button', { name: /verify/i }).at(-1) as HTMLElement);
    const [emailURL] = vi.mocked(fetch).mock.calls[0] as [string];
    expect(emailURL).toMatch(/\/auth\/users\/u2\/email$/);
  });

  it('finishes the sign-in with the session token the password page handed over', async () => {
    answerVerify({ details: {} });
    vi.mocked(finalizeAuthRequest).mockResolvedValue({ callbackUrl: '#signed-in' });
    handOverToken('s1', 't-2');
    render(
      <MemoryRouter initialEntries={['/login/verify?forced=true&userId=u1&sessionId=s1&authRequest=req1']}>
        <Routes><Route path="/login/verify" element={<Verify />} /></Routes>
      </MemoryRouter>,
    );
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Code'), '123456');
    await user.click(screen.getByRole('button', { name: /verify/i }));

    await vi.waitFor(() => { expect(window.location.hash).toBe('#signed-in'); });
    expect(finalizeAuthRequest).toHaveBeenLastCalledWith({ authRequestId: 'req1', sessionId: 's1', sessionToken: 't-2' });
    window.location.hash = '';
  });

  // The user record can still say that the address is not verified; that must not ask for a code again.
  it('asks for the second factor before it finishes the sign-in', async () => {
    answerVerify({ details: {} });
    vi.mocked(getUserAuthMethods).mockResolvedValue({ authMethodTypes: ['AUTHENTICATION_METHOD_TYPE_TOTP'] } as never);
    handOverToken('s1', 't-2');
    render(
      <MemoryRouter initialEntries={['/login/verify?forced=true&userId=u1&sessionId=s1&authRequest=req1']}>
        <Routes>
          <Route path="/login/verify" element={<Verify />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>,
    );
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Code'), '123456');
    await user.click(screen.getByRole('button', { name: /verify/i }));

    expect(await screen.findByTestId('where')).toHaveTextContent('/login/otp/totp?authRequest=req1&sessionId=s1');
    expect(finalizeAuthRequest).not.toHaveBeenCalled();
    // The check of the second factor returns a newer one.
    expect(takeHandedOverToken('s1')).toBeUndefined();
  });

  // The code is spent by then, so entering it again cannot help: the way on is a new sign-in.
  it('offers a new sign-in when the email is verified but the sign-in can no longer finish', async () => {
    answerVerify({ details: {} });
    handOverToken('another-session', 't-9');
    vi.mocked(finalizeAuthRequest).mockRejectedValue(Object.assign(new Error('session token is required'), { code: 400 }));
    render(
      <MemoryRouter initialEntries={['/login/verify?forced=true&userId=u1&sessionId=s1&authRequest=req1']}>
        <Routes>
          <Route path="/login/verify" element={<Verify />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>,
    );
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Code'), '123456');
    await user.click(screen.getByRole('button', { name: /verify/i }));

    expect(await screen.findByText(/your email is verified/i)).toBeInTheDocument();
    expect(finalizeAuthRequest).toHaveBeenCalledWith({ authRequestId: 'req1', sessionId: 's1' });
    expect(screen.queryByLabelText('Code')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /sign in/i }));
    // The auth request may have expired with the session, so this starts a new one.
    expect(startSignIn).toHaveBeenCalledOnce();
  });

  it('offers a new sign-in when this one no longer belongs to the browser', async () => {
    vi.mocked(startSignIn).mockClear();
    handOverToken('s1', 't-2');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"errors":[{"status":"403","code":"sign_in_ended"}]}', { status: 403 })));
    render(
      <MemoryRouter initialEntries={['/login/verify?forced=true&userId=u1&sessionId=s1&authRequest=req1']}>
        <Routes><Route path="/login/verify" element={<Verify />} /></Routes>
      </MemoryRouter>,
    );
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Code'), '123456');
    await user.click(screen.getByRole('button', { name: /verify/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/this sign-in has ended/i);
    expect(takeHandedOverToken('s1')).toBeUndefined();
    await user.click(screen.getByRole('button', { name: /sign in/i }));
    expect(startSignIn).toHaveBeenCalledOnce();
  });

  it('keeps the form on a refusal that a new sign-in would not help', async () => {
    handOverToken('s1', 't-2');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"code":7,"message":"No matching permissions found"}', { status: 403 })));
    render(
      <MemoryRouter initialEntries={['/login/verify?forced=true&userId=u1&sessionId=s1&authRequest=req1']}>
        <Routes><Route path="/login/verify" element={<Verify />} /></Routes>
      </MemoryRouter>,
    );
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Code'), '123456');
    await user.click(screen.getByRole('button', { name: /verify/i }));

    expect(await screen.findByText('No matching permissions found')).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: /verify/i })).toBeEnabled();
    // Kept for the next attempt.
    expect(takeHandedOverToken('s1')).toBe('t-2');
    expect(screen.queryByText(/this sign-in has ended/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Code')).toBeInTheDocument();
  });

  it('sends everyone else to the success page', async () => {
    answerVerify({ details: {} });
    await verify();

    expect(await screen.findByTestId('where')).toHaveTextContent('/login/verify/success?authRequest=req1');
  });

  // The API refuses a code for one account while the browser holds a sign-in of another, for an
  // email code, an invite code and a request for a new code alike. Trying again cannot help.
  it.each([
    ['an email code', 'userId=u1&code=ABC123', 'Verify'],
    ['an invite code', 'userId=u1&code=ABC123&invite=true', 'Verify'],
    ['a new code', 'userId=u1&code=ABC123', 'Send a new code'],
  ])('says which account is in the way when %s is refused for it', async (_what, query, button) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"errors":[{"status":"403","code":"sign_in_ended"}]}', { status: 403 })));
    render(
      <MemoryRouter initialEntries={[`/login/verify?${query}`]}>
        <Routes><Route path="/login/verify" element={<Verify />} /></Routes>
      </MemoryRouter>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: button }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('This browser still remembers another account. Sign out of it first, then continue here.');
    expect(alert).not.toHaveTextContent(/try again/i);
    const signOut = screen.getByRole('link', { name: 'Sign out of the other account (opens in a new tab)' });
    expect(signOut).toHaveAttribute('href', '/login/logout');
    expect(signOut).toHaveAttribute('target', '_blank');
    // The code is still good once the other account is gone.
    expect(screen.getByLabelText('Code')).toHaveValue('ABC123');

    await user.clear(screen.getByLabelText('Code'));
    await user.click(screen.getByRole('button', { name: 'Verify' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Please enter the verification code');
    await user.type(screen.getByLabelText('Code'), 'ABC123');

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await user.click(screen.getByRole('button', { name: button }));
    expect(await screen.findByText('The server could not be reached. Check your connection and try again.')).toHaveAttribute('role', 'alert');
    expect(screen.queryByRole('link', { name: /sign out/i })).not.toBeInTheDocument();
  });

  it('links to signing out under the path prefix the frontend is served at', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"errors":[{"status":"403","code":"sign_in_ended"}]}', { status: 403 })));
    render(
      <MemoryRouter basename="/stack" initialEntries={['/stack/login/verify?userId=u1&code=ABC123']}>
        <Routes><Route path="/login/verify" element={<Verify />} /></Routes>
      </MemoryRouter>,
    );
    await userEvent.setup().click(screen.getByRole('button', { name: 'Verify' }));

    const signOut = await screen.findByRole('link', { name: 'Sign out of the other account (opens in a new tab)' });
    expect(signOut).toHaveAttribute('href', '/stack/login/logout');
    expect(signOut).toHaveAttribute('target', '_blank');
  });

  describe('asking for a new code', () => {
    const open = (query: string) => render(
      <MemoryRouter initialEntries={[`/login/verify?${query}`]}>
        <Routes>
          <Route path="/login/verify" element={<Verify />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>,
    );
    const answer = (status: number, body: Record<string, unknown>) => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status })));
    };
    const ask = () => userEvent.setup().click(screen.getByRole('button', { name: 'Send a new code' }));

    it('requests one for the user and clears the code that no longer works', async () => {
      answer(200, { details: {} });
      open('userId=u1&authRequest=req1&code=OLD123');
      await ask();

      expect(await screen.findByText(/a new one is on its way/)).toBeInTheDocument();
      const [url, init] = vi.mocked(fetch).mock.calls[0] as [string, RequestInit];
      expect(url).toMatch(/\/auth\/users\/u1\/email\/resend$/);
      expect(init.method).toBe('POST');
      expect(init.body).toBeUndefined();
      expect(screen.getByLabelText('Code')).toHaveValue('');
      expect(screen.queryByText('OLD123')).not.toBeInTheDocument();
    });

    it('takes no other input until the answer is in, then puts the focus in the field', async () => {
      let settle: (r: Response) => void = () => undefined;
      vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise<Response>((resolve) => { settle = resolve; })));
      open('userId=u1&authRequest=req1&code=OLD123');
      await ask();

      const field = screen.getByLabelText('Code');
      const user = userEvent.setup();
      await user.type(field, 'X');
      await user.keyboard('{Enter}');
      expect(field).toHaveValue('OLD123');
      expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);

      settle(new Response(JSON.stringify({ details: {} }), { status: 200 }));
      await screen.findByText(/a new one is on its way/);
      expect(field).toHaveFocus();
      await user.type(field, 'NEW456');
      expect(field).toHaveValue('NEW456');
    });

    it('keeps the last code when a second request fails', async () => {
      answer(200, { details: {}, verificationCode: 'NEW456' });
      open('userId=u1&authRequest=req1&code=OLD123');
      await ask();
      await screen.findByText('NEW456');
      answer(429, { errors: [{ detail: 'too many codes requested - try again later' }] });
      await ask();

      await screen.findByText('Too many codes requested. Please try again later.');
      expect(screen.getByText('NEW456')).toBeInTheDocument();
      expect(screen.getByLabelText('Code')).toHaveValue('NEW456');
    });

    it('shows and fills in the code when the API returns it', async () => {
      answer(200, { details: {}, verificationCode: 'NEW456' });
      open('userId=u1&authRequest=req1&code=OLD123');
      await ask();

      expect(await screen.findByText('NEW456')).toBeInTheDocument();
      expect(screen.getByLabelText('Code')).toHaveValue('NEW456');
    });

    it('says so when too many were requested, and keeps the code already entered', async () => {
      answer(429, { errors: [{ detail: 'too many codes requested - try again later' }] });
      open('userId=u1&authRequest=req1&code=OLD123');
      await ask();

      expect(await screen.findByText('Too many codes requested. Please try again later.')).toBeInTheDocument();
      expect(screen.getByLabelText('Code')).toHaveValue('OLD123');
    });

    it('offers a new sign-in when the one in progress has ended', async () => {
      answer(403, { errors: [{ code: 'sign_in_ended' }] });
      open('userId=u1&authRequest=req1&sessionId=s1&forced=true');
      await ask();

      expect(await screen.findByRole('heading', { name: 'Sign in again' })).toBeInTheDocument();
    });

    it('is not offered for an invitation, whose code is a different one', () => {
      open('userId=u1&authRequest=req1&invite=true');
      expect(screen.queryByRole('button', { name: 'Send a new code' })).not.toBeInTheDocument();
    });
  });
});
