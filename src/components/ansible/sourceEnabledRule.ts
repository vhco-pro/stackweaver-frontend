// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import type { CreateInventorySourceInput } from '@/api/ansible';
import type { FieldRefusal } from '@/components/ansible/credentialConnection';
import { refusedAttribute } from '@/lib/attributeRefusal';

/** The API's limit for each of the two, in characters: Unicode code points, not UTF-16 units. */
const MAX_ENABLED_TEXT = 255;

/** What the API would refuse for its length; its other rules are left to its own answer. */
export function enabledRuleTooLong(form: Partial<CreateInventorySourceInput>): FieldRefusal | undefined {
  const fields = [['enabled-var', form.enabled_var], ['enabled-value', form.enabled_value]] as const;
  const tooLong = fields.find(([, text]) => [...(text ?? '')].length > MAX_ENABLED_TEXT);
  return tooLong && { attribute: tooLong[0], message: `${tooLong[0]} must be at most ${MAX_ENABLED_TEXT} characters` };
}

/** The refusal of a failed write that belongs at one of the two fields, undefined for any other error. */
export function enabledRuleRefusal(error: unknown): FieldRefusal | undefined {
  const attribute = refusedAttribute(error);
  if (attribute !== 'enabled-var' && attribute !== 'enabled-value') return undefined;
  return { attribute, message: (error as Error).message };
}

/** Brings the refused field into sight and focuses it: the dialogs scroll, and its error is below it. */
export function focusRefusedRule(refusal: FieldRefusal, idPrefix = ''): void {
  const field = document.getElementById(`${idPrefix}source-${refusal.attribute}`);
  field?.focus({ preventScroll: true });
  field?.scrollIntoView?.({ block: 'center' });
}
