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
  operation: { value: 'plan-only' },
  errorMessage: { value: '' },
  applyingAt: { value: '2026-12-27T09:05:00Z' },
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
  getRunFromJsonApi: (resource: Partial<Run>) => ({
    ...resource,
    operation: resource.operation ?? mocks.operation.value,
    'status-timestamps': resource['status-timestamps'] ?? (mocks.operation.value === 'plan-and-apply'
      ? { 'planned-at': '2026-12-27T09:00:00Z', 'applying-at': mocks.applyingAt.value }
      : undefined),
  }),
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
    mocks.errorMessage.value = '';
    mocks.operation.value = 'plan-only';
    mocks.applyingAt.value = '2026-12-27T09:05:00Z';
    mocks.get.mockImplementation((id: string) =>
      Promise.resolve({ data: { id, status: mocks.status.value, error_message: mocks.errorMessage.value } }));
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
    mocks.getApplyLogs.mockResolvedValue({ bytes: 0, text: '', done: true });
    await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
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
    await act(async () => { await vi.advanceTimersByTimeAsync(95000); });
    expect(result.current.run?.status).toBe('canceled');
    expect(result.current.logs).toBe('opening\n');

    mocks.getApplyLogs.mockResolvedValue({ bytes: 13, text: 'diagnostics\n', done: true });
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(result.current.logs).toBe('opening\ndiagnostics\n');
    expect(mocks.getApplyLogs).toHaveBeenLastCalledWith('run-1', { offset: 15, signal: expect.any(AbortSignal) });

    const reads = mocks.getApplyLogs.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
    expect(mocks.getApplyLogs).toHaveBeenCalledTimes(reads);
  });
  it('reads a lost apply log from its byte cursor after the archive sweep', async () => {
    mocks.operation.value = 'plan-and-apply';
    mocks.status.value = 'applying';
    mocks.get.mockImplementation((id: string) => Promise.resolve({ data: {
      id, status: mocks.status.value, error_message: mocks.status.value === 'errored' ? 'launcher lost during apply' : undefined,
    } }));
    mocks.getApply.mockResolvedValue({});
    mocks.getApplyLogs.mockResolvedValueOnce({ bytes: 5, text: 'head\n', done: false })
      .mockResolvedValue({ bytes: 0, text: '', done: false });
    const { result } = renderHook(() => useRunPolling({ runId: 'run-1' }), { wrapper });
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(result.current.logs).toBe('head\n');

    mocks.status.value = 'errored';
    await act(async () => { await vi.advanceTimersByTimeAsync(174_000); });
    expect(result.current.applyLogComplete).toBe(false);
    mocks.getApplyLogs.mockResolvedValue({ bytes: 16, text: 'LAST_DIAGNOSTIC\n', done: true });
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });

    expect(result.current.logs).toBe('head\nLAST_DIAGNOSTIC\n');
    expect(result.current.applyLogComplete).toBe(true);
    expect(mocks.getApplyLogs).toHaveBeenLastCalledWith('run-1', { offset: 5, signal: expect.any(AbortSignal) });
  });

  it('lets the viewer retry the same cursor when a lost apply log stops polling', async () => {
    mocks.operation.value = 'plan-and-apply';
    mocks.get.mockResolvedValue({ data: { id: 'run-1', status: 'errored', error_message: 'launcher lost during apply' } });
    mocks.getApply.mockResolvedValue({});
    mocks.getApplyLogs.mockResolvedValueOnce({ bytes: 5, text: 'head\n', done: false })
      .mockResolvedValue({ bytes: 0, text: '', done: false });
    const { result } = renderHook(() => useRunPolling({ runId: 'run-1' }), { wrapper });
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(result.current.logs).toBe('head\n');

    await act(async () => { await vi.advanceTimersByTimeAsync(242_000); });
    expect(result.current.applyLogDrainExpired).toBe(true);
    expect(result.current.applyLog.data?.done).toBe(false);

    mocks.getApplyLogs.mockResolvedValue({ bytes: 16, text: 'LAST_DIAGNOSTIC\n', done: true });
    await act(async () => { await result.current.applyLog.refetch(); });
    await flush();
    expect(result.current.logs).toBe('head\nLAST_DIAGNOSTIC\n');
    expect(mocks.getApplyLogs).toHaveBeenLastCalledWith('run-1', { offset: 5, signal: expect.any(AbortSignal) });
  });

  it('drains multiple tails after the run becomes final', async () => {
    mocks.status.value = 'planned_and_finished';
    mocks.getPlanLogs
      .mockResolvedValueOnce({ bytes: 6, text: 'first\n', done: false })
      .mockResolvedValueOnce({ bytes: 0, text: '', done: false })
      .mockResolvedValueOnce({ bytes: 5, text: 'last\n', done: true });
    const { result } = renderHook(() => useRunPolling({ runId: 'run-1', pollInterval: 2000 }), { wrapper });
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(result.current.planLogs).toBe('first\nlast\n');
    expect(mocks.getPlanLogs.mock.calls.map(([, options]) => options.offset)).toEqual([0, 6, 6]);
  });

  it('retries a finished plan read while the run settles', async () => {
    mocks.status.value = 'planned_and_finished';
    mocks.getPlan.mockRejectedValueOnce(new Error('Unavailable')).mockResolvedValueOnce({
      output: { 'resource-additions': 2 },
    });
    const { result } = renderHook(() => useRunPolling({ runId: 'run-1', pollInterval: 2000 }), { wrapper });
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(result.current.planOutput).toEqual({ 'resource-additions': 2 });
  });


  it('refreshes the stored apply results after the final log arrives', async () => {
    mocks.operation.value = 'plan-and-apply';
    mocks.status.value = 'applying';
    mocks.getApply.mockResolvedValue({
      'apply-resources': [{ address: 'terraform_data.first', status: 'pending', action: 'create' }],
    });
    mocks.getApplyLogs.mockResolvedValueOnce({ text: '', bytes: 0, done: false })
      .mockImplementation(() => {
        mocks.getApply.mockResolvedValue({
          'apply-resources': [{ address: 'terraform_data.first', status: 'completed', action: 'create' }],
        });
        return Promise.resolve({ text: 'last\n', bytes: 5, done: true });
      });
    const { result } = renderHook(() => useRunPolling({ runId: 'run-1', pollInterval: 2000 }), { wrapper });
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(result.current.applyState?.resources[0]?.status).toBe('pending');
    mocks.status.value = 'applied';
    await act(async () => { await vi.advanceTimersByTimeAsync(7000); });
    expect(result.current.logs).toBe('last\n');
    expect(result.current.applyState?.resources[0]?.status).toBe('completed');
  });

  it('keeps polling for stored results when the final apply response has only fallback counts', async () => {
    mocks.operation.value = 'plan-and-apply';
    mocks.status.value = 'applied';
    const fallbackCounts = { 'resource-additions': 0, 'resource-changes': 0, 'resource-destructions': 0 };
    const resource = { address: 'terraform_data.first', status: 'completed', action: 'create' };
    mocks.getApply.mockResolvedValue(fallbackCounts);
    mocks.getApplyLogs.mockResolvedValue({ text: 'last\n', bytes: 5, done: true });

    const { result } = renderHook(() => useRunPolling({ runId: 'run-1', pollInterval: 2000 }), { wrapper });
    await act(async () => { await vi.advanceTimersByTimeAsync(4500); });
    expect(result.current.applyLogComplete).toBe(true);
    expect.soft(result.current.applyState).toBeNull();
    expect.soft(result.current.apply.data?.settled).toBe(false);

    mocks.getApply.mockResolvedValue({ ...fallbackCounts, 'resource-additions': 1, 'apply-resources': [resource] });
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(result.current.applyState?.resources).toEqual([resource]);
    expect(result.current.apply.data?.settled).toBe(true);
  });


  it('clears lost apply output when a new attempt starts and keeps the plan', async () => {
    mocks.operation.value = 'plan-and-apply';
    mocks.status.value = 'errored';
    mocks.getPlan.mockResolvedValue({ output: { 'resource-additions': 1 } });
    mocks.getApply.mockResolvedValue({
      'apply-resources': [{ address: 'terraform_data.first', status: 'failed', action: 'create' }],
    });
    mocks.getApplyLogs.mockResolvedValue({ bytes: 9, text: 'lost log', done: true });
    const { result } = renderHook(() => useRunPolling({ runId: 'run-1', pollInterval: 2000 }), { wrapper });
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(result.current.applyState?.resources[0]?.status).toBe('failed');
    expect(result.current.logs).toBe('lost log');

    mocks.status.value = 'applying';
    mocks.applyingAt.value = '2026-12-27T09:15:00Z';
    mocks.getApply.mockReturnValue(new Promise(() => {}));
    mocks.getApplyLogs.mockResolvedValue({ bytes: 0, text: '', done: false });
    await act(async () => { await result.current.runQuery.refetch(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(result.current.applyState).toBeNull();
    expect(result.current.logs).toBe('');
    expect(result.current.planOutput).toEqual({ 'resource-additions': 1 });
    expect(mocks.getPlan).toHaveBeenCalledTimes(1);
    expect(mocks.getApplyLogs.mock.lastCall?.[1].offset).toBe(0);
  });

  it('finds an apply that another tab re-queued when the window gets the focus', async () => {
    mocks.operation.value = 'plan-and-apply';
    mocks.status.value = 'errored';
    mocks.errorMessage.value = 'launcher lost during apply';
    mocks.getApplyLogs.mockResolvedValue({ bytes: 9, text: 'lost log', done: true });
    const { result } = renderHook(() => useRunPolling({ runId: 'run-1', pollInterval: 2000 }), { wrapper });
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(result.current.run?.status).toBe('errored');

    const focus = async () => {
      await act(async () => {
        window.dispatchEvent(new Event('visibilitychange'));
        await vi.advanceTimersByTimeAsync(10);
      });
    };
    mocks.status.value = 'applying';
    await focus();
    expect(result.current.run?.status).toBe('applying');

    mocks.status.value = 'errored';
    mocks.errorMessage.value = 'exit status 1';
    await act(async () => { await vi.advanceTimersByTimeAsync(2100); });
    const reads = mocks.get.mock.calls.length;
    await focus();
    expect(mocks.get).toHaveBeenCalledTimes(reads);
  });

  it('aborts an in-flight log read when the page moves to another run', async () => {
    mocks.getPlanLogs.mockReturnValue(new Promise(() => {}));
    const { rerender } = renderHook(({ runId }) => useRunPolling({ runId }), {
      wrapper, initialProps: { runId: 'run-1' },
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(mocks.getPlanLogs.mock.lastCall?.[0]).toBe('run-1');
    const signal = mocks.getPlanLogs.mock.lastCall?.[1].signal as AbortSignal | undefined;
    rerender({ runId: 'run-2' });
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(signal?.aborted).toBe(true);
    expect(mocks.getPlanLogs.mock.lastCall?.[0]).toBe('run-2');
  });

});
