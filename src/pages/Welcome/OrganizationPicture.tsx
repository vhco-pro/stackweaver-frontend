// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The organization as a small picture that fills in while a person answers. It shows what really
// exists: a dashed part is still to come, a solid one is there. Creating an organization makes a
// default project, so both turn solid together.

import type { ReactNode } from 'react';
import { motion, useReducedMotionConfig } from 'motion/react';
import { FolderKanban, GitBranch, UserRound } from 'lucide-react';
import { Surface } from '@/components/ui/surface';
import { cn } from '@/lib/utils';
import type { WelcomeTool as Tool } from '@/api/welcome';
import { EASE, type PictureState } from './model';
import { Initial, ToolIcon } from './parts';

/** A part's box: a dashed outline while it is planned, which fades into a solid one once it exists. */
function Box({ on, named }: { on: boolean; named?: boolean }) {
  const layer = 'absolute inset-0 transition-opacity duration-300';
  return (
    <>
      <span className={cn(layer, 'rounded-2xl border border-dashed border-slate-400/70 bg-white/35 dark:border-white/20 dark:bg-white/[0.02]',
        named && 'border-indigo-500/60 dark:border-indigo-400/50', on && 'opacity-0')} />
      <span className={cn(layer, !on && 'opacity-0')}><Surface variant="glass" className="h-full" /></span>
    </>
  );
}

/** A thread between two parts: grey while planned, woven in the app's colours once both exist. */
function Thread({ d, on, delay = 0 }: { d: string; on: boolean; delay?: number }) {
  const still = useReducedMotionConfig();
  return (
    <>
      <path d={d} className="stroke-slate-300 dark:stroke-white/12" strokeWidth={1.5} strokeDasharray="4 5" fill="none" />
      <motion.path d={d} stroke="url(#welcome-thread)" strokeWidth={2.5} strokeLinecap="round" fill="none" initial={false}
        animate={{ pathLength: on ? 1 : 0, opacity: on ? 1 : 0 }}
        transition={still ? { duration: 0 } : { pathLength: { duration: 0.6, ease: EASE, delay }, opacity: { duration: 0.1, delay } }} />
    </>
  );
}

function Node({ x, y, width, on, named, children, className }: { x: number; y: number; width: number; on: boolean; named?: boolean; children: ReactNode; className?: string }) {
  return (
    <motion.div initial={false} animate={{ x: `${((x - width / 2) / 460) * 100}cqw`, opacity: 1 }} transition={{ duration: 0.45, ease: EASE }}
      className="absolute left-0" style={{ top: `${(y / 520) * 100}%`, width: `${(width / 460) * 100}%` }}>
      <div className="relative -translate-y-1/2">
        <Box on={on} named={named} />
        <div className={cn('relative px-4 py-3', className)}>{children}</div>
      </div>
    </motion.div>
  );
}

function Person({ label, on = true }: { label: string; on?: boolean }) {
  return (
    <motion.span initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.25, ease: EASE }} title={label}
      className={cn('grid size-10 place-items-center rounded-full border-2 text-sm font-semibold uppercase',
        on ? 'border-white bg-slate-700 text-white dark:border-slate-900 dark:bg-slate-200 dark:text-slate-900'
          : 'border-dashed border-slate-400/70 bg-slate-50 text-slate-500 dark:border-white/25 dark:bg-slate-900 dark:text-slate-400')}>
      {on ? [...label][0] : <UserRound className="size-4" />}
    </motion.span>
  );
}

