// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The form of a credential of a custom type (#991): its state, what is missing from it, and what a save
// sends of it. A stored secret is known only by the ID of its field.

import type { AnsibleCredentialType, CredentialInputValue, CredentialTypeField, CredentialTypeInputs } from '@/api/ansible';
import { normalizePrivateKey } from './credentialConnection';

type Inputs = Record<string, CredentialInputValue | null>;

export interface CustomDraft {
  /** The value of each field, and null for none. A stored secret has none until one is typed. */
  values: Inputs;
  /** The secret fields whose stored value goes when the form is saved. */
  cleared: string[];
}

/** The custom part of a dialog. Until a value is changed it has no draft and shows what is stored. */
export interface CustomForm {
  draft?: CustomDraft;
  /** The version of the type's inputs the draft was entered for. */
  version?: string;
  errors: Record<string, string>;
  /** The API refused the values, because the type has other inputs now. */
  outdated?: boolean;
}

export const NO_CUSTOM_FORM: CustomForm = { errors: {} };

/**
 * Whether the type changed under the values of the form. They are not shown then: a field that was a
 * secret may be plain text now.
 */
export const isOutdated = (form: CustomForm, type?: AnsibleCredentialType) =>
  form.outdated === true || (form.draft !== undefined && form.version !== type?.inputs_version);

/** What was entered in the form for the type as it is now. */
export const currentDraft = (form: CustomForm, type?: AnsibleCredentialType) => (isOutdated(form, type) ? undefined : form.draft);

/** Whether the API refused a credential because its type changed after the form was filled in. */
export const typeChanged = (error: unknown) => (error as { code?: string } | null)?.code === 'credential-type-changed';

const draftOf = (type: CredentialTypeInputs, valueOf: (field: CredentialTypeField) => CredentialInputValue | undefined): CustomDraft => ({
  values: Object.fromEntries((type.fields ?? []).map((field) => [field.id, valueOf(field) ?? (field.type === 'boolean' ? false : null)])),
  cleared: [],
});

export const newCustomDraft = (type: CredentialTypeInputs) => draftOf(type, (field) => field.default);

export const storedCustomDraft = (type: CredentialTypeInputs, inputs: Record<string, CredentialInputValue> = {}) =>
  draftOf(type, (field) => inputs[field.id]);

/** A message for each required field that would have no value. stored names the secrets that have one. */
export function missingFields(type: CredentialTypeInputs, draft: CustomDraft, stored: string[] = []): Record<string, string> {
  const missing = (type.fields ?? []).filter(({ id }) =>
    type.required?.includes(id) && (draft.values[id] ?? null) === null && !(stored.includes(id) && !draft.cleared.includes(id)));
  return Object.fromEntries(missing.map(({ id, label }) => [id, `${label} is required.`]));
}

/**
 * The inputs a save sends. A create sends every field, null for one left empty, so that a default the user
 * removed does not come back. An edit sends what differs from before, and undefined when nothing does.
 */
export function changedInputs(type: CredentialTypeInputs, draft: CustomDraft, before?: CustomDraft): Inputs | undefined {
  const changed: Inputs = {};
  for (const field of type.fields ?? []) {
    const { id } = field;
    const value = draft.values[id] ?? null;
    if (before && value === (before.values[id] ?? null) && !draft.cleared.includes(id)) continue;
    changed[id] = typeof value === 'string' && field.format === 'ssh_private_key' ? normalizePrivateKey(value) : value;
  }
  return Object.keys(changed).length > 0 ? changed : undefined;
}
