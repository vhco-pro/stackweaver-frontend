// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, expect, it, vi } from 'vitest';
import { TemplateNotificationsCard } from './TemplateNotificationsCard';

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('@/api/client', () => ({ apiClient: http }));

const channelsPath = '/organizations/acme/ansible/notification-templates';

beforeEach(() => {
  vi.clearAllMocks();
  http.get.mockResolvedValue({ data: [] });
  http.post.mockResolvedValue({ data: { id: 'n1' } });
});

/** Opens the form for a new channel of the given type and fills in its name and address. */
async function newChannel(type: 'Webhook' | 'Microsoft Teams' | 'Email (SMTP)', address: string) {
  const user = userEvent.setup();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <TemplateNotificationsCard templateId="t1" orgName="acme" canManage attachOpen onAttachOpenChange={() => undefined} />
    </QueryClientProvider>,
  );
  await user.click(await screen.findByRole('button', { name: 'New channel' }));
  if (type !== 'Webhook') {
    await user.click(screen.getByRole('combobox', { name: 'Type' }));
    await user.click(await screen.findByRole('option', { name: type }));
  }
  await user.type(screen.getByLabelText('Name'), 'Operations');
  await user.type(screen.getByLabelText(type === 'Email (SMTP)' ? 'SMTP host' : 'URL'), address);
  return user;
}

/** The attributes of the one channel the form created. */
async function created(): Promise<{ config: Record<string, unknown>; secret?: string }> {
  await waitFor(() => { expect(http.post).toHaveBeenCalledWith(channelsPath, expect.anything()); });
  const [, body] = http.post.mock.calls[0] as [string, { data: { attributes: { config: Record<string, unknown>; secret?: string } } }];
  return body.data.attributes;
}

// The API sends a password only over a TLS connection, so a channel without it never delivers.
it('creates an email channel that uses STARTTLS unless it is turned off', async () => {
  const user = await newChannel('Email (SMTP)', 'smtp.example.com');
  await user.type(screen.getByLabelText('From'), 'stackweaver@example.com');
  await user.type(screen.getByLabelText('To (comma-separated)'), 'ops@example.com');
  expect(screen.getByRole('switch', { name: 'Require STARTTLS' })).toBeChecked();
  await user.click(screen.getByRole('button', { name: 'Create' }));
  expect((await created()).config).toMatchObject({ host: 'smtp.example.com', use_tls: true });
});

it('creates an email channel without STARTTLS for a relay that does not offer it', async () => {
  const user = await newChannel('Email (SMTP)', 'relay.example.com');
  await user.type(screen.getByLabelText('From'), 'stackweaver@example.com');
  await user.type(screen.getByLabelText('To (comma-separated)'), 'ops@example.com');
  await user.click(screen.getByRole('switch', { name: 'Require STARTTLS' }));
  await user.click(screen.getByRole('button', { name: 'Create' }));
  expect((await created()).config).toMatchObject({ host: 'relay.example.com', use_tls: false });
});

// The API sends a webhook's password only together with a username.
it('creates a webhook channel with the username its password belongs to', async () => {
  const user = await newChannel('Webhook', 'https://hooks.example.com/a');
  await user.type(screen.getByLabelText('Username (optional)'), 'ops');
  await user.type(screen.getByLabelText('Password (optional)'), 'hook-password');
  await user.click(screen.getByRole('button', { name: 'Create' }));
  expect(await created()).toMatchObject({ config: { url: 'https://hooks.example.com/a', username: 'ops' }, secret: 'hook-password' });
});

it('refuses a webhook password without a username', async () => {
  const user = await newChannel('Webhook', 'https://hooks.example.com/a');
  await user.type(screen.getByLabelText('Password (optional)'), 'hook-password');
  await user.click(screen.getByRole('button', { name: 'Create' }));
  expect(http.post).not.toHaveBeenCalled();
});

it('asks for no secret on a Microsoft Teams channel, which sends none', async () => {
  await newChannel('Microsoft Teams', 'https://teams.example.com/hook');
  expect(screen.queryByLabelText(/Secret|Password/)).not.toBeInTheDocument();
});
