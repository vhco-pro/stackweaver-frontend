// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import * as React from "react"
import { cn } from "@/lib/utils"
import { useFieldRecipes } from "@/lib/useFieldRecipes"
import { useControlStyle } from "@/contexts/ControlStyleContext"
import { classicLooks } from "@/lib/controlStyles"

interface RadioGroupContextValue {
  name: string
  value: string | undefined
  onValueChange: (value: string) => void
  disabled?: boolean
  classicLook?: "tiles"
}

const RadioGroupContext = React.createContext<RadioGroupContextValue | null>(null)

export interface RadioGroupProps extends Omit<React.HTMLAttributes<HTMLDivElement>, "onChange" | "defaultValue"> {
  /** A page's earlier look (bordered tiles), rendered only in the Classic style. */
  classicLook?: "tiles"
  /** The native radio group name; one is made when absent. */
  name?: string
  value: string | undefined
  onValueChange: (value: string) => void
  disabled?: boolean
}

/**
 * The one radio group: native radios (so arrow keys, form semantics and screen readers work as
 * the platform does), styled by the control style. Each choice is a `RadioOption`.
 */
export function RadioGroup({ name, value, onValueChange, disabled, classicLook, className, children, ...props }: RadioGroupProps) {
  const generated = React.useId()
  return (
    <RadioGroupContext.Provider value={{ name: name ?? generated, value, onValueChange, disabled, classicLook }}>
      <div role="radiogroup" className={cn("space-y-3", className)} {...props}>
        {children}
      </div>
    </RadioGroupContext.Provider>
  )
}

export interface RadioOptionProps {
  value: string
  label: React.ReactNode
  /** A line of help under the label. */
  description?: React.ReactNode
  id?: string
  disabled?: boolean
  className?: string
}

/** One choice of a RadioGroup: the radio, its label, and an optional description under it. */
export function RadioOption({ value, label, description, id, disabled, className }: RadioOptionProps) {
  const group = React.useContext(RadioGroupContext)
  if (!group) throw new Error("RadioOption must be used within a RadioGroup")
  const r = useFieldRecipes()
  const generated = React.useId()
  const inputId = id ?? generated
  const descriptionId = description ? `${inputId}-description` : undefined
  const isDisabled = disabled ?? group.disabled
  const tiles = useControlStyle() === "classic" && group.classicLook === "tiles"
  if (tiles) {
    const look = classicLooks.radio.tiles
    return (
      <label htmlFor={inputId} className={cn(look.option, className)}>
        <input
          type="radio"
          id={inputId}
          name={group.name}
          value={value}
          checked={group.value === value}
          onChange={() => { group.onValueChange(value) }}
          disabled={isDisabled}
          aria-describedby={descriptionId}
          className="sr-only"
        />
        <div className={look.label}>{label}</div>
        {description && <div id={descriptionId} className={look.description}>{description}</div>}
      </label>
    )
  }
  return (
    <div className={cn("flex items-start gap-2.5", className)}>
      <input
        type="radio"
        id={inputId}
        name={group.name}
        value={value}
        checked={group.value === value}
        onChange={() => { group.onValueChange(value) }}
        disabled={isDisabled}
        aria-describedby={descriptionId}
        className={r.radio}
      />
      <div className="min-w-0 flex-1 space-y-1">
        <label htmlFor={inputId} className={cn(r.choiceLabel, "cursor-pointer", isDisabled && "cursor-not-allowed opacity-70")}>
          {label}
        </label>
        {description && <p id={descriptionId} className={r.hint}>{description}</p>}
      </div>
    </div>
  )
}
