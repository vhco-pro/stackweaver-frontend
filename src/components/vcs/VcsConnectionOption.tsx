// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { CheckCircle2 } from 'lucide-react';
import { badgeVariants } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { getVcsConnectionLabel, getVcsProviderIcon, type VcsProvider } from '@/lib/vcs';

export interface VcsConnectionOptionProps {
  connection: { id: string; provider: VcsProvider; account_name: string; account_type?: string; installation_id?: string };
  selected: boolean;
  /** Called on a click, Enter or Space. The caller decides whether a second press clears the choice. */
  onToggle: () => void;
  /** Shows the account type (user, organization) beside the label. */
  showAccountType?: boolean;
  disabled?: boolean;
  className?: string;
}

/**
 * One VCS connection in a picker's list: a toggle button, so a keyboard reaches and presses it
 * like a mouse does. Put the options in a `role="group"` labelled by the field's label.
 */
export function VcsConnectionOption({ connection, selected, onToggle, showAccountType = true, disabled = false, className }: VcsConnectionOptionProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onToggle}
      className={cn(
        'block w-full rounded-lg border-2 p-3 text-left transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
        selected
          ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/20'
          : 'border-gray-200 dark:border-white/10 enabled:hover:border-blue-300',
        className,
      )}
    >
      <span className="flex items-center justify-between">
        <span className="flex items-center gap-2">
          {getVcsProviderIcon(connection.provider, 'h-4 w-4')}
          <span className="text-sm font-medium">{getVcsConnectionLabel(connection)}</span>
          {showAccountType && connection.account_type && (
            <span className={cn(badgeVariants({ variant: 'outline' }), 'text-xs')}>{connection.account_type}</span>
          )}
        </span>
        {selected && <CheckCircle2 aria-hidden="true" className="h-4 w-4 text-blue-500" />}
      </span>
    </button>
  );
}
