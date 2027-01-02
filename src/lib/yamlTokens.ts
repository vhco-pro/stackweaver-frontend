// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

/** The one tokenizer of YAML for colours, in views and fields. JSON is YAML, so it reads JSON too. */

export type YamlTokenType =
  | 'key' | 'value' | 'string' | 'number' | 'boolean' | 'null' | 'comment' | 'anchor' | 'alias' | 'tag' | 'punctuation' | 'text';

export interface YamlToken {
  type: YamlTokenType;
  value: string;
}

// Token colours, from the design lab (docs/internal/design/prototypes/playbook-detail-lab): muted
// violet keys, readable values, and every colour paired for the light and dark themes.
export const yamlTokenColors: Record<YamlTokenType, string> = {
  key: 'text-violet-600 dark:text-violet-400',
  value: 'text-slate-900 dark:text-slate-100',
  string: 'text-emerald-600 dark:text-emerald-400',
  number: 'text-blue-600 dark:text-blue-400',
  boolean: 'text-blue-600 dark:text-blue-400',
  null: 'text-blue-600 dark:text-blue-400',
  comment: 'text-slate-500 italic',
  anchor: 'text-fuchsia-600 dark:text-fuchsia-400',
  alias: 'text-fuchsia-600 dark:text-fuchsia-400',
  tag: 'text-violet-600 dark:text-violet-400',
  punctuation: 'text-slate-500 dark:text-slate-400',
  text: 'text-slate-900 dark:text-slate-100',
};

/** What a line leaves open for the next one. */
interface Open {
  /** How many `[` and `{` are open. */
  flow: number;
  quote: '"' | "'" | null;
  /** The column of the key whose `|` or `>` text follows; the text is every line further in. */
  block: number | null;
}

// The rest of a quoted text up to its closing quote.
const QUOTE_END = { '"': /[^"\\]*(?:\\.[^"\\]*)*"/y, "'": /[^']*(?:''[^']*)*'(?!')/y };
const KEY_END = { block: /:(?=\s|$)/g, flow: /:(?=[\s,[\]{}]|$)|[,[\]{}]/g };
const PLAIN_END = { block: /\s#/g, flow: /\s#|[,[\]{}]|:(?=[\s,[\]{}]|$)/g };
const INDICATOR = /[-?](?=\s|$)/y;
const PROPERTY = /[&*!][^\s,[\]{}]*/y;
const BLOCK_TEXT = /[|>][0-9+-]*(?=\s|$)/y;
const COMMENT = /\s#/g;

/** Where `pattern` ends when it matches at `at`, or -1. */
function endOf(pattern: RegExp, line: string, at: number): number {
  pattern.lastIndex = at;
  return pattern.test(line) ? pattern.lastIndex : -1;
}

/** Where the next match of `pattern` starts from `at` on, or the end of the line. */
function startOf(pattern: RegExp, line: string, at: number): number {
  pattern.lastIndex = at;
  return pattern.exec(line)?.index ?? line.length;
}

function scalarType(text: string): YamlTokenType {
  if (/^-?\d+(\.\d+)?$/.test(text)) return 'number';
  if (/^(true|false|yes|no|on|off)$/i.test(text)) return 'boolean';
  if (/^(null|~)$/i.test(text)) return 'null';
  return 'value';
}

function tokenizeLine(line: string, open: Open): YamlToken[] {
  const tokens: YamlToken[] = [];
  let at = 0;
  const push = (type: YamlTokenType, end: number) => {
    if (end > at) tokens.push({ type, value: line.slice(at, end) });
    at = end;
  };
  const spaces = () => { push('text', at + (line.slice(at).length - line.slice(at).trimStart().length)); };

  if (open.block !== null) {
    if (line.trim() === '' || line.length - line.trimStart().length > open.block) {
      push('value', line.length);
      return tokens;
    }
    open.block = null;
  }
  if (open.quote) {
    const end = endOf(QUOTE_END[open.quote], line, 0);
    push('string', end < 0 ? line.length : end);
    if (end < 0) return tokens;
    open.quote = null;
  } else if (!open.flow && /^(---|\.\.\.)(\s|$)/.test(line)) {
    push('punctuation', 3);
  }

  // Whether a key or a list item can start here, and whether a quote or a property can.
  let start = at === 0 || tokens[0].type === 'punctuation';
  let value = start;
  let column = 0;
  // The nearest comment, looked up again only once the scan has passed it.
  let comment = startOf(COMMENT, line, 0);
  for (spaces(); at < line.length; spaces()) {
    const char = line[at];
    if (char === '#' && (at === 0 || /\s/.test(line[at - 1]))) {
      push('comment', line.length);
      break;
    }
    if (start && !open.flow && endOf(INDICATOR, line, at) > 0) {
      column = at;
      push('punctuation', at + 1);
      continue;
    }
    if (value || open.flow) {
      if (char === '"' || char === "'") {
        const end = endOf(QUOTE_END[char], line, at + 1);
        if (end < 0) {
          open.quote = char;
          push('string', line.length);
          break;
        }
        const colon = line.slice(end).search(/\S/) + end;
        const isKey = (start || open.flow > 0) && line[colon] === ':' && (open.flow > 0 || /\s|^$/.test(line.charAt(colon + 1)));
        if (isKey) column = at;
        push(isKey ? 'key' : 'string', end);
        if (isKey) {
          spaces();
          push('punctuation', at + 1);
        }
        start = false;
        value = isKey;
        continue;
      }
      if (char === '&' || char === '*' || char === '!') {
        push(char === '&' ? 'anchor' : char === '*' ? 'alias' : 'tag', endOf(PROPERTY, line, at));
        start = false;
        continue;
      }
      if (!open.flow && (char === '|' || char === '>')) {
        const end = endOf(BLOCK_TEXT, line, at);
        if (end > 0) {
          open.block = column;
          push('punctuation', end);
          start = value = false;
          continue;
        }
      }
      if (char === '[' || char === '{') {
        open.flow += 1;
        push('punctuation', at + 1);
        start = false;
        continue;
      }
    }
    if (open.flow && /[\]},:]/.test(char)) {
      if (char === ']' || char === '}') open.flow -= 1;
      push('punctuation', at + 1);
      value = false;
      continue;
    }
    const context = open.flow ? 'flow' : 'block';
    if (start || open.flow) {
      const end = startOf(KEY_END[context], line, at);
      if (comment < at) comment = startOf(COMMENT, line, at);
      if (line[end] === ':' && end > at && end < comment) {
        column = at;
        push('key', at + line.slice(at, end).trimEnd().length);
        spaces();
        push('punctuation', at + 1);
        start = false;
        value = true;
        continue;
      }
    }
    const end = Math.max(startOf(PLAIN_END[context], line, at), at + 1);
    const text = line.slice(at, end).trimEnd();
    push(scalarType(text), at + text.length);
    start = value = false;
  }
  return tokens;
}

/** The tokens of each line. The values of a line's tokens are the whole line, every space included. */
export function tokenizeYaml(text: string): YamlToken[][] {
  const open: Open = { flow: 0, quote: null, block: null };
  return text.split('\n').map((line) => tokenizeLine(line, open));
}
