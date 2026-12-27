// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ansibleCollectionsApi } from '@/api/ansible';
import Collections from './Collections';

vi.mock('@/api/ansible', () => ({ ansibleCollectionsApi: { listPreInstalled: vi.fn() } }));
vi.mock('@/components/code/YamlViewer', () => ({ YamlViewer: () => null }));

it('retries the collection read without showing an empty registry', async () => {
  vi.mocked(ansibleCollectionsApi.listPreInstalled)
    .mockRejectedValueOnce(new Error('Unavailable'))
    .mockResolvedValueOnce({ data: [{ id: 'cisco.ios', type: 'ansible-collections', attributes: {} }] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter><Collections /></MemoryRouter></QueryClientProvider>);
  const alert = await screen.findByRole('alert');
  expect(screen.queryByText('No collections found')).not.toBeInTheDocument();
  await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('cisco.ios')).toBeVisible();
});
