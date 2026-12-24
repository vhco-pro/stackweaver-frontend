// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// The connection cards are not form controls, so a form that locks itself while it saves has to tell
// the picker.

import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { useVcsRepoBrowser } from '@/components/ansible/useVcsRepoBrowser';
import { VcsRepoBranchPicker } from './VcsRepoBranchPicker';

it.each([[false, 1], [true, 0]])('with disabled %s, a click on a connection selects it %i time(s)', async (disabled, times) => {
  const selectConnection = vi.fn();
  const browser = {
    connections: [{ id: 'vcs-1', provider: 'github', account_name: 'acme', account_type: 'Organization' }],
    connectionId: '', repositories: [], branches: [], files: [], selectConnection,
  } as unknown as ReturnType<typeof useVcsRepoBrowser>;
  render(<VcsRepoBranchPicker organizationName="acme" browser={browser} disabled={disabled} />);

  await userEvent.click(screen.getByText('Organization'));
  expect(selectConnection).toHaveBeenCalledTimes(times);
});
