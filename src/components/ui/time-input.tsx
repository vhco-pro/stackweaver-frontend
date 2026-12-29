// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import * as React from "react"
import { Input, type InputProps } from "@/components/ui/input"
import { useFieldValidity } from "@/hooks/useFieldValidity"
import { formatClock, parseClock, readTimeFormat } from "@/lib/timeFormat"

export interface TimeInputProps extends Omit<InputProps, "type" | "value" | "defaultValue" | "onChange"> {
  /** The time of day as "HH:MM" (24-hour), or "" for none. */
  value: string
  onValueChange: (value: string) => void
}

/**
 * The one time-of-day field. A native time input follows the browser's locale, so this is a
 * text field that shows and reads the user's own clock (Settings, Preferences, Time Format):
 * "17:00" or "5:00 PM". It accepts either clock when typed and reports "HH:MM".
 */
export const TimeInput = React.forwardRef<HTMLInputElement, TimeInputProps>(
  ({ value, onValueChange, onBlur, onFocus, required, ...props }, ref) => {
    const format = readTimeFormat()
    const [draft, setDraft] = React.useState<string | null>(null)
    const hint = format === "24h" ? "HH:MM" : "h:mm AM"
    const text = (draft ?? value).trim()
    const message = text === "" ? (required ? "Enter a time." : "") : parseClock(text) === null ? `Enter the time as ${hint}.` : ""
    const fieldRef = useFieldValidity(message, ref)
    return (
      <Input
        ref={fieldRef}
        type="text"
        inputMode="text"
        autoComplete="off"
        spellCheck={false}
        placeholder={hint}
        {...props}
        required={required}
        aria-invalid={!!message || props["aria-invalid"]}
        value={draft ?? formatClock(value, format)}
        onFocus={(event) => {
          setDraft((current) => current ?? formatClock(value, format))
          onFocus?.(event)
        }}
        onChange={(event) => {
          const text = event.target.value
          setDraft(text)
          const parsed = text.trim() === "" ? "" : parseClock(text)
          if (parsed !== null && parsed !== value) onValueChange(parsed)
        }}
        onBlur={(event) => {
          if (!message) setDraft(null)
          onBlur?.(event)
        }}
      />
    )
  }
)
TimeInput.displayName = "TimeInput"
