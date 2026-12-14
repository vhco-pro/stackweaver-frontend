// Copyright (c) 2025 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import type { CSSProperties } from "react"
import { Toaster as Sonner } from "sonner"
import { useControlStyle } from "@/contexts/ControlStyleContext"
import { modernToasterProps, toastRecipes } from "@/lib/toastStyles"

type ToasterProps = React.ComponentProps<typeof Sonner>

/**
 * The app's toaster. Classic renders Sonner exactly as before. Modern places the ToastCards that
 * `toast` (lib/toast.tsx) raises: bottom right on desktop, full width at the bottom on phones,
 * three stacked, 240ms motion. Props passed in (the toast lab) win over both.
 */
const Toaster = ({ ...props }: ToasterProps) => {
  const modern = useControlStyle() === "modern"
  if (modern) {
    const { width, ...placement } = modernToasterProps
    return (
      <Sonner
        {...placement}
        className={toastRecipes.toaster}
        style={{ "--width": width } as CSSProperties}
        toastOptions={{ unstyled: true, className: toastRecipes.item }}
        {...props}
      />
    )
  }
  return (
    <Sonner
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg",
          description: "group-[.toast]:text-muted-foreground",
          actionButton:
            "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
          cancelButton:
            "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
