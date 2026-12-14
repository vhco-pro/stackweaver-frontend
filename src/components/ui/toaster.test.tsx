// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';

const Sonner = vi.hoisted(() => vi.fn((props: Record<string, unknown>) => { void props; return null; }));
vi.mock('sonner', () => ({ Toaster: Sonner }));

import { ControlStyleScope } from '@/contexts/ControlStyleContext';
import { Toaster } from './toaster';

const lastProps = () => Sonner.mock.calls.at(-1)?.[0] as Record<string, unknown>;

describe('Toaster', () => {
  it('renders Sonner exactly as before in the Classic style', () => {
    render(<ControlStyleScope style="classic"><Toaster /></ControlStyleScope>);
    expect(lastProps()).toEqual({
      className: 'toaster group',
      toastOptions: {
        classNames: {
          toast:
            'group toast group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg',
          description: 'group-[.toast]:text-muted-foreground',
          actionButton: 'group-[.toast]:bg-primary group-[.toast]:text-primary-foreground',
          cancelButton: 'group-[.toast]:bg-muted group-[.toast]:text-muted-foreground',
        },
      },
    });
  });

  it('places the Modern toasts bottom right, three stacked, 380px wide, unstyled for the ToastCard', () => {
    render(<ControlStyleScope style="modern"><Toaster /></ControlStyleScope>);
    expect(lastProps()).toMatchObject({
      position: 'bottom-right',
      gap: 10,
      offset: 16,
      mobileOffset: 12,
      visibleToasts: 3,
      // Clickable above an open modal, which turns pointer events off on <body>.
      className: 'pointer-events-auto',
      style: { '--width': '380px' },
      toastOptions: { unstyled: true },
    });
  });

  it('lets a caller override the placement (the toast lab frames)', () => {
    render(<ControlStyleScope style="modern"><Toaster id="frame" visibleToasts={6} expand /></ControlStyleScope>);
    expect(lastProps()).toMatchObject({ id: 'frame', visibleToasts: 6, expand: true });
  });
});
