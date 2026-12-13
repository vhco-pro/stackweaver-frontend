// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// Pins how the control style is stored and applied: modern unless the user chose classic, read
// before the first render, mirrored onto <html data-control-style>, and shared across tabs.

import { describe, it, expect, beforeEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import {
  ControlStyleProvider,
  applyControlStyleAttribute,
  readStoredControlStyle,
  useControlStyle,
  useControlStyleSetting,
} from './ControlStyleContext';
import { CONTROL_STYLE_STORAGE_KEY, parseControlStyle } from '@/lib/controlStyles';

function Probe() {
  const style = useControlStyle();
  const { setStyle } = useControlStyleSetting();
  return (
    <>
      <output>{style}</output>
      <button type="button" onClick={() => { setStyle(style === 'modern' ? 'classic' : 'modern'); }}>
        flip
      </button>
    </>
  );
}

describe('ControlStyleContext', () => {
  beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.controlStyle;
  });

  it('parses unknown and missing values as modern', () => {
    expect(parseControlStyle(null)).toBe('modern');
    expect(parseControlStyle('bogus')).toBe('modern');
    expect(parseControlStyle('classic')).toBe('classic');
    expect(readStoredControlStyle()).toBe('modern');
  });

  it('renders the stored style on the first render', () => {
    localStorage.setItem(CONTROL_STYLE_STORAGE_KEY, 'classic');
    render(<ControlStyleProvider><Probe /></ControlStyleProvider>);
    expect(screen.getByRole('status')).toHaveTextContent('classic');
  });

  it('marks <html> with a named token', () => {
    applyControlStyleAttribute('classic');
    expect(document.documentElement.getAttribute('data-control-style')).toBe('classic');
  });

  it('stores a change and mirrors it onto <html>', () => {
    render(<ControlStyleProvider><Probe /></ControlStyleProvider>);
    act(() => { screen.getByRole('button', { name: 'flip' }).click(); });
    expect(screen.getByRole('status')).toHaveTextContent('classic');
    expect(localStorage.getItem(CONTROL_STYLE_STORAGE_KEY)).toBe('classic');
    expect(document.documentElement.dataset.controlStyle).toBe('classic');
  });

  it('follows a change made in another tab', () => {
    render(<ControlStyleProvider><Probe /></ControlStyleProvider>);
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: CONTROL_STYLE_STORAGE_KEY, newValue: 'classic' }));
    });
    expect(screen.getByRole('status')).toHaveTextContent('classic');
    expect(document.documentElement.dataset.controlStyle).toBe('classic');
  });
});
