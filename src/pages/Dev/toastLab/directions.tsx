// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useRef, type ReactNode, type RefObject } from 'react';
import { toast } from 'sonner';
import { CircleAlert, CircleCheck, Info, LoaderCircle, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Surface } from '@/components/ui/surface';
import { ToastCard as ShippedToastCard } from '@/components/ui/toast-card';
import { useMountEffect } from '@/hooks/useMountEffect';
import { textScale } from '@/lib/controlStyles';
import { cn } from '@/lib/utils';
import { displayTime, type Direction, type LabToast, type Tone } from './model';

/**
 * Development-only: the Modern toast directions of the toast design lab (/dev/toasts).
 * Each is a real component on the app's tokens, raised through Sonner with toast.custom, so the
 * lab shows Sonner's own stacking, swipe and positioning. Nothing here ships until the owner
 * picks a direction (docs/internal/analysis/toast-inventory.md).
 */

const ICONS: Record<Tone, LucideIcon> = {
  success: CircleCheck,
  error: CircleAlert,
  warning: TriangleAlert,
  info: Info,
  loading: LoaderCircle,
};

/** The status colour as text or an icon: -600 in light, -400 in dark, like the form controls. */
const toneText: Record<Tone, string> = {
  success: 'text-emerald-600 dark:text-emerald-400',
  error: 'text-red-600 dark:text-red-400',
  warning: 'text-amber-600 dark:text-amber-400',
  info: 'text-blue-600 dark:text-blue-400',
  loading: 'text-violet-600 dark:text-violet-400',
};
const toneFill: Record<Tone, string> = {
  success: 'bg-emerald-500 dark:bg-emerald-400',
  error: 'bg-red-500 dark:bg-red-400',
  warning: 'bg-amber-500 dark:bg-amber-400',
  info: 'bg-blue-500 dark:bg-blue-400',
  loading: 'bg-violet-500 dark:bg-violet-400',
};

const ink = 'text-slate-900 dark:text-slate-100';
const muted = 'text-slate-600 dark:text-slate-400';

/** Errors and warnings interrupt a screen reader; the rest wait their turn. */
const roleOf = (tone: Tone) => (tone === 'error' || tone === 'warning' ? 'alert' : 'status');

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The dismiss timer and its progress animation. Sonner pauses on hover but not on keyboard focus,
 * so the toast runs its own timer (Sonner gets duration Infinity) and pauses on any of: the
 * pointer over the toast list, focus inside this toast, the tab hidden. `frozenAt` (0 to 1) holds
 * the progress still for the lab's screenshot frames.
 */
function useDismissTimer(
  toastId: string | number,
  duration: number,
  progress: RefObject<Element | null>,
  keyframes: Keyframe[],
  frozenAt?: number,
) {
  const root = useRef<HTMLDivElement>(null);
  useMountEffect(() => {
    const el = root.current;
    const bar = progress.current;
    if (!el || !Number.isFinite(duration)) return;
    const anim = bar && !reducedMotion() ? bar.animate(keyframes, { duration, easing: 'linear', fill: 'forwards' }) : undefined;
    if (frozenAt !== undefined) {
      if (anim) {
        anim.pause();
        anim.currentTime = frozenAt * duration;
      }
      return () => anim?.cancel();
    }
    let remaining = duration;
    let started = 0;
    let handle: number | undefined;
    let hovered = false;
    let focused = false;
    const sync = () => {
      const paused = hovered || focused || document.hidden;
      if (paused && handle !== undefined) {
        window.clearTimeout(handle);
        handle = undefined;
        remaining -= performance.now() - started;
        anim?.pause();
      } else if (!paused && handle === undefined) {
        started = performance.now();
        handle = window.setTimeout(() => toast.dismiss(toastId), Math.max(0, remaining));
        anim?.play();
      }
    };
    const list = el.closest('[data-sonner-toaster]') ?? el;
    const enter = () => { hovered = true; sync(); };
    const leave = () => { hovered = false; sync(); };
    const focusIn = () => { focused = true; sync(); };
    const focusOut = (e: FocusEvent) => {
      if (e.relatedTarget instanceof Node && el.contains(e.relatedTarget)) return;
      focused = false;
      sync();
    };
    list.addEventListener('pointerenter', enter);
    list.addEventListener('pointerleave', leave);
    el.addEventListener('focusin', focusIn);
    el.addEventListener('focusout', focusOut);
    document.addEventListener('visibilitychange', sync);
    sync();
    return () => {
      list.removeEventListener('pointerenter', enter);
      list.removeEventListener('pointerleave', leave);
      el.removeEventListener('focusin', focusIn);
      el.removeEventListener('focusout', focusOut);
      document.removeEventListener('visibilitychange', sync);
      window.clearTimeout(handle);
      anim?.cancel();
    };
  });
  return root;
}

