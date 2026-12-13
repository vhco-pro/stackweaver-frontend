// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// Pins the plan and apply viewers' action filter: the shared Select, "Filter by action" meaning
// every action (null), and each action passing its own value.

import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ActionFilterSelect } from './ActionFilterSelect';

describe('ActionFilterSelect', () => {
  it('shows every action when unset and passes the chosen action', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ActionFilterSelect id="plan-action-filter" value={null} onChange={onChange} />);
    const trigger = screen.getByRole('combobox', { name: 'Filter by action' });
    expect(trigger).toHaveTextContent('Filter by action');

    await user.click(trigger);
    await user.click(await screen.findByRole('option', { name: 'Replace' }));
    expect(onChange).toHaveBeenLastCalledWith('replace');
  });

  it('clears the filter with null', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ActionFilterSelect id="apply-action-filter" value="delete" onChange={onChange} />);
    await user.click(screen.getByRole('combobox', { name: 'Filter by action' }));
    await user.click(await screen.findByRole('option', { name: 'Filter by action' }));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });
});
