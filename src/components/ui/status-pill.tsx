// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { LucideIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { STATUS_TONES, type StatusTone } from '@/lib/ramps';
import { cn } from '@/lib/utils';

interface StatusPillProps {
  tone: StatusTone;
  icon?: LucideIcon;
  /** Spin the icon: something is in progress. */
  spin?: boolean;
  className?: string;
  children: React.ReactNode;
}

/**
 * A status as a soft tinted pill with its icon and its state in words. Every status badge is
 * this one component (never a solid Badge); the tints are STATUS_TONES in lib/ramps.ts.
 */
export function StatusPill({ tone, icon: Icon, spin, className, children }: StatusPillProps) {
  return (
    <Badge variant="outline" className={cn('shrink-0 gap-1 whitespace-nowrap font-medium', STATUS_TONES[tone], className)}>
      {Icon && <Icon aria-hidden="true" className={cn('h-3 w-3', spin && 'animate-spin motion-reduce:animate-none')} />}
      {children}
    </Badge>
  );
}
