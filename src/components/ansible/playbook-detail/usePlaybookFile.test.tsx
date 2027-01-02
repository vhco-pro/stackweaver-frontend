// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ansiblePlaybooksApi, type AnsiblePlaybook } from '@/api/ansible';
import { vcsConnectionsApi } from '@/api/client';
import { usePlaybookFile } from './usePlaybookFile';

vi.mock('@/api/ansible', () => ({ ansiblePlaybooksApi: { snapshotFile: vi.fn() } }));
vi.mock('@/api/client', () => ({ vcsConnectionsApi: { getFileContent: vi.fn() } }));

const playbook = {
  id: 'pb-1', cached_commit: 'c0ffee', vcs_connection_id: 'vcs-1', vcs_repository: 'acme/infra', vcs_branch: 'main', playbook_path: 'site.yml',
} as AnsiblePlaybook;

const snapshot = (content: string) => ({ meta: { 'snapshot-file': { path: 'site.yml', commit: 'c0ffee', content, 'size-bytes': content.length } } });
const failure = (status: number, message: string) => Object.assign(new Error(message), { status, errorDocument: true });

function render(initial: AnsiblePlaybook) {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return renderHook(({ pb }) => usePlaybookFile(pb), { wrapper, initialProps: { pb: initial } });
}

beforeEach(() => { vi.resetAllMocks(); });

describe('usePlaybookFile', () => {
  it.each([
    ['repository', { vcs_repository: 'acme/other' }],
    ['connection', { vcs_connection_id: 'vcs-2' }],
  ])('reads the file again when the playbook has another %s, with the same branch and path', async (_part, change) => {
    vi.mocked(ansiblePlaybooksApi.snapshotFile).mockResolvedValueOnce(snapshot('old source'));
    const { result, rerender } = render(playbook);
    await waitFor(() => { expect(result.current.data?.content).toBe('old source'); });

    vi.mocked(ansiblePlaybooksApi.snapshotFile).mockRejectedValue(failure(404, 'The playbook has no published snapshot'));
    vi.mocked(vcsConnectionsApi.getFileContent).mockResolvedValue({ content: 'new source', path: 'site.yml', ref: 'main' });
    rerender({ pb: { ...playbook, ...change } });
    expect(result.current.data?.content).not.toBe('old source');
    await waitFor(() => { expect(result.current.data?.content).toBe('new source'); });
  });

  it('reads the current path with the stored repository ID', async () => {
    vi.mocked(ansiblePlaybooksApi.snapshotFile).mockRejectedValue(failure(404, 'The playbook has no published snapshot'));
    vi.mocked(vcsConnectionsApi.getFileContent).mockResolvedValue({ content: 'new source', path: 'site.yml', ref: 'main' });

    const { result } = render({ ...playbook, vcs_repository_current: 'acme/renamed', vcs_repository_id: '42' });
    await waitFor(() => { expect(result.current.data?.content).toBe('new source'); });
    expect(vcsConnectionsApi.getFileContent).toHaveBeenCalledWith(
      playbook.vcs_connection_id, 'acme', 'renamed', 'site.yml', 'main', '42',
    );
  });

  it('asks a busy API again and does not show the branch head instead', async () => {
    vi.mocked(ansiblePlaybooksApi.snapshotFile)
      .mockRejectedValueOnce(failure(503, 'Another playbook snapshot is being processed. Retry shortly.'))
      .mockResolvedValue(snapshot('the snapshot'));
    vi.mocked(vcsConnectionsApi.getFileContent).mockResolvedValue({ content: 'the branch head', path: 'site.yml', ref: 'main' });
    const { result } = render(playbook);
    await waitFor(() => { expect(result.current.data?.content).toBe('the snapshot'); }, { timeout: 3000 });
    expect(vcsConnectionsApi.getFileContent).not.toHaveBeenCalled();
  });

  it.each([
    [422, 'The snapshot is too large to show the playbook file'],
    [500, 'Failed to read the playbook file from its snapshot'],
  ])('names the reason when a published snapshot cannot be shown (%i), not the branch head', async (status, detail) => {
    vi.mocked(ansiblePlaybooksApi.snapshotFile).mockRejectedValue(failure(status, detail));
    vi.mocked(vcsConnectionsApi.getFileContent).mockResolvedValue({ content: 'the branch head', path: 'site.yml', ref: 'main' });
    const { result } = render(playbook);
    await waitFor(() => { expect(result.current.error?.message).toBe(detail); });
    expect(result.current.data).toBeUndefined();
    expect(vcsConnectionsApi.getFileContent).not.toHaveBeenCalled();
  });

  it('shows sync guidance when the published snapshot object is missing', async () => {
    const detail = 'The playbook snapshot is missing. Sync the playbook.';
    vi.mocked(ansiblePlaybooksApi.snapshotFile).mockRejectedValue(
      Object.assign(failure(409, detail), { code: 'playbook-snapshot-missing' }),
    );
    vi.mocked(vcsConnectionsApi.getFileContent).mockResolvedValue({ content: 'the branch head', path: 'site.yml', ref: 'main' });
    const { result } = render(playbook);
    await waitFor(() => { expect(result.current.error?.message).toBe(detail); });
    expect(result.current.data).toBeUndefined();
    expect(vcsConnectionsApi.getFileContent).not.toHaveBeenCalled();
  });
});
