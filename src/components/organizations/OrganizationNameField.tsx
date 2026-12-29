// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useId } from 'react';
import { AlertCircle, CircleCheck, Loader2 } from 'lucide-react';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Surface } from '@/components/ui/surface';
import { ORGANIZATION_NAME_MAX_LENGTH } from '@/lib/organizationName';
import { cn } from '@/lib/utils';
import type { OrganizationName } from './useOrganizationName';

/**
 * Asks for a new organization's name. Below the field stands the name it will get, when that differs
 * from what was typed, and then what is known about it.
 */
export function OrganizationNameField({ organization, disabled, autoFocus, size }: {
  organization: OrganizationName;
  disabled?: boolean;
  autoFocus?: boolean;
  /** The input's size; `xl` where the name is the only question on the screen. */
  size?: 'lg' | 'xl';
}) {
  const id = useId();
  const statusId = `${id}-status`;
  const { typed, setTyped, name, changed, state } = organization;
  return (
    <div className="space-y-2">
      <Field label="Organization name" htmlFor={id}>
        <Input
          id={id}
          value={typed}
          onChange={(event) => { setTyped(event.target.value); }}
          placeholder="For example your company or team"
          maxLength={ORGANIZATION_NAME_MAX_LENGTH}
          autoComplete="organization"
          autoFocus={autoFocus}
          disabled={disabled}
          aria-invalid={state.kind === 'problem'}
          aria-describedby={statusId}
          size={size}
        />
      </Field>
      <div id={statusId} role="status" className="space-y-2 text-sm">
        {changed && (
          <Surface variant="notice" tone="blue" className="px-3.5 py-2.5">
            <p>It will be called <strong className="font-semibold [overflow-wrap:anywhere]">{name}</strong></p>
            <p className="text-muted-foreground">Names use letters from a to z, numbers, hyphens and underscores.</p>
          </Surface>
        )}
        <p className={cn(
          'flex min-h-5 items-start gap-1.5 text-muted-foreground',
          state.kind === 'problem' && 'text-[color:var(--destructive-text)]',
          state.kind === 'free' && 'text-emerald-700 dark:text-emerald-400',
        )}>
          {state.kind === 'checking' && <><Loader2 className="mt-0.5 size-4 shrink-0 animate-spin" aria-hidden /> Checking the name</>}
          {state.kind === 'free' && <><CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> <span className="line-clamp-2 [overflow-wrap:anywhere]">{name} is free</span></>}
          {state.kind === 'problem' && <><AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden /> <span className="[overflow-wrap:anywhere]">{state.message}</span></>}
          {(state.kind === 'empty' || state.kind === 'unchecked') && 'It appears in web addresses and in your OpenTofu code. Pick one that can stay.'}
        </p>
      </div>
    </div>
  );
}
