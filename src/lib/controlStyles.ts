// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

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

/**
 * The Modern style's type scale for controls and the page text around them: the design labs'
 * sizes, each 1px larger, and never smaller than main's Classic size for the same text (owner
 * decisions, 2026-12-13). Named by role so pages map onto it one to one. Code viewers keep
 * their own size.
 *
 *   meta 12.5px   (lab 11.5) timestamps, counts, footnotes
 *   label 14px    (lab 12)   field labels (600) and hints; never below main's 14px
 *   mono 13.5px   (lab 12.5) code in fields, chips
 *   bodySm 14px   (lab 13)   small buttons, segments, secondary text
 *   control 14.5px (lab 13.5) field text, menu items, buttons, choice labels
 *   value 16px    (lab 15)   a tile's or summary's headline value
 */
export const textScale = {
  meta: 'text-[12.5px]',
  label: 'text-[14px]',
  mono: 'text-[13.5px]',
  bodySm: 'text-[14px]',
  control: 'text-[14.5px]',
  value: 'text-[16px]',
} as const;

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
  'gap-[7px] rounded-[10px] text-[14.5px] font-[550]',
  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-600 focus-visible:border-blue-600 dark:focus-visible:outline-blue-400 dark:focus-visible:border-blue-400 focus-visible:ring-0 focus-visible:ring-offset-0',
  hairline,
  chip,
  ink,
  lift,
  motion,
].join(' ');

/** Modern outline sizes: 36px (the lab's .btn) and 44px on phone layouts. */
export const modernOutlineSize = {
  default: 'h-9 px-[13px] py-0 max-sm:h-11',
  // The lab's .btn.sm: 32px, 10px inset, 13px type; 44px on phone layouts.
  sm: 'h-8 px-[10px] py-0 text-[14px] max-sm:h-11',
  lg: 'h-11 px-6 py-0',
  icon: 'h-9 w-9 p-0 max-sm:h-11 max-sm:w-11',
} as const;

// The keyboard focus: one 2px blue stroke inside the control's own edge (see labFocus), in the
// blue end of the app's gradient: blue-600 in light, blue-400 in dark (owner decisions,
// 2026-12-13). Against the light page and field blue-600 is about 5:1, blue-400 against the dark
// page about 7.5:1, above WCAG 2.2's 3:1 for a focus indicator. This one is for a box whose inner
// input has the focus (the lab's .inp wrapper and the search field).
const accentFocusWithin =
  'has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-blue-600 has-[:focus-visible]:border-blue-600 dark:has-[:focus-visible]:outline-blue-400 dark:has-[:focus-visible]:border-blue-400';

/** The search field shell (the lab's .jf-search): the input inside it is borderless. */
export const searchField = {
  modern: [
    'flex items-center gap-2 h-9 max-sm:h-11 px-3 rounded-[10px] text-muted-foreground',
    hairline,
    chip,
    'transition-[border-color] duration-150 ease-out hover:border-slate-400 dark:hover:border-slate-500',
    accentFocusWithin,
  ].join(' '),
  modernInput:
    // On a phone the input itself is 44 px tall, centred over the shell's 1 px borders.
    'h-full max-sm:h-11 w-full min-w-0 border-0 bg-transparent p-0 text-[14.5px] text-foreground placeholder:text-muted-foreground outline-none',
} as const;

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
  // On a phone each entry is a 44 px touch target.
  'rounded-lg py-2 max-sm:min-h-11 text-[14.5px] transition-colors duration-150 ease-out',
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

// ---------------------------------------------------------------------------------------------
// Form controls. Every recipe below is read from docs/internal/design/prototypes/schedules-lab
// (its editor: .fld, .inp, .inp.sel, textarea.inp, .seg.ed-seg, .dchip, .sw) with the lab's
// tokens: --hair2 (slate-300 / white 14%), --chip, --fg (slate-900 / slate-100), --fg2
// (slate-700 / slate-300), --muted (slate-500 / slate-400), --hover (slate-900 5% / white 6%),
// --violet (violet-600 / violet-400). The focus is the lab's `.app :focus-visible { outline: 2px
// solid }`, drawn inside the edge, in blue-600 / blue-400 (see labFocus). Classic is the earlier shadcn recipe of the
// same control, class for class. The primitives in components/ui are the only readers; no page
// restyles a control (design-system.guard.test.ts, controlOverride).
// ---------------------------------------------------------------------------------------------

