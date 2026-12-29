// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.
import { describe, expect, it } from 'vitest';
import { changedHostFields, changedHostGroups, hostPortError, type HostEditForm } from './hostEditChanges';

const opened: HostEditForm = { name: 'web-1', description: '', hostname: '10.0.0.1', port: '22', enabled: true };

describe('changedHostFields', () => {
  it('sends nothing for an unchanged form', () => {
    expect(changedHostFields(opened, { ...opened })).toEqual({});
  });

  it('sends only the description when only the description changed', () => {
    expect(changedHostFields(opened, { ...opened, description: 'edited' })).toEqual({ description: 'edited' });
  });

  it('keeps a deliberate clear as an empty string, and sends null for a cleared port', () => {
    const withValues = { ...opened, description: 'old' };
    expect(changedHostFields(withValues, { ...withValues, description: '', hostname: '', port: '' })).toEqual({
      description: '',
      hostname: '',
      port: null,
    });
  });

  it('sends every field that differs, and none that does not', () => {
    expect(changedHostFields(opened, { ...opened, port: '2222', enabled: false })).toEqual({ port: 2222, enabled: false });
  });
});

describe('hostPortError', () => {
  it('accepts empty and ports from 1 to 65535, and refuses others', () => {
    expect(hostPortError('')).toBeUndefined();
    expect(hostPortError('  ')).toBeUndefined();
    expect(hostPortError('1')).toBeUndefined();
    expect(hostPortError('22')).toBeUndefined();
    expect(hostPortError('65535')).toBeUndefined();
    expect(hostPortError('0')).toBe('Enter a port from 1 to 65535.');
    expect(hostPortError('-1')).toBe('Enter a port from 1 to 65535.');
    expect(hostPortError('65536')).toBe('Enter a port from 1 to 65535.');
    expect(hostPortError('abc')).toBe('Enter a port from 1 to 65535.');
  });
});

describe('changedHostGroups', () => {
  it('changes nothing when the selection is the one the dialog opened with', () => {
    expect(changedHostGroups(['web', 'db'], ['db', 'web'])).toEqual({ add: [], remove: [] });
  });

  it('adds the groups the person selected and removes the ones they cleared', () => {
    expect(changedHostGroups(['web', 'db'], ['web', 'cache'])).toEqual({ add: ['cache'], remove: ['db'] });
  });

  it('leaves a host with no groups when every group is cleared', () => {
    expect(changedHostGroups(['web'], [])).toEqual({ add: [], remove: ['web'] });
  });
});
