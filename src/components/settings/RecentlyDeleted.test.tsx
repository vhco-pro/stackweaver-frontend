// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { deletedResourcesApi, type DeletedResource } from '@/api/client';
import { RecentlyDeleted } from './RecentlyDeleted';

const project: DeletedResource = {
  type: 'deleted-projects',
  id: 'prj-first',
  attributes: {
    name: 'platform', project: null, 'deleted-at': '2027-01-01T10:00:00Z', 'deleted-by': 'ann@example.com',
    'purge-after': '2027-01-31T10:00:00Z', 'state-version-count': 0, 'current-state-serial': null, 'state-bytes': 0,
    'run-count': 0, 'configuration-version-count': 0, 'workspace-count': 0,
  },
};

describe('RecentlyDeleted', () => {
  // Restoring an organization's first project makes it the default project, which the Projects page
  // reads from the organization settings: a cached copy from before would hide the explanation and the
  // delete actions there.
  it('reads the organization settings again after a project is restored', async () => {
    vi.spyOn(deletedResourcesApi, 'list').mockImplementation(kind => Promise.resolve(kind === 'deleted-projects' ? [project] : []));
    vi.spyOn(deletedResourcesApi, 'restore').mockResolvedValue(undefined);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const user = userEvent.setup();

    render(
      <QueryClientProvider client={client}>
        <RecentlyDeleted orgName="acme" canManageProjects canManageWorkspaces canPurge={false} />
      </QueryClientProvider>,
    );
    await user.click(await screen.findByRole('button', { name: 'Actions for platform' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Restore' }));
    await user.click(await screen.findByRole('button', { name: 'Restore' }));

    await vi.waitFor(() => {
      expect(deletedResourcesApi.restore).toHaveBeenCalledWith('deleted-projects', 'prj-first', {});
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ['orgSettings', 'acme'] });
    });
  });
});
