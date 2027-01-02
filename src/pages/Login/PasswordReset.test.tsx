// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { createSession, getSession, requestPasswordReset } from '@/api/auth-client';
import PasswordReset from './PasswordReset';

vi.mock('@/api/auth-client', () => ({ createSession: vi.fn(), getSession: vi.fn(), requestPasswordReset: vi.fn() }));
vi.mock('./LoginLayout', () => ({ default: ({ children }: { children: ReactNode }) => <div>{children}</div> }));

async function requestReset() {
  const user = userEvent.setup();
  render(<MemoryRouter initialEntries={['/login/password-reset?authRequest=req']}><PasswordReset /></MemoryRouter>);
  await user.type(screen.getByLabelText('Username or email'), 'ada');
  await user.click(screen.getByRole('button', { name: 'Send reset code' }));
}

describe('PasswordReset', () => {
  beforeEach(() => {
    vi.mocked(createSession).mockResolvedValue({ sessionId: 's1', sessionToken: 't1' });
    vi.mocked(getSession).mockResolvedValue({ session: { factors: { user: { id: 'u1' } } } });
  });

  it('sends the user to their email when the code is mailed, without a form that cannot save', async () => {
    vi.mocked(requestPasswordReset).mockResolvedValue({});
    await requestReset();
    expect(await screen.findByText(/open the link in the email/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Set new password' })).not.toBeInTheDocument();
  });

  it('offers the form when the code is shown on the page', async () => {
    vi.mocked(requestPasswordReset).mockResolvedValue({ verificationCode: 'ABC123' });
    await requestReset();
    expect(await screen.findByText('ABC123')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Set new password' })).toBeInTheDocument();
  });
});