/**
 * The keyboard focus: one blue stroke inside the control's own edge. A 2px outline drawn 2px
 * inward covers the 1px border and one pixel inside it, following the radius. It is a single
 * shape (no border plus a separate ring that can show a seam at fractional display scales) and
 * nothing sits outside the box, so no scrolling container can clip it.
 */
export const labFocus =
  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-600 focus-visible:border-blue-600 dark:focus-visible:outline-blue-400 dark:focus-visible:border-blue-400 focus-visible:ring-0 focus-visible:ring-offset-0';
/** The same for a control without a border (a segment, the switch track). */
export const edgeFocus = labFocus;
const labFocusWithin = accentFocusWithin;

const fieldBox = [hairline, chip, ink, 'rounded-[10px] text-[14.5px] min-w-0'].join(' ');
const fieldHover = 'transition-[border-color] duration-150 ease-out hover:border-slate-400 dark:hover:border-slate-500';
const fieldPlaceholder = 'placeholder:text-slate-500 dark:placeholder:text-slate-400';
const fieldDisabled = 'disabled:cursor-not-allowed disabled:opacity-50';
// A field marked aria-invalid (Field sets it with an error) takes the lab's red border.
const fieldInvalid = 'aria-invalid:border-red-600 dark:aria-invalid:border-red-400';

