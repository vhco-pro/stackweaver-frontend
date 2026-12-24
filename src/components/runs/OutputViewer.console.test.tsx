// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { afterEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RunDisplayPreferencesProvider } from '@/contexts/RunDisplayPreferencesContext';
import { OutputViewer } from './OutputViewer';

afterEach(() => { vi.restoreAllMocks(); });

it('lists data sources without writing to the console', async () => {
  const writes = (['log', 'info', 'debug', 'table', 'dir'] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => undefined));
  const resources = [{ address: 'data.aws_ami.base', mode: 'data', type: 'aws_ami', name: 'base', values: { owner: 'example' } }];
  render(
    <RunDisplayPreferencesProvider>
      <OutputViewer data={{ resource_changes: [], prior_state: { values: { root_module: { resources } } }, planned_values: { root_module: { resources: [] } } }} />
    </RunDisplayPreferencesProvider>,
  );
  await userEvent.click(screen.getByRole('checkbox', { name: /data sources/i }));
  expect((await screen.findAllByText(/aws_ami/)).length).toBeGreaterThan(0);
  for (const write of writes) expect(write).not.toHaveBeenCalled();
});
