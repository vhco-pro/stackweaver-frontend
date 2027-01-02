// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { toast } from '@/lib/toast';
import { WorkspaceNotifications } from './WorkspaceNotifications';

vi.mock('@/lib/toast', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it('shows a failed notification list read and reloads the list on retry', async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(Response.json({ errors: [{ detail: 'Could not list notifications' }] }, { status: 500 }))
    .mockResolvedValueOnce(Response.json({ data: [{
      id: 'nc-1', type: 'notification-configurations',
      attributes: { name: 'Webhook', url: 'https://example.test/hook', enabled: true, 'destination-type': 'generic', triggers: ['run:completed'] },
    }] }));
  vi.stubGlobal('fetch', fetchMock);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <WorkspaceNotifications id="ws-1" />
    </QueryClientProvider>,
  );

  expect(await screen.findByText('Could not load notifications')).toBeInTheDocument();
  expect(screen.queryByText(/No notifications yet/)).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Webhook')).toBeInTheDocument();
});

it('shows a disable conflict and reloads the enabled notification at its current URL', async () => {
  const previousURL = 'https://example.test/old';
  const currentURL = 'https://example.test/new';
  const detail = 'Another request changed these settings at the same moment. This request saved no changes. Read the current settings before retrying.';
  let url = previousURL;
  const fetchMock = vi.fn((_input: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      url = currentURL;
      return Promise.resolve(Response.json({ errors: [{ code: 'edit_conflict', detail }] }, { status: 409 }));
    }
    return Promise.resolve(Response.json({ data: [{
      id: 'nc-1', type: 'notification-configurations',
      attributes: { name: 'Webhook', url, enabled: true, 'destination-type': 'generic', triggers: ['run:completed'] },
    }] }));
  });
  vi.stubGlobal('fetch', fetchMock);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <WorkspaceNotifications id="ws-1" />
    </QueryClientProvider>,
  );

  expect(await screen.findByText(previousURL)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Disable' }));

  expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/notification-configurations\/nc-1$/),
    expect.objectContaining({ method: 'PATCH' }));
  await waitFor(() => { expect(toast.error).toHaveBeenCalledWith(detail); });
  expect(await screen.findByText(currentURL)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Disable' })).toBeEnabled();
});

it('shows the error when deleting a notification is refused', async () => {
  const detail = 'You do not have permission to delete this notification.';
  const fetchMock = vi.fn((_input: string, init?: RequestInit) => {
    if (init?.method === 'DELETE') {
      return Promise.resolve(Response.json({ errors: [{ detail }] }, { status: 403 }));
    }
    return Promise.resolve(Response.json({ data: [{
      id: 'nc-1', type: 'notification-configurations',
      attributes: { name: 'Webhook', url: 'https://example.test/hook', enabled: true, 'destination-type': 'generic', triggers: ['run:completed'] },
    }] }));
  });
  vi.stubGlobal('fetch', fetchMock);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <WorkspaceNotifications id="ws-1" />
    </QueryClientProvider>,
  );

  await user.click(await screen.findByRole('button', { name: 'Delete Webhook' }));
  await user.click(screen.getByRole('button', { name: 'Delete' }));
  expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/notification-configurations\/nc-1$/),
    expect.objectContaining({ method: 'DELETE' }));
  await waitFor(() => { expect(toast.error).toHaveBeenCalledWith(detail); });
  expect(toast.success).not.toHaveBeenCalled();
  expect(screen.getByText('Webhook')).toBeInTheDocument();
});

it.each(['workspaces', 'projects'] as const)('creates, reloads, edits and tests run email for %s', async (scope) => {
  const resource = {
    id: 'nc-email', type: 'notification-configurations',
    attributes: {
      name: 'On call', enabled: true, 'destination-type': 'email', triggers: ['run:completed', 'run:errored'],
      'email-addresses': ['first@example.test'],
    },
  };
  let saved = false;
  let relayAvailable = true;
  const fetchMock = vi.fn((input: string, init?: RequestInit) => {
    if (input.endsWith('/actions/verify')) {
      if (!relayAvailable) {
        return Promise.resolve(Response.json({ errors: [{ detail: 'SMTP relay did not accept the message' }] }, { status: 502 }));
      }
      return Promise.resolve(Response.json({ data: resource }));
    }
    if (init?.method === 'POST' || init?.method === 'PATCH') {
      saved = true;
      if (init.method === 'PATCH') {
        resource.attributes['email-addresses'] = ['second@example.test'];
      }
      return Promise.resolve(Response.json({ data: resource }));
    }
    return Promise.resolve(Response.json({ data: saved ? [resource] : [] }));
  });
  vi.stubGlobal('fetch', fetchMock);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <WorkspaceNotifications scope={scope} id="scope-1" />
    </QueryClientProvider>,
  );

  await user.click(screen.getByRole('button', { name: 'Add notification' }));
  expect(screen.getByLabelText('URL')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled();
  await user.type(screen.getByRole('textbox', { name: 'Name' }), 'On call');
  expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled();
  await user.click(screen.getByRole('combobox', { name: 'Destination' }));
  await user.keyboard('{End}{Enter}');
  expect(screen.queryByLabelText('URL')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('HMAC token (optional)')).not.toBeInTheDocument();
  await user.type(screen.getByRole('textbox', { name: 'Recipients' }), 'first@example.test');
  await user.click(screen.getByRole('button', { name: 'Create' }));
  const create = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
  expect(create?.[0]).toMatch(new RegExp(`/${scope}/scope-1/notification-configurations$`));
  expect(create?.[1]?.body).toContain('"email-addresses":["first@example.test"]');
  expect(create?.[1]?.body).not.toContain('"url"');

  expect(await screen.findByText('first@example.test')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Edit recipients for On call' }));
  const input = screen.getByRole('textbox', { name: 'Recipients' });
  expect(input).toHaveValue('first@example.test');
  await user.clear(input);
  await user.type(input, 'second@example.test');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH');
  expect(patch?.[1]?.body).toContain('"email-addresses":["second@example.test"]');

  expect(await screen.findByText('second@example.test')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Send test for On call' }));
  await waitFor(() => { expect(toast.success).toHaveBeenCalledWith('Test notification sent'); });
  expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/nc-email\/actions\/verify$/),
    expect.objectContaining({ method: 'POST' }));
  relayAvailable = false;
  await user.click(screen.getByRole('button', { name: 'Send test for On call' }));
  await waitFor(() => { expect(toast.error).toHaveBeenCalledWith('SMTP relay did not accept the message'); });
});

