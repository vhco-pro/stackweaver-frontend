// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }));
vi.mock('@/lib/toast', () => ({ toast }));

import { ControlStyleScope } from '@/contexts/ControlStyleContext';
import type { ControlStyle } from '@/lib/controlStyles';
import { NotificationProvider, useNotifications } from './NotificationContext';

const inStyle = (style: ControlStyle) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <ControlStyleScope style={style}>
        <NotificationProvider>{children}</NotificationProvider>
      </ControlStyleScope>
    );
  };

describe('activity notifications', () => {
  afterEach(() => { vi.clearAllMocks(); });

  it('rise through the shared toast in the Modern style, timed by severity', () => {
    const { result } = renderHook(() => useNotifications(), { wrapper: inStyle('modern') });
    act(() => { result.current.showNotification('Workspace created', '"web-prod" was created', 'success'); });
    expect(toast.success).toHaveBeenCalledWith('Workspace created', { description: '"web-prod" was created', duration: undefined });
    expect(result.current.notifications).toHaveLength(0);
  });

  it('keep their own top-right toast in the Classic style, exactly as before', () => {
    const { result } = renderHook(() => useNotifications(), { wrapper: inStyle('classic') });
    act(() => { result.current.showNotification('Run Failed', 'web-prod', 'error'); });
    expect(toast.error).not.toHaveBeenCalled();
    expect(result.current.notifications).toEqual([
      expect.objectContaining({ title: 'Run Failed', message: 'web-prod', type: 'error', duration: 5000 }),
    ]);
  });
});
