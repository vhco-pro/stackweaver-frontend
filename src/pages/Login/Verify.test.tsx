// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// After a verified email, a user who has no way to sign in yet (the auth proxy answers with
// `authenticatorSetupRequired`) goes on to set one up; everyone else goes to the success page.

import { describe, it, expect, vi, afterEach } from 'vitest';
import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { finalizeAuthRequest } from '@/api/auth-client';
import { startSignIn } from '@/contexts/authSession';
import { handOverToken, takeHandedOverToken } from './handedOverToken';
import Verify from './Verify';

vi.mock('@/api/auth-client', () => ({
  finalizeAuthRequest: vi.fn(),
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

    expect(await screen.findByText(/this sign-in has ended/i)).toBeInTheDocument();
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
});