export const fieldRecipes = {
  modern: {
    /** .inp: 36px, 44px on phone layouts, 11px inset. */
    // A number field is a plain box, as in the lab (no stepper arrows).
    input: ['flex h-9 max-sm:h-11 w-full px-[11px] py-0 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none', fieldBox, fieldHover, fieldPlaceholder, fieldDisabled, fieldInvalid, labFocus, 'file:h-full file:border-0 file:bg-transparent file:text-[13.5px] file:font-medium file:text-foreground'].join(' '),
    /** The compact field (the lab's .btn.sm height). */
    inputSm: 'h-8 max-sm:h-11 text-[14px]',
    inputLg: 'h-11',
    inputXl: 'h-14 text-xl sm:text-2xl',
    /** A one-time code: large centred digits. */
    inputCode: 'h-12 max-sm:h-12 text-center text-2xl tracking-widest',
    /** A trigger that holds chips (a multi-select): the field box, growing with its content. */
    pickerBox: 'h-auto min-h-9 max-sm:min-h-11 py-1 cursor-pointer',
    /** .inp as a wrapper: an icon or button beside a borderless input. */
    adorned: ['flex h-9 max-sm:h-11 w-full items-center gap-2 px-[11px]', fieldBox, fieldHover, labFocusWithin, 'has-[[aria-invalid=true]]:border-red-600 dark:has-[[aria-invalid=true]]:border-red-400', 'text-slate-500 dark:text-slate-400'].join(' '),
    // On a phone the input also covers the box's 1px border, so the whole 44px box takes a tap.
    adornedInput: ['h-full max-sm:-my-px max-sm:h-[calc(100%+2px)] w-full min-w-0 border-0 bg-transparent p-0 text-[14.5px] text-slate-900 dark:text-slate-100 outline-none', fieldPlaceholder, fieldDisabled].join(' '),
    /** textarea.inp: at least 72px, 8px 11px inset, vertical resize. */
    textarea: ['flex min-h-[72px] w-full px-[11px] py-2 resize-y', fieldBox, fieldHover, fieldPlaceholder, fieldDisabled, fieldInvalid, labFocus].join(' '),
    /** .mono inside a field: the lab's code face at 12.5px. */
    mono: 'font-mono text-[14px]',
    /** Code that was 12px in the Classic style. */
    monoSm: 'font-mono text-[13.5px]',
    /** .inp.sel: the field box with the value left and the chevron right. */
    selectTrigger: ['flex h-9 max-sm:h-11 w-full items-center justify-between gap-2 px-[11px] py-0 text-left', fieldBox, fieldHover, fieldDisabled, fieldInvalid, labFocus, 'focus:outline-none', 'data-[placeholder]:text-slate-500 dark:data-[placeholder]:text-slate-400 [&>span]:line-clamp-1'].join(' '),
    chevron: 'h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400',
    /** .fld: label, control and hint 5px apart. */
    field: 'flex min-w-0 flex-col gap-[5px]',
    fieldSm: 'flex min-w-0 flex-col gap-[5px]',
    /** .fld > label: 12px semibold in --fg2. */
    label: 'text-[14px] font-semibold leading-tight text-slate-700 dark:text-slate-300',
    /** .hint: 12px in --muted. */
    hint: 'text-[14px] text-slate-500 dark:text-slate-400',
    /** A hint that was 12px in Classic: one step smaller. */
    hintSm: 'text-[13px] text-slate-500 dark:text-slate-400',
    error: 'text-[14px] font-medium text-red-600 dark:text-red-400',
    errorSm: 'text-[13px] font-medium text-red-600 dark:text-red-400',
    /** A field label that was 12px in Classic. */
    labelSm: 'text-[13px] font-semibold leading-tight text-slate-700 dark:text-slate-300',
    /** A label beside a checkbox, radio or switch: the lab's .sw text, 13.5px in --fg2. */
    choiceLabel: 'text-[14.5px] font-normal leading-snug text-slate-700 dark:text-slate-300',
    choiceLabelSm: 'text-[13px] font-normal leading-snug text-slate-700 dark:text-slate-300',
    /** .seg.ed-seg */
    segmented: 'inline-flex max-w-full flex-wrap gap-0.5 rounded-[9px] border border-slate-300 p-0.5 dark:border-white/14',
    segment: [
      'inline-flex min-h-8 max-sm:min-h-11 max-sm:min-w-11 items-center justify-center gap-1.5 rounded-[7px] px-[11px] py-1.5 text-[14px] text-slate-500 dark:text-slate-400',
      'transition-[background-color,color] duration-150 ease-out hover:bg-violet-600/8 hover:text-slate-900 dark:hover:bg-violet-400/10 dark:hover:text-slate-100',
      'aria-pressed:bg-slate-900/5 aria-pressed:font-semibold aria-pressed:text-slate-900 dark:aria-pressed:bg-white/6 dark:aria-pressed:text-slate-100',
      fieldDisabled, edgeFocus,
    ].join(' '),
    /** .daychips / .dchip */
    chips: 'flex flex-wrap gap-1',
    chip: [
      'inline-flex h-8 min-w-10 max-sm:h-11 max-sm:min-w-11 items-center justify-center gap-1.5 rounded-lg px-2.5 text-[13.5px] font-semibold',
      'border border-slate-300 bg-white/75 text-slate-500 dark:border-white/14 dark:bg-white/[0.045] dark:text-slate-400',
      'transition-[background-color,border-color,color] duration-150 ease-out hover:text-slate-900 dark:hover:text-slate-100',
      'aria-pressed:border-violet-600/45 aria-pressed:bg-violet-600/14 aria-pressed:text-violet-600 dark:aria-pressed:border-violet-400/45 dark:aria-pressed:bg-violet-400/14 dark:aria-pressed:text-violet-400',
      fieldDisabled, labFocus,
    ].join(' '),
    /** A checkbox in the lab's tokens: a 16px chip-filled box, violet when checked. */
    checkbox: [
      'peer relative h-4 w-4 shrink-0 rounded-[5px] border border-slate-300 bg-white/75 dark:border-white/14 dark:bg-white/[0.045]',
      'transition-[background-color,border-color] duration-150 ease-out hover:border-slate-400 dark:hover:border-slate-500',
      'data-[state=checked]:border-violet-600 data-[state=checked]:bg-violet-600 data-[state=checked]:text-white dark:data-[state=checked]:border-violet-400 dark:data-[state=checked]:bg-violet-400 dark:data-[state=checked]:text-slate-950',
      'data-[state=indeterminate]:border-violet-600 data-[state=indeterminate]:bg-violet-600 data-[state=indeterminate]:text-white',
      // A 44px hit area on a phone (index.css). A fixed -inset-3.5 fell 2px short: it is measured
      // inside the 1px border.
      'touch-target',
      fieldDisabled, labFocus,
    ].join(' '),
    checkIcon: 'h-3 w-3 stroke-[3]',
    /** A radio in the same tokens: a 16px ring with a violet dot. */
    radio: [
      'peer relative mt-0.5 h-4 w-4 shrink-0 cursor-pointer appearance-none rounded-full border border-slate-300 bg-white/75 dark:border-white/14 dark:bg-white/[0.045]',
      'transition-[border-color,box-shadow] duration-150 ease-out hover:border-slate-400 dark:hover:border-slate-500',
      'checked:border-violet-600 checked:shadow-[inset_0_0_0_4px_var(--color-violet-600)] dark:checked:border-violet-400 dark:checked:shadow-[inset_0_0_0_4px_var(--color-violet-400)]',
      // A 44px hit area on a phone (index.css). A fixed -inset-3.5 fell 2px short: it is measured
      // inside the 1px border.
      'touch-target',
      fieldDisabled, labFocus,
    ].join(' '),
  },
  classic: {
    // Each Classic control is a 44px touch target on a phone; desktop sizes are unchanged.
    input: 'flex h-10 max-sm:h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive',
    inputSm: 'h-8 max-sm:h-11 text-xs',
    inputLg: 'h-11',
    inputXl: 'h-14 text-xl sm:text-2xl',
    inputCode: 'text-center text-2xl tracking-widest',
    pickerBox: 'h-auto min-h-10 cursor-pointer border-dashed text-muted-foreground hover:bg-accent hover:text-accent-foreground',
    adorned: 'relative flex w-full items-center',
    adornedInput: 'flex h-10 max-sm:h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
    textarea: 'flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive',
    mono: 'font-mono',
    monoSm: 'font-mono text-xs',
    selectTrigger: 'flex h-10 max-sm:h-11 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-hidden focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 [&>span]:line-clamp-1 aria-invalid:border-destructive',
    chevron: 'h-4 w-4 opacity-50',
    field: 'min-w-0 space-y-2',
    fieldSm: 'min-w-0 space-y-1',
    label: 'text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70',
    hint: 'text-sm text-muted-foreground',
    hintSm: 'text-xs text-muted-foreground',
    error: 'text-sm text-destructive',
    errorSm: 'text-xs text-destructive',
    labelSm: 'text-xs font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70',
    choiceLabel: 'text-sm font-normal leading-none',
    choiceLabelSm: 'text-xs font-normal leading-none',
    segmented: 'inline-flex max-w-full flex-wrap rounded-xl border border-white/20 bg-white/5 p-1 dark:border-white/10',
    segment: 'min-h-[32px] max-sm:min-h-11 max-sm:min-w-11 rounded-lg px-3 text-xs font-semibold transition-[background-color,color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 text-muted-foreground hover:text-foreground aria-pressed:bg-gradient-to-r aria-pressed:from-purple-500 aria-pressed:to-indigo-500 aria-pressed:text-white aria-pressed:shadow-sm disabled:cursor-not-allowed disabled:opacity-50',
    chips: 'flex flex-wrap gap-1.5',
    chip: 'rounded-full border px-3 py-1 max-sm:min-h-11 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 border-white/15 text-muted-foreground hover:text-foreground aria-pressed:border-purple-500/60 aria-pressed:bg-purple-500/15 aria-pressed:text-foreground disabled:cursor-not-allowed disabled:opacity-50',
    checkbox: 'peer h-4 w-4 shrink-0 rounded-xs border border-primary ring-offset-background focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground',
    checkIcon: 'h-4 w-4',
    radio: 'mt-1 h-4 w-4 shrink-0 cursor-pointer accent-primary disabled:cursor-not-allowed disabled:opacity-50',
  },
} as const;

