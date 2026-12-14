// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isValidElement, type ReactElement } from 'react';
import type { ToastCardProps } from '@/components/ui/toast-card';

const sonner = vi.hoisted(() => {
  const fn = vi.fn((...args: unknown[]) => { void args; return 'plain'; }) as ReturnType<typeof vi.fn> & Record<string, ReturnType<typeof vi.fn>>;
  for (const name of ['success', 'error', 'warning', 'info', 'message', 'loading', 'promise', 'dismiss']) fn[name] = vi.fn(() => name);
  fn.custom = vi.fn((_render: unknown, opts?: { id?: string | number }) => opts?.id ?? 'custom-id');
  return fn;
});
vi.mock('sonner', () => ({ toast: sonner }));

import { toast } from './toast';

/** The ToastCard props the last Modern raise rendered. */
function lastCard(): ToastCardProps {
  const render = sonner.custom.mock.calls.at(-1)?.[0] as (id: string | number) => ReactElement<ToastCardProps>;
  const element = render('rendered-id');
  expect(isValidElement(element)).toBe(true);
  return element.props;
}

describe('toast', () => {
  afterEach(() => {
    vi.clearAllMocks();
    delete document.documentElement.dataset.controlStyle;
  });

  describe('in the Classic style', () => {
    beforeEach(() => { document.documentElement.dataset.controlStyle = 'classic'; });

    it('hands every call to Sonner unchanged', () => {
      const opts = { description: 'More', id: 'x' };
      expect(toast.success('Saved', opts)).toBe('success');
      expect(sonner.success).toHaveBeenCalledWith('Saved', opts);
      toast.error('Failed');
      expect(sonner.error).toHaveBeenCalledWith('Failed', undefined);
      toast.warning('Careful');
      toast.info('Note');
      toast.loading('Working');
      toast.message('Plain');
      toast('Bare');
      expect(sonner.warning).toHaveBeenCalledWith('Careful', undefined);
      expect(sonner.info).toHaveBeenCalledWith('Note', undefined);
      expect(sonner.loading).toHaveBeenCalledWith('Working', undefined);
      expect(sonner.message).toHaveBeenCalledWith('Plain', undefined);
      expect(sonner).toHaveBeenCalledWith('Bare', undefined);
      expect(sonner.custom).not.toHaveBeenCalled();
    });

    it('hands a promise to Sonner and returns it', async () => {
      const work = Promise.resolve(3);
      await expect(toast.promise(work, { loading: 'Working', success: 'Done' })).resolves.toBe(3);
      expect(sonner.promise).toHaveBeenCalledWith(work, expect.objectContaining({ loading: 'Working', success: 'Done' }));
    });
  });

  describe('in the Modern style', () => {
    it('raises a ToastCard that Sonner keeps until the card dismisses it', () => {
      toast.success('Variable saved');
      expect(sonner.success).not.toHaveBeenCalled();
      expect(sonner.custom).toHaveBeenCalledWith(expect.any(Function), { duration: Infinity });
      expect(lastCard()).toMatchObject({ toastId: 'rendered-id', tone: 'success', title: 'Variable saved', duration: 5000 });
    });

    it('times a toast by severity and length, and honours a duration the caller set', () => {
      toast.error('Failed to delete workspace');
      expect(lastCard().duration).toBe(10000);
      toast.warning('w'.repeat(200));
      expect(lastCard().duration).toBe(14000);
      toast.success('Saved', { duration: 1500 });
      expect(lastCard().duration).toBe(1500);
      toast.loading('Syncing');
      expect(lastCard().duration).toBe(Infinity);
    });

    it('carries the description, the action and Sonner options such as id', () => {
      const onClick = vi.fn();
      toast.info('Run queued', { description: 'Plan and apply', action: { label: 'View run', onClick }, id: 'run-1' });
      expect(sonner.custom).toHaveBeenLastCalledWith(expect.any(Function), { id: 'run-1', duration: Infinity });
      const card = lastCard();
      expect(card).toMatchObject({ tone: 'info', description: 'Plan and apply', duration: 10000 });
      expect(card.action?.label).toBe('View run');
      card.action?.onClick({} as never);
      expect(onClick).toHaveBeenCalled();
    });

    it('settles a promise from loading into success under the same id', async () => {
      await toast.promise(Promise.resolve(42), { loading: 'Syncing', success: (n: number) => `Synced ${n} hosts` });
      await Promise.resolve();
      const calls = sonner.custom.mock.calls;
      expect(calls).toHaveLength(2);
      expect(calls[1][1]).toEqual({ id: 'custom-id', duration: Infinity });
      expect(lastCard()).toMatchObject({ tone: 'success', title: 'Synced 42 hosts' });
    });

    it('settles a rejected promise into an error', async () => {
      await expect(toast.promise(Promise.reject(new Error('refused')), { loading: 'Syncing', error: (e) => (e as Error).message })).rejects.toThrow('refused');
      await Promise.resolve();
      expect(lastCard()).toMatchObject({ tone: 'error', title: 'refused' });
    });

    it('dismisses through Sonner', () => {
      toast.dismiss('abc');
      expect(sonner.dismiss).toHaveBeenCalledWith('abc');
    });
  });
});
