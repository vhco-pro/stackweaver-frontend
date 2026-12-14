// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useRef, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { toast as sonner } from 'sonner';
import { CircleAlert, CircleCheck, Info, LoaderCircle, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToastStyle } from '@/contexts/ToastStyleContext';
import { useMountEffect } from '@/hooks/useMountEffect';
import { textScale } from '@/lib/controlStyles';
import { toastRecipes as r, toastRole, toastToneText, type ToastStyle, type ToastTone } from '@/lib/toastStyles';
import { cn } from '@/lib/utils';

/**
 * The Modern style's toast, raised by `toast` (lib/toast.tsx) through Sonner's custom toast. It
 * draws the user's toast style (Settings, Preferences, Notifications): `frosted` or `glass`.
 * Sonner still places, stacks and swipes it; the card runs its own timer, because Sonner pauses
 * on hover but not on keyboard focus.
 */
export interface ToastCardProps {
  toastId: string | number;
  tone: ToastTone;
  title: ReactNode;
  description?: ReactNode;
  action?: { label: ReactNode; onClick: (event: MouseEvent<HTMLButtonElement>) => void };
  /** An action the caller drew itself (Sonner accepts a node), shown where the button goes. */
  actionNode?: ReactNode;
  /** How long it stays, in ms; Infinity until dismissed or replaced. */
  duration: number;
  /** Draw this style instead of the user's (the toast lab). */
  style?: ToastStyle;
  /** Hold the progress still at this fraction, 0 to 1, with no timer (the toast lab's frames). */
  frozenAt?: number;
}

const ICONS: Record<ToastTone, LucideIcon> = {
  success: CircleCheck,
  error: CircleAlert,
  warning: TriangleAlert,
  info: Info,
  loading: LoaderCircle,
};

const reducedMotion = () =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The dismiss timer and its progress animation. It pauses on any of: the pointer over the toast
 * list (where Sonner also expands the stack), focus inside this toast, the tab hidden.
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
    const anim =
      bar && typeof bar.animate === 'function' && !reducedMotion()
        ? bar.animate(keyframes, { duration, easing: 'linear', fill: 'forwards' })
        : undefined;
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
        handle = window.setTimeout(() => sonner.dismiss(toastId), Math.max(0, remaining));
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

function StatusIcon({ tone, className }: { tone: ToastTone; className?: string }) {
  const Icon = ICONS[tone];
  return <Icon aria-hidden className={cn('shrink-0', tone === 'loading' && 'motion-safe:animate-spin', className)} />;
}

function Dismiss({ toastId, children }: { toastId: string | number; children?: ReactNode }) {
  return (
    <Button variant="ghost" size="icon" aria-label="Dismiss notification" onClick={() => { sonner.dismiss(toastId); }} className={r.dismiss}>
      {children}
      <X aria-hidden className="h-4 w-4" />
    </Button>
  );
}

function Action({ action, toastId, variant }: { action: NonNullable<ToastCardProps['action']>; toastId: string | number; variant: 'outline' | 'ghost' }) {
  return (
    <Button
      variant={variant}
      size="sm"
      onClick={(event) => {
        action.onClick(event);
        // Like Sonner's own action: the toast closes unless the handler prevented it.
        if (!event.defaultPrevented) sonner.dismiss(toastId);
      }}
    >
      {action.label}
    </Button>
  );
}

const RING = 2 * Math.PI * 13;

/** B: the frosted layer, a tinted icon tile, and a countdown ring around dismiss. */
function FrostedToast({ toastId, tone, title, description, action, actionNode, duration, frozenAt }: ToastCardProps) {
  const ring = useRef<SVGCircleElement>(null);
  const root = useDismissTimer(toastId, duration, ring, [{ strokeDashoffset: '0' }, { strokeDashoffset: `${RING}` }], frozenAt);
  return (
    <div ref={root} role={toastRole(tone)} data-toast-style="frosted" className={r.frosted.surface}>
      <span aria-hidden className={cn(r.frosted.tile, r.frosted.tileTone[tone], toastToneText[tone])}>
        <StatusIcon tone={tone} className="h-4 w-4" />
      </span>
      <div className={cn('min-w-0 flex-1', description ? 'pt-px' : 'self-center')}>
        <p className={cn(textScale.control, r.title)}>{title}</p>
        {description && <p className={cn(textScale.bodySm, r.description)}>{description}</p>}
      </div>
      {(action ?? actionNode) && (
        <div className="shrink-0 self-center">
          {action ? <Action action={action} toastId={toastId} variant="outline" /> : actionNode}
        </div>
      )}
      <div className="shrink-0 self-center">
        <Dismiss toastId={toastId}>
          {Number.isFinite(duration) && (
            <svg aria-hidden viewBox="0 0 30 30" className="pointer-events-none absolute inset-0 m-auto h-[30px] w-[30px] -rotate-90 motion-reduce:hidden">
              <circle cx="15" cy="15" r="13" fill="none" strokeWidth="1.5" className={r.frosted.ringTrack} />
              <circle
                ref={ring}
                cx="15"
                cy="15"
                r="13"
                fill="none"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeDasharray={RING}
                className={r.frosted.ringTone[tone]}
              />
            </svg>
          )}
        </Dismiss>
      </div>
    </div>
  );
}

/** C: glass with a coloured glow and a top edge that is also the timer. */
function GlassToast({ toastId, tone, title, description, action, actionNode, duration, frozenAt }: ToastCardProps) {
  const edge = useRef<HTMLSpanElement>(null);
  const root = useDismissTimer(toastId, duration, edge, [{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], frozenAt);
  return (
    <div ref={root} role={toastRole(tone)} data-toast-style="glass" className={cn(r.glass.surface, r.glass.glow[tone])}>
      <span aria-hidden className={r.glass.edgeTrack} />
      <span ref={edge} aria-hidden className={cn(r.glass.edge, r.glass.edgeTone[tone], tone === 'loading' && 'motion-safe:animate-pulse')} />
      <div className={cn('flex gap-2.5 py-2 pl-3.5 pr-1.5', description ? 'items-start pt-3' : 'items-center')}>
        <StatusIcon tone={tone} className={cn('h-4 w-4', description && 'mt-[3px]', toastToneText[tone])} />
        <div className="min-w-0 flex-1 py-1">
          <p className={cn(textScale.control, r.glassTitle)}>{title}</p>
          {description && <p className={cn(textScale.bodySm, r.description)}>{description}</p>}
        </div>
        {action ? <Action action={action} toastId={toastId} variant="ghost" /> : actionNode}
        <Dismiss toastId={toastId} />
      </div>
    </div>
  );
}

export function ToastCard({ style, ...props }: ToastCardProps) {
  const userStyle = useToastStyle();
  return (style ?? userStyle) === 'glass' ? <GlassToast {...props} /> : <FrostedToast {...props} />;
}
