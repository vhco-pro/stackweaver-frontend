// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Pins the remote drain (#933, D11): the Drain action confirms before calling the drain endpoint,
// and a runner whose drain was requested shows the draining badge with the action disabled.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { runnersApi, type Runner } from '@/api/client';
import { toast } from '@/lib/toast';
import RunnerDetail from './RunnerDetail';

vi.mock('@/api/client', () => ({
  runnersApi: {
    get: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    drain: vi.fn(),
  },
}));

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function runner(overrides: Partial<Runner> = {}): Runner {
  return {
    id: 'runner-1',
    name: 'edge-launcher',
    labels: [],
    status: 'online',
    runner_type: 'tofu',
    description: '',
    last_heartbeat_at: null,
    current_jobs: 0,
    max_concurrent_jobs: 2,
    drain_requested_at: null,
    ...overrides,
  } as unknown as Runner;
}

function renderPage(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/settings/runners/runner-1']}>
        <Routes>
          <Route path="/app/:orgName/settings/runners/:runnerId" element={<RunnerDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('RunnerDetail edit form', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('retries a launcher read after an unavailable response', async () => {
    vi.mocked(runnersApi.get).mockRejectedValueOnce(Object.assign(new Error('Unavailable'), { status: 503 }))
      .mockResolvedValue(runner());
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load launcher');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'edge-launcher' })).toBeVisible();
  });

  it('calculates success from completed and failed jobs', async () => {
    const jobs = ['completed', 'completed', 'completed', 'failed', 'running', 'canceled'];
    vi.mocked(runnersApi.get).mockResolvedValue(runner({
      recent_jobs: jobs.map((status, index) => ({ id: `job-${index}`, job_id: `run-${index}`, job_type: 'tofu', status, duration_ms: 0 })),
    } as never));
    renderPage();
    expect(within((await screen.findByText('Success Rate')).parentElement!).getByText('75%')).toBeInTheDocument();
  });

  it('uses the saved description and labels when the page mounts from fresh cache', async () => {
    const saved = runner({ description: 'Edge workloads', labels: ['edge', 'tofu'] });
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    client.setQueryData(['runner', saved.id], saved);
    const user = userEvent.setup();
    renderPage(client);

    await user.click(screen.getByRole('button', { name: /^Edit$/ }));
    const edit = within(screen.getByRole('dialog', { name: 'Edit launcher' }));
    expect(edit.getByLabelText('Description')).toHaveValue('Edge workloads');
    expect(edit.getByLabelText('Labels')).toHaveValue('edge, tofu');
    expect(runnersApi.get).not.toHaveBeenCalled();
  });

  it('keeps unsaved changes during a refresh and starts a fresh draft after Cancel', async () => {
    vi.mocked(runnersApi.get)
      .mockResolvedValueOnce(runner({ description: 'Edge workloads', labels: ['edge'] }))
      .mockResolvedValueOnce(runner({ description: 'Updated on server', labels: ['refreshed'] }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const user = userEvent.setup();
    renderPage(client);

    await user.click(await screen.findByRole('button', { name: /^Edit$/ }));
    const edit = within(screen.getByRole('dialog', { name: 'Edit launcher' }));
    const description = edit.getByLabelText('Description');
    await user.clear(description);
    await user.type(description, 'My draft');
    await act(async () => { await client.refetchQueries({ queryKey: ['runner', 'runner-1'] }); });
    expect(client.getQueryData(['runner', 'runner-1'])).toMatchObject({ description: 'Updated on server' });
    expect(description).toHaveValue('My draft');
    expect(edit.getByLabelText('Labels')).toHaveValue('edge');

    await user.click(edit.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: /^Edit$/ }));
    const reopened = within(screen.getByRole('dialog', { name: 'Edit launcher' }));
    expect(reopened.getByLabelText('Description')).toHaveValue('Updated on server');
    expect(reopened.getByLabelText('Labels')).toHaveValue('refreshed');
    expect(runnersApi.update).not.toHaveBeenCalled();
  });

  it('leaves stored labels alone when the operator edits only the description', async () => {
    const labels = ['region, edge', ' tofu '];
    vi.mocked(runnersApi.get).mockResolvedValue(runner({ labels }));
    vi.mocked(runnersApi.update).mockResolvedValue(runner({ description: 'Edge workloads', labels }));
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Edit launcher' }));
    await user.type(dialog.getByLabelText('Description'), 'Edge workloads');
    await user.click(dialog.getByRole('button', { name: 'Save' }));

    expect(runnersApi.update).toHaveBeenCalledWith('runner-1', { description: 'Edge workloads' });
  });

  it('preserves labels added after the dialog opens when the draft only changes spacing', async () => {
    const updatedLabels = ['edge', 'tofu', 'new-label'];
    vi.mocked(runnersApi.get)
      .mockResolvedValueOnce(runner({ labels: ['edge', 'tofu'] }))
      .mockResolvedValue(runner({ labels: updatedLabels }));
    vi.mocked(runnersApi.update).mockResolvedValue(runner({ description: 'Edge workloads', labels: updatedLabels }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const user = userEvent.setup();
    renderPage(client);

    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Edit launcher' }));
    const labels = dialog.getByLabelText('Labels');
    await user.clear(labels);
    await user.type(labels, 'edge,tofu');
    await user.type(dialog.getByLabelText('Description'), 'Edge workloads');
    await act(async () => { await client.refetchQueries({ queryKey: ['runner', 'runner-1'] }); });
    expect(await screen.findByText('new-label')).toBeInTheDocument();
    await user.click(dialog.getByRole('button', { name: 'Save' }));

    expect(runnersApi.update).toHaveBeenCalledWith('runner-1', { description: 'Edge workloads' });
  });

  it('keeps a label somebody else added while the dialog was open', async () => {
    vi.mocked(runnersApi.get)
      .mockResolvedValueOnce(runner({ labels: ['edge'] }))
      .mockResolvedValue(runner({ labels: ['edge', 'theirs'] }));
    vi.mocked(runnersApi.update).mockResolvedValue(runner({}));
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Edit launcher' }));
    await user.clear(dialog.getByLabelText('Labels'));
    await user.type(dialog.getByLabelText('Labels'), 'mine');
    await user.click(dialog.getByRole('button', { name: 'Save' }));

    expect(runnersApi.update).toHaveBeenCalledWith('runner-1', { labels: ['theirs', 'mine'] });
  });
});

describe('RunnerDetail drain', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('confirms, then asks the API to drain the runner', async () => {
    vi.mocked(runnersApi.get).mockResolvedValue(runner());
    vi.mocked(runnersApi.drain).mockResolvedValue(runner({ drain_requested_at: '2026-10-25T12:00:00Z' }));
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: /^drain$/i }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveAccessibleDescription(/stops any jobs still running when the drain grace period ends/i);
    expect(runnersApi.drain).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: /^drain$/i }));
    expect(runnersApi.drain).toHaveBeenCalledWith('runner-1');
    await waitFor(() => { expect(toast.success).toHaveBeenCalledWith('Drain requested'); });
  });

  it('shows a requested drain and disables the action', async () => {
    vi.mocked(runnersApi.get).mockResolvedValue(runner({ drain_requested_at: '2026-10-25T12:00:00Z' }));
    renderPage();

    expect(await screen.findByTestId('runner-draining')).toHaveTextContent('draining');
    expect(screen.getByRole('button', { name: /^drain$/i })).toBeDisabled();
  });
});