it('offers only webhook destinations for team subscriptions', async () => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({ data: [] }))));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <WorkspaceNotifications scope="teams" id="team-1" />
    </QueryClientProvider>,
  );
  await user.click(screen.getByRole('button', { name: 'Add notification' }));
  expect(screen.getByLabelText('URL')).toBeInTheDocument();
  await user.click(screen.getByRole('combobox', { name: 'Destination' }));
  expect(await screen.findByRole('option', { name: 'Microsoft Teams' })).toBeInTheDocument();
  expect(screen.queryByRole('option', { name: 'Email' })).not.toBeInTheDocument();
});

it('preserves a saved mailbox with a comma when adding another recipient', async () => {
  const mailbox = '"Ops, On-call" <oncall@example.test>';
  const resource = {
    id: 'nc-email', type: 'notification-configurations',
    attributes: {
      name: 'On call', enabled: true, 'destination-type': 'email',
      'email-addresses': [mailbox], triggers: ['run:errored'],
    },
  };
  const fetchMock = vi.fn((_input: string, init?: RequestInit) =>
    Promise.resolve(Response.json({ data: init?.method === 'PATCH' ? resource : [resource] })),
  );
  vi.stubGlobal('fetch', fetchMock);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <WorkspaceNotifications id="ws-1" />
    </QueryClientProvider>,
  );

  await user.click(await screen.findByRole('button', { name: 'Edit recipients for On call' }));
  const input = screen.getByRole('textbox', { name: 'Recipients' });
  expect(input).toHaveValue(mailbox);
  await user.type(input, '{End}{Enter}backup@example.test');
  await user.click(screen.getByRole('button', { name: 'Save' }));

  const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH');
  expect(patch?.[1]?.body).toContain(JSON.stringify([mailbox, 'backup@example.test']));
});

it('waits for the saved delivery state before letting the user toggle it again', async () => {
  let finishRefresh = () => {};
  const refresh = new Promise<void>(resolve => { finishRefresh = resolve; });
  let refreshing = false;
  const writes: boolean[] = [];
  let enabled = true;
  const config = () => ({
    id: 'nc-1', type: 'notification-configurations',
    attributes: { name: 'Webhook', url: 'https://example.test/hook', enabled, 'destination-type': 'generic', triggers: ['run:completed'] },
  });
  vi.stubGlobal('fetch', vi.fn(async (_input: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      if (typeof init.body !== 'string') throw new Error('Expected a JSON body');
      const request = JSON.parse(init.body) as { data: { attributes: { enabled: boolean } } };
      enabled = request.data.attributes.enabled;
      writes.push(enabled);
      return Response.json({ data: config() });
    }
    if (writes.length === 1) {
      refreshing = true;
      await refresh;
    }
    return Response.json({ data: [config()] });
  }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <WorkspaceNotifications id="ws-1" />
    </QueryClientProvider>,
  );

  const disable = await screen.findByRole('button', { name: 'Disable' });
  await user.click(disable);
  try {
    await waitFor(() => { expect(refreshing).toBe(true); });
    await user.click(disable);
    expect(writes).toEqual([false]);
  } finally {
    finishRefresh();
  }
  const enable = await screen.findByRole('button', { name: 'Enable' });
  await waitFor(() => { expect(enable).toBeEnabled(); });
  await user.click(enable);
  await screen.findByRole('button', { name: 'Disable' });
  expect(writes).toEqual([false, true]);
});

it('lists the notifications without controls for a reader', async () => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({ data: [{
    id: 'nc-1', type: 'notification-configurations',
    attributes: { name: 'Ops', enabled: true, 'destination-type': 'slack', url: 'https://hooks.example.com', triggers: [] },
  }] }))));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <WorkspaceNotifications scope="teams" id="team-1" canManage={false} />
    </QueryClientProvider>,
  );
  expect(await screen.findByText('Ops')).toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});
