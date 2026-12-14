// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useState, type ReactNode } from 'react';
import { toast, type ExternalToast } from 'sonner';
import { Button } from '@/components/ui/button';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Surface } from '@/components/ui/surface';
import { Toaster } from '@/components/ui/toaster';
import { ControlStyleScope } from '@/contexts/ControlStyleContext';
import { useMountEffect } from '@/hooks/useMountEffect';
import { cn } from '@/lib/utils';
import { ToastCard } from './toastLab/directions';
import { DIRECTIONS, type Direction, type LabToast } from './toastLab/model';

/**
 * Development-only: the toast design lab. Today's toast (the Classic style, the app's own Toaster)
 * beside three Modern directions, each in light and dark, expanded and stacked, plus a trigger
 * panel that raises every variant live. Routed at /dev/toasts only in a development build
 * (appRoutes.tsx). Inventory: docs/internal/analysis/toast-inventory.md.
 */

type LabDirection = 'classic' | Direction;

const SCENARIOS: Record<string, LabToast> = {
  saved: { tone: 'success', title: 'Variable saved' },
  undo: { tone: 'success', title: 'Schedule paused', description: 'Nightly patch window will not run until you resume it.', action: { label: 'Undo' } },
  activity: { tone: 'info', title: 'Run queued on web-prod', description: 'Plan and apply, triggered by a push to main.', action: { label: 'View run' } },
  warning: { tone: 'warning', title: 'Inventory synced, but 0 hosts were discovered', description: 'Check the inventory plugin configuration and authentication.' },
  error: {
    tone: 'error',
    title: 'Could not save the variable',
    description: "A variable with the key 'AWS_REGION' already exists in this variable set. Variable keys must be unique within a variable set.",
    action: { label: 'Retry' },
  },
  loading: { tone: 'loading', title: 'Syncing inventory web-fleet', description: 'Fetching hosts from 3 sources.' },
  synced: { tone: 'success', title: 'Inventory web-fleet synced', description: '42 hosts in 6 groups.' },
};

/** The order a frame raises them: the last one raised sits in front. */
const FRAME_ORDER = ['activity', 'warning', 'error', 'loading', 'undo', 'saved'] as const;


/** Raise one lab toast in a direction, on a given toaster. */
function raise(direction: LabDirection, t: LabToast, opts: ExternalToast & { frozenAt?: number } = {}) {
  const { frozenAt, ...sonnerOpts } = opts;
  if (direction === 'classic') {
    const classicOpts: ExternalToast = {
      ...sonnerOpts,
      description: t.description,
      action: t.action ? { label: t.action.label, onClick: () => t.action?.onClick?.() } : undefined,
    };
    if (frozenAt !== undefined) classicOpts.duration = Infinity;
    if (t.tone === 'loading') return toast.loading(t.title, classicOpts);
    return toast[t.tone](t.title, classicOpts);
  }
  return toast.custom((id) => <ToastCard direction={direction} toastId={id} toast={t} frozenAt={frozenAt} />, { ...sonnerOpts, duration: Infinity });
}

/** A fixed-size stage: its transform makes Sonner's fixed toaster sit inside it. */
function Frame({ direction, dark, expanded }: { direction: LabDirection; dark: boolean; expanded: boolean }) {
  const id = `toast-lab-${direction}-${dark ? 'dark' : 'light'}-${expanded ? 'expanded' : 'stacked'}`;
  useMountEffect(() => {
    const keys = expanded ? FRAME_ORDER : (['warning', 'error', 'undo'] as const);
    keys.forEach((key, i) => {
      raise(direction, SCENARIOS[key], { toasterId: id, id: `${id}-${key}`, frozenAt: 0.35 + i * 0.08 });
    });
    return () => { keys.forEach((key) => toast.dismiss(`${id}-${key}`)); };
  });
  return (
    <figure className="min-w-0 space-y-1.5">
      <figcaption className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
        {dark ? 'Dark' : 'Light'}, {expanded ? 'every variant (expanded)' : 'three stacked (collapsed)'}
      </figcaption>
      <div
        data-toast-frame={id}
        className={cn(dark && 'dark', 'relative overflow-hidden rounded-2xl border border-slate-200 dark:border-white/10', expanded ? 'h-[760px] max-sm:h-[1000px]' : 'h-[300px] max-sm:h-[340px]')}
        style={{
          transform: 'translateZ(0)',
          backgroundImage: dark
            ? 'linear-gradient(to bottom right,#0b1020,#141a36 55%,#0b1020)'
            : 'linear-gradient(to bottom right,#f8fafc,#e7eefc 55%,#f8fafc)',
        }}
      >
        <PageSketch />
        {/* The app's own Toaster, pinned to the style the frame shows. */}
        <ControlStyleScope style={direction === 'classic' ? 'classic' : 'modern'}>
          <Toaster id={id} expand={expanded} visibleToasts={expanded ? 6 : 3} />
        </ControlStyleScope>
      </div>
    </figure>
  );
}

