// Copyright (c) 2025 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import * as React from "react"
import { cn } from "@/lib/utils"
import { useFieldRecipes } from "@/lib/useFieldRecipes"

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** The code face (the lab's YAML extra vars): YAML, JSON, scripts, keys. `"sm"` is a step smaller. */
  mono?: boolean | "sm"
}

/** The one multi-line field. Its look comes from the control style; call sites pass layout only. */
const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(({ className, mono, ...props }, ref) => {
  const r = useFieldRecipes()
  return <textarea className={cn(r.textarea, mono === "sm" ? r.monoSm : mono && r.mono, className)} ref={ref} {...props} />
})
Textarea.displayName = "Textarea"

export { Textarea }
