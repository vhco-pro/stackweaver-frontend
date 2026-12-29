// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The inputs and injectors of a credential type as text (#991). AWX shows and exports them in JSON or
// YAML; YAML reads both. The API checks what they mean, and names the member it refuses.

import { isMap, isSeq, parseDocument, type Node } from 'yaml';

/** A document read from text, or why the text cannot be sent. */
export type ParsedDocument = { value: Record<string, unknown>; error?: undefined } | { value?: undefined; error: string };

export function parseTypeDocument(text: string): ParsedDocument {
  let value: unknown;
  try {
    const document = parseDocument(text);
    if (document.errors.length > 0) throw document.errors[0];
    value = document.toJS();
  } catch (error: unknown) {
    // The library quotes the text below its first line.
    const reason = error instanceof Error ? error.message.split('\n')[0].replace(/:$/, '') : '';
    return { error: `This is not valid JSON or YAML: ${reason}` };
  }
  if (value === null || value === undefined) return { value: {} };
  if (typeof value !== 'object' || Array.isArray(value)) return { error: 'This must be an object of names and values, in JSON or YAML.' };
  return { value: value as Record<string, unknown> };
}

export function formatTypeDocument(document: object): string {
  return Object.keys(document).length > 0 ? JSON.stringify(document, null, 2) : '';
}

/** Where a member stands in the text: its path, its line, and the characters from start to end. */
export interface MemberPlace {
  path: string;
  line: number;
  start: number;
  end: number;
}

/**
 * Finds the member that a refusal names by the rest of its JSON pointer, such as `fields/0/default`. A
 * member that is missing is placed at the closest one that holds it.
 */
export function memberAt(text: string, pointer: string): MemberPlace | undefined {
  if (pointer === '') return undefined;
  const names = pointer.split('/').map((name) => name.replaceAll('~1', '/').replaceAll('~0', '~'));
  let node: Node | null = parseDocument<Node>(text).contents;
  let path = '';
  let [start, end] = [node?.range?.[0] ?? 0, node?.range?.[1] ?? 0];
  for (const name of names) {
    const inList = isSeq(node);
    path += inList ? `[${name}]` : /^\w+$/.test(name) ? `${path && '.'}${name}` : `[${JSON.stringify(name)}]`;
    let from: Node | null = null;
    let next: Node | null = null;
    if (isSeq<Node>(node)) {
      from = next = node.items[Number(name)] ?? null;
    } else if (isMap<Node, Node | null>(node)) {
      const pair = node.items.find(({ key }) => String(key) === name);
      from = pair?.key ?? null;
      next = pair?.value ?? null;
    }
    if (from?.range) {
      start = from.range[0];
      end = (next ?? from).range?.[1] ?? from.range[1];
    }
    node = next;
  }
  return { path, line: text.slice(0, start).split('\n').length, start, end };
}
