// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, expect, it, vi } from 'vitest';
import { preparationApi, type Preparation } from '@/api/client';
import { PreparePhase } from './PreparePhase';

vi.mock('@/api/client', () => ({ preparationApi: { get: vi.fn(), output: vi.fn(), tools: vi.fn() } }));

const done: Preparation = {
  id: 'prep-1', tool: 'cdk-terrain', command: 'npm ci && npx cdktn synth', image: 'node:26-alpine', status: 'completed',
  errorMessage: '', startedAt: '2026-12-29T10:00:00Z', finishedAt: '2026-12-29T10:00:12Z',
};

function show(runSettled = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><PreparePhase preparationId="prep-1" runSettled={runSettled} /></QueryClientProvider>);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(preparationApi.tools).mockResolvedValue([{ id: 'cdk-terrain', name: 'CDK Terrain', needsOwnSettings: false }]);
  vi.mocked(preparationApi.output).mockResolvedValue('added 214 packages');
});

it('is closed when it succeeded, and opens to the log and what ran', async () => {
  vi.mocked(preparationApi.get).mockResolvedValue(done);
  show(true);
  const heading = await screen.findByRole('heading', { name: 'Prepared' });
  expect(await screen.findByText('12 s', { exact: false })).toBeInTheDocument();
  expect(screen.queryByText('added 214 packages')).not.toBeInTheDocument();
  await userEvent.click(heading);
  expect(await screen.findByText('added 214 packages')).toBeInTheDocument();
  expect(screen.getByText('npm ci && npx cdktn synth')).toBeInTheDocument();
  expect(screen.getByText('node:26-alpine')).toBeInTheDocument();
});

it('shows the log while it runs', async () => {
  vi.mocked(preparationApi.get).mockResolvedValue({ ...done, status: 'running', finishedAt: undefined });
  show();
  expect(await screen.findByRole('heading', { name: 'Preparing' })).toBeInTheDocument();
  expect(await screen.findByText('added 214 packages')).toBeInTheDocument();
});

it.each(['Another tool that generates OpenTofu', 'My OpenTofu generator'])('shows the custom tool name from the API (%s)', async (name) => {
  vi.mocked(preparationApi.tools).mockResolvedValue([{ id: 'custom', name, needsOwnSettings: true }]);
  vi.mocked(preparationApi.get).mockResolvedValue({ ...done, tool: 'custom' });
  show(true);
  expect(await screen.findByText(name)).toBeInTheDocument();
});

it('shows the diagnostics notice when the failed preparation log is withheld', async () => {
  const notice = 'Execution failed. Private diagnostics are available to authorized readers.';
  const preparation = { ...done, status: 'failed' as const, errorMessage: notice, outputWithheld: true };
  vi.mocked(preparationApi.get).mockResolvedValue(preparation);
  vi.mocked(preparationApi.output).mockResolvedValue('');
  show(true);

  expect(await screen.findByRole('alert')).toHaveTextContent(notice);
  expect(preparationApi.output).not.toHaveBeenCalled();
  expect(screen.queryByText('The command wrote no output.')).not.toBeInTheDocument();
});

it('explains why output is withheld for a successful preparation', async () => {
  const preparation = { ...done, outputWithheld: true };
  vi.mocked(preparationApi.get).mockResolvedValue(preparation);
  vi.mocked(preparationApi.output).mockResolvedValue('');
  show(true);

  await userEvent.click(await screen.findByRole('heading', { name: 'Prepared' }));
  expect(await screen.findByText('Preparation output is available to readers with full state access.')).toBeVisible();
  expect(preparationApi.output).not.toHaveBeenCalled();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('reads as cancelled when its run ended first', async () => {
  vi.mocked(preparationApi.get).mockResolvedValue({ ...done, status: 'pending', startedAt: undefined, finishedAt: undefined });
  show(true);
  expect(await screen.findByRole('heading', { name: 'Prepare cancelled' })).toBeInTheDocument();
});

it('offers a retry when it cannot be read', async () => {
  vi.mocked(preparationApi.get).mockRejectedValueOnce(new Error('Service unavailable')).mockResolvedValue(done);
  show(true);
  expect(await screen.findByRole('alert')).toHaveTextContent('Service unavailable');
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('heading', { name: 'Prepared' })).toBeInTheDocument();
});
