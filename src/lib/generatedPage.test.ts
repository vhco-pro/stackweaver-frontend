// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => { window.history.replaceState(null, ''); vi.resetModules(); });

describe('generatedPage', () => {
  it('reports no generated start until main marks one', async () => {
    const { startedOnGeneratedPage } = await import('./generatedPage');
    expect(startedOnGeneratedPage('default')).toBe(false);
  });

  it('records the entry with no router state as default', async () => {
    window.history.replaceState(null, '');
    const { markGeneratedPageShown, startedOnGeneratedPage } = await import('./generatedPage');
    markGeneratedPageShown();
    expect(startedOnGeneratedPage('default')).toBe(true);
    expect(startedOnGeneratedPage('later')).toBe(false);
  });

  it('records the router key a reloaded entry keeps', async () => {
    window.history.replaceState({ usr: null, key: 'orle3has', idx: 2 }, '');
    const { markGeneratedPageShown, startedOnGeneratedPage } = await import('./generatedPage');
    markGeneratedPageShown();
    expect(startedOnGeneratedPage('orle3has')).toBe(true);
    expect(startedOnGeneratedPage('default')).toBe(false);
  });
});
