// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, expect, it, vi } from 'vitest';
import { preparationApi } from '@/api/client';
import { WorkspacePreparation } from './WorkspacePreparation';

vi.mock('@/api/client', () => ({ preparationApi: { settings: vi.fn(), tools: vi.fn(), update: vi.fn() } }));
vi.mock('@/api/runPlacement', () => ({
  runImagesApi: { list: vi.fn(() => Promise.resolve([{ id: 'ri-1', name: 'platform-tools', kind: 'tofu' }])) },
  identityBindingsApi: {},
}));

const none = { tool: '', directory: '', command: '', runImageId: '', resolvedCommand: '', resolvedImage: '', language: '' };
const terrain = { ...none, tool: 'cdk-terrain', directory: 'infra', resolvedCommand: 'npm ci && npx cdktn synth', resolvedImage: 'node:26-alpine', language: 'typescript' };
const tools = [
  { id: 'cdk-terrain', name: 'CDK Terrain', needsOwnSettings: false },
  { id: 'custom', name: 'Another tool that generates OpenTofu', needsOwnSettings: true },
];

function show(canEdit = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>
    <WorkspacePreparation orgName="acme" workspaceId="ws-1" canEdit={canEdit} />
  </QueryClientProvider>);
}

beforeEach(() => {
  vi.mocked(preparationApi.tools).mockReset().mockResolvedValue(tools);
  vi.mocked(preparationApi.settings).mockReset().mockResolvedValue(none);
  vi.mocked(preparationApi.update).mockReset().mockResolvedValue(terrain);
});

it('says while it loads, then that the files run as they are', async () => {
  show();
  expect(screen.getByRole('status', { name: 'Loading the generator tool' })).toBeInTheDocument();
  expect(await screen.findByText('OpenTofu configuration')).toBeInTheDocument();
});

it('shows the tool with what the last preparation ran, without an edit control for a reader', async () => {
  vi.mocked(preparationApi.settings).mockResolvedValue(terrain);
  show(false);
  expect(await screen.findByText('CDK Terrain')).toBeInTheDocument();
  for (const value of ['infra', 'npm ci && npx cdktn synth', 'node:26-alpine']) expect(screen.getByText(value)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /edit/i })).not.toBeInTheDocument();
});

it('offers a retry when it cannot read the settings', async () => {
  vi.mocked(preparationApi.settings).mockRejectedValueOnce(new Error('the database is away')).mockResolvedValue(terrain);
  show();
  expect(await screen.findByText('the database is away')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('CDK Terrain')).toBeInTheDocument();
});

it('is absent from an API without generator tools', async () => {
  vi.mocked(preparationApi.settings).mockRejectedValue(Object.assign(new Error('not found'), { status: 404 }));
  show();
  await vi.waitFor(() => { expect(screen.queryByText('Generator tool')).not.toBeInTheDocument(); });
});

it('sets a tool and its directory, and shows the reason of a refusal', async () => {
  const user = userEvent.setup();
  vi.mocked(preparationApi.update).mockRejectedValueOnce(new Error('the prepare directory lies outside the repository'));
  show();
  await user.click(await screen.findByRole('button', { name: 'Edit generator tool' }));
  await user.click(screen.getByRole('combobox', { name: 'Tool' }));
  await user.click(screen.getByRole('option', { name: 'CDK Terrain' }));
  await user.type(screen.getByLabelText('Directory'), 'infra');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('lies outside the repository');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(preparationApi.update).toHaveBeenLastCalledWith('ws-1', { tool: 'cdk-terrain', directory: 'infra', command: '', runImageId: '' });
  await vi.waitFor(() => { expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); });
});

it.each([tools[1].name, 'My OpenTofu generator'])('uses the API name in the picker and requires settings for %s', async (name) => {
  vi.mocked(preparationApi.tools).mockResolvedValue([tools[0], { ...tools[1], name }]);
  const user = userEvent.setup();
  show();
  await user.click(await screen.findByRole('button', { name: 'Edit generator tool' }));
  await user.click(screen.getByRole('combobox', { name: 'Tool' }));
  await user.click(screen.getByRole('option', { name }));
  await user.type(screen.getByLabelText('Command'), 'make synth');
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  await user.click(screen.getByRole('combobox', { name: 'Image' }));
  await user.click(screen.getByRole('option', { name: 'platform-tools' }));
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
});

it('removes the tool', async () => {
  const user = userEvent.setup();
  vi.mocked(preparationApi.settings).mockResolvedValue(terrain);
  show();
  await user.click(await screen.findByRole('button', { name: 'Edit generator tool' }));
  await user.click(screen.getByRole('combobox', { name: 'Tool' }));
  await user.click(screen.getByRole('option', { name: 'OpenTofu configuration' }));
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(preparationApi.update).toHaveBeenLastCalledWith('ws-1', { tool: '', directory: '', command: '', runImageId: '' });
});
