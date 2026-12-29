// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { isMap, isScalar, parseDocument, Scalar, stringify, visit, type ScalarTag } from 'yaml';
import { ExactNumber, exactNumber } from '@/utils/ansible-jsonapi';

/** JSON requires a digit on either side of the decimal point and forbids leading zeroes. */
function decimalToken(source: string): string | undefined {
  const parts = /^([+-]?)([\d:]*)(?:\.(\d*))?([eE][+-]?\d+)?$/.exec(source.replaceAll('_', ''));
  if (!parts) return undefined;
  const [, sign, whole, fraction, exponent] = parts;
  if (!whole && !fraction) return undefined;
  // A YAML 1.1 directive can make a colon-separated scalar a number of seconds.
  const integer = whole.split(':').reduce((seconds, part) => 60n * seconds + BigInt(part), 0n);
  return `${sign === '-' ? '-' : ''}${integer}${fraction === undefined ? '' : `.${fraction || '0'}`}${exponent ?? ''}`;
}

export function parseScheduleExtraVars(text: string): Record<string, unknown> {
  const document = parseDocument(text, { intAsBigInt: true });
  if (document.errors.length) throw document.errors[0];
  if (!isMap(document.contents)) throw new Error('Extra vars must be a YAML mapping.');
  const numericAnchors = new Map<string, { isKey: boolean; value: number | bigint; source?: string }>();
  visit(document, {
    Alias(key, node) {
      const anchor = numericAnchors.get(node.source);
      if (!anchor || anchor.isKey === (key === 'key')) return;
      // YAML converts keys and values differently. Use the original scalar in its new position.
      const scalar = new Scalar(anchor.value);
      scalar.source = anchor.source;
      return scalar;
    },
    Value(key, node) {
      if (node.anchor) {
        if (isScalar(node) && (typeof node.value === 'number' || typeof node.value === 'bigint')) {
          numericAnchors.set(node.anchor, { isKey: key === 'key', value: node.value, source: node.source });
        } else {
          numericAnchors.delete(node.anchor);
        }
      }
      if (key === 'key' || !isScalar(node)) return;
      if (typeof node.value === 'bigint') {
        const source = node.source ?? '';
        const token = /^-?(?:0|[1-9]\d*)$/.test(source) ? source : String(node.value);
        node.value = exactNumber(Number(node.value), token);
      } else if (typeof node.value === 'number' && node.source) {
        const token = decimalToken(node.source);
        if (token) node.value = exactNumber(node.value, token);
      }
    },
  });
  return document.toJS() as Record<string, unknown>;
}

const rawNumberTag: ScalarTag = {
  tag: 'tag:yaml.org,2002:float',
  default: true,
  identify: (value) => value instanceof ExactNumber,
  resolve: (value) => value,
  stringify: ({ value }) => (value as ExactNumber).token,
};

/** Display exact numbers as YAML scalars, including a decimal's trailing zeroes. */
export function formatScheduleExtraVars(vars: object): string {
  return stringify(vars, { customTags: [rawNumberTag] }).trimEnd();
}

/** Search values, including YAML aliases, for numbers that a config write would resend. */
export function containsNumericExtraVars(value: unknown): boolean {
  const seen = new WeakSet<object>();
  const containsNumber = (entry: unknown): boolean => {
    if (typeof entry === 'number' || entry instanceof ExactNumber) return true;
    if (typeof entry !== 'object' || entry === null || seen.has(entry)) return false;
    seen.add(entry);
    return Object.values(entry).some(containsNumber);
  };
  return containsNumber(value);
}
