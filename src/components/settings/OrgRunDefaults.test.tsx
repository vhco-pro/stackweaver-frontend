// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The organization's run timeout field (#1618, AC-11): the API decides the largest value, and its
// refusal shows at the field.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { organizationsApi, platformSettingsApi, type Organization, type PlatformSettings } from '@/api/client';
import { toast } from '@/lib/toast';
import { OrgRunDefaults } from './OrgRunDefaults';

vi.mock('@/api/client', () => ({
  organizationsApi: { update: vi.fn() },
  platformSettingsApi: { get: vi.fn().mockResolvedValue({}) },
}));
vi.mock('@/api/runPlacement', () => ({
  runImagesApi: { list: vi.fn().mockResolvedValue([]) },
  identityBindingsApi: { listOrganization: vi.fn().mockResolvedValue([]) },
}));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const refused = (message: string, attribute: string) => Object.assign(new Error(message), { status: 422, pointer: `/data/attributes/${attribute}` });

const org: Organization = { id: 'acme', name: 'acme', created_at: '', updated_at: '', run_timeout: 3600 };

function renderCard(shown = org) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><OrgRunDefaults orgName="acme" org={shown} /></QueryClientProvider>);
  return screen.getByLabelText('Run timeout (minutes)');
}

describe('OrgRunDefaults run timeout', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('shows provider lock choices only when the platform reports its default', async () => {
    vi.mocked(platformSettingsApi.get).mockResolvedValueOnce({ deployment: { provider_lock_mode_default: 'readonly', cache_size_limit: 1024, run_timeout_default: 7200 } } as PlatformSettings);
    renderCard();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('combobox', { name: 'Provider lock file' }));
    await user.click(await screen.findByRole('option', { name: 'Allow changes' }));
    await user.click(screen.getByRole('button', { name: 'Save run defaults' }));
    expect(organizationsApi.update).toHaveBeenCalledWith('acme', expect.objectContaining({ data: expect.objectContaining({ attributes: expect.objectContaining({ 'provider-lock-mode': 'update' }) }) }));
  });

  it('hides the provider lock file on an older API', async () => {
    renderCard();
    await waitFor(() => { expect(platformSettingsApi.get).toHaveBeenCalled(); });
    expect(screen.queryByRole('combobox', { name: 'Provider lock file' })).toBeNull();
  });

  it('saves a timeout above 24 hours and shows the API\'s refusal at the field', async () => {
    const user = userEvent.setup();
    const refusal = 'the largest value is 86400 (24 hours)';
    vi.mocked(organizationsApi.update).mockRejectedValueOnce(refused(refusal, 'run-timeout')).mockResolvedValueOnce({} as never);
    const field = renderCard();
    expect(screen.getByText("Empty uses the next level's limit. There is no unlimited.")).toBeInTheDocument();
    await user.clear(field);
    await user.type(field, '2880');
    await user.click(screen.getByRole('button', { name: 'Save run defaults' }));
    await waitFor(() => { expect(organizationsApi.update).toHaveBeenCalledTimes(1); });
    expect(vi.mocked(organizationsApi.update).mock.calls[0][1]).toMatchObject({ data: { attributes: { 'run-timeout': 172800 } } });
    expect(await screen.findByTestId('org-run-timeout-error')).toHaveTextContent(refusal);
    expect(toast.error).not.toHaveBeenCalled();
    await user.type(field, '{Backspace}');
    expect(screen.queryByTestId('org-run-timeout-error')).not.toBeInTheDocument();

    await user.type(field, '0');
    await user.click(screen.getByRole('button', { name: 'Save run defaults' }));
    await waitFor(() => { expect(toast.success).toHaveBeenCalledWith('Run defaults saved'); });
    expect(vi.mocked(organizationsApi.update).mock.calls[1][1]).toMatchObject({ data: { attributes: { 'run-timeout': 172800 } } });
    expect(screen.queryByTestId('org-run-timeout-error')).not.toBeInTheDocument();
  });

  it('leaves the timeout out of a save that did not change it', async () => {
    const user = userEvent.setup();
    vi.mocked(organizationsApi.update).mockResolvedValue({} as never);
    renderCard({ ...org, run_timeout: 172800 });
    await user.type(screen.getByLabelText('Cache size limit (GiB)'), '5');
    await user.click(screen.getByRole('button', { name: 'Save run defaults' }));
    await waitFor(() => { expect(organizationsApi.update).toHaveBeenCalledTimes(1); });
    const { attributes } = (vi.mocked(organizationsApi.update).mock.calls[0][1] as { data: { attributes: Record<string, unknown> } }).data;
    expect(attributes).toMatchObject({ 'cache-size-limit': 5 * 1024 ** 3 });
    expect(attributes).not.toHaveProperty('run-timeout');
  });

  it.each([
    ['the default', { run_timeout_default: 7200, run_timeout_max: 86400 }, 'Platform default: 2h'],
    ['the maximum when the default is above it', { run_timeout_default: 172800, run_timeout_max: 86400 }, 'Platform default: 24h (the maximum)'],
    ['the default against an API without a maximum', { run_timeout_default: 172800 }, 'Platform default: 48h'],
  ])('names %s as what an empty field gives', async (_, deployment, placeholder) => {
    vi.mocked(platformSettingsApi.get).mockResolvedValueOnce({ deployment: { cache_size_limit: 1024, ...deployment } } as unknown as PlatformSettings);
    const field = renderCard({ ...org, run_timeout: 0 });
    await waitFor(() => { expect(field).toHaveAttribute('placeholder', placeholder); });
  });

  it('refuses text and a negative number itself', async () => {
    const user = userEvent.setup();
    const field = renderCard();
    for (const bad of ['-10', 'abc']) {
      await user.clear(field);
      await user.type(field, bad);
      expect(screen.getByTestId('org-run-timeout-error')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Save run defaults' })).toBeDisabled();
    }
    expect(organizationsApi.update).not.toHaveBeenCalled();
  });
});

const storedOrg = { id: 'org-1', name: 'acme', created_at: '', updated_at: '', run_timeout: 3600, cache_size_limit: 10_000_000_000 } as Organization;

async function saveStored(edit: (user: ReturnType<typeof userEvent.setup>) => Promise<void>) {
  vi.mocked(organizationsApi.update).mockClear().mockResolvedValue(storedOrg);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <OrgRunDefaults orgName="acme" org={storedOrg} />
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  await edit(user);
  await user.click(screen.getByRole('button', { name: /Save/ }));
  await waitFor(() => { expect(organizationsApi.update).toHaveBeenCalledTimes(1); });
  return (vi.mocked(organizationsApi.update).mock.calls[0][1] as { data: { attributes: Record<string, unknown> } }).data.attributes;
}

it('leaves the cache limit out when only the timeout changed', async () => {
  const attributes = await saveStored(async (user) => {
    await user.clear(screen.getByLabelText('Run timeout (minutes)'));
    await user.type(screen.getByLabelText('Run timeout (minutes)'), '90');
  });
  expect(attributes).toEqual({ 'run-timeout': 5400 });
});

it('sends an edited cache limit alone', async () => {
  expect(await saveStored(async (user) => {
    await user.clear(screen.getByLabelText(/cache/i));
    await user.type(screen.getByLabelText(/cache/i), '5');
  })).toEqual({ 'cache-size-limit': 5 * 1024 ** 3 });
});
