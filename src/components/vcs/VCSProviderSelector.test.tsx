// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { vcsConnectionsApi } from '@/api/client';
import { VCSProviderSelector } from './VCSProviderSelector';

it('gives Connect to a different VCS a 44px minimum height on phones', async () => {
  vi.spyOn(vcsConnectionsApi, 'list').mockResolvedValue([]);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <VCSProviderSelector orgName="acme" onConnectionSelect={vi.fn()} />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  expect(await screen.findByRole('button', { name: 'Connect to a different VCS' })).toHaveClass('max-sm:min-h-11');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('sends router-relative return paths when connecting either provider under a mount', async () => {
  const page = '/stack/app/acme/workspaces?openDialog=true#connection';
  const returnPath = '/app/acme/workspaces?openDialog=true#connection';
  const url = new URL(page, 'https://app.example.test');
  vi.stubGlobal('location', { ...url, href: url.href, pathname: url.pathname, search: url.search });

  vi.spyOn(vcsConnectionsApi, 'list').mockResolvedValue([]);
  const github = vi.spyOn(vcsConnectionsApi, 'initiateInstallationWithRedirect').mockResolvedValue('https://github.example.test/');
  const azure = vi.spyOn(vcsConnectionsApi, 'initiateAzureDevOpsInstallation').mockResolvedValue('https://azure.example.test/');
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter basename="/stack" initialEntries={[page]}>
        <VCSProviderSelector orgName="acme" onConnectionSelect={vi.fn()} />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  await user.click(await screen.findByRole('button', { name: 'Connect Azure DevOps' }));
  await user.type(screen.getByPlaceholderText('e.g. mycompany'), 'contoso');
  await user.click(screen.getByRole('button', { name: 'Authorize with Microsoft' }));
  expect(azure).toHaveBeenCalledWith('acme', 'contoso', returnPath);

  window.location.href = url.href;
  await user.click(screen.getByRole('button', { name: 'Connect GitHub' }));
  expect(github).toHaveBeenCalledWith('acme', url.href, returnPath);
});
