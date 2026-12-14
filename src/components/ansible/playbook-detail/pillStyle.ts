// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/** The design lab's pill (docs/internal/design/prototypes/playbook-detail-lab), as Tailwind classes. */

/** The lab's pill: 12 px at weight 550, 2 by 9 px padding, a tinted fill and border. */
export const pillBase =
  'inline-flex items-center gap-[5px] whitespace-nowrap rounded-full border px-[9px] py-[2px] text-xs font-[550] leading-[18px]';

/** The lab's neutral pill, for facts such as the snapshot size. */
export const pillPlain = 'border-slate-300 bg-white/75 text-slate-700 dark:border-white/14 dark:bg-white/5 dark:text-slate-300 font-medium';

export const pillTone = {
  ok: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  fail: 'border-red-500/25 bg-red-500/10 text-red-600 dark:text-red-400',
  run: 'border-blue-500/25 bg-blue-500/10 text-blue-600 dark:text-blue-400',
  warn: 'border-amber-500/30 bg-amber-500/12 text-amber-700 dark:text-amber-400',
  idle: 'border-slate-500/22 bg-slate-500/10 text-slate-600 dark:text-slate-300',
};