/** The large picture beside the form. Decorative: every fact in it is also in the form. */
export function OrganizationPicture({ state, className }: { state: PictureState; className?: string }) {
  const { name, tools, created, git, people, you } = state;
  const both = tools.length === 2;
  const toolX = (tool: Tool) => (!both ? 230 : tool === 'opentofu' ? 118 : 342);
  const connected = git.length > 0;
  return (
    <div aria-hidden className={cn('relative aspect-[460/520] w-full max-w-[460px] select-none [container-type:inline-size]', className)}>
      <svg viewBox="0 0 460 520" className="absolute inset-0 size-full overflow-visible">
        <defs>
          {/* In user space: a straight vertical path has no width, so a bounding-box gradient would not draw. */}
          <linearGradient id="welcome-thread" gradientUnits="userSpaceOnUse" x1="60" y1="0" x2="400" y2="520">
            <stop offset="0" stopColor="#8b5cf6" /><stop offset="0.5" stopColor="#6366f1" /><stop offset="1" stopColor="#3b82f6" />
          </linearGradient>
        </defs>
        <Thread d="M230 62 V122" on={created} />
        <Thread d="M230 188 V246" on={created} delay={0.15} />
        {tools.map((tool) => {
          const x = toolX(tool);
          return (
            <g key={`${tool}-${x}`}>
              <Thread d={x === 230 ? 'M230 296 V352' : `M230 296 C230 330 ${x} 318 ${x} 352`} on={created} delay={0.3} />
              <Thread d={x === 230 ? 'M230 470 V410' : `M230 470 C230 436 ${x} 446 ${x} 410`} on={connected} />
            </g>
          );
        })}
      </svg>

      <div className="absolute inset-x-0 top-[3%] flex justify-center -space-x-2">
        <Person label={you || '?'} />
        {people.slice(0, 4).map((address) => <Person key={address} label={address} />)}
        {people.length > 4 && <Person label={`${people.length - 4}`} />}
        {people.length === 0 && <Person label="" on={false} />}
      </div>

      <Node x={230} y={155} width={320} on={created} named={!!name} className="flex items-center gap-3.5">
        {name ? <Initial name={name} /> : <span className="size-11 shrink-0 rounded-xl border border-dashed border-slate-400/70 dark:border-white/20" />}
        <span className="min-w-0">
          <span className={cn('line-clamp-2 text-lg font-bold leading-tight [overflow-wrap:anywhere]', !name && 'text-muted-foreground')}>{name || 'Your organization'}</span>
        </span>
      </Node>

      <Node x={230} y={271} width={200} on={created} className="flex items-center justify-center gap-2 text-sm">
        <FolderKanban className="size-4 shrink-0 text-muted-foreground" /> Default project
      </Node>

      {tools.map((value) => (
        <Node key={value} x={toolX(value)} y={381} width={176} on={false} className="flex items-center justify-center gap-2.5 text-sm">
          <span className="text-xl"><ToolIcon tool={value} /></span>
          {value === 'opentofu' ? 'Workspaces' : 'Playbooks'}
        </Node>
      ))}

      <Node x={230} y={490} width={240} on={connected} className="flex items-center justify-center gap-2 text-sm">
        <GitBranch className="size-4 shrink-0 text-muted-foreground" />
        <span className="truncate">{connected ? git.join(', ') : 'Your repositories'}</span>
      </Node>
    </div>
  );
}

/** The phone's version: the same facts in one row. */
export function OrganizationStrip({ state, className }: { state: PictureState; className?: string }) {
  const { name, tools, created, git, people, you } = state;
  const link = (on: boolean) => <span className={cn('h-0.5 w-5 shrink-0 rounded-full transition-colors duration-300', on ? 'bg-indigo-500' : 'bg-slate-300 dark:bg-white/15')} />;
  const dot = (on: boolean, child: ReactNode) => (
    <span className="relative grid size-9 shrink-0 place-items-center"><Box on={on} /><span className="relative">{child}</span></span>
  );
  return (
    <div aria-hidden className={cn('flex items-center justify-center', className)}>
      {dot(git.length > 0, <GitBranch className="size-4 text-muted-foreground" />)}
      {link(git.length > 0)}
      {dot(created, <span className="flex -space-x-1 text-base">{tools.map((value) => <ToolIcon key={value} tool={value} />)}</span>)}
      {link(created)}
      {name ? <Initial name={name} className={cn('size-12', !created && 'opacity-70')} /> : <span className="relative size-12"><Box on={false} /></span>}
      {link(created)}
      <span className="flex -space-x-2">
        <Person label={you || '?'} />
        {people.length > 0 ? people.slice(0, 2).map((address) => <Person key={address} label={address} />) : <Person label="" on={false} />}
      </span>
    </div>
  );
}
