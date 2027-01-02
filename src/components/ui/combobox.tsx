// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import * as React from "react"
import { Check, ChevronDown, Search } from "lucide-react"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { useControlStyle } from "@/contexts/ControlStyleContext"
import { modernMenuCheck } from "@/lib/controlStyles"
import { cn } from "@/lib/utils"
import { useFieldRecipes } from "@/lib/useFieldRecipes"

export interface ComboboxOption {
  value: string
  label: string
  /** A second line, dimmed (a template's playbook, a zone's offset). */
  description?: string
  /** Extra words the search matches beside the label. */
  keywords?: string
}

export interface ComboboxProps {
  options: ComboboxOption[]
  value: string | undefined
  onValueChange: (value: string) => void
  /** Shown in the box when nothing is chosen. */
  placeholder?: string
  /** The search box's placeholder and accessible name. */
  searchPlaceholder?: string
  /** Shown when the search matches nothing. */
  emptyMessage?: React.ReactNode
  /** An icon before the value (the lab puts a search or globe icon there). */
  icon?: React.ReactNode
  id?: string
  disabled?: boolean
  "aria-label"?: string
  "aria-describedby"?: string
  "aria-invalid"?: boolean
  /** Layout classes for the box. */
  className?: string
}

/**
 * The one searchable picker (the lab's .inp.sel with role="combobox"): the field box opens a
 * menu with a search box above the choices. For a short fixed list, use `Select`.
 */
export function Combobox({
  options,
  value,
  onValueChange,
  placeholder = "Select...",
  searchPlaceholder = "Search",
  emptyMessage = "No matches",
  icon,
  id,
  disabled,
  className,
  ...aria
}: ComboboxProps) {
  const r = useFieldRecipes()
  const modern = useControlStyle() === "modern"
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState("")
  const searchRef = React.useRef<HTMLInputElement>(null)
  const listRef = React.useRef<HTMLDivElement>(null)
  const selected = options.find((o) => o.value === value)
  const q = query.trim().toLowerCase()
  const shown = q
    ? options.filter((o) => `${o.label} ${o.value} ${o.description ?? ""} ${o.keywords ?? ""}`.toLowerCase().includes(q))
    : options

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setQuery("")
      }}
    >
      <DropdownMenuTrigger asChild disabled={disabled}>
        <button
          type="button"
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-haspopup="listbox"
          data-placeholder={selected ? undefined : ""}
          className={cn(r.selectTrigger, "gap-2", className)}
          {...aria}
        >
          {icon !== undefined && (
            <i aria-hidden="true" className="flex shrink-0 not-italic text-slate-500 dark:text-slate-400 [&_svg]:h-4 [&_svg]:w-4">{icon}</i>
          )}
          <span className="min-w-0 flex-1 truncate text-left">{selected ? selected.label : placeholder}</span>
          <ChevronDown className={r.chevron} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="w-[var(--radix-dropdown-menu-trigger-width)] min-w-[14rem] p-1"
        onFocus={(event) => {
          if (event.target === event.currentTarget) {
            // Keep the menu's roving focus from moving to the first option on entry.
            event.preventDefault()
            searchRef.current?.focus()
          }
        }}
      >
        <div className={cn(r.adorned, "mb-1 h-9 max-sm:h-11")}>
          <Search aria-hidden="true" className="h-4 w-4 shrink-0" />
          <input
            ref={searchRef}
            value={query}
            onChange={(event) => { setQuery(event.target.value) }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault()
                listRef.current?.querySelector<HTMLElement>("[role=option]")?.focus()
                return
              }
              // Keep the menu's typeahead from taking the letters typed here.
              if (event.key !== "Escape" && event.key !== "Tab") event.stopPropagation()
            }}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className={cn(r.adornedInput, !modern && "h-9 pl-9")}
          />
        </div>
        <div ref={listRef} role="listbox" className="max-h-72 overflow-y-auto">
          {shown.length === 0 ? (
            <p className={cn(r.hint, "px-2 py-3 text-center")}>{emptyMessage}</p>
          ) : (
            shown.map((option, index) => (
              <DropdownMenuItem
                key={option.value}
                role="option"
                aria-selected={option.value === value}
                onSelect={() => { onValueChange(option.value) }}
                onKeyDown={(event) => {
                  if (index === 0 && event.key === "ArrowUp") {
                    event.preventDefault()
                    searchRef.current?.focus()
                  }
                }}
                className="items-start gap-2 pl-8"
              >
                <span className="absolute left-2 mt-0.5 flex h-4 w-4 items-center justify-center">
                  {option.value === value && <Check className={cn("h-4 w-4", modern && modernMenuCheck)} />}
                </span>
                <span className="min-w-0">
                  <span className="block truncate">{option.label}</span>
                  {option.description && <span className={cn(r.hint, "block truncate")}>{option.description}</span>}
                </span>
              </DropdownMenuItem>
            ))
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
