// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { describe, expect, it } from 'vitest';
import { tokenizeYaml } from './yamlTokens';

/** The tokens of one line as `type:text`, without spaces between tokens. */
function tokens(text: string, line = 0): string[] {
  return tokenizeYaml(text)[line].filter((t) => t.value.trim() !== '').map((t) => `${t.type}:${t.value}`);
}

describe('tokenizeYaml', () => {
  it.each([
    'key: value  ',
    'key:   value # note  ',
    '\tkey:\tvalue',
    "- - a: 'it''s'  # x",
    'text: "a \\" b" tail ',
    'open: "first\n  second" \nnext: 1',
    '{"a": [1, true, null], "b": {"c": "d"}}',
    '{\n  "a": 1,\n  "b": "x"\n}\n',
    'script: |\n  # no comment\n  a: b\n\nafter: 2',
    ': odd ]}, *, &, !, `@',
    'time: 12:30\nurl: http://x/#y',
    '"',
    '---\n...\n',
    '',
    'a\r\nb: 1\r',
  ])('keeps every character of %j', (text) => {
    expect(tokenizeYaml(text).map((line) => line.map((t) => t.value).join('')).join('\n')).toBe(text);
  });

  it('names keys, values and comments', () => {
    expect(tokens('hostnames: tag:Name # by tag')).toEqual(['key:hostnames', 'punctuation::', 'value:tag:Name', 'comment:# by tag']);
    expect(tokens('My key: no')).toEqual(['key:My key', 'punctuation::', 'boolean:no']);
    expect(tokens('- prefix: os')).toEqual(['punctuation:-', 'key:prefix', 'punctuation::', 'value:os']);
    expect(tokens('size: 3.5')).toContain('number:3.5');
    expect(tokens('none: ~')).toContain('null:~');
    expect(tokens('a: &x 1')).toContain('anchor:&x');
    expect(tokens('a: *x')).toContain('alias:*x');
    expect(tokens('a: !vault |')).toEqual(['key:a', 'punctuation::', 'tag:!vault', 'punctuation:|']);
    expect(tokens('a: x#y')).toContain('value:x#y');
  });

  it('reads JSON', () => {
    expect(tokens('{"a":1,"b":["x", true]}')).toEqual([
      'punctuation:{', 'key:"a"', 'punctuation::', 'number:1', 'punctuation:,', 'key:"b"', 'punctuation::',
      'punctuation:[', 'string:"x"', 'punctuation:,', 'boolean:true', 'punctuation:]', 'punctuation:}',
    ]);
    expect(tokens('{\n  "a": null,\n  "b": 2\n}', 2)).toEqual(['key:"b"', 'punctuation::', 'number:2']);
  });

  it('follows a text over several lines', () => {
    const block = 'a:\n  - run: |\n      # kept\n      x: 1\n    name: y\nb: 1';
    expect(tokens(block, 2)).toEqual(['value:      # kept']);
    expect(tokens(block, 3)).toEqual(['value:      x: 1']);
    expect(tokens(block, 4)).toEqual(['key:name', 'punctuation::', 'value:y']);
    expect(tokens('a: "one\n  b: two"\nc: 3', 1)).toEqual(['string:  b: two"']);
    expect(tokens('a: "one\n  b: two"\nc: 3', 2)).toContain('key:c');
  });

  it('reads a long line in time', () => {
    const start = performance.now();
    for (const text of [`a: ${'"\\'.repeat(30000)}`, `${' '.repeat(60000)}x`, `a${' '.repeat(60000)}b`, '['.repeat(60000), `{${'a '.repeat(30000)}`]) tokenizeYaml(text);
    expect(performance.now() - start).toBeLessThan(1500);
  });
});
