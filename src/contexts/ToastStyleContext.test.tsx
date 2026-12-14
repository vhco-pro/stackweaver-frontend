// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { afterEach, describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { TOAST_STYLE_STORAGE_KEY } from '@/lib/toastStyles';
import { ToastStyleProvider, applyToastStyleAttribute, readStoredToastStyle, useToastStyle } from './ToastStyleContext';

function Probe() {
  return <output aria-label="toast style">{useToastStyle()}</output>;
}

describe('ToastStyleContext', () => {
  afterEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.toastStyle;
  });

  it('defaults to frosted, also outside a provider and for an unknown stored value', () => {
    render(<Probe />);
    expect(screen.getByLabelText('toast style')).toHaveTextContent('frosted');
    localStorage.setItem(TOAST_STYLE_STORAGE_KEY, 'neon');
    expect(readStoredToastStyle()).toBe('frosted');
  });

  it('reads the stored style and mirrors it onto <html>', () => {
    localStorage.setItem(TOAST_STYLE_STORAGE_KEY, 'glass');
    expect(readStoredToastStyle()).toBe('glass');
    applyToastStyleAttribute(readStoredToastStyle());
    expect(document.documentElement.dataset.toastStyle).toBe('glass');
    render(<ToastStyleProvider><Probe /></ToastStyleProvider>);
    expect(screen.getByLabelText('toast style')).toHaveTextContent('glass');
  });

  it('follows a change made in another tab', () => {
    render(<ToastStyleProvider><Probe /></ToastStyleProvider>);
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: TOAST_STYLE_STORAGE_KEY, newValue: 'glass' }));
    });
    expect(screen.getByLabelText('toast style')).toHaveTextContent('glass');
    expect(document.documentElement.dataset.toastStyle).toBe('glass');
  });
});
