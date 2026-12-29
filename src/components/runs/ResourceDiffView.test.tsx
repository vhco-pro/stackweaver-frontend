// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ResourceDiffView } from './ResourceDiffView';

const UNKNOWN = 'unknown (computed at apply time)';

/** The view's text with whitespace collapsed, as a reader sees it. */
function shown(props: Parameters<typeof ResourceDiffView>[0]): string {
  const { container } = render(<ResourceDiffView {...props} />);
  return (container.textContent ?? '').replace(/\s+/g, ' ');
}

// OpenTofu's plan JSON marks an unknown value with true in after_unknown and still names a known map,
// list or block there with an empty container. The values below are what OpenTofu 1.13.12 wrote.
describe('ResourceDiffView and after_unknown', () => {
  it('shows a known map of a created resource', () => {
    const text = shown({
      before: null,
      after: { input: { cidr: '10.0.3.0/24' }, triggers_replace: null },
      afterUnknown: { id: true, input: {}, output: true },
      isCreate: true,
    });
    expect(text).toContain('10.0.3.0/24');
    expect(text.split(UNKNOWN)).toHaveLength(3); // id and output
  });

  it('shows the new value of a known map that changes', () => {
    const text = shown({
      before: { id: 'a', input: { cidr: '10.0.0.0/16', name: 'main' }, output: { cidr: '10.0.0.0/16', name: 'main' } },
      after: { id: 'a', input: { cidr: '10.0.0.0/16', name: 'core' } },
      afterUnknown: { input: {}, output: true },
    });
    expect(text).toContain('"core"');
    expect(text).toContain('"main"');
    expect(text.split(UNKNOWN)).toHaveLength(2); // output
  });

  it('hides a known map that does not change', () => {
    const text = shown({
      before: { id: 'a', name: 'x', tags: { team: 'net' } },
      after: { id: 'a', name: 'y', tags: { team: 'net' } },
      afterUnknown: { tags: {} },
    });
    expect(text).toContain('2 unchanged attributes hidden');
    expect(text).not.toContain(UNKNOWN);
  });

  it('marks only the unknown part of a map and of a list of blocks', () => {
    const text = shown({
      before: null,
      after: { rule: [{ port: 443 }, { port: 80 }], tags: { team: 'net' } },
      afterUnknown: { rule: [{ id: true }, {}], tags: { owner: true } },
      isCreate: true,
    });
    expect(text).toContain('443');
    expect(text).toContain('80');
    expect(text).toContain('"net"');
    expect(text.split(UNKNOWN)).toHaveLength(3); // rule[0].id and tags.owner
  });

  it('shows an unchanged list as unchanged and a changed list with its old and new values', () => {
    const text = shown({
      before: { zones: ['a', 'b'], rule: [{ port: 80 }] },
      after: { zones: ['a', 'b'], rule: [{ port: 443 }] },
      afterUnknown: { zones: [false, false], rule: [{}] },
    });
    expect(text).toContain('1 unchanged attribute hidden');
    expect(text.indexOf('80')).toBeGreaterThan(-1);
    expect(text.indexOf('443')).toBeGreaterThan(text.indexOf('80'));
    expect(text).not.toContain(UNKNOWN);
  });

  it('shows a known change beside an unknown key of the same map', () => {
    const text = shown({
      before: { tags: { env: 'dev', owner: 'a', team: 'net' } },
      after: { tags: { env: 'prod', team: 'net' } },
      afterUnknown: { tags: { owner: true } },
    });
    expect(text).toContain('"env": "dev"→"prod"');
    expect(text).toContain(`"owner": "a"→${UNKNOWN}`);
    expect(text).toContain('1 unchanged attribute hidden'); // team
  });

  it('shows the old and new values of a replaced resource', () => {
    const text = shown({
      before: { id: 'old', input: { size: 'small' }, triggers_replace: { v: 1 } },
      after: { input: { size: 'large' }, triggers_replace: { v: 2 } },
      afterUnknown: { id: true, input: {}, triggers_replace: {} },
    });
    expect(text).toContain(`"id": "old"→${UNKNOWN}`);
    expect(text).toContain('"small"→"large"');
    expect(text).toContain('"v": 1→2');
  });
});

describe('ResourceDiffView and sensitive values', () => {
  it('hides a sensitive value of a created resource, alone, in a map and in a block', () => {
    const text = shown({
      before: null,
      after: { password: 'canary-a', login: { user: 'app', password: 'canary-b' }, rule: [{ key: 'canary-c' }] },
      afterUnknown: { login: {}, rule: [{}] },
      afterSensitive: { password: true, login: { password: true }, rule: [{ key: true }] },
      isCreate: true,
    });
    expect(text).not.toContain('canary');
    expect(text).toContain('"app"');
    expect(text.split('(sensitive value)')).toHaveLength(4);
  });

  it('says that a sensitive value changes without showing either value', () => {
    const text = shown({
      before: { login: { password: 'canary-old', user: 'app' } },
      after: { login: { password: 'canary-new', user: 'app' } },
      afterUnknown: { login: {} },
      beforeSensitive: { login: { password: true } },
      afterSensitive: { login: { password: true } },
    });
    expect(text).not.toContain('canary');
    expect(text).toContain('(sensitive value, changed)');
  });

  it('hides a value that is sensitive on one side only, a deleted one and one that becomes unknown', () => {
    const oneSide = shown({ before: { token: 'canary-1' }, after: { token: 'canary-1' }, afterSensitive: { token: true } });
    const deleted = shown({ before: { token: 'canary-2' }, after: null, beforeSensitive: { token: true }, isDelete: true });
    const unknown = shown({
      before: { token: { a: 'canary-3' } }, after: {}, afterUnknown: { token: true }, beforeSensitive: { token: { a: true } },
    });
    expect(oneSide + deleted + unknown).not.toContain('canary');
    expect(unknown).toContain(UNKNOWN);
  });
});
