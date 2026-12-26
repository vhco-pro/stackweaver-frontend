// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/**
 * Today's runs of one schedule on a 24-hour lane in the schedule's own zone (the Schedules lab's
 * list): past runs coloured by status, the rest of today's slots from the scheduler, the next run
 * hollow and a line for now. A lane cut short by a limit ends with a "+" marker.
 */

import type { ScheduleRun } from '@/api/ansible';
import type { Upcoming } from '@/lib/schedules/api';
import { textScale } from '@/lib/controlStyles';
import { showClock, wallDayAt, wallTimeAt, zonedParts } from '@/lib/schedules/time';
import { cn } from '@/lib/utils';

type TickState = 'ok' | 'fail' | 'run' | 'idle' | 'next' | 'off';

interface Tick {
  key: string;
  minutes: number;
  label: string;
  state: TickState;
}

const TICK: Record<TickState, string> = {
  ok: 'bg-emerald-500',
  fail: 'bg-red-500',
  run: 'bg-blue-500',
  idle: 'bg-slate-400 dark:bg-slate-500',
  next: 'w-1.5 -ml-[3px] border-[1.5px] border-slate-400 bg-transparent dark:border-slate-500',
  off: 'border border-dashed border-slate-300 bg-transparent dark:border-white/15',
};

function pastState(status: ScheduleRun['status']): TickState {
  switch (status) {
    case 'successful':
      return 'ok';
    case 'failed':
      return 'fail';
    case 'running':
    case 'pending':
      return 'run';
    case 'canceled':
    case 'skipped':
      return 'idle';
  }
}

export interface ScheduleLaneProps {
  name: string;
  timezone: string;
  /** The runs the schedule created (recent-runs); undefined against an API without them. */
  recentRuns?: ScheduleRun[];
  /** The scheduler's upcoming runs to the end of the window read; null without S1. */
  upcoming: Upcoming | null | undefined;
  /** The schedule or its target is off: today's slots show as dashed outlines. */
  off: boolean;
  /** recent-runs-truncated or S1's truncated. */
  truncated: 'recent' | 'upcoming' | null;
  now: number;
}

export function ScheduleLane({ name, timezone, recentRuns, upcoming, off, truncated, now }: ScheduleLaneProps) {
  const today = zonedParts(now, timezone);
  const ticks: Tick[] = [];
  let skipped = 0;
  for (const run of recentRuns ?? []) {
    // A skipped occurrence stands at the time it was due.
    const skip = run.kind === 'skipped';
    const at = zonedParts((skip && run.scheduledFor) || run.createdAt, timezone);
    if (at.day !== today.day) continue;
    if (skip) skipped += 1;
    ticks.push({ key: `p-${run.id}`, minutes: at.minutes, label: `${showClock(at.time)} ${run.status}`, state: off ? 'off' : pastState(run.status) });
  }
  let nextMarked = false;
  for (const run of upcoming?.runs ?? []) {
    if (wallDayAt(run.at, run.utcOffsetSeconds) !== today.day) continue;
    const time = wallTimeAt(run.at, run.utcOffsetSeconds);
    const [h, m] = time.split(':').map(Number);
    const state: TickState = off ? 'off' : nextMarked ? 'idle' : 'next';
    nextMarked = true;
    ticks.push({ key: `u-${run.at}`, minutes: h * 60 + m, label: `${showClock(time)} ${run.zoneAbbreviation}${state === 'next' ? ', next' : ''}`, state });
  }
  const nowPos = (today.minutes / 1440) * 100;
  const truncatedLabel = truncated === 'recent' ? 'Lane shows the newest 100 runs' : truncated === 'upcoming' ? 'Lane shows the next 200 runs' : null;

  return (
    <div className="min-w-[150px]">
      <div
        role="img"
        aria-label={`Today's runs of ${name}: ${ticks.length - skipped}${skipped ? `, ${skipped} skipped` : ''}${truncatedLabel ? `. ${truncatedLabel}` : ''}`}
        className="relative h-[22px] w-full rounded-md border border-slate-200 bg-slate-900/[0.04] dark:border-white/10 dark:bg-white/[0.05]"
      >
        {ticks.map((t) => (
          <i
            key={t.key}
            title={t.label}
            data-tick={t.state}
            className={cn('absolute top-1 -ml-0.5 h-3 w-1 rounded-sm', TICK[t.state])}
            style={{ left: `${((t.minutes / 1440) * 100).toFixed(2)}%` }}
          />
        ))}
        <span aria-hidden="true" title="Now" className="absolute -bottom-[3px] -top-[3px] w-0.5 rounded-sm bg-violet-600 dark:bg-violet-400" style={{ left: `${nowPos.toFixed(2)}%` }} />
        {truncatedLabel && (
          <span aria-hidden="true" title={truncatedLabel} className={cn('absolute -right-3 top-0 font-semibold text-muted-foreground', textScale.meta)}>
            +
          </span>
        )}
      </div>
      <div aria-hidden="true" className={cn('mt-0.5 flex justify-between tabular-nums text-slate-400 dark:text-slate-500', textScale.meta)}>
        <span>00</span>
        <span>06</span>
        <span>12</span>
        <span>18</span>
        <span>24</span>
      </div>
      {truncatedLabel && <span className={cn('sr-only')}>{truncatedLabel}</span>}
    </div>
  );
}
