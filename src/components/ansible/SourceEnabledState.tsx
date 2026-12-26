// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import type { CreateInventorySourceInput } from '@/api/ansible';
import type { FieldRefusal } from '@/components/ansible/credentialConnection';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';

interface SourceEnabledStateProps {
  form: CreateInventorySourceInput;
  onChange: (changes: Partial<CreateInventorySourceInput>) => void;
  /** The refused attribute and why, shown at its field. */
  refusal?: FieldRefusal;
  /** Keeps the field ids of the create and edit dialogs apart. */
  idPrefix?: string;
}

/** The variable by which a source's sync enables and disables its hosts (#1627, D4). */
export function SourceEnabledState({ form, onChange, refusal, idPrefix = '' }: SourceEnabledStateProps) {
  const id = `${idPrefix}source-enabled-state`;
  const variable = form.enabled_var ?? '';
  const errorAt = (attribute: string) => (refusal?.attribute === attribute ? refusal.message : undefined);
  return (
    <div
      role="group"
      aria-labelledby={id}
      aria-describedby={`${id}-hint`}
      className="space-y-4 rounded-xl border border-gray-200 dark:border-white/10 p-4"
    >
      <div>
        <h4 id={id} className="text-sm font-semibold">Enabled state</h4>
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          Each sync enables a host whose variable has this value and disables one whose variable has another.
          A host without the variable is left as it is. Without a value, a variable enables the
          host unless it is false, zero, empty or null. Disabled hosts are left out of jobs.
        </p>
      </div>
      <Field label="Enabled variable" error={errorAt('enabled-var')}>
        <Input
          id={`${idPrefix}source-enabled-var`}
          mono
          placeholder="state.name"
          value={variable}
          onChange={(e) => onChange({ enabled_var: e.target.value, ...(e.target.value ? {} : { enabled_value: '' }) })}
        />
      </Field>
      <Field label="Enabled value" error={errorAt('enabled-value')}>
        <Input
          id={`${idPrefix}source-enabled-value`}
          mono
          placeholder="running"
          value={form.enabled_value ?? ''}
          disabled={!variable}
          onChange={(e) => onChange({ enabled_value: e.target.value })}
        />
      </Field>
    </div>
  );
}
