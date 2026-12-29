// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { STATUS_TONES } from '@/lib/ramps';

/** The design lab's pill (docs/internal/design/prototypes/playbook-detail-lab), as Tailwind classes. */

/** The lab's pill: 12 px at weight 550, 2 by 9 px padding, a tinted fill and border. */
export const pillBase =
  'inline-flex items-center gap-[5px] whitespace-nowrap rounded-full border px-[9px] py-[2px] text-xs font-[550] leading-[18px]';

/** The lab's neutral pill, for facts such as the snapshot size. */
export const pillPlain = 'border-slate-300 bg-white/75 text-slate-700 dark:border-white/14 dark:bg-white/5 dark:text-slate-300 font-medium';

/** The status tints, shared with every status badge (STATUS_TONES in lib/ramps.ts). */
export const pillTone = STATUS_TONES;
