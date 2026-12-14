// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/**
 * The design lab's table (.tbl) for the playbook page's sections: 13.5 px rows, small muted
 * headers, 18 px outer padding, and on a phone each row a two-column card, its last cell on the
 * right.
 */

import { pageText } from './pageText';

export const table = pageText.control;
export const head = 'max-sm:hidden';
export const th =
  `h-auto whitespace-nowrap px-3 py-2 ${pageText.meta} font-semibold text-muted-foreground first:pl-[18px] last:pr-[18px]`;
export const row =
  'max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:gap-x-2.5 max-sm:gap-y-1 max-sm:px-4 max-sm:py-2.5';
export const td = 'px-3 py-2.5 align-middle first:pl-[18px] last:pr-[18px] max-sm:p-0 max-sm:first:pl-0 max-sm:last:pr-0';
/** The right-hand cell, which spans the row's lines on a phone. */
export const tdRight = 'max-sm:col-start-2 max-sm:row-span-3 max-sm:row-start-1 max-sm:self-center';
export const tsub = 'text-xs text-muted-foreground';
export const foot = 'border-t border-slate-200 px-[18px] py-2.5 text-xs text-muted-foreground dark:border-white/8';
