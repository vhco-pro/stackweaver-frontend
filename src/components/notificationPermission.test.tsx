// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.
import { act, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ControlStyleScope } from '@/contexts/ControlStyleContext';
import { NotificationProvider, useNotifications } from '@/contexts/NotificationContext';
import { useActivityNotifications } from '@/hooks/useActivityNotifications';
import { NotificationBell } from '@/components/NotificationBell';

// Browsers allow Notification.requestPermission() only from a user action (Firefox refuses and logs an
// error otherwise), so the SPA asks only when the user opens the notification bell
// (docs/internal/bug-reports/frontend/notification-permission-requested-without-user-action.md).

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'u-1', name: 'Reader' } } }) }));
vi.mock('@/api/client', () => ({
  activitiesApi: { getRecent: vi.fn(() => Promise.resolve({ data: [] })) },
}));
vi.mock('@/pages/Dashboard/useDashboardData', () => ({
  useRecentActivity: () => ({ data: [] }),
}));

const requestPermission = vi.fn(() => Promise.resolve('default' as NotificationPermission));

function stubNotification(permission: NotificationPermission) {
  const Fake = vi.fn() as unknown as typeof Notification & { permission: NotificationPermission };
  Object.assign(Fake, { permission, requestPermission });
  vi.stubGlobal('Notification', Fake);
}

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <MemoryRouter>
      <QueryClientProvider client={client}>
        {/* Classic keeps the in-app activity list these tests read; Modern raises the shared toast
            (contexts/NotificationContext.test.tsx). */}
        <ControlStyleScope style="classic">
          <NotificationProvider>{children}</NotificationProvider>
        </ControlStyleScope>
      </QueryClientProvider>
    </MemoryRouter>
  );
}

beforeEach(() => {
  requestPermission.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('notification permission', () => {
  it('is not requested when the activity hook mounts', () => {
    stubNotification('default');
    renderHook(() => { useActivityNotifications(true); }, { wrapper });
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it('is not requested when a toast is raised', () => {
    stubNotification('default');
    const { result } = renderHook(() => useNotifications(), { wrapper });
    act(() => { result.current.showNotification('Workspace created', 'web', 'info', 0); });
    expect(requestPermission).not.toHaveBeenCalled();
    expect(result.current.notifications).toHaveLength(1);
  });

  it('is requested when the user opens the bell while it is undecided', async () => {
    stubNotification('default');
    render(<NotificationBell />, { wrapper });
    await userEvent.click(screen.getByRole('button'));
    expect(requestPermission).toHaveBeenCalledTimes(1);
  });

  it.each(['granted', 'denied'] as const)('is not requested again when it is %s', async (permission) => {
    stubNotification(permission);
    render(<NotificationBell />, { wrapper });
    await userEvent.click(screen.getByRole('button'));
    expect(requestPermission).not.toHaveBeenCalled();
  });
});
