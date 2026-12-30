// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// AUD-030 / #741: the callback props used to be polling-effect dependencies, so a consumer
// passing inline arrows (RunDetail does) restarted the interval and fired an immediate fetch
// on every render. These tests pin that polling is keyed only on runId/enabled/pollInterval
// while the latest callbacks are still the ones invoked.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { createElement, type PropsWithChildren } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Run } from '@/api/client';

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  getPlanLogs: vi.fn(),
  getPlan: vi.fn(),
  getApply: vi.fn(),
  getApplyLogs: vi.fn(),
  getLogs: vi.fn(),
  status: { value: 'planning' },
}));

vi.mock('@/api/client', () => ({
  runsApi: {
    get: mocks.get,
    getPlanLogs: mocks.getPlanLogs,
    getPlanDocument: mocks.getPlan,
    getApply: mocks.getApply,
    getApplyLogs: mocks.getApplyLogs,
    getLogs: mocks.getLogs,
  },
}));

vi.mock('@/utils/jsonapi', () => ({
  getRunFromJsonApi: (resource: Partial<Run>) => ({ ...resource, operation: resource.operation ?? 'plan-only' }),
}));

import { useRunPolling } from './useRunPolling';

// Let the in-flight fetchRun promise chain settle without advancing the interval.
const flush = async () => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
};

