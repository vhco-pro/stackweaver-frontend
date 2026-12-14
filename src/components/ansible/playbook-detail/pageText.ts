// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/**
 * The playbook page's text sizes. Modern takes the shared type scale (`textScale`, the lab's sizes
 * each 1px larger); Classic keeps the lab sizes this page had, because Classic renders exactly as
 * before (owner decision, 2026-12-14). The Classic size applies through the `data-control-style`
 * attribute that `ControlStyleProvider` sets on the document element.
 *
 * Each value is written out in full so Tailwind finds every class in the source.
 */

import { textScale } from '@/lib/controlStyles';

export const pageText = {
  /** Lab 11.5px: table headers, tile keys. */
  meta: `${textScale.meta} [[data-control-style=classic]_&]:text-[11.5px]`,
  /** Lab 12.5px: paths, chips, sub lines. */
  mono: `${textScale.mono} [[data-control-style=classic]_&]:text-[12.5px]`,
  /** Lab 13px. */
  bodySm: `${textScale.bodySm} [[data-control-style=classic]_&]:text-[13px]`,
  /** Lab 13.5px: table body, card text. */
  control: `${textScale.control} [[data-control-style=classic]_&]:text-[13.5px]`,
  /** Lab 15px: tile values. */
  value: `${textScale.value} [[data-control-style=classic]_&]:text-[15px]`,
  /** Lab 12.5px on a phone, where a component sets its own phone size. */
  phoneMono: 'max-sm:text-[13.5px] [[data-control-style=classic]_&]:max-sm:text-[12.5px]',
} as const;
