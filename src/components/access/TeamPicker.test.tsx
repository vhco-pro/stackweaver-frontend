// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { TeamPicker } from './TeamPicker';

afterEach(() => vi.unstubAllGlobals());

it('reopens in search from the keyboard when teams are cached', async () => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({
    data: [{ type: 'teams', id: 'team-one', attributes: { name: 'Network' } }],
  }))));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <TeamPicker org="acme" excludedIds={[]} onSelect={vi.fn()} />
    </QueryClientProvider>,
  );
  const trigger = screen.getByRole('button', { name: 'Select a team' });
  await user.tab();
  expect(trigger).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(await screen.findByRole('menuitem', { name: 'Network' })).toBeVisible();
  await user.keyboard('{Escape}');
  expect(trigger).toHaveFocus();
  await user.keyboard('{Enter}');

  const search = screen.getByRole('textbox', { name: 'Search teams' });
  expect(search).toHaveFocus();
  await user.keyboard('{ArrowDown}');
  expect(screen.getByRole('menuitem', { name: 'Network' })).toHaveFocus();
  await user.keyboard('{ArrowUp}');
  expect(search).toHaveFocus();
});

it('searches beyond the unfiltered first page, excludes direct grants, and pages on scroll', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(input => {
    if (typeof input !== 'string') throw new Error('Expected a URL string');
    const { searchParams } = new URL(input, 'http://localhost');
    const page = searchParams.get('page[number]');
    const match = searchParams.get('q') === 'network';
    const names = match
      ? page === '1' ? ['network-direct', 'network-inherited'] : ['network-late']
      : Array.from({ length: 100 }, (_, index) => `early-team-${index}`);
    return Promise.resolve(new Response(JSON.stringify({
      data: names.map(name => ({ type: 'teams', id: name, attributes: { name } })),
      meta: { pagination: { 'next-page': page === '1' ? 2 : null } },
    }), { headers: { 'Content-Type': 'application/json' } }));
  });
  vi.stubGlobal('fetch', fetch);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onSelect = vi.fn();
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <TeamPicker org="acme" excludedIds={['network-direct']} onSelect={onSelect} />
    </QueryClientProvider>,
  );
  await user.click(screen.getByRole('button', { name: 'Select a team' }));
  expect(await screen.findByRole('menuitem', { name: 'early-team-0' })).toBeVisible();

  const search = screen.getByRole('textbox', { name: 'Search teams' });
  expect(search).toHaveFocus();
  vi.useFakeTimers();
  try {
    fireEvent.change(search, { target: { value: 'net' } });
    await act(() => vi.advanceTimersByTimeAsync(200));
    fireEvent.change(search, { target: { value: 'network' } });
    await act(() => vi.advanceTimersByTimeAsync(299));
    expect(fetch).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(1));
    // Let React Query publish the result before restoring real timers.
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(screen.getByRole('menuitem', { name: 'network-inherited' })).toBeVisible();
  } finally {
    vi.useRealTimers();
  }
  expect(screen.queryByRole('menuitem', { name: 'network-direct' })).not.toBeInTheDocument();

  const results = screen.getByRole('group', { name: 'Team results' });
  Object.defineProperties(results, { scrollHeight: { value: 500 }, clientHeight: { value: 200 }, scrollTop: { value: 290 } });
  fireEvent.scroll(results);
  expect(await screen.findByRole('menuitem', { name: 'network-late' })).toBeVisible();
  await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
  expect(onSelect).toHaveBeenCalledWith({ id: 'network-late', name: 'network-late' });

  expect(fetch.mock.calls.map(([url]) => {
    if (typeof url !== 'string') throw new Error('Expected a URL string');
    const params = new URL(url, 'http://localhost').searchParams;
    return [params.get('q'), params.get('page[number]')];
  })).toEqual([[null, '1'], ['network', '1'], ['network', '2']]);
});
