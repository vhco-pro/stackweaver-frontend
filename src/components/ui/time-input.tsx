// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import * as React from "react"
import { Input, type InputProps } from "@/components/ui/input"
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
  ({ value, onValueChange, onBlur, onFocus, ...props }, ref) => {
    const format = readTimeFormat()
    const [draft, setDraft] = React.useState<string | null>(null)
    const invalid = draft !== null && draft.trim() !== "" && parseClock(draft) === null
    return (
      <Input
        ref={ref}
        type="text"
        inputMode="text"
        autoComplete="off"
        spellCheck={false}
        placeholder={format === "24h" ? "HH:MM" : "h:mm AM"}
        {...props}
        aria-invalid={invalid || props["aria-invalid"]}
        value={draft ?? formatClock(value, format)}
        onFocus={(event) => {
          setDraft(formatClock(value, format))
          onFocus?.(event)
        }}
        onChange={(event) => { setDraft(event.target.value) }}
        onBlur={(event) => {
          const text = draft ?? ""
          const parsed = text.trim() === "" ? "" : parseClock(text)
          if (parsed !== null) {
            if (parsed !== value) onValueChange(parsed)
            setDraft(null)
          }
          onBlur?.(event)
        }}
      />
    )
  }
)
TimeInput.displayName = "TimeInput"
