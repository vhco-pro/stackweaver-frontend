// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { runTasksApi } from '@/api/client';
import { RunTaskStages } from './RunTaskStages';

vi.mock('@/api/client', () => ({ runTasksApi: { listStagesForRun: vi.fn() } }));

it('returns focus to the task override button when dismissed with Escape', async () => {
  vi.mocked(runTasksApi.listStagesForRun).mockResolvedValue([{
    id: 'stage-1', stage: 'post_plan', status: 'awaiting_override', is_overridable: true,
    can_override: true, created_at: '', results: [],
  }]);
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RunTaskStages runId="run-1" runStatus="post_plan_running" />
    </QueryClientProvider>,
  );
  const opener = await screen.findByRole('button', { name: 'Override and continue' });
  opener.focus();
  await user.keyboard('{Enter}');
  const dialog = screen.getByRole('dialog', { name: 'Override failed tasks' });
  await user.keyboard('{Escape}');
  await waitFor(() => {
    expect(dialog).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });
});
