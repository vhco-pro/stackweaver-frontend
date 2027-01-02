// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The auth proxy answers a rejected current password with exactly
// {"code":3,"message":"Password is invalid","details":[]}, for every user id. The page must
// recognise that answer and tell the user their current password is wrong; anything else keeps
// its own message.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { changePassword, finalizeAuthRequest, getLoginSettings, getSession, getUser, getUserAuthMethods, updateSession } from '@/api/auth-client';
import PasswordChange from './PasswordChange';

vi.mock('@/api/auth-client', () => ({
  changePassword: vi.fn(),
  updateSession: vi.fn(),
  finalizeAuthRequest: vi.fn(),
  getLoginSettings: vi.fn(),
  getSession: vi.fn(),
  getUser: vi.fn(),
  getUserAuthMethods: vi.fn(),
}));

vi.mock('./LoginLayout', () => ({
  default: ({ title, children }: { title: string; children: ReactNode }) => (
    <div><h1>{title}</h1>{children}</div>
  ),
}));

// What authFetch throws for an error answer: the body's message, the HTTP status as `code`.
function answered(status: number, message: string, grpcCode: number): Error {
  const err = new Error(message) as Error & { code: number; grpcCode: number };
  err.code = status;
  err.grpcCode = grpcCode;
  return err;
}

function Where() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{pathname + search}</p>;
}

async function submit(query = 'userId=u1&sessionId=s1&authRequest=r1') {
  render(
    <MemoryRouter initialEntries={[`/login/password/change?${query}`]}>
      <Routes>
        <Route path="/login/password/change" element={<PasswordChange />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Current password'), 'WrongPassword1!');
  await user.type(screen.getByLabelText('New password'), 'NewPassword1!x');
  await user.type(screen.getByLabelText('Confirm new password'), 'NewPassword1!x');
  await user.click(screen.getByRole('button', { name: /change password/i }));
}

describe('PasswordChange', () => {
  beforeEach(() => {
    vi.mocked(changePassword).mockReset();
    vi.mocked(finalizeAuthRequest).mockReset();
    vi.mocked(getLoginSettings).mockResolvedValue({});
    vi.mocked(getSession).mockResolvedValue({ session: { factors: { user: { id: 'u1' }, password: { verifiedAt: 'now' } } } });
    // The user record can still carry the flag for a moment after the change.
    vi.mocked(getUser).mockResolvedValue({ user: { human: { passwordChangeRequired: true } } } as Awaited<ReturnType<typeof getUser>>);
    vi.mocked(getUserAuthMethods).mockResolvedValue({ authMethodTypes: [] });
  });

  it('says the current password is incorrect when the proxy rejects it', async () => {
    vi.mocked(changePassword).mockRejectedValue(answered(400, 'Password is invalid', 3));
    await submit();

    expect(await screen.findByTestId('pw-change-error')).toHaveTextContent('Current password is incorrect');
  });

  it('keeps the message of any other refusal', async () => {
    vi.mocked(changePassword).mockRejectedValue(answered(400, 'Password must contain upper case', 3));
    await submit();

    expect(await screen.findByTestId('pw-change-error')).toHaveTextContent('Password must contain upper case');
  });

  it('asks for the enrolled authenticator code after the change instead of finalizing', async () => {
    vi.mocked(changePassword).mockResolvedValue({});
    vi.mocked(updateSession).mockResolvedValue({ sessionId: 's1', sessionToken: 'fresh-token' });
    vi.mocked(getUserAuthMethods).mockResolvedValue({ authMethodTypes: ['AUTHENTICATION_METHOD_TYPE_TOTP'] });
    await submit();

    expect(await screen.findByTestId('where')).toHaveTextContent('/login/otp/totp?authRequest=r1&sessionId=s1');
    expect(finalizeAuthRequest).not.toHaveBeenCalled();
  });

  it('starts a fresh sign-in when the page was opened without one', async () => {
    vi.mocked(changePassword).mockResolvedValue({});
    await submit('userId=u1');
    expect(await screen.findByTestId('where')).toHaveTextContent('/auth/login');
  });

  it('re-verifies the new password on the session before finalizing', async () => {
    vi.mocked(changePassword).mockResolvedValue({});
    vi.mocked(updateSession).mockResolvedValue({ sessionId: 's1', sessionToken: 'fresh-token' });
    vi.mocked(finalizeAuthRequest).mockResolvedValue({ callbackUrl: 'https://app.example.com/cb' });
    const assignStub = vi.fn();
    Object.defineProperty(window, 'location', { value: { href: '', assign: assignStub }, writable: true });

    await submit();

    expect(updateSession).toHaveBeenCalledWith('s1', { checks: { password: { password: 'NewPassword1!x' } } });
    expect(finalizeAuthRequest).toHaveBeenCalledWith({ authRequestId: 'r1', sessionId: 's1', sessionToken: 'fresh-token' });
  });
});
