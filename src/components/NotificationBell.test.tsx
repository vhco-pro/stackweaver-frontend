// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { activitiesApi } from '@/api/client';
import { NotificationBell } from './NotificationBell';

const activity = (id: string) => ({
  id, type: 'activities', attributes: { action: 'create', resource_type: 'workspace', created_at: '2026-12-31T10:00:00Z' },
});

const auth = vi.hoisted(() => ({ session: null as { user: { id: string } } | null }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('@/api/client', () => ({
  activitiesApi: { getRecent: vi.fn(() => Promise.resolve({ data: [activity('a-3'), activity('a-2'), activity('a-1')] })) },
}));

const seenBy = (user: string) => `lastSeenActivityId:${user}`;

beforeEach(() => { auth.session = { user: { id: 'u-1' } }; });
afterEach(() => { localStorage.clear(); });

it('names the bell and says how much is new until it has been opened', async () => {
  localStorage.setItem(seenBy('u-1'), 'a-1');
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

it('clears the count once another tab has shown the activity', async () => {
  localStorage.setItem(seenBy('u-1'), 'a-1');
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><NotificationBell /></MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByRole('button', { name: 'Notifications, 2 new' });
  localStorage.setItem(seenBy('u-1'), 'a-3');
  fireEvent(window, new StorageEvent('storage', { key: seenBy('u-1'), newValue: 'a-3' }));
  expect(await screen.findByRole('button', { name: 'Notifications' })).toBeInTheDocument();
});

it('keeps what each signed-in person has seen and loaded apart', async () => {
  localStorage.setItem(seenBy('u-1'), 'a-3');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const page = () => <QueryClientProvider client={client}><MemoryRouter><NotificationBell /></MemoryRouter></QueryClientProvider>;
  const { rerender } = render(page());
  await screen.findByRole('button', { name: 'Notifications' });

  auth.session = null;
  rerender(page());
  expect(screen.queryByRole('button')).toBeNull();

  vi.mocked(activitiesApi.getRecent).mockResolvedValueOnce({ data: [activity('b-2'), activity('b-1')] });
  auth.session = { user: { id: 'u-2' } };
  rerender(page());
  expect(await screen.findByRole('button', { name: 'Notifications, 2 new' })).toBeInTheDocument();

  fireEvent(window, new StorageEvent('storage', { key: seenBy('u-1'), newValue: 'b-2' }));
  expect(screen.getByRole('button', { name: 'Notifications, 2 new' })).toBeInTheDocument();

  await userEvent.click(screen.getByRole('button'));
  await userEvent.keyboard('{Escape}');
  expect(await screen.findByRole('button', { name: 'Notifications' })).toBeInTheDocument();
  expect(localStorage.getItem(seenBy('u-1'))).toBe('a-3');
});
