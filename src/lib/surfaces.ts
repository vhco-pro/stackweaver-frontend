// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/**
 * The app's canonical card surface, theme-paired (issue #680).
 *
 * Dark mode reproduces the legacy glass recipe byte-for-byte
 * (`bg-gradient-to-br from-white/10 via-white/5 to-transparent dark:from-black/10
 * dark:via-black/5 backdrop-blur-md border-white/20 dark:border-white/10 shadow-lg`
 * resolved under `.dark`) — dark rendering must never change. Light mode gets a real
 * surface: frosted white over the body gradient, a visible hairline border, soft lift.
 *
 * Padding is intentionally not included — call sites keep their own `p-*`.
 */
// NOTE: the light surface is expressed as gradient *stops* on the same
// bg-gradient-to-br utility (not bg-white + dark:bg-transparent): tailwind-merge
// in cn() resolves a dark:bg-transparent/dark:bg-gradient-to-br pair down to one
// class, which leaks the light background-color into dark mode.
export const glassSurface = [
  'rounded-2xl bg-gradient-to-br from-white/90 via-white/75 to-white/60',
  'border border-gray-300/80 shadow-[0_1px_2px_rgb(15_23_42/0.06),0_8px_24px_-8px_rgb(15_23_42/0.14)] backdrop-blur-md',
  'dark:from-black/10 dark:via-black/5 dark:to-transparent dark:border-white/10 dark:shadow-lg',
].join(' ');

/** Dashed empty-state shell paired with {@link glassSurface}. Dark keeps the legacy `border-white/10`. */
export const glassDashedEmpty = 'rounded-2xl border border-dashed border-gray-400/60 dark:border-white/10';

/** Row/section divider inside a {@link glassSurface}. Dark keeps the legacy `border-white/5`. */
export const glassDivider = 'border-gray-200 dark:border-white/5';

/**
 * The quiet red style for a control that starts a destructive action on a page. Apply it to a
 * `variant="outline"` Button. Solid red (`variant="destructive"`) is reserved for the confirm
 * button inside the dialog, so the loud button appears only at the click that destroys something.
 */
export const dangerOutline = [
  'text-red-600 border-red-600/45 hover:bg-red-600/10 hover:border-red-600 hover:text-red-700',
  'dark:text-red-400 dark:border-red-400/45 dark:hover:bg-red-400/10 dark:hover:border-red-400 dark:hover:text-red-300',
].join(' ');

/**
 * The quiet destructive icon button the record-page labs draw: muted at rest, red only on hover or
 * focus. Apply it to a `variant="ghost" size="icon"` Button beside a page's other header actions.
 */
export const dangerQuietIcon =
  'text-muted-foreground hover:bg-red-600/10 hover:text-red-700 focus-visible:text-red-700 dark:hover:bg-red-400/10 dark:hover:text-red-300 dark:focus-visible:text-red-300';

/** An inline text action, the labs' violet link (.linkbtn). Apply it to a `variant="link"` Button or a Link. */
export const inlineLink =
  'h-auto p-0 font-normal text-violet-600 underline-offset-2 hover:underline dark:text-violet-400';

/** The destructive form of an icon-only button. Apply it to a `variant="ghost" size="icon"` Button. */
export const dangerGhostIcon =
  'text-red-600 hover:bg-red-600/10 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-400/10 dark:hover:text-red-300';

// ---------------------------------------------------------------------------------------------
// Surface tokens: one set per control style (Settings, Preferences, Control style), read by the
// Surface component (components/ui/surface.tsx). `classic` is each look exactly as pages wrote it
// before Surface existed, in both themes. `modernLight` holds only what the Modern style changes,
// written with the `light:` variant, so in dark mode the Classic classes render untouched (owner
// decisions, 2026-12-13: Modern light takes the design labs' `.card`; dark mode does not change).
//
// Adding a theme: add a token set beside these (its own `classic`-shaped values, or light and
// dark overrides), add its name to ControlStyle in lib/controlStyles.ts, and read it in
// Surface. No page changes. See docs/internal/guidelines/frontend/page-header-pattern.md.
// ---------------------------------------------------------------------------------------------

/** A glass panel's shadow in the Classic style and in dark mode: tinted, plain or none. */
export const glowTones = {
  purple: 'shadow-lg shadow-purple-500/10',
  blue: 'shadow-lg shadow-blue-500/10',
  indigo: 'shadow-lg shadow-indigo-500/10',
  yellow: 'shadow-lg shadow-yellow-500/10',
  orange: 'shadow-lg shadow-orange-500/10',
  green: 'shadow-lg shadow-green-500/10',
  faint: 'shadow-lg shadow-purple-500/5',
  plain: 'shadow-lg',
  none: '',
} as const;
export type GlowTone = keyof typeof glowTones;

