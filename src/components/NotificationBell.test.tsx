// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { NotificationBell } from './NotificationBell';

const activity = (id: string) => ({
  id, type: 'activities', attributes: { action: 'create', resource_type: 'workspace', created_at: '2026-12-31T10:00:00Z' },
});

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ session: { user: { name: 'Reader' } } }) }));
vi.mock('@/api/client', () => ({
  activitiesApi: { getRecent: vi.fn(() => Promise.resolve({ data: [activity('a-3'), activity('a-2'), activity('a-1')] })) },
}));

afterEach(() => { localStorage.clear(); });

it('names the bell and says how much is new until it has been opened', async () => {
  localStorage.setItem('lastSeenActivityId', 'a-1');
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><NotificationBell /></MemoryRouter>
    </QueryClientProvider>,
  );
  await user.click(await screen.findByRole('button', { name: 'Notifications, 2 new' }));
  await user.keyboard('{Escape}');
  expect(await screen.findByRole('button', { name: 'Notifications' })).toBeInTheDocument();
});
