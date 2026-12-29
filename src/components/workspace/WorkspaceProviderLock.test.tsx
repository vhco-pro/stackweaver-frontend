// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { WorkspaceProviderLock } from './WorkspaceProviderLock';

vi.mock('@/api/runPlacement', () => ({ runImagesApi: {}, identityBindingsApi: {} }));
vi.mock('@/api/client', () => ({ platformSettingsApi: { get: vi.fn() }, workspacesApi: { update: vi.fn() } }));

it.each([true, false])('uses the platform signal and reports the wider level (%s)', enabled => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(['platformSettings'], { deployment: enabled ? { provider_lock_mode_default: 'update' } : {} });
  render(<QueryClientProvider client={client}>
    <WorkspaceProviderLock orgName="acme" workspaceName="infra" effective={{ value: 'readonly', level: 'project' }} onUpdated={vi.fn()} />
  </QueryClientProvider>);
  expect(Boolean(screen.queryByRole('combobox', { name: 'Provider lock file' }))).toBe(enabled);
  expect(Boolean(screen.queryByText(/Read-only.*project/))).toBe(enabled);
});
