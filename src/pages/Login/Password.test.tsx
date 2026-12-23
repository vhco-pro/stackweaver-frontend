// Copyright (c) 2025 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// #829 AC8: the password page offers "Forgot password?" only when the login policy allows
// self-service reset. Without SMTP the policy hides it, because a reset code could never arrive.

import { describe, it, expect, vi } from 'vitest';
import type { ReactNode } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { finalizeAuthRequest, getLoginSettings, getSession, getUser, updateSession } from '@/api/auth-client';
import { takeHandedOverToken } from './handedOverToken';
import Password from './Password';

vi.mock('@/api/auth-client', () => ({
  createSession: vi.fn(),
  updateSession: vi.fn(),
  finalizeAuthRequest: vi.fn(),
  getSession: vi.fn(),
  getLoginSettings: vi.fn(),
  getUserAuthMethods: vi.fn(),
  getUser: vi.fn(),
}));

vi.mock('./LoginLayout', () => ({
  default: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

function Where() {
  const { pathname, search, state } = useLocation();
  return <><p data-testid="where">{pathname + search}</p><p data-testid="state">{JSON.stringify(state)}</p></>;
}

function renderPassword(authRequest = 'req') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/login/password?authRequest=${authRequest}&sessionId=s1&loginName=ada`]}>
        <Routes>
          <Route path="/login/password" element={<Password />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Password', () => {
  it('offers "Forgot password?" when the policy allows self-service reset', async () => {
    vi.mocked(getLoginSettings).mockResolvedValue({ hidePasswordReset: false });
    renderPassword();
    expect(await screen.findByText(/forgot password/i)).toBeInTheDocument();
  });

  it('hides "Forgot password?" when the policy hides password reset', async () => {
    vi.mocked(getLoginSettings).mockResolvedValue({ hidePasswordReset: true });
    renderPassword();
    await waitFor(() => { expect(getLoginSettings).toHaveBeenCalled(); });
    expect(screen.getByText(/use a different account/i)).toBeInTheDocument();
    expect(screen.queryByText(/forgot password/i)).not.toBeInTheDocument();
  });

  it('hides "Forgot password?" when the settings cannot be loaded', async () => {
    vi.mocked(getLoginSettings).mockRejectedValue(new Error('network'));
    renderPassword();
    await waitFor(() => { expect(getLoginSettings).toHaveBeenCalled(); });
    expect(screen.queryByText(/forgot password/i)).not.toBeInTheDocument();
  });

  // The session token is a credential, so it stays out of the address bar, the browser history
  // and Referer headers: the next page gets it from memory.
  it.each([
    ['a password change', { passwordChangeRequired: true }, '/login/password/change?authRequest=req&sessionId=s1&userId=u1', undefined],
    ['an unverified email address', { email: { email: 'ada@corp.example' } },
      '/login/verify?authRequest=req&sessionId=s1&userId=u1&email=ada%40corp.example&forced=true', 'secret-token'],
  ])('leaves the session token out of the URL for %s', async (_name, human, want, kept) => {
    vi.mocked(getLoginSettings).mockResolvedValue({});
    vi.mocked(updateSession).mockResolvedValue({ sessionId: 's1', sessionToken: 'secret-token' });
    vi.mocked(getSession).mockResolvedValue({ session: { factors: { user: { id: 'u1' } } } });
    vi.mocked(getUser).mockResolvedValue({ user: { userId: 'u1', human } });
    const { container } = renderPassword();
    const user = userEvent.setup();
    await user.type(container.querySelector('input[type="password"]') as HTMLInputElement, 'Password1!');
    await user.keyboard('{Enter}');

    expect((await screen.findByTestId('where')).textContent).toBe(want);
    expect(screen.getByTestId('state').textContent).not.toContain('secret-token');
    expect(takeHandedOverToken('another-session')).toBeUndefined();
    // Only the email verification finishes the sign-in with it, once.
    expect(takeHandedOverToken('s1')).toBe(kept);
    expect(takeHandedOverToken('s1')).toBeUndefined();
    expect(finalizeAuthRequest).not.toHaveBeenCalled();
  });

  it('hands no session token over when there is no sign-in to finish', async () => {
    vi.mocked(getLoginSettings).mockResolvedValue({});
    vi.mocked(updateSession).mockResolvedValue({ sessionId: 's1', sessionToken: 'secret-token' });
    vi.mocked(getSession).mockResolvedValue({ session: { factors: { user: { id: 'u1' } } } });
    vi.mocked(getUser).mockResolvedValue({ user: { userId: 'u1', human: { email: { email: 'ada@corp.example' } } } });
    const { container } = renderPassword('');
    const user = userEvent.setup();
    await user.type(container.querySelector('input[type="password"]') as HTMLInputElement, 'Password1!');
    await user.keyboard('{Enter}');

    expect((await screen.findByTestId('where')).textContent).toMatch(/^\/login\/verify\?/);
    expect(takeHandedOverToken('s1')).toBeUndefined();
  });
});
