// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { TemplateAccessCard } from './TemplateAccessCard';
import { TemplateNotificationsCard } from './TemplateNotificationsCard';

const http = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/api/client', () => ({
  apiClient: http,
  projectsApi: { getById: () => Promise.reject(new Error('Project not readable')) },
}));

it.each([
  {
    section: 'Notifications',
    path: '/ansible/job-templates/t1/notifications',
    card: <TemplateNotificationsCard templateId="t1" orgName="acme" canManage={false} />,
    message: 'Could not load attached notifications',
    empty: 'No notifications',
    label: 'Ops webhook',
    row: { id: 'notice-1', attributes: { 'notification-template-name': 'Ops webhook', 'on-success': true } },
  },
  {
    section: 'Access',
    path: '/ansible/job-templates/t1/access',
    card: <TemplateAccessCard templateId="t1" org="acme" projectId="p1" />,
    message: 'Could not load team access',
    empty: 'No team access',
    label: 'Operators',
    row: { id: 'team-1', attributes: { 'team-name': 'Operators', read: true } },
  },
])('shows a retry and retains saved rows on a failed $section read', async ({ path, card, message, empty, label, row }) => {
  const user = userEvent.setup();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const read = vi.fn().mockRejectedValue(new Error('Service unavailable'));
  http.get.mockImplementation((url: string) => {
    if (url === path) return read();
    if (url === '/organizations/acme/ansible/notification-templates') return Promise.resolve({ data: [] });
    throw new Error(`Unexpected read ${url}`);
  });
  render(<QueryClientProvider client={client}>{card}</QueryClientProvider>);

  expect(await screen.findByRole('alert')).toHaveTextContent(message);
  expect(screen.queryByText(empty)).not.toBeInTheDocument();

  read.mockResolvedValueOnce({ data: [row] });
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText(label)).toBeVisible();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();

  await act(async () => { await client.invalidateQueries(); });
  expect(await screen.findByRole('alert')).toHaveTextContent(message);
  expect(screen.getByText(label)).toBeVisible();

  read.mockResolvedValueOnce({ data: [] });
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText(empty)).toBeVisible();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});
