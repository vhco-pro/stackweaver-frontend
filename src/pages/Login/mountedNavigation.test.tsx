// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import IdpFailure from './IdpFailure';
import IdpLinkingFailed from './IdpLinkingFailed';
import IdpRegistrationFailed from './IdpRegistrationFailed';
import LoginError from './LoginError';
import LogoutDone from './LogoutDone';
import SignedIn from './SignedIn';
import VerifyEmailRequired from './VerifyEmailRequired';

vi.mock('./LoginLayout', () => ({
  default: ({ children }: { children: React.ReactNode }) => children,
}));

afterEach(() => {
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

it.each([
  ['IdpFailure', 'Try again', IdpFailure, '/login/loginname?authRequest=V2_1'],
  ['IdpLinkingFailed', 'Back to sign in', IdpLinkingFailed, '/login/loginname?authRequest=V2_1'],
  ['IdpRegistrationFailed', 'Register manually', IdpRegistrationFailed, '/login/register?authRequest=V2_1'],
  ['IdpRegistrationFailed', 'Back to sign in', IdpRegistrationFailed, '/login/loginname?authRequest=V2_1'],
  ['LoginError', 'Back to sign in', LoginError, '/login/loginname'],
  ['LogoutDone', 'Sign in again', LogoutDone, '/login/loginname'],
  ['SignedIn', 'Go to dashboard', SignedIn, '/dashboard'],
  ['VerifyEmailRequired', 'Sign in again', VerifyEmailRequired, '/login/loginname'],
] as const)('%s keeps the mount when choosing %s', (_name, button, Page, target) => {
  const hrefs: string[] = [];
  sessionStorage.setItem('pending_auth_request', 'V2_1');
  vi.stubGlobal('location', { ...window.location, set href(value: string) { hrefs.push(value); } });
  const router = createMemoryRouter([{ path: '/login', element: <Page /> }], {
    basename: '/stack',
    initialEntries: ['/stack/login'],
  });
  render(<RouterProvider router={router} />);

  fireEvent.click(screen.getByRole('button', { name: button }));
  expect(hrefs).toEqual([`/stack${target}`]);
});
