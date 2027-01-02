// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { Suspense, use } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Link, MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { changeRequestsApi, workspacesApi, projectsApi, organizationsApi, type Workspace } from '@/api/client';
import Workspaces from './Workspaces';

vi.mock('@/api/client', () => ({
  workspacesApi: { list: vi.fn(), search: vi.fn(), tagValues: vi.fn(), safeDeleteById: vi.fn() },
  projectsApi: { list: vi.fn() },
  organizationsApi: { list: vi.fn() },
  changeRequestsApi: { file: vi.fn() },
}));
vi.mock('@/contexts/OrganizationContext', () => ({ useOrganization: () => ({ currentOrg: null }) }));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => ({ canManageWorkspaces: true }) }));
vi.mock('@/components/workspace/CreateWorkspaceDialog', () => ({ CreateWorkspaceDialog: () => null }));
vi.mock('@/components/workspace/EditWorkspaceDialog', () => ({ EditWorkspaceDialog: () => null }));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

type SearchResult = Awaited<ReturnType<typeof workspacesApi.search>>;

function deferredSearch() {
  let resolve!: (value: SearchResult) => void;
  const promise = new Promise<SearchResult>(done => { resolve = done; });
  return { promise, resolve };
}

function workspace(name: string): Workspace {
  return { id: name, name, project_id: 'proj', created_at: '2026-01-01T00:00:00Z', updated_at: '' };
}

function pagination(page: number, total: number) {
  const pages = Math.ceil(total / 20);
  return {
    'current-page': page, 'page-size': 20, 'prev-page': page > 1 ? page - 1 : null,
    'next-page': page < pages ? page + 1 : null, 'total-pages': pages, 'total-count': total,
  };
}

function fleet(rows: Workspace[], page = 1, total = rows.length): SearchResult {
  return {
    data: rows, projects: [{ id: 'proj', name: 'Core infrastructure' }],
    meta: {
      pagination: pagination(page, total),
      'fleet-search': true,
      'status-group-counts': { all: 71, errored: 25, needs_attention: 4, running: 0, on_hold: 1, success: 12 },
    },
  };
}

const pendingNavigation = new Promise<never>(() => {});

function Navigation({ suspendFor }: { suspendFor?: string }) {
  const location = useLocation();
  const navigate = useNavigate();
  if (suspendFor && new URLSearchParams(location.search).get('q') === suspendFor) {
    use(pendingNavigation);
  }
  return (
    <>
      <output aria-label="Current URL">{location.pathname}{location.search}</output>
      <Link to="/app/other/workspaces">Switch organization</Link>
      <Link to="/away">Leave workspaces</Link>
      <button onClick={() => { void navigate(-1); }}>Go back</button>
    </>
  );
}