// The launcher detail page names its subject with the standard names (one-launcher spec, B5, AC26):
// a launcher, never a runner, and its engines in words rather than the raw runner_type.
describe('RunnerDetail standard names', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('names the launcher, its engines and its dialogs', async () => {
    vi.mocked(runnersApi.get).mockResolvedValue(runner({ runner_type: 'combined', agent_version: '5.110.0' }));
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText('OpenTofu and Ansible')).toBeInTheDocument();
    expect(screen.queryByText('combined')).not.toBeInTheDocument();
    expect(screen.getByText('Jobs this launcher started')).toBeInTheDocument();
    expect(screen.getByText('Launcher version')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Back to Launchers/ })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\brunners?\b/i);

    await user.click(screen.getByRole('button', { name: /^edit$/i }));
    let dialog = await screen.findByRole('dialog', { name: 'Edit launcher' });
    expect(within(dialog).getByText('Update the launcher description and labels')).toBeInTheDocument();
    expect(within(dialog).getByPlaceholderText('Launcher description...')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await user.click(screen.getByRole('button', { name: /^drain$/i }));
    dialog = await screen.findByRole('dialog', { name: 'Drain launcher' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await user.click(screen.getByRole('button', { name: /^delete$/i }));
    dialog = await screen.findByRole('dialog', { name: 'Delete launcher' });
    expect(within(dialog).getByText(/delete the launcher "edge-launcher"/)).toBeInTheDocument();
  });

  it('labels a single-engine launcher by its engine', async () => {
    vi.mocked(runnersApi.get).mockResolvedValue(runner({ runner_type: 'ansible' }));
    renderPage();
    expect(await screen.findByText('Ansible')).toBeInTheDocument();
    expect(screen.queryByText('ansible')).not.toBeInTheDocument();
  });

  it('says the launcher was not found', async () => {
    vi.mocked(runnersApi.get).mockRejectedValue(Object.assign(new Error('not found'), { status: 404 }));
    renderPage();
    expect(await screen.findByText('Launcher not found')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back to Launchers' })).toBeInTheDocument();
  });
});

it('shows how to drain a busy launcher when deletion is refused', async () => {
  const refusal = 'The launcher is running work. Drain it, or wait until its runs, jobs and syncs have finished, then delete it.';
  vi.mocked(runnersApi.get).mockResolvedValue(runner({ runner_type: 'ansible', current_jobs: 1, status: 'busy' }));
  vi.mocked(runnersApi.delete).mockRejectedValueOnce(Object.assign(new Error(refusal), { status: 409 }));
  renderPage();
  const user = userEvent.setup();

  await user.click(await screen.findByRole('button', { name: /^delete$/i }));
  const dialog = await screen.findByRole('dialog', { name: 'Delete launcher' });
  await user.click(within(dialog).getByRole('button', { name: /^delete$/i }));

  expect(runnersApi.delete).toHaveBeenCalledWith('runner-1');
  await waitFor(() => { expect(toast.error).toHaveBeenCalledWith(refusal); });
  expect(screen.getByRole('button', { name: /^drain$/i })).toBeVisible();
});

it('shows the API reason when the launcher disappears while editing', async () => {
  vi.mocked(runnersApi.get).mockResolvedValue(runner());
  vi.mocked(runnersApi.update).mockRejectedValueOnce(Object.assign(new Error('Launcher not found'), { status: 404 }));
  renderPage();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Edit' }));
  const edit = within(screen.getByRole('dialog', { name: 'Edit launcher' }));
  await user.type(edit.getByLabelText('Description'), 'New description');
  await user.click(edit.getByRole('button', { name: 'Save' }));
  await waitFor(() => { expect(toast.error).toHaveBeenCalledWith('Launcher not found'); });
  expect(edit.getByLabelText('Description')).toHaveValue('New description');
});
