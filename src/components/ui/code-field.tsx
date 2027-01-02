// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import * as React from "react"
import { Textarea, type TextareaProps } from "@/components/ui/textarea"
import { FieldError } from "@/components/ui/field"
import { cn } from "@/lib/utils"
import { useFieldRecipes } from "@/lib/useFieldRecipes"
import { yamlSyntaxError } from "@/lib/yamlSyntax"
import { tokenizeYaml, yamlTokenColors } from "@/lib/yamlTokens"

export interface CodeFieldProps extends Omit<TextareaProps, "value" | "defaultValue" | "masked" | "trailing"> {
  value: string
  /** The line a refusal is about, counted from 1. */
  markedLine?: number
}

/** Above this many characters the text stays plain, so that typing stays fast. */
const COLOURED_CHARACTERS = 100_000

/**
 * A multi-line field for YAML and JSON with colours, line numbers and a mark at a syntax error.
 * It takes the place of a `Textarea`. The text area is the real field, so typing, pasting, undo and
 * screen readers work as in any other; its own characters are transparent and the same text lies over
 * them in colour. Both therefore need the same box, face and wrapping.
 */
const CodeField = React.forwardRef<HTMLTextAreaElement, CodeFieldProps>(
  ({ value, className, mono = true, markedLine, onBlur, onScroll, ...props }, ref) => {
    const r = useFieldRecipes()
    const overlay = React.useRef<HTMLDivElement>(null)
    const errorId = React.useId()
    // A text is judged once its author has left the field, not in the middle of a first line.
    const [left, setLeft] = React.useState(false)
    const settled = React.useDeferredValue(value)
    const syntax = React.useMemo(() => (left ? yamlSyntaxError(settled) : undefined), [left, settled])
    const coloured = value.length <= COLOURED_CHARACTERS
    const lines = React.useMemo(() => (coloured ? tokenizeYaml(value) : []), [coloured, value])
    const marked = markedLine ?? syntax?.line
    // The field around it may already say what is wrong.
    const said = syntax && !props["aria-invalid"] ? syntax : undefined
    const text = cn(
      mono === "sm" ? r.monoSm : r.mono,
      "leading-5 whitespace-pre-wrap [overflow-wrap:break-word] [scrollbar-gutter:stable]",
      coloured && "pl-10"
    )

    return (
      <div className="min-w-0 space-y-1.5">
        <div className="relative">
          <Textarea
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            {...props}
            ref={ref}
            value={value}
            aria-invalid={said ? true : props["aria-invalid"]}
            aria-describedby={cn(props["aria-describedby"], said && errorId) || undefined}
            className={cn(
              "peer", text,
              coloured && "text-transparent dark:text-transparent caret-slate-900 dark:caret-slate-100",
              className
            )}
            onBlur={(event) => {
              setLeft(true)
              onBlur?.(event)
            }}
            onScroll={(event) => {
              if (overlay.current) overlay.current.scrollTop = event.currentTarget.scrollTop
              onScroll?.(event)
            }}
          />
          {coloured && (
            <div
              ref={overlay}
              aria-hidden="true"
              className={cn(
                r.textarea, text,
                "pointer-events-none absolute inset-0 block min-h-0 resize-none select-none overflow-hidden border-transparent bg-transparent shadow-none dark:border-transparent dark:bg-transparent peer-disabled:opacity-50"
              )}
            >
              {lines.map((tokens, index) => (
                <div key={index} className={cn("relative min-h-5", marked === index + 1 && "bg-red-500/10 dark:bg-red-400/15")}>
                  <span
                    className={cn(
                      "absolute -left-8 w-6 text-right text-[11px]",
                      marked === index + 1 ? "font-semibold text-red-600 dark:text-red-400" : "text-slate-500 dark:text-slate-400"
                    )}
                  >
                    {index + 1}
                  </span>
                  {tokens.map((token, at) => (
                    <span key={at} className={cn(yamlTokenColors[token.type], "not-italic")}>{token.value}</span>
                  ))}
                </div>
              ))}
              {/* The text area may scroll a little further than the lines are high. */}
              <div className="h-10" />
            </div>
          )}
        </div>
        {said && <FieldError id={errorId} size="sm">Line {said.line}: {said.message}</FieldError>}
      </div>
    )
  }
)
CodeField.displayName = "CodeField"

export { CodeField }
