// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import * as React from "react"
import { Search } from "lucide-react"
import { Input } from "@/components/ui/input"
import { useControlStyle } from "@/contexts/ControlStyleContext"
import { searchField } from "@/lib/controlStyles"
import { cn } from "@/lib/utils"

export interface SearchFieldProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "size"> {
  /** The accessible name; a search field has no visible label. */
  "aria-label": string
  /** Classes for the field's outer box (width, flex sizing). */
  className?: string
  /** Classes for the input itself. */
  inputClassName?: string
  /** The classic style's text inset past the icon; pages used both `pl-9` and `pl-10`. */
  classicInset?: "pl-9" | "pl-10"
  /** `sm` is the compact 32px box for a toolbar inside a panel; still 44px on phone layouts. */
  size?: "default" | "sm"
}

/**
 * The list-page search box: a search icon and a text input. In the modern style it is the design
 * lab's search field (a hairline, chip-filled 36px box, 44px on phone layouts, with a muted icon);
 * in the classic style it is the shared Input with the icon inset.
 */
const SearchField = React.forwardRef<HTMLInputElement, SearchFieldProps>(
  ({ className, inputClassName, classicInset = "pl-10", size = "default", type, ...props }, ref) => {
    const style = useControlStyle()
    if (style === "classic") {
      return (
        <div className={cn("relative", className)}>
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input ref={ref} type={type} size={size} className={cn(classicInset, inputClassName)} {...props} />
        </div>
      )
    }
    return (
      <label className={cn(searchField.modern, size === "sm" && "h-8 max-sm:h-11", className)}>
        <Search aria-hidden="true" className="h-4 w-4 shrink-0" />
        <input ref={ref} type={type} className={cn(searchField.modernInput, inputClassName)} {...props} />
      </label>
    )
  }
)
SearchField.displayName = "SearchField"

export { SearchField }
