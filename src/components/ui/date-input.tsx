// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import * as React from "react"
import { CalendarDays } from "lucide-react"
import { Input, InputAction, type InputProps } from "@/components/ui/input"
import { useControlStyle } from "@/contexts/ControlStyleContext"
import {
  formatDate,
  formatDateTime,
  parseDate,
  parseDateTime,
  readDateFormat,
  readTimeFormat,
} from "@/lib/timeFormat"

interface Props extends Omit<InputProps, "type" | "value" | "defaultValue" | "onChange" | "trailing"> {
  value: string
  onValueChange: (value: string) => void
  /** Offer the browser's own picker from a calendar button inside the field. */
  picker?: boolean
}

function useTypedField(value: string, show: (v: string) => string, parse: (t: string) => string | null, onValueChange: (v: string) => void) {
  const [draft, setDraft] = React.useState<string | null>(null)
  const invalid = draft !== null && draft.trim() !== "" && parse(draft) === null
  return {
    invalid,
    shown: draft ?? show(value),
    onFocus: () => { setDraft(show(value)) },
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => { setDraft(event.target.value) },
    onBlur: () => {
      const text = draft ?? ""
      const parsed = text.trim() === "" ? "" : parse(text)
      if (parsed !== null) {
        if (parsed !== value) onValueChange(parsed)
        setDraft(null)
      }
    },
  }
}

/** A hidden native picker the calendar button opens; it reports the same ISO value. */
function NativePicker({ type, value, onValueChange, pickerRef }: { type: "date" | "datetime-local"; value: string; onValueChange: (v: string) => void; pickerRef: React.RefObject<HTMLInputElement | null> }) {
  return (
    <input
      ref={pickerRef}
      type={type}
      tabIndex={-1}
      aria-hidden="true"
      className="sr-only"
      value={value}
      onChange={(event) => { onValueChange(event.target.value) }}
    />
  )
}

const DateLikeInput = React.forwardRef<HTMLInputElement, Props & { kind: "date" | "datetime-local" }>(
  ({ kind, value, onValueChange, picker = true, placeholder, onFocus, onBlur, ...props }, ref) => {
    const classic = useControlStyle() === "classic"
    const pickerRef = React.useRef<HTMLInputElement>(null)
    const dateFormat = readDateFormat()
    const timeFormat = readTimeFormat()
    const show = kind === "date" ? (v: string) => formatDate(v, dateFormat) : (v: string) => formatDateTime(v, dateFormat, timeFormat)
    const parse = kind === "date" ? (t: string) => parseDate(t, dateFormat) : (t: string) => parseDateTime(t, dateFormat)
    const typed = useTypedField(value, show, parse, onValueChange)
    if (classic) {
      // The Classic style keeps the browser's own field, exactly as before.
      return (
        <Input
          ref={ref}
          type={kind}
          value={value}
          placeholder={placeholder}
          onChange={(event) => { onValueChange(event.target.value) }}
          onFocus={onFocus}
          onBlur={onBlur}
          {...props}
        />
      )
    }
    const hint = kind === "date" ? dateFormat : `${dateFormat} ${timeFormat === "24h" ? "HH:MM" : "h:mm AM"}`
    return (
      <>
        <Input
          ref={ref}
          type="text"
          inputMode="text"
          autoComplete="off"
          spellCheck={false}
          placeholder={placeholder ?? hint}
          {...props}
          aria-invalid={typed.invalid || props["aria-invalid"]}
          value={typed.shown}
          onFocus={(event) => { typed.onFocus(); onFocus?.(event) }}
          onChange={typed.onChange}
          onBlur={(event) => { typed.onBlur(); onBlur?.(event) }}
          trailing={
            picker ? (
              <InputAction
                aria-label={kind === "date" ? "Pick a date" : "Pick a date and time"}
                onClick={() => { pickerRef.current?.showPicker?.() }}
                disabled={props.disabled}
              >
                <CalendarDays />
              </InputAction>
            ) : undefined
          }
        />
        {picker && <NativePicker type={kind} value={value} onValueChange={onValueChange} pickerRef={pickerRef} />}
      </>
    )
  }
)
DateLikeInput.displayName = "DateLikeInput"

/**
 * The one date field. In the Modern style it shows and reads the user's date format
 * (Settings, Preferences), takes typed entry, offers the browser's picker from a calendar
 * button, and reports "YYYY-MM-DD" ("" for none). The caller's placeholder names the empty
 * meaning ("Never"). The Classic style keeps the browser's date field.
 */
export const DateInput = React.forwardRef<HTMLInputElement, Props>((props, ref) => <DateLikeInput ref={ref} kind="date" {...props} />)
DateInput.displayName = "DateInput"

/**
 * The one date-and-time field: the user's date format and 12h or 24h clock, reporting
 * "YYYY-MM-DDTHH:MM" in local time ("" for none). The Classic style keeps the browser's field.
 */
export const DateTimeInput = React.forwardRef<HTMLInputElement, Props>((props, ref) => <DateLikeInput ref={ref} kind="datetime-local" {...props} />)
DateTimeInput.displayName = "DateTimeInput"