/**
 * The switch (the schedules lab's .sw): a 34x20 track, the hairline grey off and emerald on, a
 * white 16px thumb with a soft shadow. On phone layouts an invisible 44px hit area surrounds it.
 */
export const modernSwitch = {
  root: [
    'relative h-5 w-[34px] border-0 transition-colors duration-150 ease-out',
    'data-[state=unchecked]:bg-slate-300 dark:data-[state=unchecked]:bg-white/14',
    'data-[state=checked]:bg-emerald-500',
    edgeFocus,
    "max-sm:after:absolute max-sm:after:-inset-3 max-sm:after:content-['']",
  ].join(' '),
  thumb: [
    'ml-0.5 h-4 w-4 bg-white shadow-[0_1px_2px_rgb(0_0_0/0.25)] duration-150 ease-out',
    'data-[state=checked]:translate-x-[14px]',
    'dark:data-[state=unchecked]:bg-white dark:data-[state=checked]:bg-white',
  ].join(' '),
} as const;

// ---------------------------------------------------------------------------------------------
// Page surfaces in the modern style, light mode only (owner decision, 2026-12-13: dark mode stays
// as it is in both styles). Every class below carries a `dark:` partner that restores the classic
// dark value, so dark rendering is unchanged. Values from the labs' `.app` tokens and `.card`.
// ---------------------------------------------------------------------------------------------
export const modernLight = {
  /** The page title (the labs' h1): weight 800 and -0.015em tracking. */
  title: 'font-extrabold tracking-[-0.015em] dark:font-bold dark:tracking-normal',
  // The shared Card and every other surface: lib/surfaces.ts (surfaceTokens).
} as const;

