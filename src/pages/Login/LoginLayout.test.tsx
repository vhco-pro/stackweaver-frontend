// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { getBrandingSettings } from '@/api/auth-client';
import { useTheme } from '@/contexts/ThemeContext';
import LoginLayout from './LoginLayout';

vi.mock('@/api/auth-client', () => ({ getBrandingSettings: vi.fn() }));
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: vi.fn() }));

it('uses dark login branding when System resolves to Dark', async () => {
  vi.mocked(useTheme).mockReturnValue({ theme: 'system', resolvedTheme: 'dark', setTheme: vi.fn() });
  vi.mocked(getBrandingSettings).mockResolvedValue({
    lightTheme: { logoUrl: '/light-logo.png' },
    darkTheme: { logoUrl: '/dark-logo.png' },
  });

  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <LoginLayout>Sign in</LoginLayout>
    </QueryClientProvider>,
  );

  await waitFor(() => expect(screen.getByRole('img', { name: 'Stackweaver' })).toHaveAttribute('src', '/dark-logo.png'));
  expect(container.firstElementChild).toHaveClass('dark');
});