function StatusIcon({ tone, className }: { tone: Tone; className?: string }) {
  const Icon = ICONS[tone];
  return <Icon aria-hidden className={cn('shrink-0', tone === 'loading' && 'motion-safe:animate-spin', className)} />;
}

/** The dismiss control: a ghost icon Button, 28px on desktop and a 44px target on phones. */
function Dismiss({ toastId, children }: { toastId: string | number; children?: ReactNode }) {
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label="Dismiss notification"
      onClick={() => { toast.dismiss(toastId); }}
      className="relative h-7 w-7 shrink-0 rounded-lg text-slate-500 hover:bg-slate-900/5 hover:text-slate-900 max-sm:h-11 max-sm:w-11 dark:text-slate-400 dark:hover:bg-white/8 dark:hover:text-slate-100"
    >
      {children}
      <X aria-hidden className="h-4 w-4" />
    </Button>
  );
}

function ActionButton({ action, toastId, variant = 'outline' }: { action: NonNullable<LabToast['action']>; toastId: string | number; variant?: 'outline' | 'ghost' }) {
  return (
    <Button
      variant={variant}
      size="sm"
      onClick={() => {
        action.onClick?.();
        toast.dismiss(toastId);
      }}
    >
      {action.label}
    </Button>
  );
}

interface CardProps {
  toastId: string | number;
  toast: LabToast;
  /** Hold the progress still at this fraction (0 to 1), for screenshots. */
  frozenAt?: number;
}

/** A: the app's card with a status rail and a bottom hairline timer. */
function RailToast({ toastId, toast: t, frozenAt }: CardProps) {
  const bar = useRef<HTMLSpanElement>(null);
  const root = useDismissTimer(toastId, displayTime(t), bar, [{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], frozenAt);
  return (
    <Surface ref={root} variant="card" role={roleOf(t.tone)} className="relative flex w-full items-start gap-3 overflow-hidden py-3 pl-4 pr-2">
      <span aria-hidden className={cn('absolute inset-y-0 left-0 w-[3px]', toneFill[t.tone])} />
      <StatusIcon tone={t.tone} className={cn('mt-[3px] h-[18px] w-[18px]', toneText[t.tone])} />
      <div className="min-w-0 flex-1 py-px">
        <p className={cn(textScale.control, 'font-semibold leading-snug', ink)}>{t.title}</p>
        {t.description && <p className={cn(textScale.bodySm, 'mt-0.5 leading-snug', muted)}>{t.description}</p>}
        {t.action && (
          <div className="mt-2.5 flex gap-2">
            <ActionButton action={t.action} toastId={toastId} />
          </div>
        )}
      </div>
      <Dismiss toastId={toastId} />
      {t.tone !== 'loading' && (
        <span ref={bar} aria-hidden className={cn('absolute bottom-0 left-0 h-[2px] w-full origin-left opacity-60 motion-reduce:hidden', toneFill[t.tone])} />
      )}
    </Surface>
  );
}

/**
 * A lab toast in a direction. A (rail) is the lab's own and was not picked. B and C are the
 * shipped ToastCard in its frosted and glass styles (owner decision, 2026-12-14), so the lab
 * shows exactly what the app draws.
 */
export function ToastCard({ direction, toastId, toast: t, frozenAt }: CardProps & { direction: Direction }) {
  if (direction === 'rail') return <RailToast toastId={toastId} toast={t} frozenAt={frozenAt} />;
  return (
    <ShippedToastCard
      style={direction === 'tile' ? 'frosted' : 'glass'}
      toastId={toastId}
      tone={t.tone}
      title={t.title}
      description={t.description}
      action={t.action ? { label: t.action.label, onClick: () => t.action?.onClick?.() } : undefined}
      duration={displayTime(t)}
      frozenAt={frozenAt}
    />
  );
}