describe('useRunPolling', () => {
  let client: QueryClient;
  function wrapper({ children }: PropsWithChildren) {
    return createElement(QueryClientProvider, { client, children });
  }

  beforeEach(() => {
    vi.useFakeTimers();
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    mocks.status.value = 'planning';
    mocks.get.mockImplementation((id: string) =>
      Promise.resolve({ data: { id, status: mocks.status.value } }));
    mocks.getPlanLogs.mockResolvedValue({ bytes: 0, text: '', done: false });
    mocks.getPlan.mockResolvedValue({ output: {}, protectedPlan: false, canReadValues: false });
  });
  afterEach(() => {
    client.clear();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('does not restart polling when callback identities change between renders', async () => {
    const { rerender } = renderHook(
      ({ cb }) => useRunPolling({ runId: 'run-1', pollInterval: 2000, onStatusChange: cb }),
      { wrapper, initialProps: { cb: (r: Run) => { void r; } } },
    );
    await flush();
    expect(mocks.get).toHaveBeenCalledTimes(1);

    for (let i = 0; i < 5; i++) {
      rerender({ cb: (r: Run) => { void r; } });
      await flush();
    }
    // A fresh callback identity must not trigger an immediate re-fetch.
    expect(mocks.get).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(mocks.get).toHaveBeenCalledTimes(2);
  });

  it('recovers run status automatically after the API returns two 503 responses', async () => {
    client.setDefaultOptions({ queries: { retry: 1, retryDelay: 10 } });
    const onStatusChange = vi.fn();
    const { result } = renderHook(() => {
      const { run, runQuery } = useRunPolling({ runId: 'run-1', pollInterval: 2000, onStatusChange });
      return { run, isError: runQuery.isError };
    }, { wrapper });
    await flush();
    const unavailable = Object.assign(new Error('Service unavailable'), { status: 503 });
    mocks.get.mockRejectedValueOnce(unavailable).mockRejectedValueOnce(unavailable);

    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    await act(async () => { await vi.advanceTimersByTimeAsync(20); });
    expect(mocks.get).toHaveBeenCalledTimes(3);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(result.current.isError).toBe(true);
    expect(result.current.run?.status).toBe('planning');

    mocks.status.value = 'planned_and_finished';
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(result.current.run?.status).toBe('planned_and_finished');
    expect(result.current.isError).toBe(false);
    expect(onStatusChange).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ status: 'planned_and_finished' }));
    expect(mocks.get).toHaveBeenCalledTimes(4);
  });

  it('reads the stored apply result again once the run has finished', async () => {
    const state = (status: string) => ({ 'apply-resources': [{ address: 'terraform_data.a', status, action: 'create' }] });
    const run = { operation: 'plan-and-apply', 'status-timestamps': { 'planned-at': 'x', 'applying-at': 'x' } };
    mocks.get.mockImplementation((id: string) => Promise.resolve({ data: { id, status: mocks.status.value, ...run } }));
    mocks.getApplyLogs.mockResolvedValue({ bytes: 0, text: '', done: false });
    mocks.getApply.mockResolvedValueOnce(state('pending')).mockResolvedValue(state('completed'));
    mocks.status.value = 'applying';
    const { result } = renderHook(() => useRunPolling({ runId: 'run-1', pollInterval: 2000 }), { wrapper });
    await flush();
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(result.current.applyState?.resources[0].status).toBe('pending');

    mocks.status.value = 'applied';
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(result.current.applyState?.resources[0].status).toBe('completed');

    const calls = mocks.getApply.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
    expect(mocks.getApply).toHaveBeenCalledTimes(calls);
  });

  it('keeps polling a plan waiting for its confirmation', async () => {
    renderHook(() => useRunPolling({ runId: 'run-1', pollInterval: 2000 }), { wrapper });
    await flush();
    mocks.status.value = 'planned';
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    const calls = mocks.get.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });
    expect(mocks.get.mock.calls.length).toBeGreaterThan(calls);
  });

  it('keeps the previous log when the last tail fails and retries the same byte offset', async () => {
    mocks.getPlanLogs
      .mockResolvedValueOnce({ bytes: 15, text: 'first\n', done: false })
      .mockRejectedValueOnce(new Error('Unavailable'))
      .mockResolvedValueOnce({ bytes: 6, text: 'last\n', done: true });
    const { result } = renderHook(() => useRunPolling({ runId: 'run-1', pollInterval: 2000 }), { wrapper });
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(result.current.planLogs).toBe('first\n');

    mocks.status.value = 'planned_and_finished';
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(result.current.planLog.isError).toBe(true);
    expect(result.current.planLogs).toBe('first\n');

    await act(async () => { await result.current.planLog.refetch(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(result.current.planLogs).toBe('first\nlast\n');
    expect(mocks.getPlanLogs.mock.calls.map(([, policy]) => policy.offset)).toEqual([0, 15, 15]);
  });

  it('invokes the latest onStatusChange and stops on a terminal status', async () => {
    const first = vi.fn();
    const latest = vi.fn();
    const { rerender } = renderHook(
      ({ cb }) => useRunPolling({ runId: 'run-1', pollInterval: 2000, onStatusChange: cb }),
      { wrapper, initialProps: { cb: first } },
    );
    await flush();
    rerender({ cb: latest });
    await flush();

    mocks.status.value = 'planned_and_finished'; // final: a plan-only run, or a plan with nothing to apply
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledTimes(1);
    expect(latest.mock.calls[0][0]).toMatchObject({ status: 'planned_and_finished' });

    const calls = mocks.get.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10000);
    });
    expect(mocks.get).toHaveBeenCalledTimes(calls);
  });

  it('reads delayed apply diagnostics at the same offset after a cancel', async () => {
    mocks.get.mockImplementation((id: string) => Promise.resolve({ data: {
      id, status: mocks.status.value, operation: 'plan-and-apply',
      'status-timestamps': { 'applying-at': '2026-12-30T12:00:00Z' },
    } }));
    mocks.status.value = 'applying';
    mocks.getApply.mockResolvedValue({});
    mocks.getApplyLogs
      .mockResolvedValueOnce({ bytes: 15, text: 'opening\n', done: false })
      .mockResolvedValue({ bytes: 0, text: '', done: false });
    const { result } = renderHook(() => useRunPolling({ runId: 'run-1', pollInterval: 2000 }), { wrapper });
    await act(async () => { await vi.advanceTimersByTimeAsync(2); });
    expect(result.current.logs).toBe('opening\n');

    mocks.status.value = 'canceled';
    await act(async () => { await vi.advanceTimersByTimeAsync(8000); });
    expect(result.current.run?.status).toBe('canceled');
    expect(result.current.logs).toBe('opening\n');

    mocks.getApplyLogs.mockResolvedValue({ bytes: 13, text: 'diagnostics\n', done: true });
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(result.current.logs).toBe('opening\ndiagnostics\n');
    expect(mocks.getApplyLogs).toHaveBeenLastCalledWith('run-1', { offset: 15 });

    const reads = mocks.getApplyLogs.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
    expect(mocks.getApplyLogs).toHaveBeenCalledTimes(reads);
  });
});
