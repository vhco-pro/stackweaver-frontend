// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import * as React from "react"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"
import { useFieldRecipes } from "@/lib/useFieldRecipes"

export interface FieldProps {
  /** The field's name, shown above the control. */
  label: React.ReactNode
  /** Marks the label with an asterisk. The control still carries its own `required`. */
  required?: boolean
  /** Help below the control (the lab's .hint). */
  hint?: React.ReactNode
  /** `sm` for help that is a step smaller (12px in the Classic style). */
  hintSize?: "default" | "sm"
  /** `sm` for a label, hint and error that are a step smaller (12px in the Classic style). */
  size?: "default" | "sm"
  /** A validation message below the control, in place of nothing; the hint stays. */
  error?: React.ReactNode
  /** The control's id. Without one the field makes one and gives it to its only child. */
  htmlFor?: string
  /** Layout classes (width, grid span, flex sizing). */
  className?: string
  children: React.ReactNode
}

/**
 * The one form field: label, control, hint and error, laid out as the lab's .fld (5px apart in
 * the modern style, the earlier `space-y-2` in classic). The label is tied to the control and the
 * hint and error are its description, so a screen reader announces all three.
 */
export function Field({ label, required, hint, hintSize = "default", size = "default", error, htmlFor, className, children }: FieldProps) {
  const r = useFieldRecipes()
  const generated = React.useId()
  const only = React.Children.count(children) === 1 && React.isValidElement(children) ? (children as React.ReactElement<Record<string, unknown>>) : null
  const id = htmlFor ?? (only?.props.id as string | undefined) ?? generated
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(" ") || undefined
  const control =
    only && htmlFor === undefined
      ? React.cloneElement(only, {
          id,
          "aria-describedby": [only.props["aria-describedby"], describedBy].filter(Boolean).join(" ") || undefined,
          "aria-invalid": error ? true : only.props["aria-invalid"],
        })
      : children
  return (
    <div className={cn(size === "sm" ? r.fieldSm : r.field, className)}>
      <Label htmlFor={id} size={size}>
        {label}
        {required && <span aria-hidden="true"> *</span>}
      </Label>
      {control}
      {hint && <p id={hintId} className={hintSize === "sm" || size === "sm" ? r.hintSm : r.hint}>{hint}</p>}
      {error && <p id={errorId} role="alert" className={size === "sm" ? r.errorSm : r.error}>{error}</p>}
    </div>
  )
}

/** A hint line on its own, for help that sits outside a Field (under a group of choices). */
export function FieldHint({
  className,
  size = "default",
  ...props
}: React.HTMLAttributes<HTMLParagraphElement> & { size?: "default" | "sm" }) {
  const r = useFieldRecipes()
  return <p className={cn(size === "sm" ? r.hintSm : r.hint, className)} {...props} />
}

/** A validation message on its own. */
export function FieldError({
  className,
  size = "default",
  ...props
}: React.HTMLAttributes<HTMLParagraphElement> & { size?: "default" | "sm" }) {
  const r = useFieldRecipes()
  return <p role="alert" className={cn(size === "sm" ? r.errorSm : r.error, className)} {...props} />
}
