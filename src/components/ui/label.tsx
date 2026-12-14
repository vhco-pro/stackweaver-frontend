// Copyright (c) 2025 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import * as React from "react"
import * as LabelPrimitive from "@radix-ui/react-label"
import { cn } from "@/lib/utils"
import { useFieldRecipes } from "@/lib/useFieldRecipes"

export interface LabelProps extends React.ComponentPropsWithoutRef<typeof LabelPrimitive.Root> {
  /**
   * `field` names a field above it (the lab's .fld > label); `choice` sits beside a checkbox,
   * radio or switch and reads as body text.
   */
  variant?: "field" | "choice"
  /** `sm` for a field label that is a step smaller (12px in the Classic style). */
  size?: "default" | "sm"
}

const Label = React.forwardRef<React.ElementRef<typeof LabelPrimitive.Root>, LabelProps>(
  ({ className, variant = "field", size = "default", ...props }, ref) => {
    const r = useFieldRecipes()
    return (
      <LabelPrimitive.Root
        ref={ref}
        className={cn(variant === "choice" ? (size === "sm" ? r.choiceLabelSm : r.choiceLabel) : size === "sm" ? r.labelSm : r.label, className)}
        {...props}
      />
    )
  }
)
Label.displayName = LabelPrimitive.Root.displayName

export { Label }
