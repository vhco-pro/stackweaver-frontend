// Copyright (c) 2025 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import * as React from "react"
import * as CheckboxPrimitive from "@radix-ui/react-checkbox"
import { Check, Minus } from "lucide-react"
import { cn } from "@/lib/utils"
import { useFieldRecipes } from "@/lib/useFieldRecipes"
import { useControlStyle } from "@/contexts/ControlStyleContext"
import { classicLooks, type ClassicCheckboxLook } from "@/lib/controlStyles"

/** The one checkbox. Its look comes from the control style; pair it with `<Label variant="choice">`. */
const Checkbox = React.forwardRef<
  React.ElementRef<typeof CheckboxPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root> & {
    /** A page's earlier native checkbox, rendered only in the Classic style. */
    classicLook?: ClassicCheckboxLook
  }
>(({ className, checked, classicLook, ...props }, ref) => {
  const r = useFieldRecipes()
  const classic = useControlStyle() === "classic"
  if (classic && classicLook) {
    const { onCheckedChange, defaultChecked, id, disabled, required, name, value, ...rest } = props
    const aria = Object.fromEntries(Object.entries(rest).filter(([k]) => k.startsWith("aria-") || k.startsWith("data-")))
    return (
      <input
        type="checkbox"
        id={id}
        name={name}
        value={typeof value === "string" ? value : undefined}
        disabled={disabled}
        required={required}
        checked={checked === undefined ? undefined : checked === true}
        defaultChecked={defaultChecked === undefined ? undefined : defaultChecked === true}
        ref={(el) => { if (el) el.indeterminate = checked === "indeterminate" }}
        onChange={(event) => { onCheckedChange?.(event.target.checked) }}
        className={cn(classicLooks.checkbox[classicLook], className)}
        {...aria}
      />
    )
  }
  return (
    <CheckboxPrimitive.Root ref={ref} checked={checked} className={cn(r.checkbox, className)} {...props}>
      <CheckboxPrimitive.Indicator className={cn("flex items-center justify-center text-current")}>
        {checked === "indeterminate" ? <Minus className={r.checkIcon} /> : <Check className={r.checkIcon} />}
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
})
Checkbox.displayName = CheckboxPrimitive.Root.displayName

export { Checkbox }
