// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { expect, it } from 'vitest';
import { refusedLine, yamlSyntaxError } from './yamlSyntax';

it('finds the line of a syntax error', () => {
  expect(yamlSyntaxError('a: 1\nb: "x\nc: 2')?.line).toBeGreaterThanOrEqual(2);
  expect(yamlSyntaxError('a: 1\nb: c: d\n')).toMatchObject({ line: 2 });
  expect(yamlSyntaxError('a: 1\na: 2\n')).toMatchObject({ line: 2 });
  expect(yamlSyntaxError('{"a": 1')).toBeDefined();
});

it.each(['', '  \n', 'a: 1\n', '{"a": [1, 2]}', "regions: [eu-west-1]\ncompose:\n  x: \"'a' ~ b\"\n", 'a: !vault x\n', '# only a note'])(
  'accepts %j', (text) => { expect(yamlSyntaxError(text)).toBeUndefined(); });

it('finds the line an API refusal is about', () => {
  const text = 'regions:\n  - eu-west-1\nendpoint_url: x\nfilters:\n  endpoint: 1';
  expect(refusedLine(text, "endpoint_url cannot be set here: the source's credential decides.")).toBe(3);
  expect(refusedLine(text, 'projects must be a list of names (line 2)')).toBe(2);
  expect(refusedLine(text, 'endpoint is not an option of amazon.aws.aws_ec2')).toBeUndefined();
  expect(refusedLine(text, 'the source has no projects')).toBeUndefined();
  expect(refusedLine(text, 'filters must be a list (line 99)')).toBe(4);
});
