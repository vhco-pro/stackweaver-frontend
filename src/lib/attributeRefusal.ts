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

/** One error of a refused request: its sentence, and the request member it is about, if it names one. */
export interface Refusal {
  detail: string;
  pointer?: string;
}

const attributeAt = (pointer: string | undefined) =>
  (pointer?.startsWith(ATTRIBUTES) ? pointer.slice(ATTRIBUTES.length) : undefined);

/**
 * The attribute a failed request's error points at (`source.pointer` of its JSON:API error), so a form
 * can show the message at that field; undefined when the error names none.
 */
export function refusedAttribute(error: unknown): string | undefined {
  return attributeAt(error instanceof Error ? (error as Error & { pointer?: string }).pointer : undefined);
}

/**
 * Splits a failed request into the message of each field of a form and a summary of everything that
 * belongs to none. `places` maps the attributes a form has a field for, such as `skip-tags` or
 * `config/skip_tags`, to its name for that field. `fallback` is for a failure that is not an Error.
 */
export function refusalsAt<Field extends string>(
  error: unknown,
  places: Record<string, Field>,
  fallback: string,
): { fields: Partial<Record<Field, string>>; summary?: string } {
  const message = error instanceof Error ? error.message : fallback;
  const sent = error instanceof Error ? (error as Error & { refusals?: Refusal[] }).refusals : undefined;
  const refusals: Refusal[] = sent?.length ? sent : [{ detail: message }];

  const fields: Partial<Record<Field, string>> = {};
  const rest: string[] = [];
  for (const { detail, pointer } of refusals) {
    const attribute = attributeAt(pointer);
    if (attribute !== undefined && Object.hasOwn(places, attribute)) {
      const field = places[attribute];
      const earlier = fields[field];
      fields[field] = earlier ? `${earlier}; ${detail}` : detail;
    } else {
      rest.push(detail);
    }
  }
  return rest.length ? { fields, summary: rest.join('; ') } : { fields };
}