// ---------------------------------------------------------------------------------------------
// Classic looks of controls that pages hand-rolled before the primitives existed. The Classic
// style must render exactly as before (owner decision, 2026-12-13), so each earlier look is a
// named `classicLook` on its primitive. The Modern style ignores them: it has one look.
// ---------------------------------------------------------------------------------------------
export const classicLooks = {
  segmented: {
    /** Bordered tiles in a grid the call site lays out (Preferences' theme and clock pickers). */
    tiles: {
      group: '',
      segment:
        'p-3 rounded-xl border-2 transition-all text-sm font-medium border-slate-300 hover:border-slate-400 dark:border-white/10 dark:hover:border-white/20 aria-pressed:border-indigo-500 aria-pressed:bg-indigo-500/10 aria-pressed:hover:border-indigo-500 dark:aria-pressed:border-indigo-500 dark:aria-pressed:hover:border-indigo-500',
    },
    /** Filled pills side by side (Preferences' JSON string colour). */
    pills: {
      group: 'flex items-center gap-2',
      segment:
        'px-3 py-1.5 text-sm rounded-md transition-colors bg-muted hover:bg-muted/80 text-muted-foreground aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:hover:bg-primary',
    },
  },
  radio: {
    /** Bordered tiles with a title and a description (Preferences' control style). */
    tiles: {
      option:
        'block min-h-11 cursor-pointer rounded-xl border-2 p-3 text-left transition-all duration-150 border-slate-300 hover:border-slate-400 dark:border-white/10 dark:hover:border-white/20 has-[:checked]:border-indigo-500 has-[:checked]:bg-indigo-500/10 has-[:checked]:hover:border-indigo-500 dark:has-[:checked]:border-indigo-500',
      label: 'text-sm font-medium',
      description: 'text-xs text-muted-foreground',
    },
  },
  /** The browser's own checkbox, as forms drew it before (Inventories; Users at 16px). */
  checkbox: {
    native: 'rounded-sm border-gray-300',
    'native-16': 'h-4 w-4',
  },
  /** The gradient toggles pages drew themselves, one colour pair per page. */
  switch: {
    'indigo-violet': 'data-[state=checked]:bg-gradient-to-r data-[state=checked]:from-indigo-500 data-[state=checked]:to-violet-500',
    'indigo-blue': 'data-[state=checked]:bg-gradient-to-r data-[state=checked]:from-indigo-500 data-[state=checked]:to-blue-500',
    'blue-cyan': 'data-[state=checked]:bg-gradient-to-r data-[state=checked]:from-blue-500 data-[state=checked]:to-cyan-500',
  },
  switchBase:
    'relative inline-flex h-6 w-11 items-center rounded-full transition-colors data-[state=unchecked]:bg-gray-300 dark:data-[state=unchecked]:bg-gray-600',
  switchThumb:
    'inline-block h-4 w-4 transform rounded-full bg-white transition-transform data-[state=checked]:translate-x-6 data-[state=unchecked]:translate-x-1',
} as const;

export type ClassicSegmentedLook = keyof typeof classicLooks.segmented;
export type ClassicSwitchLook = keyof typeof classicLooks.switch;
export type ClassicCheckboxLook = keyof typeof classicLooks.checkbox;
