// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/**
 * Class recipes for the two control styles. `modern` reproduces the design labs
 * (docs/internal/design/prototypes/playbook-detail-lab and job-template-detail-lab): a translucent
 * chip fill, a 1px hairline border, a 10px radius, 36px controls that grow to 44px on phone
 * layouts, a 13.5px label, and menus on a frosted surface. `classic` is the earlier shadcn look,
 * kept byte-for-byte behind the Preferences switch.
 *
 * The recipes are applied through cva and cn(), so a call site's className still wins over them.
 */
export type ControlStyle = 'modern' | 'classic';

export const CONTROL_STYLE_STORAGE_KEY = 'control-style';

export function parseControlStyle(value: string | null | undefined): ControlStyle {
  return value === 'classic' ? 'classic' : 'modern';
}

// The lab's tokens, theme-paired: --hair2 (slate-300 / white 14%), --chip (white 75% /
// white 4.5%), --hover (slate-900 5% / white 6%), --faint (slate-400 / slate-500).
const hairline = 'border border-slate-300 dark:border-white/14';
const chip = 'bg-white/75 dark:bg-white/[0.045]';
const ink = 'text-slate-900 dark:text-slate-100';
const lift = 'hover:bg-slate-900/5 hover:border-slate-400 dark:hover:bg-white/6 dark:hover:border-slate-500';
const motion =
  'transition-[background-color,border-color,color,transform] duration-150 ease-out active:scale-[.97] motion-reduce:active:scale-100';

/** The outline button's skin and type in the modern style. Height and padding come per size. */
export const modernOutline = [
  'gap-[7px] rounded-[10px] text-[13.5px] font-[550]',
  hairline,
  chip,
  ink,
  lift,
  motion,
].join(' ');

/** Modern outline sizes: 36px (the lab's .btn) and 44px on phone layouts. */
export const modernOutlineSize = {
  default: 'h-9 px-[13px] py-0 max-sm:h-11',
  sm: 'h-9 px-[13px] py-0 max-sm:h-11',
  lg: 'h-11 px-6 py-0',
  icon: 'h-9 w-9 p-0 max-sm:h-11 max-sm:w-11',
} as const;

/** The search field shell (the lab's .jf-search): the input inside it is borderless. */
export const searchField = {
  modern: [
    'flex items-center gap-2 h-9 max-sm:h-11 px-3 rounded-[10px] text-muted-foreground',
    hairline,
    chip,
    'transition-[border-color] duration-150 ease-out hover:border-slate-400 dark:hover:border-slate-500',
    // The lab's accent focus (violet-600 / violet-400): a violet border and a soft violet ring,
    // still clearly visible to keyboard users.
    'focus-within:border-violet-600 focus-within:ring-[3px] focus-within:ring-violet-600/25',
    'dark:focus-within:border-violet-400 dark:focus-within:ring-violet-400/25',
  ].join(' '),
  modernInput:
    'h-full w-full min-w-0 border-0 bg-transparent p-0 text-[13.5px] text-foreground placeholder:text-muted-foreground outline-none',
} as const;

/** The Select trigger, matching the outline button. */
export const modernSelectTrigger = [
  'h-9 max-sm:h-11 px-3 py-0 gap-2 rounded-[10px] text-[13.5px] font-[550]',
  hairline,
  chip,
  ink,
  'transition-[background-color,border-color] duration-150 ease-out hover:bg-slate-900/5 hover:border-slate-400 dark:hover:bg-white/6 dark:hover:border-slate-500',
].join(' ');

/**
 * An open menu (Select and DropdownMenu content): a frosted surface with a hairline border, a
 * 12px radius and a soft shadow, in the glassSurface family but opaque enough to read over a page.
 */
export const modernMenuSurface = [
  'rounded-xl border border-slate-200 bg-white/90 text-slate-900 backdrop-blur-xl',
  'shadow-[0_1px_2px_rgb(15_23_42/0.06),0_12px_32px_-8px_rgb(15_23_42/0.22)]',
  'dark:border-white/10 dark:bg-slate-900/85 dark:text-slate-100 dark:shadow-[0_1px_2px_rgb(0_0_0/0.3),0_16px_40px_-8px_rgb(0_0_0/0.6)]',
].join(' ');

/** A menu item: 13.5px, 8px radius, a subtle hover and active fill. */
export const modernMenuItem = [
  'rounded-lg py-2 text-[13.5px] transition-colors duration-150 ease-out',
  // No focus text colour of its own: a red (delete) entry's `focus:text-destructive` must win
  // in both themes, and a dark-only text class would survive cn() beside it.
  'focus:bg-slate-900/5 dark:focus:bg-white/8',
  // A red (delete) entry uses the lab's red (the dark `destructive` token is too dark to read on
  // a dark menu) and the quiet destructive hover: a 10% red fill, like dangerOutline.
  '[&.text-destructive]:text-red-600 dark:[&.text-destructive]:text-red-400',
  '[&.text-destructive]:focus:text-red-600 dark:[&.text-destructive]:focus:text-red-400',
  '[&.text-destructive]:focus:bg-red-600/10 dark:[&.text-destructive]:focus:bg-red-400/10',
  'data-[state=checked]:font-[550]',
].join(' ');

/** The muted check mark of a selected menu item. */
export const modernMenuCheck = 'text-muted-foreground';
