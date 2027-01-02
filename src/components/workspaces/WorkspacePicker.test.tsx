// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { workspacesApi, type Workspace } from '@/api/client';
import { WorkspacePicker } from './WorkspacePicker';

vi.mock('@/api/client', () => ({
  workspacesApi: { search: vi.fn(), list: vi.fn(), getById: vi.fn() },
}));

function workspace(id: string, name = id): Workspace {
  return { id, name, project_id: 'proj', created_at: '', updated_at: '' };
}

function Form({ initial = [] }: { initial?: string[] }) {
  const [ids, setIds] = useState(initial);
  return (
    <>
      <WorkspacePicker
        org="acme"
        id="workspace-picker"
        selectedIds={ids}
        onToggle={id => setIds(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id])}
        onClear={() => setIds([])}
        removalLabel="allowed workspace"
      />
      <output aria-label="Selected IDs">{ids.join(',')}</output>
    </>
  );
}

function renderPicker(initial?: string[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><Form initial={initial} /></QueryClientProvider>);
}

beforeEach(() => {
  vi.mocked(workspacesApi.search).mockImplementation((_org, options) => {
    const page = options?.page ?? 1;
    const match = options?.q === 'net';
    return Promise.resolve({
      data: [workspace(match ? `network-${page}` : 'first-workspace')],
      projects: [],
      meta: {
        'fleet-search': true,
        pagination: {
          'current-page': page, 'page-size': 100, 'prev-page': page > 1 ? 1 : null,
          'next-page': match && page === 1 ? 2 : null, 'total-pages': 2, 'total-count': 120,
        },
      },
    });
  });
  vi.mocked(workspacesApi.getById).mockReset().mockImplementation(id => id === 'ws-120'
    ? Promise.resolve(workspace(id, 'Workspace 120'))
    : Promise.reject(Object.assign(new Error('Workspace missing'), { status: 404 })));
});

describe('workspace picker', () => {
  it('opens in search from the keyboard and returns there from the first workspace', async () => {
    const user = userEvent.setup();
    renderPicker();
    const trigger = await screen.findByRole('button', { name: 'Select workspaces' });
    await user.tab();
    expect(trigger).toHaveFocus();
    await user.keyboard('{Enter}');

    const search = screen.getByRole('textbox', { name: 'Search workspaces' });
    expect(search).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitemcheckbox', { name: 'first-workspace' })).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(search).toHaveFocus();
  });

  it('searches and fetches the next page on scroll', async () => {
    const user = userEvent.setup();
    renderPicker();
    await user.click(await screen.findByRole('button', { name: 'Select workspaces' }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Search workspaces' }), { target: { value: 'net' } });
    expect(await screen.findByRole('menuitemcheckbox', { name: 'network-1' })).toBeVisible();
    const results = screen.getByRole('group', { name: 'Workspace results' });
    Object.defineProperties(results, { scrollHeight: { value: 500 }, clientHeight: { value: 200 }, scrollTop: { value: 290 } });
    fireEvent.scroll(results);
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'network-2' }));
    expect(screen.getByLabelText('Selected IDs')).toHaveTextContent('network-2');
    expect(vi.mocked(workspacesApi.search).mock.calls).toContainEqual(['acme', { q: 'net', page: 2, pageSize: 100 }]);
  });

  it('resolves selections independently, retains unavailable IDs and lets the user remove them', async () => {
    const user = userEvent.setup();
    renderPicker(['ws-120', 'private-id']);
    expect(await screen.findByRole('button', { name: 'Remove allowed workspace Workspace 120' })).toBeVisible();
    const unavailable = await screen.findByRole('button', { name: 'Remove allowed workspace Workspace not available' });
    expect(vi.mocked(workspacesApi.getById).mock.calls).toEqual([['ws-120'], ['private-id']]);
    expect(screen.getByLabelText('Selected IDs')).toHaveTextContent('ws-120,private-id');
    await user.click(unavailable);
    await waitFor(() => { expect(screen.getByLabelText('Selected IDs')).toHaveTextContent(/^ws-120$/); });
  });

  it.each([undefined, 500])('retries a selected workspace read with status %s', async status => {
    const user = userEvent.setup();
    vi.mocked(workspacesApi.getById)
      .mockRejectedValueOnce(Object.assign(new Error('Workspace read failed'), { status }))
      .mockResolvedValueOnce(workspace('ws-120', 'Workspace 120'));
    renderPicker(['ws-120']);
    await user.click(await screen.findByRole('button', { name: 'Retry loading allowed workspace ws-120' }));
    expect(await screen.findByRole('button', { name: 'Remove allowed workspace Workspace 120' })).toBeVisible();
    expect(screen.getByLabelText('Selected IDs')).toHaveTextContent('ws-120');
    expect(vi.mocked(workspacesApi.getById).mock.calls).toEqual([['ws-120'], ['ws-120']]);
  });

  it('shows and clears selections outside the loaded page', async () => {
    const user = userEvent.setup();
    renderPicker(['ws-120']);
    await user.click(await screen.findByRole('button', { name: 'Select workspaces' }));
    expect(screen.getByText('1 selected')).toBeVisible();
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Show selected' }));
    expect(await screen.findByRole('menuitemcheckbox', { name: 'Workspace 120' })).toBeVisible();
    expect(screen.queryByRole('menuitemcheckbox', { name: 'first-workspace' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: 'Clear selected' }));
    expect(screen.getByLabelText('Selected IDs')).toBeEmptyDOMElement();
  });

  it('queries only the settled search text', async () => {
    const user = userEvent.setup();
    renderPicker();
    await user.click(await screen.findByRole('button', { name: 'Select workspaces' }));
    const input = screen.getByRole('textbox', { name: 'Search workspaces' });
    vi.useFakeTimers();
    try {
      fireEvent.change(input, { target: { value: 'n' } });
      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
      fireEvent.change(input, { target: { value: 'net' } });
      await act(async () => { await vi.advanceTimersByTimeAsync(100); });
      expect(vi.mocked(workspacesApi.search).mock.calls).toEqual([['acme', { q: '', page: 1, pageSize: 100 }]]);
      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
      expect(vi.mocked(workspacesApi.search).mock.calls.at(-1)).toEqual(['acme', { q: 'net', page: 1, pageSize: 100 }]);
    } finally {
      vi.useRealTimers();
    }
  });
});
