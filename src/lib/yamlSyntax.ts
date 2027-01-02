// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { LineCounter, parseDocument } from 'yaml';

/** A problem at a line of a text, counted from 1. */
export interface LineProblem {
  line: number;
  message: string;
}

/** The first syntax error of a YAML or JSON text. */
export function yamlSyntaxError(text: string): LineProblem | undefined {
  if (text.trim() === '') return undefined;
  const lineCounter = new LineCounter();
  // A tag the browser does not know, such as !vault, is a warning and no error.
  const error = parseDocument(text, { lineCounter, prettyErrors: false, logLevel: 'error' }).errors.at(0);
  return error && { line: Math.max(lineCounter.linePos(error.pos[0]).line, 1), message: error.message };
}

/**
 * The line an API refusal is about: the one it names, or else the line of the top-level key that the
 * message begins with, such as "endpoint_url cannot be set here".
 */
export function refusedLine(text: string, message: string): number | undefined {
  const lines = text.split('\n');
  const named = Number(/\bline (\d+)\b/.exec(message)?.[1]);
  if (named >= 1 && named <= lines.length) return named;
  const key = /^[\w.-]+/.exec(message)?.[0];
  const at = key ? lines.findIndex((line) => line.startsWith(key) && /^\s*:(\s|$)/.test(line.slice(key.length))) : -1;
  return at < 0 ? undefined : at + 1;
}
