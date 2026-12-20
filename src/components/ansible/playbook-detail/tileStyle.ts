// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/**
 * The design labs' status tiles: three across on a desktop, one compact list on a phone. The playbook
 * page and the job template page share them. Text sizes come from `pageText`, so Modern takes the
 * shared type scale and Classic keeps the sizes these tiles had.
 */

import { cn } from '@/lib/utils';
import { pageText } from './pageText';

export const tileCard = 'p-0 max-sm:-mt-px max-sm:rounded-none max-sm:shadow-none max-sm:first:mt-0 max-sm:first:rounded-t-2xl max-sm:last:rounded-b-2xl';
export const tileButton = cn(
  'flex w-full flex-col items-start gap-1.5 rounded-xl px-[15px] py-[13px] text-left transition-colors duration-150 hover:bg-slate-900/[0.03] dark:hover:bg-white/[0.04]',
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
  'max-sm:grid max-sm:min-h-14 max-sm:grid-cols-[auto_minmax(0,1fr)] max-sm:grid-rows-[auto_auto] max-sm:items-center max-sm:gap-x-3 max-sm:gap-y-0.5 max-sm:rounded-none max-sm:px-3.5 max-sm:py-[9px]',
);
export const tileKey = `flex items-center gap-1.5 ${pageText.meta} font-semibold text-muted-foreground max-sm:row-span-2 ${pageText.phoneMono}`;
export const tileValue = `flex flex-wrap items-center gap-[7px] ${pageText.value} font-[650] max-sm:justify-end max-sm:text-sm`;
export const tileSub = `${pageText.mono} text-muted-foreground max-sm:truncate max-sm:text-right max-sm:text-xs`;
