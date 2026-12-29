// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import * as React from "react"
import { cn } from "@/lib/utils"
import { useFieldRecipes } from "@/lib/useFieldRecipes"
import { useControlStyle } from "@/contexts/ControlStyleContext"

export interface InputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "size"> {
  /** The code face (the lab's .mono): cron expressions, tags, keys, paths. `"sm"` is a step smaller. */
  mono?: boolean | "sm"
  /** `sm` is the compact 32px field for dense rows (still 44px on phone layouts); `lg` (44px) and `xl` (56px, large text) are for a page that asks one thing; `code` is a one-time code's large centred digits. */
  size?: "default" | "sm" | "lg" | "xl" | "code"
  /** An icon or small control inside the field box, before the text. */
  leading?: React.ReactNode
  /** An icon or small control inside the field box, after the text (a show-password toggle). */
  trailing?: React.ReactNode
  /** Layout classes for the field box when it has a `leading` or `trailing` part. */
  boxClassName?: string
}

/**
 * The one text field: text, email, password, number, date, time, URL and file. Its look comes
 * from the control style (lib/controlStyles.ts, fieldRecipes); a call site passes layout classes
 * only. Checkboxes and radios are `Checkbox` and `RadioGroup`, never an `Input`.
 */
const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, boxClassName, type, mono, size = "default", leading, trailing, ...props }, ref) => {
    const r = useFieldRecipes()
    const classic = useControlStyle() === "classic"
    if (leading === undefined && trailing === undefined) {
      return (
        <input
          type={type}
          className={cn(r.input, size === "sm" && r.inputSm, size === "lg" && r.inputLg, size === "xl" && r.inputXl, size === "code" && r.inputCode, mono === "sm" ? r.monoSm : mono && r.mono, className)}
          ref={ref}
          {...props}
        />
      )
    }
    // The lab's .inp wrapper in modern; the classic look keeps the bordered input with the
    // adornments laid over its padding.
    return (
      <div className={cn(r.adorned, boxClassName)}>
        {leading !== undefined && (
          <span className={cn("flex shrink-0 items-center [&_svg]:h-4 [&_svg]:w-4", classic && "pointer-events-none absolute left-3 text-muted-foreground")}>
            {leading}
          </span>
        )}
        <input
          type={type}
          className={cn(
            r.adornedInput,
            size === "sm" && r.inputSm, size === "lg" && r.inputLg, size === "xl" && r.inputXl, size === "code" && r.inputCode,
            mono === "sm" ? r.monoSm : mono && r.mono,
            classic && leading !== undefined && "pl-10",
            classic && trailing !== undefined && "pr-10",
            className
          )}
          ref={ref}
          {...props}
        />
        {trailing !== undefined && (
          <span className={cn("flex shrink-0 items-center [&_svg]:h-4 [&_svg]:w-4", classic && "absolute right-3")}>{trailing}</span>
        )}
      </div>
    )
  }
)
Input.displayName = "Input"

/**
 * A small button inside a field box (`trailing`): show or hide a password, clear a search. A muted
 * icon that darkens on hover; in the modern style it also gets a soft hover fill and a 44px hit
 * area on phone layouts.
 */
const InputAction = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement>>(
  ({ className, type = "button", ...props }, ref) => {
    const classic = useControlStyle() === "classic"
    return (
      <button
        ref={ref}
        type={type}
        className={cn(
          classic
            ? "text-muted-foreground hover:text-foreground"
            : "relative -mr-1 flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition-colors duration-150 hover:bg-slate-900/5 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/6 dark:hover:text-slate-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-600 dark:focus-visible:outline-blue-400 max-sm:after:absolute max-sm:after:-inset-2 max-sm:after:content-['']",
          className
        )}
        {...props}
      />
    )
  }
)
InputAction.displayName = "InputAction"

export { Input, InputAction }
