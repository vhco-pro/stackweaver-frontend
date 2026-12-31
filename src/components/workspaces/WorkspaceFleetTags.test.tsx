// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { projectsApi, workspacesApi } from '@/api/client';
import { ProjectTags } from '@/components/project/ProjectTags';
import { WorkspaceTags } from '@/components/workspace/WorkspaceTags';

vi.mock('@/api/client', () => ({
  projectsApi: { getTags: vi.fn(), setTags: vi.fn() },
  workspacesApi: { getTags: vi.fn(), getEffectiveTags: vi.fn(), setTags: vi.fn() },
}));

it.each(['project', 'workspace'])('invalidates fleet pages and tag values after editing a %s tag', async scope => {
  vi.mocked(projectsApi.getTags).mockResolvedValue([]);
  vi.mocked(workspacesApi.getTags).mockResolvedValue([]);
  vi.mocked(workspacesApi.getEffectiveTags).mockResolvedValue([]);
  vi.mocked(projectsApi.setTags).mockResolvedValue(undefined);
  vi.mocked(workspacesApi.setTags).mockResolvedValue([{ key: 'env', value: '' }]);

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const filtered = ['workspaces', 'acme', 'fleet', 'errored', 2];
  const project = ['workspaces', 'acme', 'project', 'prj-1', 1];
  const values = ['workspaces', 'acme', 'tag-values', 'env'];
  const otherOrg = ['workspaces', 'other', 'tag-values', 'env'];
  for (const key of [filtered, project, values, otherOrg]) client.setQueryData(key, []);
  render(
    <QueryClientProvider client={client}>
      {scope === 'project'
        ? <ProjectTags projectId="prj-1" orgName="acme" />
        : <WorkspaceTags workspaceId="ws-1" orgName="acme" />}
    </QueryClientProvider>,
  );
  fireEvent.change(await screen.findByRole('textbox', { name: 'Tag key' }), { target: { value: 'env' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
  await waitFor(() => {
    expect(client.getQueryState(filtered)?.isInvalidated).toBe(true);
    expect(client.getQueryState(project)?.isInvalidated).toBe(true);
    expect(client.getQueryState(values)?.isInvalidated).toBe(true);
    expect(client.getQueryState(otherOrg)?.isInvalidated).toBe(false);
  });
});
