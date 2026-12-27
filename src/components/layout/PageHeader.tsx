// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import type { ComponentType, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { RAMPS, useRamp } from '@/lib/ramps';
import { cn } from '@/lib/utils';
import { useControlStyle } from '@/contexts/ControlStyleContext';
import { modernLight } from '@/lib/controlStyles';

/**
 * What the page knows about its list, which decides where the primary action shows.
 *
 * - `ready`   there is something to list, or the page has no list: the action is in the header.
 * - `empty`   nothing exists yet and no filter is applied: the header shows no action, because
 *             the empty-state card carries it.
 * - `loading` the first load is pending: a skeleton holds the action's place, so the button
 *             neither flashes in nor leaves a gap.
 * - `error`   the load failed: emptiness is unknown, so the action is shown.
 *
 * A list that is empty only because of a search or filter is `ready`, not `empty`.
 */
export type PageListState = 'ready' | 'empty' | 'loading' | 'error';

interface PageHeaderProps {
  /**
   * The page's sidebar icon, or its Settings hub card icon for a Settings page. A detail page,
   * one record such as a run, a job or a workspace, passes none and has a plain title.
   */
  icon?: ComponentType<{ className?: string }>;
  title: ReactNode;
  /** One line under the title. Detail pages pass their metadata line here. */
  subtitle?: ReactNode;
  /**
   * A page one level below another: a Settings sub-page returns to the Settings hub, a detail
   * page to its list or its parent. The label names the destination ("Back to jobs").
   */
  backTo?: { to: string; label: string };
  /** An optional row of figures under the subtitle. */
  stats?: ReactNode;
  /** The page's one primary action. Omit it for a user who may not create. */
  action?: ReactNode;
  /** Other header actions, rendered beside the primary one and always shown. */
  actions?: ReactNode;
  /**
   * Where the primary action sits among the actions: last (the default, list pages), or first,
   * as the record pages of the detail labs draw it (Launch, then Edit, then delete), where on a
   * phone it also fills the row beside the other actions.
   */
  actionPlacement?: 'start' | 'end';
  listState?: PageListState;
  className?: string;
}

/**
 * The title block every page shares: icon, theme-paired gradient title, subtitle, and the
 * actions on the right. Colours come from the enclosing `Page`'s ramp, never from the call
 * site, so a title and its button cannot disagree.
 */
export function PageHeader({
  icon: Icon,
  title,
  subtitle,
  backTo,
  stats,
  action,
  actions,
  actionPlacement = 'end',
  listState = 'ready',
  className,
}: PageHeaderProps) {
  const ramp = RAMPS[useRamp()];
  const modern = useControlStyle() === 'modern';
  // The lab's back control in Modern is 36px with a 10px radius, 44px on phone layouts; Classic
  // keeps its 40px rounded-xl control.
  const backControl = cn(
    'h-11 w-11 shrink-0 text-muted-foreground hover:text-foreground',
    modern ? 'rounded-[10px] sm:h-9 sm:w-9' : 'rounded-xl sm:h-10 sm:w-10',
  );
  const showAction = action && listState !== 'empty' && listState !== 'loading';
  const showSkeleton = action && listState === 'loading';

  return (
    <div data-page-header className={cn('flex items-start gap-4', className)}>
      {backTo && (
        <Button
          asChild
          variant="ghost"
          size="icon"
          className={backControl}
        >
          <Link to={backTo.to} aria-label={backTo.label}>
            <ArrowLeft className="h-5 w-5" />
          </Link>
        </Button>
      )}
      <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-4">
        {/* basis-72: the title block shrinks beside the actions, and they wrap under it only
            when less than that is left for it. Without a basis a long stats row would claim
            the whole line and push the actions below on any screen. */}
        <div className="min-w-0 flex-1 basis-72">
          <h1
            className={cn(
              'mb-2 flex items-center gap-3 bg-gradient-to-r bg-clip-text text-3xl font-bold text-transparent',
              modern && modernLight.title,
              ramp.title
            )}
          >
            {Icon && <Icon className={cn('h-7 w-7 shrink-0', ramp.icon)} />}
            <span className="min-w-0 break-words">{title}</span>
          </h1>
          {subtitle && <div className="text-muted-foreground">{subtitle}</div>}
          {stats && <div className="mt-2 flex flex-wrap gap-4 text-sm">{stats}</div>}
        </div>
        {(actions || showAction || showSkeleton) && (
          <div
            data-page-header-actions
            // On a phone the row may shrink to the screen, so its buttons wrap instead of running off it.
            className={cn('flex shrink-0 flex-wrap items-center gap-2 max-sm:min-w-0 max-sm:shrink', actionPlacement === 'start' && 'max-sm:w-full')}
          >
            {actionPlacement === 'end' && actions}
            {showAction &&
              (actionPlacement === 'start' ? (
                // A record page's primary action fills the phone row beside the others, as the labs draw it.
                <div data-page-header-primary className="flex max-sm:flex-1 max-sm:[&>*]:w-full">
                  {action}
                </div>
              ) : (
                action
              ))}
            {showSkeleton && <Skeleton data-testid="page-header-action-skeleton" className="h-10 w-36 rounded-xl" />}
            {actionPlacement === 'start' && actions}
          </div>
        )}
      </div>
    </div>
  );
}
