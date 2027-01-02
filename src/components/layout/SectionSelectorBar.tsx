// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

/**
 * The section selector of a record page: one card holding the section tabs
 * (each with its icon, count and label), optional facts about the record, and
 * the selected section's action at the right. The inventory and playbook
 * detail pages render through it, so both bars stay the same.
 *
 * Render it inside the page's `Tabs`, beside the `TabsContent` of each section.
 */

import { createContext, useContext, type ReactNode } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';

/**
 * Touch-sized trigger cells, for the triggers of a bar with `phoneGrid`. From `sm` up they take the
 * lab's 32px in Modern; Classic keeps the height it had.
 */
const PHONE_GRID_TRIGGER = 'min-h-11 justify-start sm:min-h-8 [[data-control-style=classic]_&]:sm:min-h-0';

const PhoneGridContext = createContext(false);

/** No keyboard ring while focus came from a pointer press (see SectionSelectorTrigger). */
const POINTER_FOCUS = 'data-[pointer-focus]:focus-visible:ring-0 data-[pointer-focus]:focus-visible:ring-offset-0';

const TRIGGER_CLASS =
  'gap-1.5 rounded-md px-2.5 py-1 text-muted-foreground hover:text-foreground data-[state=active]:bg-muted data-[state=active]:text-foreground data-[state=active]:shadow-none';

export function SectionSelectorBar({
  children,
  info,
  actions,
  phoneGrid = false,
  className,
}: {
  /** The `SectionSelectorTrigger`s, in order. */
  children: ReactNode;
  /** Facts shown after a divider, between the tabs and the action. */
  info?: ReactNode;
  /** The selected section's action, aligned to the right. */
  actions?: ReactNode;
  /**
   * Below the `sm` breakpoint, lay the triggers out as a two-column grid and give the action a
   * full-width row, with touch-sized trigger cells.
   */
  phoneGrid?: boolean;
  className?: string;
}) {
  return (
    <Card className={className}>
      <CardContent className="flex flex-wrap items-center gap-x-4 gap-y-2 p-2">
        <TabsList
          className={cn(
            // Beside an open sidebar a tablet leaves less room than the triggers need: they wrap.
            'h-auto max-w-full flex-wrap justify-start gap-1 bg-transparent p-0',
            phoneGrid && 'grid w-full grid-cols-2 sm:flex sm:w-auto',
          )}
        >
          <PhoneGridContext.Provider value={phoneGrid}>{children}</PhoneGridContext.Provider>
        </TabsList>
        {info && (
          <>
            <div className="hidden sm:block h-5 w-px bg-border" />
            {info}
          </>
        )}
        <div
          className={cn(
            'ml-auto flex items-center gap-2',
            phoneGrid && 'w-full flex-wrap max-sm:ml-0 sm:w-auto [&>*]:max-sm:flex-1',
          )}
        >
          {actions}
        </div>
      </CardContent>
    </Card>
  );
}

export function SectionSelectorTrigger({
  value,
  icon,
  count,
  countSuffix,
  indicator,
  children,
  className,
}: {
  value: string;
  icon?: ReactNode;
  /** Shown bold before the label; omit for a section without a count. */
  count?: ReactNode;
  /** Muted text after the count, such as `/12` when a filter narrows it. */
  countSuffix?: ReactNode;
  /** A small status icon after the label, such as a spinner or a warning. */
  indicator?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const phoneGrid = useContext(PhoneGridContext);
  return (
    <TabsTrigger
      value={value}
      className={cn(TRIGGER_CLASS, POINTER_FOCUS, phoneGrid && PHONE_GRID_TRIGGER, className)}
      // Radix focuses a tab on mousedown, which browsers treat as :focus-visible, so a mouse
      // selection drew the keyboard ring. A pointer press hides it until the next key press.
      onPointerDown={(e) => { e.currentTarget.setAttribute('data-pointer-focus', ''); }}
      onKeyDown={(e) => { e.currentTarget.removeAttribute('data-pointer-focus'); }}
      onBlur={(e) => { e.currentTarget.removeAttribute('data-pointer-focus'); }}
    >
      {icon}
      {count !== undefined && <span className="font-bold text-foreground">{count}</span>}
      {countSuffix !== undefined && <span className="text-muted-foreground">{countSuffix}</span>}
      {children}
      {indicator}
    </TabsTrigger>
  );
}
