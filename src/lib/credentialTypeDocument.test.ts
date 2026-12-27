// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// The two documents of a credential type as text (#991): what AWX shows, in JSON or YAML, is read as it
// is, and a refusal of the API is found back in the text.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatTypeDocument, memberAt, parseTypeDocument } from './credentialTypeDocument';

const fixtures = resolve(__dirname, '../../../core/services/ansible/testdata/awx-credential-types');

describe('parseTypeDocument', () => {
  it.each(['single_file', 'multiple_files', 'environment', 'extra_vars'].flatMap((name) => [`${name}.inputs`, `${name}.injectors`]))(
    'reads the documented AWX example %s unchanged',
    (name) => {
      const text = readFileSync(`${fixtures}/${name}.json`, 'utf8');
      expect(parseTypeDocument(text)).toEqual({ value: JSON.parse(text) as unknown });
    },
  );

  it('reads the YAML that AWX shows', () => {
    expect(parseTypeDocument([
      'fields:',
      '  - id: api_token',
      '    type: string',
      '    label: API Token',
      '    secret: true',
      'required:',
      '  - api_token',
    ].join('\n'))).toEqual({
      value: { fields: [{ id: 'api_token', type: 'string', label: 'API Token', secret: true }], required: ['api_token'] },
    });
    expect(parseTypeDocument('file:\n  template: |-\n    [cloud]\n    token={{ api_token }}\nenv:\n  INI: "{{ tower.filename }}"\n')).toEqual({
      value: { file: { template: '[cloud]\ntoken={{ api_token }}' }, env: { INI: '{{ tower.filename }}' } },
    });
  });

  it.each(['', '  \n', '# nothing yet', '---'])('reads %j as an empty document', (text) => {
    expect(parseTypeDocument(text)).toEqual({ value: {} });
  });

  it.each(['[]', 'just text', '12'])('refuses %j, which is no object', (text) => {
    expect(parseTypeDocument(text)).toEqual({ error: 'This must be an object of names and values, in JSON or YAML.' });
  });

  it.each([
    ['an unfinished text', '{\n  "env": {\n    "A": "x\n  }\n}', /^This is not valid JSON or YAML: .*line \d/],
    ['a name used twice, which would lose one of them', '{"env": {},\n "env": {}}', /unique at line 2/],
    ['an alias of nothing', 'env: *missing', /^This is not valid JSON or YAML: .*missing/],
  ])('says where %s goes wrong', (_, text, message) => {
    const { error } = parseTypeDocument(text);
    expect(error).toMatch(message);
    expect(error).not.toContain('\n');
  });
});

describe('memberAt', () => {
  const json = '{\n  "fields": [\n    { "id": "a", "label": "A" },\n    { "id": "b", "label": "B", "secret": true, "default": "x" }\n  ]\n}';

  it('finds the member a refusal names', () => {
    const at = memberAt(json, 'fields/1/default')!;
    expect(at).toMatchObject({ path: 'fields[1].default', line: 4 });
    expect(json.slice(at.start, at.end)).toBe('"default": "x"');
  });

  it('finds it in YAML, with a name that holds a dot', () => {
    const yaml = 'env:\n  ANSIBLE_X: a\nfile:\n  template: a\n  template.cert: b\n';
    expect(memberAt(yaml, 'file/template.cert')).toMatchObject({ path: 'file["template.cert"]', line: 5 });
    expect(memberAt(yaml, 'env/ANSIBLE_X')).toMatchObject({ path: 'env.ANSIBLE_X', line: 2 });
  });

  it('unescapes a name of a JSON pointer', () => {
    expect(memberAt('env:\n  "a/b~c": x\n', 'env/a~1b~0c')).toMatchObject({ path: 'env["a/b~c"]', line: 2 });
  });

  it('points at the closest member that exists when the one named is missing', () => {
    const at = memberAt(json, 'fields/0/type')!;
    expect(at).toMatchObject({ path: 'fields[0].type', line: 3 });
    expect(json.slice(at.start, at.end)).toBe('{ "id": "a", "label": "A" }');
  });

  it('has no place for a refusal of the whole document', () => {
    expect(memberAt(json, '')).toBeUndefined();
  });
});

it('formats a stored document as JSON, and an empty one as nothing', () => {
  expect(formatTypeDocument({ env: { A: 'x' } })).toBe('{\n  "env": {\n    "A": "x"\n  }\n}');
  expect(formatTypeDocument({})).toBe('');
});
