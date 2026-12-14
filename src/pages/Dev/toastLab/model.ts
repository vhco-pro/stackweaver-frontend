// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/** Development-only: the toast lab's toast model, directions and display-time rule. */

import { toastDisplayTime } from '@/lib/toastStyles';

export type Tone = 'success' | 'error' | 'warning' | 'info' | 'loading';
export type Direction = 'rail' | 'tile' | 'edge';

export interface LabToast {
  tone: Tone;
  title: string;
  description?: string;
  action?: { label: string; onClick?: () => void };
}

export const DIRECTIONS: { value: Direction; label: string; name: string; summary: string }[] = [
  {
    value: 'rail',
    label: 'A Rail',
    name: 'A: Surface card with a status rail (not picked)',
    summary:
      "The app's own card (Surface, the labs' .card in light), a 3px status rail on the left edge, the status icon, title and description on the type scale, the action as the shared outline Button below the text, and a hairline at the bottom that runs down with the display time.",
  },
  {
    value: 'tile',
    label: 'B Tile',
    name: 'B: Frosted layer with an icon tile (shipped: Notifications, Frosted, the default)',
    summary:
      'The frosted surface every floating layer already uses (Select and menu content), so a toast reads as one more layer above the page. Status sits in a tinted 32px icon tile, the action sits to the right of the text, and the time left is a thin ring drawn around the dismiss button.',
  },
  {
    value: 'edge',
    label: 'C Edge',
    name: 'C: Glass with a glowing edge (shipped: Notifications, Glass)',
    summary:
      "The platform's glass and coloured shadows: a translucent, blurred card, a soft shadow in the status colour and a 2px gradient edge along the top that shortens as time runs out. One compact row for the common one-sentence toast; a description adds a second line.",
  },
];

/** The shipped display-time rule (lib/toastStyles.ts). */
export function displayTime(t: LabToast): number {
  return toastDisplayTime(t.tone, t.title.length + (t.description?.length ?? 0), Boolean(t.action));
}
