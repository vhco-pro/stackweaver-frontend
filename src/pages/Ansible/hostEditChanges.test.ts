// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.
import { describe, expect, it } from 'vitest';
import { changedHostFields, type HostEditForm } from './hostEditChanges';

const opened: HostEditForm = { name: 'web-1', description: '', hostname: '10.0.0.1', port: 22, enabled: true };

describe('changedHostFields', () => {
  it('sends nothing for an unchanged form', () => {
    expect(changedHostFields(opened, { ...opened })).toEqual({});
  });

  it('sends only the description when only the description changed', () => {
    expect(changedHostFields(opened, { ...opened, description: 'edited' })).toEqual({ description: 'edited' });
  });

  it('keeps a deliberate clear as an empty string', () => {
    const withValues = { ...opened, description: 'old' };
    expect(changedHostFields(withValues, { ...withValues, description: '', hostname: '' })).toEqual({
      description: '',
      hostname: '',
    });
  });

  it('sends every field that differs, and none that does not', () => {
    expect(changedHostFields(opened, { ...opened, port: 2222, enabled: false })).toEqual({ port: 2222, enabled: false });
  });
});
