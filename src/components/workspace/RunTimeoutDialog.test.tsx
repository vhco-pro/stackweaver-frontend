// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The workspace's run timeout dialog (#1618, AC-11): empty inherits, the API decides the largest
// value, and its refusal shows at the field.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { workspacesApi } from '@/api/client';
import { RunTimeoutDialog } from './RunTimeoutDialog';

vi.mock('@/api/client', () => ({ workspacesApi: { update: vi.fn() } }));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function renderDialog(seconds = 7200) {
  const onSaved = vi.fn();
  const onOpenChange = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RunTimeoutDialog open onOpenChange={onOpenChange} orgName="acme" workspaceName="network" seconds={seconds} onSaved={onSaved} />
    </QueryClientProvider>,
  );
  return { onSaved, onOpenChange, field: screen.getByLabelText('Timeout (hours)') };
}

describe('RunTimeoutDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(workspacesApi.update).mockResolvedValue({} as Awaited<ReturnType<typeof workspacesApi.update>>);
  });

  it('saves 48 hours and shows the API\'s refusal at the field', async () => {
    const user = userEvent.setup();
    const refusal = 'the largest value is 86400 (24 hours)';
    vi.mocked(workspacesApi.update).mockRejectedValueOnce(Object.assign(new Error(refusal), { status: 422, pointer: '/data/attributes/run-timeout' }));
    const { field, onSaved, onOpenChange } = renderDialog();
    expect(field).toHaveValue('2');
    expect(screen.getByText("Empty uses the next level's limit. There is no unlimited.")).toBeInTheDocument();
    await user.clear(field);
    await user.type(field, '48');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => { expect(workspacesApi.update).toHaveBeenCalledWith('acme', 'network', { 'run-timeout': 172800 }); });
    expect(await screen.findByRole('alert')).toHaveTextContent(refusal);
    expect(onSaved).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => { expect(onSaved).toHaveBeenCalled(); });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('refuses text and a negative number itself', async () => {
    const user = userEvent.setup();
    const { field } = renderDialog();
    for (const bad of ['-1', 'abc']) {
      await user.clear(field);
      await user.type(field, bad);
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    }
    expect(workspacesApi.update).not.toHaveBeenCalled();
  });

  it('inherits when the field is empty', async () => {
    const user = userEvent.setup();
    const { field } = renderDialog();
    await user.clear(field);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => { expect(workspacesApi.update).toHaveBeenCalledWith('acme', 'network', { 'run-timeout': 0 }); });
  });

  it('has nothing to save until the timeout changes', async () => {
    const user = userEvent.setup();
    const { field } = renderDialog(172800);
    expect(field).toHaveValue('48');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.type(field, '{Enter}');
    expect(workspacesApi.update).not.toHaveBeenCalled();
    await user.clear(field);
    await user.type(field, '24');
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });
});

it('presents the TFE compatibility text as a note', () => {
  renderDialog();
  expect(screen.getByRole('note')).toHaveTextContent('TFE-compatible clients will ignore this setting.');
});
