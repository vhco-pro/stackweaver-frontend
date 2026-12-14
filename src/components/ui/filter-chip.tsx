// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import * as React from "react"
import { X } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { useControlStyle } from "@/contexts/ControlStyleContext"
import { labFocus } from "@/lib/controlStyles"
import { cn } from "@/lib/utils"

export interface FilterChipProps {
  /** What the filter is, shown in the chip ("Playbook: deploy-app"). */
  label: React.ReactNode
  /** Clears the filter. */
  onRemove: () => void
  /** The remove button's accessible name ("Remove playbook filter"). */
  removeLabel: string
  /** Layout classes only (self-center, a margin). */
  className?: string
}

const chipText = (label: React.ReactNode) => (typeof label === "string" || typeof label === "number" ? String(label) : undefined)

/**
 * An applied filter, shown as a removable chip beside a list's filter controls. It is not a
 * toggle (ToggleChips is): removing it clears the filter. The Modern style uses the field tokens
 * (hairline, chip fill, 10px radius, 36px, 44px on phone layouts, a 44px remove target on
 * phones); the Classic style is the earlier badge with a remove button. A long label is cut with an
 * ellipsis at 20rem (the whole row on phones); the full label stays in its title and its text.
 */
export function FilterChip({ label, onRemove, removeLabel, className }: FilterChipProps) {
  const classic = useControlStyle() === "classic"
  if (classic) {
    return (
      <Badge variant="secondary" className={cn("h-10 max-w-[20rem] max-sm:max-w-full gap-1 rounded-lg pl-3 pr-1 text-sm font-normal", className)}>
        <span className="min-w-0 truncate" title={chipText(label)}>{label}</span>
        <button
          type="button"
          aria-label={removeLabel}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={onRemove}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </Badge>
    )
  }
  return (
    <span
      className={cn(
        "inline-flex h-9 max-sm:h-11 max-w-[20rem] max-sm:max-w-full items-center gap-1 rounded-[10px] border border-slate-300 bg-white/75 pl-[11px] pr-1 text-[14px] text-slate-900",
        "dark:border-white/14 dark:bg-white/[0.045] dark:text-slate-100",
        className
      )}
    >
      <span className="min-w-0 truncate" title={chipText(label)}>{label}</span>
      <button
        type="button"
        aria-label={removeLabel}
        className={cn(
          "relative inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-transparent text-slate-500 transition-colors duration-150",
          "hover:bg-slate-900/5 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/6 dark:hover:text-slate-100",
          "max-sm:after:absolute max-sm:after:-inset-2 max-sm:after:content-['']",
          labFocus
        )}
        onClick={onRemove}
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </span>
  )
}