// Every class is written out in full: Tailwind generates only the classes it finds in the source.
/** The hover lift of an interactive glass panel or card, in its glow colour. */
export const liftTones: Record<GlowTone, string> = {
  purple: 'transition-all duration-300 hover:shadow-xl hover:shadow-purple-500/20 hover:scale-[1.02]',
  blue: 'transition-all duration-300 hover:shadow-xl hover:shadow-blue-500/20 hover:scale-[1.02]',
  indigo: 'transition-all duration-300 hover:shadow-xl hover:shadow-indigo-500/20 hover:scale-[1.02]',
  yellow: 'transition-all duration-300 hover:shadow-xl hover:shadow-yellow-500/20 hover:scale-[1.02]',
  orange: 'transition-all duration-300 hover:shadow-xl hover:shadow-orange-500/20 hover:scale-[1.02]',
  green: 'transition-all duration-300 hover:shadow-xl hover:shadow-green-500/20 hover:scale-[1.02]',
  faint: 'transition-all duration-300 hover:shadow-xl hover:shadow-purple-500/10',
  plain: 'transition-all duration-300 hover:shadow-xl hover:scale-[1.02]',
  none: 'transition-all duration-300 hover:scale-[1.02]',
};
/** The coloured border a lifted card takes on hover. */
export const liftBorderTones: Record<GlowTone, string> = {
  purple: 'hover:border-purple-500/30',
  blue: 'hover:border-blue-500/30',
  indigo: 'hover:border-indigo-500/30',
  yellow: 'hover:border-yellow-500/30',
  orange: 'hover:border-orange-500/30',
  green: 'hover:border-green-500/30',
  faint: 'hover:border-purple-500/30',
  plain: '',
  none: '',
};

/** Other hovers a surface can take. */
export const hoverTones = {
  border: 'hover:border-primary/50 transition-colors',
  shadow: 'hover:shadow-md transition-shadow',
  colors: 'transition-colors',
  transition: 'transition-all duration-300',
  'glow-border': 'transition-all duration-300 hover:border-blue-500/50 hover:shadow-lg hover:shadow-blue-500/10',
  raise: 'transition-all duration-300 hover:shadow-xl',
} as const;

/** A tinted notice's colour. */
export const noticeTones = {
  blue: 'bg-blue-500/5 border-blue-500/20',
  'blue-strong': 'bg-blue-500/5 border-blue-500/30',
  amber: 'bg-amber-500/5 border-amber-500/20',
  red: 'bg-red-500/5 border-red-500/20',
  orange: 'bg-orange-500/5 border-orange-500/20',
  purple: 'bg-purple-500/5 border-purple-500/20',
} as const;
export type NoticeTone = keyof typeof noticeTones;

/** A selected or current row's ring. */
export const highlightTones = {
  blue: 'ring-2 ring-blue-500/50',
  purple: 'ring-2 ring-purple-500/40 dark:ring-purple-400/40',
} as const;

/** A panel that needs attention: an amber border in place of the hairline. */
export const attentionBorder = 'border-amber-400/60 dark:border-amber-400/40';
/** The resting panel's hover border, when it can also show attention (raise). */
export const raiseBorder = 'hover:border-blue-300 dark:hover:border-white/20';

const glassFill = 'bg-gradient-to-br from-white/90 via-white/75 to-white/60 dark:from-black/10 dark:via-black/5 dark:to-transparent';
// The labs' `.card` in light mode: 16px radius, a hairline glass border, the two-layer shadow,
// the white glass gradient and a 12px blur.
const labCardLight =
  'light:rounded-2xl light:border-gray-300/80 light:shadow-[0_1px_2px_rgb(15_23_42/0.06),0_8px_24px_-8px_rgb(15_23_42/0.14)] light:backdrop-blur-md';
// The fill is an arbitrary property, not light:bg-transparent: tailwind-merge in cn() treats
// bg-transparent and bg-gradient-to-br as one group and keeps only the later, which left the
// Classic bg-card colour painted under the glass (the same pitfall as the dark pair above).
const labFillLight = 'light:[background-color:transparent] light:bg-gradient-to-br light:from-white/90 light:via-white/75 light:to-white/60';

export const surfaceTokens = {
  classic: {
    /** The canonical glass card (glassSurface). */
    glass: glassSurface,
    /** A glass panel a page drew itself: the glass gradient and a tinted shadow (glowTones). */
    panel: `rounded-2xl ${glassFill} backdrop-blur-md border border-gray-300/80 dark:border-white/10`,
    /** A bordered connect tile (VCS providers): 2px border, the glass fill. */
    tile: `rounded-xl border-2 ${glassFill} backdrop-blur-md border-gray-300 dark:border-white/10`,
    /** A frosted panel on a half-transparent card colour (the run viewer). */
    frosted: 'rounded-xl border border-border/60 bg-card/60 backdrop-blur-sm',
    /** A standalone sheet on the card colour (the OAuth consent card). */
    sheet: 'rounded-2xl border border-border bg-card shadow-lg',
    /** The shadcn card (components/ui/card.tsx before Surface). */
    card: 'rounded-xl border bg-card text-card-foreground shadow',
    /** A plain bordered panel a page drew itself, on the card colour. */
    plain: 'rounded-xl border bg-card',
    /** A tinted notice: the card plus a noticeTones colour. */
    notice: 'rounded-xl border text-card-foreground shadow',
    /** The dashed empty state (glassDashedEmpty). */
    dashed: glassDashedEmpty,
  },
  modernLight: {
    glass: '',
    // The glow tone sets --tw-shadow-color, which would tint the labs' shadow; resetting it lets
    // the shadow's own neutral colours apply in light mode.
    panel: `${labCardLight} light:[--tw-shadow-color:initial]`,
    card: `${labCardLight} ${labFillLight}`,
    plain: `${labCardLight} ${labFillLight}`,
    notice: labCardLight,
    dashed: '',
    tile: `${labCardLight} light:border light:border-gray-300/80 ${labFillLight}`,
    frosted: '',
    sheet: `${labCardLight} ${labFillLight}`,
  },
} as const;
export type SurfaceVariant = keyof typeof surfaceTokens.classic;
export type HoverTone = keyof typeof hoverTones | 'lift' | 'lift-border';
