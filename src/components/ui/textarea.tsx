// Copyright (c) 2025 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import * as React from "react"
import { cn } from "@/lib/utils"
import { useFieldRecipes } from "@/lib/useFieldRecipes"

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** The code face (the lab's YAML extra vars): YAML, JSON, scripts, keys. `"sm"` is a step smaller. */
  mono?: boolean | "sm"
  /** Draws every character as a dot, as a password field does, which a text area has no type for. */
  masked?: boolean
  /** A small control in the top right corner of the field (an `InputAction` that shows a masked value). */
  trailing?: React.ReactNode
}

/** The one multi-line field. Its look comes from the control style; call sites pass layout only. */
const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(({ className, mono, masked, trailing, ...props }, ref) => {
  const r = useFieldRecipes()
  const field = (
    <textarea
      className={cn(
        r.textarea,
        mono === "sm" ? r.monoSm : mono && r.mono,
        masked && "[-webkit-text-security:disc]",
        trailing !== undefined && "pr-10",
        className
      )}
      ref={ref}
      {...props}
    />
  )
  if (trailing === undefined) return field
  return (
    <div className="relative">
      {field}
      <span className="absolute right-3 top-2 flex items-center [&_svg]:h-4 [&_svg]:w-4">{trailing}</span>
    </div>
  )
})
Textarea.displayName = "Textarea"

export { Textarea }
