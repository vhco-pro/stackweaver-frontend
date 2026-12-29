// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { Button } from '@/components/ui/button';
import { useHref } from 'react-router-dom';
import LoginLayout from './LoginLayout';

export default function LogoutDone() {
  const signInUrl = useHref('/login/loginname');
  return (
    <LoginLayout title="Signed out" subtitle="You have been signed out successfully">
      <div className="text-center">
        <Button className="w-full" onClick={() => { window.location.href = signInUrl; }}>
          Sign in again
        </Button>
      </div>
    </LoginLayout>
  );
}
