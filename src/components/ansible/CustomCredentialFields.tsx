// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { flushSync } from 'react-dom';
import type { CredentialInputValue, CredentialTypeField, CredentialTypeInputs } from '@/api/ansible';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldError, FieldHint } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { SecretInput, SecretTextarea, StoredSecret } from './CredentialConnectionFields';
import type { CustomDraft } from './customCredential';

const NOT_SET = 'not-set';

interface CustomFieldProps {
  id: string;
  field: CredentialTypeField;
  required: boolean;
  value: CredentialInputValue | null;
  onChange: (value: CredentialInputValue | null) => void;
  hint?: string;
  error?: string;
}

/** One field of the type, as the control its definition asks for. */
function CustomField({ id, field, required, value, onChange, hint, error }: CustomFieldProps) {
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  if (field.type === 'boolean') {
    return (
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <Checkbox id={id} checked={value === true} onCheckedChange={(checked) => { onChange(checked === true); }} aria-describedby={describedBy} />
          <Label htmlFor={id} variant="choice">{field.label}</Label>
        </div>
        {hint && <FieldHint id={`${id}-hint`} size="sm">{hint}</FieldHint>}
        {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
      </div>
    );
  }
  const common = { label: field.label, required, hint, hintSize: 'sm', error } as const;
  const text = typeof value === 'string' ? value : '';
  const setText = (next: string) => { onChange(next === '' ? null : next); };
  if (field.choices) {
    const { choices } = field;
    // By position: a choice may be empty text, which a Select cannot hold.
    const chosen = choices.findIndex((choice) => choice === value);
    return (
      <Field {...common} htmlFor={id}>
        <Select
          value={chosen >= 0 ? String(chosen) : required ? '' : NOT_SET}
          onValueChange={(next) => { onChange(next === NOT_SET ? null : choices[Number(next)]); }}
        >
          <SelectTrigger id={id} aria-describedby={describedBy} aria-invalid={error ? true : undefined}>
            <SelectValue placeholder="Choose a value" />
          </SelectTrigger>
          <SelectContent>
            {!required && <SelectItem value={NOT_SET}>Not set</SelectItem>}
            {choices.map((choice, i) => <SelectItem key={choice} value={String(i)}>{choice || 'Empty'}</SelectItem>)}
          </SelectContent>
        </Select>
      </Field>
    );
  }
  if (field.multiline) {
    const placeholder = field.format === 'ssh_private_key' ? '-----BEGIN OPENSSH PRIVATE KEY-----' : undefined;
    if (field.secret) return <SecretTextarea {...common} id={id} noun={field.label} value={text} onChange={setText} placeholder={placeholder} />;
    return (
      <Field {...common}>
        <Textarea
          id={id} mono rows={5} spellCheck={false} autoComplete="off" value={text} onChange={(event) => { setText(event.target.value); }}
          placeholder={placeholder}
        />
      </Field>
    );
  }
  if (field.secret) return <SecretInput {...common} id={id} noun={field.label} value={text} onChange={setText} />;
  return (
    <Field {...common}>
      <Input id={id} value={text} onChange={(event) => { setText(event.target.value); }} />
    </Field>
  );
}

/**
 * The form of a custom credential's values, built from the fields of its type. stored is given for a
 * credential that exists: the IDs of the secret fields that hold a value, which is never shown.
 */
export function CustomCredentialFields({ idPrefix, type, draft, onChange, errors, stored, outdated }: {
  idPrefix: string;
  type: CredentialTypeInputs;
  draft: CustomDraft;
  onChange: (draft: CustomDraft) => void;
  errors: Record<string, string>;
  stored?: string[];
  /** Whether values were dropped because the type changed after they were entered. */
  outdated?: boolean;
}) {
  // Clear and Keep each take the control away that was used, so the focus goes to the one in its place.
  const replaceControl = (next: CustomDraft, focusId: string) => {
    flushSync(() => { onChange(next); });
    document.getElementById(focusId)?.focus();
  };
  const setValue = (id: string, value: CredentialInputValue | null) => { onChange({ ...draft, values: { ...draft.values, [id]: value } }); };
  const fields = (type.fields ?? []).map((field) => {
    const { id, label } = field;
    const required = type.required?.includes(id) ?? false;
    const holds = field.secret && stored?.includes(id);
    if (holds && draft.cleared.includes(id)) {
      return (
        <StoredSecret key={id} label={label} state="Cleared when you save" error={errors[id]}>
          <Button
            id={`${idPrefix}${id}-keep`} type="button" variant="outline" size="sm" aria-label={`Keep ${label}`}
            onClick={() => { replaceControl({ ...draft, cleared: draft.cleared.filter((cleared) => cleared !== id) }, `${idPrefix}${id}`); }}
          >
            Keep
          </Button>
        </StoredSecret>
      );
    }
    const state = !field.secret || !stored ? undefined : holds ? 'A value is stored. Type to replace it.' : 'No value is stored.';
    return (
      <div key={id} className="space-y-2">
        <CustomField
          id={`${idPrefix}${id}`} field={field} required={required} value={draft.values[id] ?? null}
          onChange={(value) => { setValue(id, value); }}
          hint={[field.help_text, state].filter(Boolean).join(' ') || undefined} error={errors[id]}
        />
        {holds && !required && (
          <Button
            type="button" variant="outline" size="sm" aria-label={`Clear ${label}`}
            onClick={() => { replaceControl({ values: { ...draft.values, [id]: null }, cleared: [...draft.cleared, id] }, `${idPrefix}${id}-keep`); }}
          >
            Clear
          </Button>
        )}
      </div>
    );
  });
  return (
    <>
      {outdated && <FieldError>The credential type changed while you filled in this form. Enter its values again.</FieldError>}
      {fields}
    </>
  );
}