function renderPage(query = '', suspendFor?: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/app/acme/workspaces${query}`]}>
        <Suspense fallback={<p>Opening view</p>}>
          <Navigation suspendFor={suspendFor} />
          <Routes>
            <Route path="/app/:orgName/workspaces" element={<Workspaces />} />
            <Route path="/away" element={<p>Another page</p>} />
          </Routes>
        </Suspense>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

function currentParams() {
  return new URLSearchParams(screen.getByLabelText('Current URL').textContent?.split('?')[1]);
}

beforeEach(() => {
  vi.mocked(changeRequestsApi.file).mockReset();
  vi.mocked(organizationsApi.list).mockResolvedValue({ data: [], total: 0 });
  vi.mocked(projectsApi.list).mockResolvedValue({ data: [], meta: { pagination: pagination(1, 0) } });
  vi.mocked(workspacesApi.list).mockResolvedValue({
    data: [workspace('first-local'), workspace('second-local')],
    meta: { pagination: pagination(1, 2) },
  });
  vi.mocked(workspacesApi.search).mockImplementation((_org, options) => {
    const page = options?.page ?? 1;
    return Promise.resolve(fleet([workspace(`fleet-page-${page}`)], page, options?.statusGroup ? 25 : 61));
  });
  vi.mocked(workspacesApi.tagValues).mockResolvedValue({
    data: [{ id: 'team%3Dname=blue%3Dgreen', key: 'team=name', value: 'blue=green', workspaceCount: 7 }],
    meta: { pagination: pagination(1, 1) },
  });
});

describe('filing a change request', () => {
  it.each(['Escape', 'outside click', 'Cancel'] as const)('keeps the filing form open during a request after %s', async dismissal => {
    const user = userEvent.setup();
    let rejectRequest!: (error: Error) => void;
    vi.mocked(changeRequestsApi.file).mockReturnValue(new Promise((_, reject) => { rejectRequest = reject; }));
    renderPage();
    await user.click(await screen.findByRole('button', { name: /^Workspace actions for / }));
    await user.click(screen.getByRole('menuitem', { name: 'File change request' }));
    await user.type(screen.getByRole('textbox', { name: 'Subject' }), 'Update the module');
    await user.click(screen.getByRole('button', { name: 'File request' }));
    await waitFor(() => { expect(changeRequestsApi.file).toHaveBeenCalledTimes(1); });

    const dismiss = async () => {
      if (dismissal === 'Escape') {
        await user.keyboard('{Escape}');
      } else if (dismissal === 'outside click') {
        const overlay = screen.getByRole('dialog').previousElementSibling;
        expect(overlay).toBeInstanceOf(HTMLElement);
        await user.click(overlay as HTMLElement);
      } else {
        await user.click(screen.getByRole('button', { name: 'Cancel' }));
      }
    };

    await dismiss();
    expect(screen.getByRole('dialog')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(screen.getByRole('textbox', { name: 'Subject' })).toHaveValue('Update the module');
    rejectRequest(new Error('Service unavailable'));
    await waitFor(() => { expect(screen.getByRole('button', { name: 'File request' })).toBeEnabled(); });
    expect(screen.getByRole('textbox', { name: 'Subject' })).toHaveValue('Update the module');
    await dismiss();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('discards the cancelled draft before filing against another workspace', async () => {
    vi.mocked(workspacesApi.search).mockResolvedValue(fleet([workspace('production'), workspace('staging')]));
    const user = userEvent.setup();
    renderPage();
    const rowActions = await screen.findAllByRole('button', { name: /^Workspace actions for / });
    const openForm = async (target: HTMLElement) => {
      await user.click(target);
      await user.click(screen.getByRole('menuitem', { name: 'File change request' }));
    };

    await openForm(rowActions[0]);
    await user.type(screen.getByRole('textbox', { name: 'Subject' }), 'Rotate production keys');
    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'Follow the production runbook.');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    await openForm(rowActions[1]);
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(/action item on staging/);
    expect(screen.getByRole('textbox', { name: 'Subject' })).toHaveValue('');
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('');
    expect(screen.getByRole('button', { name: 'File request' })).toBeDisabled();
    expect(changeRequestsApi.file).not.toHaveBeenCalled();

    await user.type(screen.getByRole('textbox', { name: 'Subject' }), 'Update staging');
    await user.click(screen.getByRole('button', { name: 'File request' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); });
    expect(changeRequestsApi.file).toHaveBeenCalledExactlyOnceWith('acme', ['staging'], 'Update staging', '');
  });

  it('shows the subject limit and blocks filing when it is exceeded', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: /^Workspace actions for / }));
    await user.click(screen.getByRole('menuitem', { name: 'File change request' }));

    const subject = screen.getByRole('textbox', { name: 'Subject' });
    const submit = screen.getByRole('button', { name: 'File request' });
    fireEvent.change(subject, { target: { value: 'x'.repeat(256) } });
    expect(submit).toBeDisabled();
    expect(subject).toHaveAccessibleDescription(/255 characters/);
    expect(subject).toBeInvalid();
    await user.click(submit);
    expect(changeRequestsApi.file).not.toHaveBeenCalled();

    fireEvent.change(subject, { target: { value: 'é'.repeat(255) } });
    expect(subject).toBeValid();
    expect(submit).toBeEnabled();
  });
});

describe('workspace fleet page', () => {
  it.each(['', 'status=running&'])('recovers an out-of-range fleet page with %s', async filters => {
    const lastPage = deferredSearch();
    vi.mocked(workspacesApi.search).mockImplementation((_org, options) => {
      const page = options?.page ?? 1;
      return page === 7 ? lastPage.promise : Promise.resolve(fleet([], page, 130));
    });
    renderPage(`?${filters}page=9`);
    await waitFor(() => { expect(currentParams().get('page')).toBe('7'); });
    expect(currentParams().get('status')).toBe(filters ? 'running' : null);
    expect(screen.queryByText(/^Showing /)).not.toBeInTheDocument();
    expect(screen.getByText('Loading workspaces...')).toBeInTheDocument();
    act(() => { lastPage.resolve(fleet([workspace('last-available')], 7, 130)); });
    expect(await screen.findByRole('link', { name: /last-available/ })).toBeVisible();
    expect(screen.getByText('Showing 121-130 of 130')).toBeVisible();
  });

  it('labels a fleet workspace whose project is omitted', async () => {
    vi.mocked(workspacesApi.search).mockResolvedValue({ ...fleet([workspace('readable')]), projects: [] });
    renderPage();
    expect(await screen.findByRole('link', { name: 'readable Restricted project' })).toBeVisible();
  });

  it('holds the typed search while the URL transition is pending', async () => {
    vi.useFakeTimers();
    try {
      renderPage('?q=west', 'west-coast');
      const input = screen.getByRole('textbox', { name: 'Search workspaces' });
      fireEvent.change(input, { target: { value: 'west-coast' } });
      await act(async () => { await vi.advanceTimersByTimeAsync(300); });
      expect(currentParams().get('q')).toBe('west');
      expect(input).toHaveValue('west-coast');
    } finally {
      vi.useRealTimers();
    }
  });

  it('debounces tag searches', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Filter by tag' }));
    const input = screen.getByRole('textbox', { name: 'Search tags' });
    vi.useFakeTimers();
    try {
      fireEvent.change(input, { target: { value: 't' } });
      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
      fireEvent.change(input, { target: { value: 'te' } });
      await act(async () => { await vi.advanceTimersByTimeAsync(100); });
      expect(vi.mocked(workspacesApi.tagValues).mock.calls).toEqual([['acme', { q: '', page: 1 }]]);
      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
      expect(vi.mocked(workspacesApi.tagValues).mock.calls.at(-1)).toEqual(['acme', { q: 'te', page: 1 }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps results visible and offers a retry after a failed background poll', async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(workspacesApi.search)
        .mockResolvedValueOnce(fleet([workspace('current-page-row')], 1, 21))
        .mockRejectedValueOnce(new Error('503'));
      renderPage();
      await act(async () => { await vi.advanceTimersByTimeAsync(10); });
      await act(async () => { await vi.advanceTimersByTimeAsync(5010); });
      expect(vi.mocked(workspacesApi.search).mock.calls).toHaveLength(2);
      expect(screen.getByRole('link', { name: /current-page-row/ })).toBeVisible();
      expect(screen.getByRole('button', { name: 'All: 71' })).toBeVisible();
      expect(screen.getByText('Showing 1-20 of 21')).toBeVisible();
      expect(screen.queryByText('Could not load workspaces')).not.toBeInTheDocument();
      expect(screen.getByText('Could not refresh workspaces')).toBeVisible();
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      await act(async () => { await vi.advanceTimersByTimeAsync(10); });
      expect(vi.mocked(workspacesApi.search).mock.calls).toHaveLength(3);
      expect(screen.getByRole('link', { name: /fleet-page-1/ })).toBeVisible();
      expect(screen.queryByText('Could not refresh workspaces')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('applies a pending search on page one when the user clicks the pager', async () => {
    vi.useFakeTimers();
    try {
      renderPage('?page=2');
      await act(async () => { await vi.advanceTimersByTimeAsync(10); });
      const input = screen.getByRole('textbox', { name: 'Search workspaces' });
      fireEvent.change(input, { target: { value: 'west' } });
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
      expect(input).toHaveValue('west');
      expect(currentParams().get('q')).toBe('west');
      expect(currentParams().has('page')).toBe(false);
      await act(async () => { await vi.advanceTimersByTimeAsync(310); });
      expect(vi.mocked(workspacesApi.search).mock.calls.map(([, options]) => [options?.q, options?.page]))
        .toEqual([['', 2], ['west', 1]]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('hydrates URL filters, includes and page, then resets the page when a chip changes', async () => {
    renderPage('?q=west&status=needs_attention&tag-key=team%3Dname&tag-value=blue%3Dgreen&page=2');
    expect(await screen.findByRole('link', { name: /fleet-page-2/ })).toBeVisible();
    expect(vi.mocked(workspacesApi.search).mock.calls).toContainEqual(['acme', {
      q: 'west', statusGroup: 'needs_attention', tag: { key: 'team=name', value: 'blue=green' },
      page: 2, pageSize: 20, counts: true, include: ['effective_tag_bindings', 'project'],
    }]);
    expect(screen.getByRole('button', { name: 'All: 71' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'On Hold: 1' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Needs Attention: 4' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Errored: 25' }));
    expect(await screen.findByRole('link', { name: /fleet-page-1/ })).toBeVisible();
    expect(currentParams().get('status')).toBe('errored');
    expect(Number(currentParams().get('page') ?? '1')).toBe(1);
    expect(currentParams().get('tag-key')).toBe('team=name');
    expect(currentParams().get('tag-value')).toBe('blue=green');
    expect(screen.getByText('Showing 1-20 of 25')).toBeVisible();
  });

  it('debounces text, updates the URL and restores it after navigating away', async () => {
    vi.mocked(workspacesApi.search).mockImplementation((_org, options) => {
      const row = options?.q ? 'late-workspace' : 'earlier-workspace';
      return Promise.resolve(fleet([workspace(row)]));
    });
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('link', { name: /earlier-workspace/ });
    fireEvent.change(screen.getByRole('textbox', { name: 'Search workspaces' }), { target: { value: 'lat' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Search workspaces' }), { target: { value: 'late' } });
    expect(vi.mocked(workspacesApi.search).mock.calls).toHaveLength(1);
    expect(await screen.findByRole('link', { name: /late-workspace/ })).toBeVisible();
    expect(vi.mocked(workspacesApi.search).mock.calls.map(([, options]) => options?.q)).toEqual(['', 'late']);
    expect(currentParams().get('q')).toBe('late');

    await user.click(screen.getByRole('link', { name: 'Leave workspaces' }));
    await user.click(screen.getByRole('button', { name: 'Go back' }));
    expect(await screen.findByRole('link', { name: /late-workspace/ })).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Search workspaces' })).toHaveValue('late');
  });

  it('searches effective tag values and uses both parts of the chosen pair in the URL', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('link', { name: /fleet-page-1/ });
    const trigger = screen.getByRole('button', { name: 'Filter by tag' });
    trigger.focus();
    await user.keyboard('{Enter}');
    const search = await screen.findByRole('textbox', { name: 'Search tags' });
    expect(search).toHaveFocus();
    await user.keyboard('blue=');
    await waitFor(() => {
      expect(vi.mocked(workspacesApi.tagValues).mock.calls).toContainEqual(['acme', { q: 'blue=', page: 1 }]);
    });
    const result = await screen.findByRole('menuitem', { name: /team=name: blue=green/ });
    await user.keyboard('{ArrowDown}{ArrowDown}');
    await waitFor(() => { expect(result).toHaveFocus(); });
    await user.keyboard('{ArrowUp}');
    await waitFor(() => { expect(screen.getByRole('menuitem', { name: 'All Tags' })).toHaveFocus(); });
    await user.keyboard('{ArrowUp}');
    expect(search).toHaveFocus();
    await user.keyboard('{ArrowDown}{ArrowDown}');
    await waitFor(() => { expect(result).toHaveFocus(); });
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(currentParams().get('tag-key')).toBe('team=name');
      expect(currentParams().get('tag-value')).toBe('blue=green');
      expect(vi.mocked(workspacesApi.search).mock.calls.at(-1)?.[1]?.tag).toEqual({ key: 'team=name', value: 'blue=green' });
    });
  });

  it('names row actions by workspace so the buttons can be identified without row context', async () => {
    vi.mocked(workspacesApi.search).mockResolvedValue(fleet([workspace('network'), workspace('storage')]));
    renderPage();
    expect(await screen.findByRole('button', { name: 'Workspace actions for network' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Workspace actions for storage' })).toBeVisible();
  });

  it.each([
    { action: 'File change request', name: 'File a change request' },
    { action: 'Delete', name: 'Delete Workspace' },
  ])('returns focus to the row actions after dismissing $name', async ({ action, name }) => {
    vi.mocked(workspacesApi.search).mockResolvedValue(fleet([workspace('network'), workspace('storage')]));
    renderPage();
    const user = userEvent.setup();
    const opener = await screen.findByRole('button', { name: 'Workspace actions for storage' });
    opener.focus();
    await user.keyboard('{Enter}{End}');
    if (action === 'File change request') await user.keyboard('{ArrowUp}');
    const item = screen.getByRole('menuitem', { name: action });
    await waitFor(() => { expect(item).toHaveFocus(); });
    await user.keyboard('{Enter}');
    const dialog = screen.getByRole('dialog', { name });
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(dialog).not.toBeInTheDocument();
      expect(opener).toHaveFocus();
    });
  });

  it('keeps the previous page while paging and hides its rows, chips and actions after an organization switch', async () => {
    const nextPage = deferredSearch();
    const otherOrg = deferredSearch();
    vi.mocked(workspacesApi.search).mockImplementation((org, options) => {
      if (org === 'other') return otherOrg.promise;
      if (options?.page === 2) return nextPage.promise;
      return Promise.resolve(fleet([workspace('acme-only')], 1, 21));
    });
    renderPage();
    await screen.findByRole('link', { name: /acme-only/ });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('link', { name: /acme-only/ })).toBeVisible();
    fireEvent.click(screen.getByRole('link', { name: 'Switch organization' }));
    expect(await screen.findByText('Loading workspaces...')).toBeVisible();
    act(() => { nextPage.resolve(fleet([workspace('acme-late')], 2, 21)); });
    expect(screen.queryByRole('link', { name: /acme-only|acme-late/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Workspace actions for / })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Filter by status' })).not.toBeInTheDocument();

    act(() => { otherOrg.resolve(fleet([workspace('other-only')])); });
    expect(await screen.findByRole('link', { name: /other-only/ })).toBeVisible();
  });

  it('moves to the previous page after deleting the last workspace on the last page', async () => {
    const user = userEvent.setup();
    vi.mocked(workspacesApi.safeDeleteById).mockResolvedValue(undefined);
    vi.mocked(workspacesApi.search).mockImplementation((_org, options) => {
      const page = options?.page ?? 1;
      return Promise.resolve(fleet([workspace(page === 2 ? 'last-row' : 'first-page-row')], page, 21));
    });
    renderPage('?page=2');
    await screen.findByRole('link', { name: /last-row/ });
    await user.click(screen.getByRole('button', { name: 'Workspace actions for last-row' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    expect(await screen.findByRole('link', { name: /first-page-row/ })).toBeVisible();
    expect(vi.mocked(workspacesApi.safeDeleteById).mock.calls).toEqual([[workspace('last-row').id]]);
    expect(Number(currentParams().get('page') ?? '1')).toBe(1);
  });

  it('refreshes counts for runs off the current page and stops polling after they finish', async () => {
    vi.useFakeTimers();
    try {
      const first = fleet([workspace('current-page-row')], 1, 21);
      const refreshed = {
        ...first,
        meta: {
          ...first.meta,
          'status-group-counts': { all: 71, errored: 26, needs_attention: 4, running: 0, on_hold: 0, success: 12 },
        },
      };
      vi.mocked(workspacesApi.search).mockResolvedValueOnce(first).mockResolvedValue(refreshed);
      renderPage();
      await act(async () => { await vi.advanceTimersByTimeAsync(10); });
      expect(screen.getByRole('button', { name: 'Errored: 25' })).toBeVisible();
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      expect(screen.getByRole('button', { name: 'Errored: 26' })).toBeVisible();
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      expect(vi.mocked(workspacesApi.search).mock.calls).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('filters the first 100 rows locally when the API does not advertise fleet search', async () => {
    vi.mocked(workspacesApi.search).mockResolvedValue({
      data: [], projects: [], meta: { pagination: pagination(1, 2) },
    });
    renderPage('?q=second');
    expect(await screen.findByRole('link', { name: /second-local/ })).toBeVisible();
    expect(screen.queryByRole('link', { name: /first-local/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All: 2' })).toBeVisible();
    expect(vi.mocked(workspacesApi.tagValues).mock.calls).toHaveLength(0);
  });
});
