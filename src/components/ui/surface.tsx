// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { useControlStyle } from "@/contexts/ControlStyleContext"
import {
  attentionBorder,
  glowTones,
  highlightTones,
  hoverTones,
  liftBorderTones,
  liftTones,
  noticeTones,
  raiseBorder,
  surfaceTokens,
  type GlowTone,
  type HoverTone,
  type NoticeTone,
  type SurfaceVariant,
} from "@/lib/surfaces"
import { cn } from "@/lib/utils"

export interface SurfaceProps extends React.HTMLAttributes<HTMLElement> {
  /**
   * `glass` the canonical glass card; `panel` a glass panel with a tinted glow; `card` the plain
   * card; `plain` a bordered panel on the card colour; `notice` a tinted notice; `dashed` the
   * dashed empty state; `tile` a bordered connect tile; `frosted` a half-transparent panel;
   * `sheet` a standalone card-colour sheet.
   */
  variant?: SurfaceVariant
  /** A panel's tinted shadow in the Classic style and dark mode (variant `panel`). */
  glow?: GlowTone
  /** A notice's colour (variant `notice`). */
  tone?: NoticeTone
  /**
   * The hover: `lift` raises the surface in its glow colour (`lift-border` also tints the border),
   * `border` lifts the border colour, `shadow` deepens the shadow, `glow-border` is the connect
   * tiles' blue border and glow, `raise` deepens a panel's shadow, and `colors` or `transition`
   * only animate a state change.
   */
  interactive?: HoverTone
  /** A selected or current row's ring. */
  highlight?: keyof typeof highlightTones
  /** An expired or inactive row, faded. */
  dimmed?: boolean
  /** A panel that needs attention: an amber border. */
  attention?: boolean
  /** Render the child element (a link, a button) with the surface's classes. */
  asChild?: boolean
  /** The element to render, `div` by default. */
  as?: "div" | "section" | "article" | "aside" | "li" | "ul" | "p" | "header" | "footer" | "form"
}

/**
 * The one card and panel surface. Each variant's look is a token set in lib/surfaces.ts: the
 * Classic style renders every earlier look exactly, and the Modern style changes light mode only
 * (the design labs' `.card`), so dark mode is the same in both. Call sites pass layout and
 * padding only; the design-system guard fails on a hand-rolled card recipe.
 */
export const Surface = React.forwardRef<HTMLElement, SurfaceProps>(
  ({ variant = "card", glow = "purple", tone = "blue", interactive, highlight, dimmed, attention, asChild, as = "div", className, ...props }, ref) => {
    const modern = useControlStyle() === "modern"
    const classic = surfaceTokens.classic
    const Comp: React.ElementType = asChild ? Slot : as
    return (
      <Comp
        ref={ref}
        className={cn(
          classic[variant],
          variant === "panel" && glowTones[glow],
          variant === "notice" && noticeTones[tone],
          (interactive === "lift" || interactive === "lift-border") && liftTones[glow],
          interactive === "lift-border" && liftBorderTones[glow],
          interactive && interactive !== "lift" && interactive !== "lift-border" && hoverTones[interactive],
          interactive === "raise" && !attention && raiseBorder,
          attention && attentionBorder,
          highlight && highlightTones[highlight],
          dimmed && "opacity-60",
          modern && surfaceTokens.modernLight[variant],
          className
        )}
        {...props}
      />
    )
  }
)
Surface.displayName = "Surface"
