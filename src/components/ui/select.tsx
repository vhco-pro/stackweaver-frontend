// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import * as React from "react"
import * as SelectPrimitive from "@radix-ui/react-select"
import { Check, ChevronDown, ChevronUp } from "lucide-react"

import { cn } from "@/lib/utils"
import { useControlStyle } from "@/contexts/ControlStyleContext"
import { modernMenuCheck, modernMenuItem, modernMenuSurface } from "@/lib/controlStyles"
import { useFieldRecipes } from "@/lib/useFieldRecipes"
import { isMenuEmpty, type MenuContentShape } from "@/components/ui/menu-empty.helpers"
import { MenuEmptyState } from "@/components/ui/menu-empty"

const Select = SelectPrimitive.Root

const SelectGroup = SelectPrimitive.Group

const SelectValue = SelectPrimitive.Value

const SelectTrigger = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger> & {
    /** An icon before the value, as the lab's time zone picker has its globe. */
    icon?: React.ReactNode
  }
>(({ className, children, icon, ...props }, ref) => {
  // The lab's .inp.sel in the modern style: every dropdown box is the field box.
  const r = useFieldRecipes()
  return (
    <SelectPrimitive.Trigger ref={ref} className={cn(r.selectTrigger, icon !== undefined && "gap-2", className)} {...props}>
      {icon !== undefined && (
        <i aria-hidden="true" className="flex shrink-0 not-italic text-slate-500 dark:text-slate-400 [&_svg]:h-4 [&_svg]:w-4">{icon}</i>
      )}
      {icon !== undefined ? <span className="min-w-0 flex-1 truncate text-left">{children}</span> : children}
      <SelectPrimitive.Icon asChild>
        <ChevronDown className={r.chevron} />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  )
})
SelectTrigger.displayName = SelectPrimitive.Trigger.displayName

/**
 * The field box for a picker that is not a Select: a multi-select whose menu is a DropdownMenu
 * of checkbox items, with the chosen values as chips inside the box. Use it as the menu trigger
 * (`<DropdownMenuTrigger asChild><PickerBox>...`), so every dropdown box looks the same.
 */
const PickerBox = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement>>(
  ({ className, children, type = "button", ...props }, ref) => {
    const r = useFieldRecipes()
    return (
      <button ref={ref} type={type} className={cn(r.selectTrigger, r.pickerBox, "justify-start gap-2 text-left", className)} {...props}>
        {children}
      </button>
    )
  }
)
PickerBox.displayName = "PickerBox"

const SelectScrollUpButton = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.ScrollUpButton>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollUpButton>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.ScrollUpButton
    ref={ref}
    className={cn(
      "flex cursor-default items-center justify-center py-1",
      className
    )}
    {...props}
  >
    <ChevronUp className="h-4 w-4" />
  </SelectPrimitive.ScrollUpButton>
))
SelectScrollUpButton.displayName = SelectPrimitive.ScrollUpButton.displayName

const SelectScrollDownButton = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.ScrollDownButton>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollDownButton>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.ScrollDownButton
    ref={ref}
    className={cn(
      "flex cursor-default items-center justify-center py-1",
      className
    )}
    {...props}
  >
    <ChevronDown className="h-4 w-4" />
  </SelectPrimitive.ScrollDownButton>
))
SelectScrollDownButton.displayName =
  SelectPrimitive.ScrollDownButton.displayName

const SelectContent = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Content> & {
    /** Shown when there is nothing to pick. Defaults to "No options available". */
    emptyMessage?: React.ReactNode
    portalContainer?: HTMLElement
  }
>(({ className, children, position = "popper", emptyMessage, portalContainer, ...props }, ref) => {
  const modern = useControlStyle() === "modern"
  return (
  <SelectPrimitive.Portal container={portalContainer}>
    <SelectPrimitive.Content
      ref={ref}
      className={cn(
        "relative z-50 max-h-96 min-w-[8rem] overflow-hidden rounded-md border bg-popover text-popover-foreground shadow-md data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2",
        modern && modernMenuSurface,
        position === "popper" &&
          "data-[side=bottom]:translate-y-1 data-[side=left]:-translate-x-1 data-[side=right]:translate-x-1 data-[side=top]:-translate-y-1",
        className
      )}
      position={position}
      {...props}
    >
      <SelectScrollUpButton />
      <SelectPrimitive.Viewport
        className={cn(
          "p-1",
          position === "popper" &&
            "h-[var(--radix-select-trigger-height)] w-full min-w-[var(--radix-select-trigger-width)]"
        )}
      >
        {isMenuEmpty(children, SELECT_CONTENT_SHAPE) ? (
          <MenuEmptyState>{emptyMessage}</MenuEmptyState>
        ) : (
          children
        )}
      </SelectPrimitive.Viewport>
      <SelectScrollDownButton />
    </SelectPrimitive.Content>
  </SelectPrimitive.Portal>
  )
})
SelectContent.displayName = SelectPrimitive.Content.displayName

const SelectLabel = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Label>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Label>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.Label
    ref={ref}
    className={cn("py-1.5 pl-8 pr-2 text-sm font-semibold", className)}
    {...props}
  />
))
SelectLabel.displayName = SelectPrimitive.Label.displayName

const SelectItem = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Item>
>(({ className, children, ...props }, ref) => {
  const modern = useControlStyle() === "modern"
  return (
    <SelectPrimitive.Item
      ref={ref}
      className={cn(
        "relative flex w-full cursor-default select-none items-center rounded-xs py-1.5 max-sm:min-h-11 pl-8 pr-2 text-sm outline-hidden focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
        modern && modernMenuItem,
        className
      )}
      {...props}
    >
      <span className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
        <SelectPrimitive.ItemIndicator>
          <Check className={cn("h-4 w-4", modern && modernMenuCheck)} />
        </SelectPrimitive.ItemIndicator>
      </span>

      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
    </SelectPrimitive.Item>
  )
})
SelectItem.displayName = SelectPrimitive.Item.displayName

const SelectSeparator = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Separator>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Separator>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.Separator
    ref={ref}
    className={cn("-mx-1 my-1 h-px bg-muted", className)}
    {...props}
  />
))
SelectSeparator.displayName = SelectPrimitive.Separator.displayName

// Declared after the parts it names; only read while rendering, which is well
// after this module has finished evaluating.
const SELECT_CONTENT_SHAPE: MenuContentShape = {
  items: [SelectItem, SelectPrimitive.Item],
  groups: [SelectGroup],
  decorations: [SelectLabel, SelectSeparator, SelectScrollUpButton, SelectScrollDownButton],
}

export {
  PickerBox,
  Select,
  SelectGroup,
  SelectValue,
  SelectTrigger,
  SelectContent,
  SelectLabel,
  SelectItem,
  SelectSeparator,
  SelectScrollUpButton,
  SelectScrollDownButton,
}

