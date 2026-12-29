// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The credentials of a job template (#991, D4): the picker offers every credential the project may use,
// names a custom credential's type, and shows a refusal beside the picker it is about.

import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import { TemplateCredentialsCard } from './TemplateCredentialsCard';

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('@/api/client', () => ({ apiClient: http, projectsApi: {} }));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const credential = (id: string, name: string, type: string, typeName = '', project: string | null = null) => ({
  id, type: 'ansible-credentials', attributes: { name, 'credential-type': type, 'credential-type-name': typeName },
  relationships: { project: { data: project ? { id: project, type: 'projects' } : null } },
});
const attached = [credential('c1', 'prod-token', 'custom', 'My Cloud')];
const pages: Record<string, unknown> = {
  1: { data: [...attached, credential('c2', 'key', 'ssh')], meta: { pagination: { 'next-page': 2 } } },
  2: { data: [credential('c3', 'late-token', 'custom', 'Other Cloud'), credential('c4', 'elsewhere', 'ssh', '', 'p2')], meta: { pagination: { 'next-page': null } } },
};

const renderCard = (canManage = true) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <TemplateCredentialsCard templateId="t1" canManage={canManage} orgName="acme" projectId="p1" />
  </QueryClientProvider>,
);
const pick = async (name: string) => {
  await userEvent.click(await screen.findByRole('combobox', { name: 'Attach a credential' }));
  await userEvent.click(await screen.findByRole('option', { name }));
};

beforeEach(() => {
  vi.resetAllMocks();
  http.get.mockImplementation((path: string) => Promise.resolve(
    path.includes('/job-templates/') ? { data: attached } : pages[path.includes('number%5D=2') ? 2 : 1],
  ));
  http.post.mockResolvedValue({ data: attached[0] });
});

it('names the type of a custom credential, and offers the credentials of every page', async () => {
  renderCard();
  expect(await screen.findByText('My Cloud')).toBeInTheDocument();
  await waitFor(() => { expect(screen.getByRole('combobox')).toBeEnabled(); });
  await userEvent.click(screen.getByRole('combobox'));
  const options = (await screen.findAllByRole('option')).map((option) => option.textContent);
  expect(options).toEqual(['key (ssh)', 'late-token (Other Cloud)']);
});

it('shows a refusal at the picker until another credential is chosen', async () => {
  http.post.mockRejectedValueOnce(new Error('a credential of type "Other Cloud" is already attached (x)'));
  renderCard();
  await pick('late-token (Other Cloud)');
  await userEvent.click(screen.getByRole('button', { name: 'Attach' }));
  await waitFor(() => { expect(screen.getByRole('combobox')).toHaveAccessibleDescription(/already attached/); });
  expect(toast.error).not.toHaveBeenCalled();
  await pick('key (ssh)');
  expect(screen.queryByRole('alert')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Attach' }));
  await waitFor(() => { expect(toast.success).toHaveBeenCalledWith('Credential attached'); });
});

it('says that the credentials could not be loaded, and tries again', async () => {
  const answer = http.get.getMockImplementation()!;
  http.get.mockImplementation((path: string) => (path.includes('/organizations/') ? Promise.reject(new Error('broken')) : answer(path) as unknown));
  renderCard();
  expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded');
  http.get.mockImplementation(answer);
  await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await pick('key (ssh)');
});

it('does not show an empty attachment list when the attached credentials cannot be read', async () => {
  const answer = http.get.getMockImplementation()!;
  http.get.mockImplementation((path: string) => path.includes('/job-templates/')
    ? Promise.reject(new Error('Unavailable')) : answer(path) as unknown);
  renderCard();
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('Could not load attached credentials');
  expect(screen.queryByText('No credentials attached.')).not.toBeInTheDocument();
  expect(screen.queryByRole('combobox', { name: 'Attach a credential' })).not.toBeInTheDocument();

  http.get.mockImplementation(answer);
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('prod-token')).toBeVisible();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('reads no list for someone who may not attach', async () => {
  renderCard(false);
  expect(await screen.findByText('My Cloud')).toBeInTheDocument();
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(http.get).toHaveBeenCalledTimes(1);
});

it('reads the choices again after a refusal, and drops a choice that is gone', async () => {
  const detail = 'credential not found among the credentials of the organization or of project "Operations"';
  http.post.mockRejectedValueOnce(new Error(detail));
  renderCard();
  await pick('late-token (Other Cloud)');
  const answer = http.get.getMockImplementation()!;
  http.get.mockImplementation((path: string) => (path.includes('number%5D=2')
    ? Promise.resolve({ data: [], meta: { pagination: { 'next-page': null } } }) : answer(path) as unknown));
  await userEvent.click(screen.getByRole('button', { name: 'Attach' }));
  await waitFor(() => { expect(screen.getByRole('button', { name: 'Attach' })).toBeDisabled(); });
  await waitFor(() => { expect(screen.getByRole('combobox')).toHaveTextContent('Attach a credential'); });
  expect(screen.getByRole('alert')).toHaveTextContent(detail);
  await userEvent.click(screen.getByRole('combobox'));
  expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual(['key (ssh)']);
});

it('drops a choice that somebody else attached meanwhile', async () => {
  http.post.mockRejectedValueOnce(new Error('a credential of type "Other Cloud" is already attached (late-token)'));
  renderCard();
  await pick('late-token (Other Cloud)');
  const answer = http.get.getMockImplementation()!;
  http.get.mockImplementation((path: string) => (path.includes('/job-templates/')
    ? Promise.resolve({ data: [...attached, credential('c3', 'late-token', 'custom', 'Other Cloud')] }) : answer(path) as unknown));
  await userEvent.click(screen.getByRole('button', { name: 'Attach' }));
  expect(await screen.findByText('Other Cloud')).toBeInTheDocument();
  await waitFor(() => { expect(screen.getByRole('combobox')).toHaveTextContent('Attach a credential'); });
  expect(screen.getByRole('button', { name: 'Attach' })).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent('already attached');
});
