// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { TemplateAccessCard } from './TemplateAccessCard';
import { TemplateNotificationsCard } from './TemplateNotificationsCard';

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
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

async function openEmailChannelForm(recipients: string) {
  const user = userEvent.setup();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  http.get.mockResolvedValue({ data: [] });
  http.post.mockReset().mockResolvedValue({ data: { id: 'ops-channel' } });
  render(
    <QueryClientProvider client={client}>
      <TemplateNotificationsCard templateId="t1" orgName="acme" canManage attachOpen />
    </QueryClientProvider>,
  );
  await user.click(screen.getByRole('button', { name: 'New channel' }));
  await user.click(screen.getByRole('combobox', { name: 'Type' }));
  await user.keyboard('{End}{Enter}');
  await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Ops');
  await user.type(screen.getByRole('textbox', { name: 'SMTP host' }), 'smtp.example.test');
  await user.type(screen.getByRole('textbox', { name: 'From' }), 'sender@example.test');
  await user.type(screen.getByRole('textbox', { name: 'To (comma-separated)' }), recipients);
  return user;
}

it('saves STARTTLS for the channel used by the Test action', async () => {
  const user = await openEmailChannelForm('ops@example.test');
  expect(screen.getByRole('switch', { name: 'Require STARTTLS' })).toBeChecked();
  await user.click(screen.getByRole('button', { name: 'Create' }));
  expect(http.post).toHaveBeenCalledWith('/organizations/acme/ansible/notification-templates', {
    data: expect.objectContaining({
      attributes: expect.objectContaining({
        config: expect.objectContaining({ use_tls: true }),
      }),
    }),
  });
  await user.click(await screen.findByRole('button', { name: 'Test' }));
  expect(http.post).toHaveBeenCalledWith('/ansible/notification-templates/ops-channel/test', {});
});

it('explains what leaving STARTTLS off means for an authenticated relay', async () => {
  const user = await openEmailChannelForm('ops@example.test');
  await user.type(screen.getByRole('textbox', { name: 'SMTP username (optional)' }), 'mailer');
  await user.type(screen.getByLabelText('SMTP password (optional)'), 'relay-password');
  const startTLS = screen.getByRole('switch', { name: 'Require STARTTLS' });
  await user.click(startTLS);
  expect(startTLS).not.toBeChecked();
  expect(startTLS).toHaveAccessibleDescription(
    'Required with an SMTP username on a remote relay. When off, SMTP uses an unencrypted connection.',
  );
});

it('saves a mailbox with a quoted comma alongside a second recipient', async () => {
  const mailbox = '"Ops, On-call" <oncall@example.test>';
  const user = await openEmailChannelForm(`${mailbox}, backup@example.test`);
  await user.click(screen.getByRole('button', { name: 'Create' }));
  await waitFor(() => {
    expect(http.post).toHaveBeenCalledWith('/organizations/acme/ansible/notification-templates', {
      data: expect.objectContaining({
        attributes: expect.objectContaining({
          config: expect.objectContaining({ to: [mailbox, 'backup@example.test'] }),
        }),
      }),
    });
  });
});
