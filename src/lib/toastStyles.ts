// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { modernMenuSurface } from './controlStyles';

/**
 * The Modern style's toast, in two looks the user picks in Settings, Preferences, Notifications
 * (owner decision, 2026-12-14; docs/internal/design/design-system-state-of-play.md):
 *
 *   frosted (default) the toast lab's direction B: the frosted layer every floating surface uses,
 *                     a tinted icon tile, and the time left as a ring around the dismiss button.
 *   glass             the toast lab's direction C: translucent glass with a shadow in the status
 *                     colour and a gradient top edge that shortens as the time runs out.
 *
 * The Classic style ignores this and keeps Sonner's toast exactly as it was. The lab is
 * /dev/toasts (frontend/src/pages/Dev/ToastLab.tsx).
 */
export type ToastStyle = 'frosted' | 'glass';

export const TOAST_STYLE_STORAGE_KEY = 'toast-style';

export function parseToastStyle(value: string | null | undefined): ToastStyle {
  return value === 'glass' ? 'glass' : 'frosted';
}

export type ToastTone = 'success' | 'error' | 'warning' | 'info' | 'loading';

/**
 * How long a toast stays: longer for worse news, longer for longer text (about 60ms a character,
 * a slow reading pace), four seconds more when it offers an action, and never longer than 20s.
 * A loading toast stays until it settles. The timer pauses while the pointer is over the toasts,
 * while focus is inside one and while the tab is hidden.
 */
export function toastDisplayTime(tone: ToastTone, textLength: number, hasAction: boolean): number {
  if (tone === 'loading') return Infinity;
  const base = { success: 5000, info: 6000, warning: 8000, error: 10000 }[tone];
  return Math.min(20000, Math.max(base, 2000 + textLength * 60) + (hasAction ? 4000 : 0));
}

/** Errors and warnings interrupt a screen reader; the rest wait their turn. */
export const toastRole = (tone: ToastTone) => (tone === 'error' || tone === 'warning' ? 'alert' : 'status');

/** The status colour of an icon: -600 in light, -400 in dark, like the form controls. */
export const toastToneText: Record<ToastTone, string> = {
  success: 'text-emerald-600 dark:text-emerald-400',
  error: 'text-red-600 dark:text-red-400',
  warning: 'text-amber-600 dark:text-amber-400',
  info: 'text-blue-600 dark:text-blue-400',
  loading: 'text-violet-600 dark:text-violet-400',
};

export const toastRecipes = {
  frosted: {
    /** The frosted layer of Select and menu content. */
    surface: `${modernMenuSurface} flex w-full items-start gap-3 p-3`,
    /** The 32px tinted icon tile. */
    tile: 'grid h-8 w-8 shrink-0 place-items-center rounded-[9px]',
    tileTone: {
      success: 'bg-emerald-600/10 dark:bg-emerald-400/12',
      error: 'bg-red-600/10 dark:bg-red-400/12',
      warning: 'bg-amber-500/14 dark:bg-amber-400/12',
      info: 'bg-blue-600/10 dark:bg-blue-400/12',
      loading: 'bg-violet-600/10 dark:bg-violet-400/12',
    } satisfies Record<ToastTone, string>,
    /** The countdown ring around the dismiss button: its track and its status-coloured arc. */
    ringTrack: 'stroke-slate-900/8 dark:stroke-white/10',
    ringTone: {
      success: 'stroke-emerald-500 dark:stroke-emerald-400',
      error: 'stroke-red-500 dark:stroke-red-400',
      warning: 'stroke-amber-500 dark:stroke-amber-400',
      info: 'stroke-blue-500 dark:stroke-blue-400',
      loading: 'stroke-violet-500 dark:stroke-violet-400',
    } satisfies Record<ToastTone, string>,
  },
  glass: {
    surface: [
      'relative w-full overflow-hidden rounded-2xl border border-slate-200/90 bg-white/80 text-slate-900 shadow-lg backdrop-blur-xl',
      'dark:border-white/10 dark:bg-slate-900/75 dark:text-slate-100',
    ].join(' '),
    /** The platform's coloured shadow, in the status colour. */
    glow: {
      success: 'shadow-emerald-500/20 dark:shadow-emerald-500/15',
      error: 'shadow-red-500/20 dark:shadow-red-500/15',
      warning: 'shadow-amber-500/20 dark:shadow-amber-500/15',
      info: 'shadow-blue-500/20 dark:shadow-blue-500/15',
      loading: 'shadow-purple-500/20 dark:shadow-purple-500/15',
    } satisfies Record<ToastTone, string>,
    edgeTrack: 'absolute inset-x-0 top-0 h-[2px] bg-slate-900/5 dark:bg-white/6',
    edge: 'absolute left-0 top-0 h-[2px] w-full origin-left bg-gradient-to-r',
    /** The top edge: the status colour, or the app gradient for info and loading. */
    edgeTone: {
      success: 'from-emerald-500 to-teal-400',
      error: 'from-red-500 to-rose-400',
      warning: 'from-amber-500 to-orange-400',
      info: 'from-purple-500 to-blue-500',
      loading: 'from-purple-500 to-blue-500',
    } satisfies Record<ToastTone, string>,
  },
  /** Title and description on the type scale. */
  title: 'font-semibold leading-snug text-slate-900 dark:text-slate-100',
  glassTitle: 'font-medium leading-snug text-slate-900 dark:text-slate-100',
  description: 'mt-0.5 leading-snug text-slate-600 dark:text-slate-400',
  /** The dismiss button: 28px, a 44px target on phone layouts. */
  dismiss:
    'relative h-7 w-7 shrink-0 rounded-lg text-slate-500 hover:bg-slate-900/5 hover:text-slate-900 max-sm:h-11 max-sm:w-11 dark:text-slate-400 dark:hover:bg-white/8 dark:hover:text-slate-100',
  /**
   * The Modern toaster: clickable above an open modal, which turns pointer events off on <body>
   * (see keepModalOpenOnToast).
   */
  toaster: 'pointer-events-auto',
  /**
   * Sonner's list item around a Modern toast: Sonner's 400ms slide held to 240ms on the platform's
   * ease (Sonner turns it off under reduced motion), and a toast behind the front one in a
   * collapsed stack clipped to its edge, as Sonner's own card does.
   */
  item: 'w-full duration-[240ms]! ease-[cubic-bezier(0.2,0,0,1)]! [&[data-front=false][data-expanded=false]]:overflow-hidden [&[data-front=false][data-expanded=false]]:rounded-2xl',
} as const;

/** Sonner's toaster in the Modern style: bottom right on desktop, full width at the bottom on phones. */
export const modernToasterProps = {
  position: 'bottom-right',
  gap: 10,
  offset: 16,
  mobileOffset: 12,
  visibleToasts: 3,
  width: '380px',
} as const;

/**
 * A modal's onInteractOutside that leaves the modal open when the interaction is on a toast. A
 * Modern toast stays clickable above an open dialog (its toaster sets pointer-events back on,
 * since a Radix modal turns them off on <body>), so dismissing the error a dialog raised must
 * not also close that dialog. The caller's own handler still runs.
 */
export function keepModalOpenOnToast<E extends { target: EventTarget | null; preventDefault: () => void }>(
  handler?: (event: E) => void,
) {
  return (event: E) => {
    if (event.target instanceof Element && event.target.closest('[data-sonner-toaster]')) event.preventDefault();
    handler?.(event);
  };
}
