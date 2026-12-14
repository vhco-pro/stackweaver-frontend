// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import * as React from "react"
import { cn } from "@/lib/utils"
import { useFieldRecipes } from "@/lib/useFieldRecipes"

export interface ToggleChipOption<T extends string> {
  value: T
  label: React.ReactNode
  /** A count shown after the label, dimmed. */
  count?: number
  title?: string
  "aria-label"?: string
  disabled?: boolean
}

interface BaseProps<T extends string> {
  options: ToggleChipOption<T>[]
  "aria-label"?: string
  "aria-labelledby"?: string
  disabled?: boolean
  /** Layout classes only. */
  className?: string
}

export type ToggleChipsProps<T extends string> = BaseProps<T> &
  (
    | { multiple: true; value: T[]; onValueChange: (value: T[]) => void }
    | { multiple?: false; value: T; onValueChange: (value: T) => void }
  )

/**
 * The one set of toggle chips (the lab's .daychips): independent on/off chips (`multiple`, the
 * days of a week) or one-of-many filter chips. Each chip is a toggle button with `aria-pressed`.
 */
export function ToggleChips<T extends string>(props: ToggleChipsProps<T>) {
  const { options, disabled, className, "aria-label": ariaLabel, "aria-labelledby": ariaLabelledBy } = props
  const r = useFieldRecipes()
  const pressed = (v: T) => (props.multiple ? props.value.includes(v) : props.value === v)
  const toggle = (v: T) => {
    if (props.multiple) props.onValueChange(props.value.includes(v) ? props.value.filter((x) => x !== v) : [...props.value, v])
    else props.onValueChange(v)
  }
  return (
    <div role="group" aria-label={ariaLabel} aria-labelledby={ariaLabelledBy} className={cn(r.chips, className)}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={pressed(option.value)}
          aria-label={option["aria-label"]}
          title={option.title}
          disabled={disabled || option.disabled}
          onClick={() => { toggle(option.value) }}
          className={r.chip}
        >
          {option.label}
          {option.count !== undefined && <span className="tabular-nums opacity-60">{option.count}</span>}
        </button>
      ))}
    </div>
  )
}