/** A faint page behind the toasts, so the glass directions have something to sit over. */
function PageSketch() {
  return (
    <div aria-hidden className="space-y-3 p-5">
      <div className="h-5 w-40 rounded-md bg-gradient-to-r from-purple-500/40 to-blue-500/40" />
      {[0, 1, 2, 3].map((i) => (
        <Surface key={i} variant="card" className="h-16 p-4">
          <div className="h-3 w-2/3 rounded bg-slate-300/70 dark:bg-white/10" />
          <div className="mt-2 h-3 w-1/3 rounded bg-slate-200/80 dark:bg-white/6" />
        </Surface>
      ))}
    </div>
  );
}

function Section({ direction, title, summary }: { direction: LabDirection; title: string; summary: ReactNode }) {
  return (
    <section data-toast-direction={direction} aria-label={title} className="space-y-3">
      <div>
        <h2 className="text-lg font-bold text-slate-900">{title}</h2>
        <p className="max-w-3xl text-sm text-slate-600">{summary}</p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Frame direction={direction} dark={false} expanded />
        <Frame direction={direction} dark expanded />
        <Frame direction={direction} dark={false} expanded={false} />
        <Frame direction={direction} dark expanded={false} />
      </div>
    </section>
  );
}

const LIVE_ID = 'toast-lab-live';
const LIVE_CLASSIC_ID = 'toast-lab-live-classic';

function Triggers() {
  const [direction, setDirection] = useState<LabDirection>('rail');
  const fire = (t: LabToast, opts: ExternalToast = {}) =>
    raise(direction, t, { ...opts, toasterId: direction === 'classic' ? LIVE_CLASSIC_ID : LIVE_ID });
  const settle = (outcome: LabToast) => {
    const id = fire(SCENARIOS.loading);
    window.setTimeout(() => { fire(outcome, { id }); }, 2400);
  };
  const burst = () => {
    (['saved', 'activity', 'warning', 'undo'] as const).forEach((key, i) => {
      window.setTimeout(() => { fire(SCENARIOS[key]); }, i * 180);
    });
  };
  return (
    <Surface variant="glass" className="space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm font-semibold text-slate-900">Raise live in</span>
        <SegmentedControl
          aria-label="Toast direction"
          value={direction}
          onValueChange={setDirection}
          options={[{ value: 'classic', label: 'Classic (today)' }, ...DIRECTIONS.map((d) => ({ value: d.value, label: d.label }))]}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => { fire(SCENARIOS.saved); }}>Success</Button>
        <Button variant="outline" size="sm" onClick={() => { fire(SCENARIOS.undo); }}>Success with Undo</Button>
        <Button variant="outline" size="sm" onClick={() => { fire(SCENARIOS.activity); }}>Info with description</Button>
        <Button variant="outline" size="sm" onClick={() => { fire(SCENARIOS.warning); }}>Warning</Button>
        <Button variant="outline" size="sm" onClick={() => { fire({ tone: 'error', title: 'Failed to delete workspace' }); }}>Error</Button>
        <Button variant="outline" size="sm" onClick={() => { fire(SCENARIOS.error); }}>Long API error with Retry</Button>
        <Button variant="outline" size="sm" onClick={() => { settle(SCENARIOS.synced); }}>Loading, then success</Button>
        <Button variant="outline" size="sm" onClick={() => { settle({ tone: 'error', title: 'Inventory sync failed', description: 'Authentication to the AWS EC2 plugin was refused.' }); }}>Loading, then error</Button>
        <Button variant="outline" size="sm" onClick={burst}>Burst of four</Button>
        <Button variant="outline" size="sm" onClick={() => { toast.dismiss(); }}>Dismiss all</Button>
      </div>
      <p className="text-xs text-slate-500">
        Every direction raises on the app&apos;s own Toaster, pinned to its style. The Modern directions use the shipped settings: bottom right on desktop, full width at the bottom on phones, three stacked, 240ms motion (none under reduced
        motion), paused while the pointer is over the toasts, while focus is inside one and while the tab is hidden. Alt+T moves focus to
        the toasts.
      </p>
    </Surface>
  );
}

export default function ToastLab() {
  return (
    <div className="min-h-screen space-y-8 bg-slate-50 p-3 text-slate-900 sm:p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">Toast lab</h1>
        <p className="max-w-3xl text-sm text-slate-600">
          Today&apos;s toast (Classic, unchanged) beside three Modern directions. Every toast is a real component on the app&apos;s tokens,
          raised through Sonner. Frames hold the display-time progress still for screenshots; the trigger panel raises live toasts with the
          real timing. Set the app theme to Light so the light frames render light.
        </p>
      </header>
      <Triggers />
      {/* Outside every Surface: a backdrop blur would become the fixed toaster's containing block. */}
      <ControlStyleScope style="modern">
        <Toaster id={LIVE_ID} />
      </ControlStyleScope>
      <ControlStyleScope style="classic">
        <Toaster id={LIVE_CLASSIC_ID} />
      </ControlStyleScope>
      <Section
        direction="classic"
        title="Classic: today's toast"
        summary="The app's Toaster as it ships: Sonner's default card on the shadcn background, 4s for every toast. Kept pixel-identical in the Classic style. Descriptions and actions use Sonner's built-in rendering, since no page uses them yet."
      />
      {DIRECTIONS.map((d) => (
        <Section key={d.value} direction={d.value} title={d.name} summary={d.summary} />
      ))}
    </div>
  );
}
