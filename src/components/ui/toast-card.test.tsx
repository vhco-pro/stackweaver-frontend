// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

const dismiss = vi.hoisted(() => vi.fn());
vi.mock('sonner', () => ({ toast: { dismiss } }));

import { ToastStyleProvider } from '@/contexts/ToastStyleContext';
import { TOAST_STYLE_STORAGE_KEY } from '@/lib/toastStyles';
import { ToastCard, type ToastCardProps } from './toast-card';

function renderCard(props: Partial<ToastCardProps> = {}) {
  return render(
    <ol data-sonner-toaster="">
      <li>
        <ToastCard toastId="t1" tone="success" title="Variable saved" duration={5000} {...props} />
      </li>
    </ol>,
  );
}

describe('ToastCard', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  });
  afterEach(() => {
    vi.useRealTimers();
    dismiss.mockClear();
    localStorage.clear();
  });

  it('draws the frosted style by default and the glass style when the user picked it', () => {
    const { unmount } = renderCard();
    expect(screen.getByRole('status')).toHaveAttribute('data-toast-style', 'frosted');
    unmount();
    localStorage.setItem(TOAST_STYLE_STORAGE_KEY, 'glass');
    render(
      <ToastStyleProvider>
        <ToastCard toastId="t2" tone="info" title="Run queued" duration={6000} />
      </ToastStyleProvider>,
    );
    expect(screen.getByRole('status')).toHaveAttribute('data-toast-style', 'glass');
  });

  it('interrupts a screen reader for errors and warnings only', () => {
    renderCard({ tone: 'error', title: 'Could not save' });
    expect(screen.getByRole('alert')).toHaveTextContent('Could not save');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('shows the title, the description and a focusable dismiss button', () => {
    renderCard({ description: 'In the production set' });
    expect(screen.getByRole('status')).toHaveTextContent('Variable savedIn the production set');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    expect(dismiss).toHaveBeenCalledWith('t1');
  });

  it('runs the action and closes, unless the action prevented it', () => {
    const onClick = vi.fn();
    renderCard({ action: { label: 'Undo', onClick } });
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onClick).toHaveBeenCalled();
    expect(dismiss).toHaveBeenCalledWith('t1');

    dismiss.mockClear();
    renderCard({ toastId: 't3', action: { label: 'Keep', onClick: (e) => { e.preventDefault(); } } });
    fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
    expect(dismiss).not.toHaveBeenCalled();
  });

  it('dismisses itself when its time is up', () => {
    renderCard();
    act(() => { vi.advanceTimersByTime(4999); });
    expect(dismiss).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1); });
    expect(dismiss).toHaveBeenCalledWith('t1');
  });

  it('pauses while focus is inside it, and resumes with the time it had left', () => {
    renderCard();
    act(() => { vi.advanceTimersByTime(3000); });
    fireEvent.focusIn(screen.getByRole('button', { name: 'Dismiss notification' }));
    act(() => { vi.advanceTimersByTime(20000); });
    expect(dismiss).not.toHaveBeenCalled();
    fireEvent.focusOut(screen.getByRole('button', { name: 'Dismiss notification' }));
    act(() => { vi.advanceTimersByTime(1999); });
    expect(dismiss).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1); });
    expect(dismiss).toHaveBeenCalledWith('t1');
  });

  it('pauses while the pointer is over the toasts', () => {
    const { container } = renderCard();
    const list = container.querySelector('[data-sonner-toaster]')!;
    fireEvent.pointerEnter(list);
    act(() => { vi.advanceTimersByTime(20000); });
    expect(dismiss).not.toHaveBeenCalled();
    fireEvent.pointerLeave(list);
    act(() => { vi.advanceTimersByTime(5000); });
    expect(dismiss).toHaveBeenCalledWith('t1');
  });

  it('pauses while the tab is hidden', () => {
    renderCard();
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    act(() => { vi.advanceTimersByTime(20000); });
    expect(dismiss).not.toHaveBeenCalled();
    hidden.mockReturnValue(false);
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    act(() => { vi.advanceTimersByTime(5000); });
    expect(dismiss).toHaveBeenCalledWith('t1');
    hidden.mockRestore();
  });

  it('keeps a loading toast until it is replaced or dismissed', () => {
    renderCard({ tone: 'loading', title: 'Syncing', duration: Infinity });
    act(() => { vi.advanceTimersByTime(60000); });
    expect(dismiss).not.toHaveBeenCalled();
  });
});
