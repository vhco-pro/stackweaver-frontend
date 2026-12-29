// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import * as React from "react"
import { CalendarDays } from "lucide-react"
import { Input, InputAction, type InputProps } from "@/components/ui/input"
import { useFieldValidity } from "@/hooks/useFieldValidity"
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
  const read = (text: string) => text.trim() === "" ? "" : parse(text)
  return {
    invalid: draft !== null && read(draft) === null,
    shown: draft ?? show(value),
    onFocus: () => { setDraft((current) => current ?? show(value)) },
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
      const text = event.target.value
      setDraft(text)
      const parsed = read(text)
      if (parsed !== null && parsed !== value) onValueChange(parsed)
    },
    onBlur: () => {
      if (draft !== null && read(draft) !== null) setDraft(null)
    },
    onPick: (picked: string) => {
      setDraft(null)
      onValueChange(picked)
    },
  }
}

/** A hidden native picker the calendar button opens; it reports the same ISO value. */
function NativePicker({ type, value, min, max, onValueChange, pickerRef }: { type: "date" | "datetime-local"; value: string; min?: Props["min"]; max?: Props["max"]; onValueChange: (v: string) => void; pickerRef: React.RefObject<HTMLInputElement | null> }) {
  return (
    <input
      ref={pickerRef}
      type={type}
      tabIndex={-1}
      aria-hidden="true"
      className="sr-only"
      value={value}
      min={min}
      max={max}
      onChange={(event) => { onValueChange(event.target.value) }}
    />
  )
}

const DateLikeInput = React.forwardRef<HTMLInputElement, Props & { kind: "date" | "datetime-local" }>(
  ({ kind, value, onValueChange, picker = true, placeholder, onFocus, onBlur, min, max, ...props }, ref) => {
    const classic = useControlStyle() === "classic"
    const pickerRef = React.useRef<HTMLInputElement>(null)
    const dateFormat = readDateFormat()
    const timeFormat = readTimeFormat()
    const show = kind === "date" ? (v: string) => formatDate(v, dateFormat) : (v: string) => formatDateTime(v, dateFormat, timeFormat)
    const parse = kind === "date" ? (t: string) => parseDate(t, dateFormat) : (t: string) => parseDateTime(t, dateFormat)
    const typed = useTypedField(value, show, parse, onValueChange)
    const hint = kind === "date" ? dateFormat : `${dateFormat} ${timeFormat === "24h" ? "HH:MM" : "h:mm AM"}`
    const bounds = value ? [
      min !== undefined && value < String(min) ? `Enter ${show(String(min))} or later.` : "",
      max !== undefined && value > String(max) ? `Enter ${show(String(max))} or earlier.` : "",
    ] : []
    const problem = typed.invalid
      ? `Enter the ${kind === "date" ? "date" : "date and time"} as ${hint}.`
      : bounds.find(Boolean) ?? ""
    const fieldRef = useFieldValidity(problem, ref)
    if (classic) {
      // The Classic style keeps the browser's own field, exactly as before.
      return (
        <Input
          ref={ref}
          type={kind}
          min={min}
          max={max}
          value={value}
          placeholder={placeholder}
          onChange={(event) => { onValueChange(event.target.value) }}
          onFocus={onFocus}
          onBlur={onBlur}
          {...props}
        />
      )
    }
    return (
      <>
        <Input
          ref={fieldRef}
          type="text"
          inputMode="text"
          autoComplete="off"
          spellCheck={false}
          placeholder={placeholder ?? hint}
          {...props}
          aria-invalid={problem !== "" || props["aria-invalid"]}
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
        {picker && <NativePicker type={kind} value={value} min={min} max={max} onValueChange={typed.onPick} pickerRef={pickerRef} />}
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
