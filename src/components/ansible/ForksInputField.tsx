// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FieldError, FieldHint } from '@/components/ui/field';
import { FORKS_HINT, parseForks } from '@/lib/ansibleForks';

interface ForksInputFieldProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** Server-side refusal for forks, shown when the local text parses cleanly. */
  refusedError?: string;
  errorTestId?: string;
}

/**
 * Shared Forks input for job template creation, editing, and Run Command. Uses a text input with
 * numeric inputMode so malformed text (such as "1e" or "2.5") stays intact and shows an error
 * instead of being exposed as empty by a browser number input and saved as 0.
 */
export function ForksInputField({ id, value, onChange, refusedError, errorTestId }: ForksInputFieldProps) {
  const error = parseForks(value).error ?? refusedError;
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>Forks</Label>
      <Input
        id={id}
        type="text"
        inputMode="numeric"
        aria-invalid={!!error}
        placeholder="ansible.cfg (default 5)"
        value={value}
        onChange={(e) => { onChange(e.target.value); }}
      />
      <FieldHint size="sm">{FORKS_HINT}</FieldHint>
      {error && <FieldError size="sm" data-testid={errorTestId}>{error}</FieldError>}
    </div>
  );
}
