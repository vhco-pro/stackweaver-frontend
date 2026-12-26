// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// A run shows the submodules and Git LFS pointers of its own configuration version (#1628, AC-09).

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configurationVersionsApi } from '@/api/client';
import { ConfigurationContent } from './ConfigurationContent';

vi.mock('@/api/client', () => ({ configurationVersionsApi: { get: vi.fn() } }));

const version = (attributes: Record<string, unknown>) =>
  ({ id: 'cv-1', type: 'configuration-versions', attributes: { status: 'uploaded', ...attributes } });

function renderContent(id: string | undefined = 'cv-1') {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ConfigurationContent configurationVersionId={id} />
    </QueryClientProvider>,
  );
}

beforeEach(() => { vi.mocked(configurationVersionsApi.get).mockReset(); });

describe('ConfigurationContent', () => {
  it('opens the list from a chip that counts the submodules', async () => {
    vi.mocked(configurationVersionsApi.get).mockResolvedValue(version({
      submodules: [{ path: 'modules/shared', repository: 'github.com/acme/shared', commit: 'a'.repeat(40) }],
      'lfs-pointer-count': 2,
    }));
    renderContent();

    await userEvent.setup().click(await screen.findByRole('button', { name: 'Configuration: 1 submodule, 2 Git LFS pointers' }));
    expect(configurationVersionsApi.get).toHaveBeenCalledWith('cv-1');
    expect(screen.getByText('Submodules: 1')).toBeInTheDocument();
    expect(screen.getByText('modules/shared')).toBeInTheDocument();
    expect(screen.getByText('github.com/acme/shared')).toBeInTheDocument();
    expect(screen.getByText(/^2 files are Git LFS pointers\./)).toBeInTheDocument();
  });

  it.each([
    ['an API that does not report it', {}],
    ['a configuration without either', { 'lfs-pointer-count': 0 }],
  ])('shows nothing for %s', async (_, members) => {
    vi.mocked(configurationVersionsApi.get).mockResolvedValue(version(members));
    renderContent();

    await waitFor(() => { expect(configurationVersionsApi.get).toHaveBeenCalled(); });
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('reads nothing for a run without a configuration version', () => {
    renderContent('');

    expect(configurationVersionsApi.get).not.toHaveBeenCalled();
  });
});
