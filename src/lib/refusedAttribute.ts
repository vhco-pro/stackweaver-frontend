// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

const ATTRIBUTES = '/data/attributes/';

/**
 * The attribute a failed request's error points at (`source.pointer` of its JSON:API error), so a form
 * can show the message at that field; undefined when the error names none.
 */
export function refusedAttribute(error: unknown): string | undefined {
  const pointer = error instanceof Error ? (error as Error & { pointer?: string }).pointer : undefined;
  return pointer?.startsWith(ATTRIBUTES) ? pointer.slice(ATTRIBUTES.length) : undefined;
}
