// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { Fragment, useMemo } from 'react';
import { jsonTokenColors } from '@/lib/jsonTokenColors';

const command = 'text-purple-600 dark:text-purple-400';
const failure = 'text-red-600 dark:text-red-400';
const warning = 'text-amber-700 dark:text-amber-400';
const success = jsonTokenColors.string;

/** Whole lines with one meaning, first match wins. */
const LINES: [RegExp, string][] = [
  [/^\s*(\[ERROR\]|ERROR!|Error:|fatal:|Traceback |\w*(Error|Exception):)/, failure],
  [/^\s*(\[(DEPRECATION )?WARNING\]|\[?DEPRECATED\]?)/, warning],
  [/^\s*Sync completed/, success],
];

/** The parts of any other line: a quoted value, an address, a flag, a path, a number. */
const PART = /("[^"\n]*"|'[^'\n]*')|(\b\d{1,3}(?:\.\d{1,3}){3}(?:\/\d{1,2})?\b)|((?<=\s)--?[A-Za-z][\w-]*)|((?:<secrets>|\/)[\w@./-]+)|((?<![\w.-])\d+(?:\.\d+)?(?![\w.-]))/g;
const PART_COLORS = [jsonTokenColors.string, jsonTokenColors.number, jsonTokenColors.key, jsonTokenColors.string, jsonTokenColors.number];

function parts(text: string) {
  const out: React.ReactNode[] = [];
  let end = 0;
  for (const match of text.matchAll(PART)) {
    out.push(text.slice(end, match.index));
    out.push(<span key={match.index} className={PART_COLORS[match.slice(1).findIndex((group) => group !== undefined)]}>{match[0]}</span>);
    end = match.index + match[0].length;
  }
  out.push(text.slice(end));
  return out;
}

function line(text: string) {
  const whole = LINES.find(([pattern]) => pattern.test(text));
  if (whole) return <span className={whole[1]}>{text}</span>;
  const shell = /^(\$ )(\S+)(.*)$/.exec(text);
  if (shell) return <><span className={jsonTokenColors.punctuation}>{shell[1]}</span><span className={command}>{shell[2]}</span>{parts(shell[3])}</>;
  const labeled = /^(\s*[A-Z][\w ]*)(:)(\s.*)$/.exec(text);
  if (labeled) return <><span className={jsonTokenColors.key}>{labeled[1]}</span><span className={jsonTokenColors.punctuation}>{labeled[2]}</span>{parts(labeled[3])}</>;
  return parts(text);
}

/** Output longer than this (characters) is shown plain: colouring it would cost the dialog its responsiveness. */
export const INVENTORY_OUTPUT_COLOUR_LIMIT = 200_000;

/** What an ansible-inventory run printed, coloured with the palette of the other code views. */
export function InventoryOutputTokens({ output }: { output: string }) {
  return useMemo(() => output.length > INVENTORY_OUTPUT_COLOUR_LIMIT ? output : output.split('\n').map((text, index) => (
    <Fragment key={index}>{index > 0 && '\n'}{line(text)}</Fragment>
  )), [output]);
}
