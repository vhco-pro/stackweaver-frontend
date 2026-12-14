// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import * as React from "react"
import { cn } from "@/lib/utils"
import { useFieldRecipes } from "@/lib/useFieldRecipes"
import { useControlStyle } from "@/contexts/ControlStyleContext"
import { classicLooks, type ClassicSegmentedLook } from "@/lib/controlStyles"

export interface SegmentedOption<T extends string> {
  value: T
  label: React.ReactNode
  /** A tooltip or full name when the label is short. */
  title?: string
  disabled?: boolean
}

export interface SegmentedControlProps<T extends string> {
  options: SegmentedOption<T>[]
  value: T
  onValueChange: (value: T) => void
  /** The group's accessible name. */
  "aria-label"?: string
  "aria-labelledby"?: string
  disabled?: boolean
  /** Layout classes only. */
  className?: string
  /** A page's earlier look, rendered only in the Classic style (the Modern style has one look). */
  classicLook?: ClassicSegmentedLook
}

/**
 * The one segmented control (the lab's .seg.ed-seg): one choice of a few, shown side by side.
 * Each segment is a toggle button with `aria-pressed`.
 */
export function SegmentedControl<T extends string>({ options, value, onValueChange, disabled, className, classicLook, ...aria }: SegmentedControlProps<T>) {
  const r = useFieldRecipes()
  const look = useControlStyle() === "classic" && classicLook ? classicLooks.segmented[classicLook] : null
  return (
    <div role="group" className={cn(look ? look.group : r.segmented, className)} {...aria}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          title={option.title}
          disabled={disabled || option.disabled}
          onClick={() => { onValueChange(option.value) }}
          className={look ? look.segment : r.segment}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
