// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vcsConnectionsApi } from '@/api/client';
import { toast } from '@/lib/toast';
import { AzureDevOpsConnectDialog } from './AzureDevOpsConnectDialog';

afterEach(() => { vi.restoreAllMocks(); });

function Host() {
  const [open, setOpen] = useState(true);
  return <>
    <button onClick={() => setOpen(true)}>Open again</button>
    <AzureDevOpsConnectDialog organization="acme" returnPath="/app/acme/settings/vcs-connections" open={open} onOpenChange={setOpen} />
  </>;
}

it('starts the authorization for the typed organization and the page to come back to', async () => {
  const start = vi.spyOn(vcsConnectionsApi, 'initiateAzureDevOpsInstallation').mockResolvedValue('');
  const failed = vi.spyOn(toast, 'error');
  const user = userEvent.setup();
  render(<Host />);

  const authorize = screen.getByRole('button', { name: 'Authorize with Microsoft' });
  expect(authorize).toBeDisabled();
  await user.type(screen.getByLabelText('Azure DevOps Organization Name'), ' contoso {Enter}');

  expect(start).toHaveBeenCalledExactlyOnceWith('acme', 'contoso', '/app/acme/settings/vcs-connections');
  // An answer without an address keeps the dialog usable.
  await waitFor(() => { expect(failed).toHaveBeenCalledWith('Failed to get Azure DevOps authorization URL'); });
  expect(authorize).toBeEnabled();
});

it('shows why the authorization did not start', async () => {
  vi.spyOn(vcsConnectionsApi, 'initiateAzureDevOpsInstallation').mockRejectedValue(new Error('Azure DevOps is not configured'));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const failed = vi.spyOn(toast, 'error');
  const user = userEvent.setup();
  render(<Host />);

  await user.type(screen.getByLabelText('Azure DevOps Organization Name'), 'contoso');
  await user.click(screen.getByRole('button', { name: 'Authorize with Microsoft' }));

  await waitFor(() => { expect(failed).toHaveBeenCalledWith('Azure DevOps is not configured'); });
  expect(screen.getByRole('button', { name: 'Authorize with Microsoft' })).toBeEnabled();
});

it('forgets the typed organization when it is cancelled', async () => {
  const user = userEvent.setup();
  render(<Host />);

  await user.type(screen.getByLabelText('Azure DevOps Organization Name'), 'contoso');
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => { expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); });
  await user.click(screen.getByRole('button', { name: 'Open again' }));

  expect(screen.getByLabelText('Azure DevOps Organization Name')).toHaveValue('');
});
