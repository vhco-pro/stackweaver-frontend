// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The fetch stub answers the settings routes with JSON:API documents (the `two-factor`
// resource, the `mfa-devices` and `sessions` collections, 204 to the disable), so the page
// reads them through the real API client.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { stubJsonApiFetch, requestsTo, type Routes, type SentRequest } from '@/test/jsonapi-fetch';
import Security from './Security';


vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({}),
}));

const emptyPage = {
  pagination: { 'current-page': 1, 'page-size': 0, 'prev-page': null, 'next-page': null, 'total-pages': 1, 'total-count': 0 },
};

function twoFactorDocument(enabled: boolean) {
  return { data: { id: 'u1', type: 'two-factor', attributes: { enabled } } };
}

const STATUS = 'GET /settings/2fa/status';
const DEVICES = 'GET /settings/mfa-devices';
const SESSIONS = 'GET /settings/sessions';
const DISABLE = 'DELETE /settings/2fa';

function routes(twoFactorEnabled: boolean): Routes {
  return {
    [STATUS]: { body: twoFactorDocument(twoFactorEnabled) },
    [DEVICES]: { body: { data: [], meta: emptyPage } },
    [SESSIONS]: { body: { data: [], meta: emptyPage } },
    [DISABLE]: { status: 204 },
  };
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter><Security /></MemoryRouter></QueryClientProvider>);
}

describe('Security', () => {
  let sent: () => SentRequest[];

  beforeEach(() => {
    sent = stubJsonApiFetch(routes(false));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads the security settings and renders the page', async () => {
    renderPage();

    expect(await screen.findByRole('heading', { name: /security/i })).toBeInTheDocument();
    await waitFor(() => {
      expect(requestsTo(sent(), STATUS)).toHaveLength(1);
      expect(requestsTo(sent(), DEVICES)).toHaveLength(1);
      expect(requestsTo(sent(), SESSIONS)).toHaveLength(1);
    });
  });

  // Clicking this toggle starts the setup flow or asks to disable, so its state changes only
  // once the server agrees. What is pinned here is its name and that it reflects the status.
  it('reports both failed security reads and retries them independently', async () => {
    const responses = routes(true);
    let unavailable = true;
    stubJsonApiFetch({
      ...responses,
      [STATUS]: () => unavailable ? { status: 503 } : { body: twoFactorDocument(true) },
      [DEVICES]: () => unavailable ? { status: 503 } : { body: { data: [], meta: emptyPage } },
    });
    const user = userEvent.setup();
    renderPage();

    const alerts = await screen.findAllByRole('alert');
    expect(alerts).toHaveLength(2);
    expect(alerts[0]).toHaveTextContent('Could not load two-factor status');
    expect(alerts[1]).toHaveTextContent('Could not load MFA devices');
    expect(screen.queryByRole('switch', { name: 'Two-Factor Authentication' })).not.toBeInTheDocument();
    expect(screen.queryByText('No MFA devices configured')).not.toBeInTheDocument();

    unavailable = false;
    await user.click(within(alerts[0]).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('switch', { name: 'Two-Factor Authentication' })).toHaveAttribute('aria-checked', 'true');
    await user.click(within(alerts[1]).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No MFA devices configured')).toBeInTheDocument();
  });

  it('names the two-factor toggle and reflects the loaded status', async () => {
    renderPage();

    expect(await screen.findByRole('switch', { name: 'Two-Factor Authentication' })).toHaveAttribute('aria-checked', 'false');
  });

  it('turns the two-factor toggle off only after the disable dialog is confirmed', async () => {
    sent = stubJsonApiFetch(routes(true));
    const user = userEvent.setup();
    renderPage();

    const toggle = await screen.findByRole('switch', { name: 'Two-Factor Authentication' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');

    await user.click(toggle);

    const dialog = await screen.findByRole('dialog');
    expect(requestsTo(sent(), DISABLE)).toHaveLength(0);
    expect(toggle).toHaveAttribute('aria-checked', 'true');

    await user.click(within(dialog).getByRole('button', { name: 'Disable 2FA' }));

    await waitFor(() => {
      expect(screen.getByRole('switch', { name: 'Two-Factor Authentication' })).toHaveAttribute('aria-checked', 'false');
    });
    expect(requestsTo(sent(), DISABLE)).toHaveLength(1);
  });
});
