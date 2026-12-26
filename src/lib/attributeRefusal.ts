// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/**
 * What the API said when it refused one attribute of a write, to be shown at that attribute's field:
 * the message of an error whose JSON:API source.pointer names the attribute or a member of it.
 * Undefined for no error and for one about anything else.
 */
export function attributeRefusal(error: unknown, attribute: string): string | undefined {
  if (!(error instanceof Error) || !('pointer' in error) || typeof error.pointer !== 'string') return undefined;
  const path = `/data/attributes/${attribute}`;
  return error.pointer === path || error.pointer.startsWith(`${path}/`) ? error.message : undefined;
}

const ATTRIBUTES = '/data/attributes/';

/**
 * The attribute a failed request's error points at (`source.pointer` of its JSON:API error), so a form
 * can show the message at that field; undefined when the error names none.
 */
export function refusedAttribute(error: unknown): string | undefined {
  const pointer = error instanceof Error ? (error as Error & { pointer?: string }).pointer : undefined;
  return pointer?.startsWith(ATTRIBUTES) ? pointer.slice(ATTRIBUTES.length) : undefined;
}
