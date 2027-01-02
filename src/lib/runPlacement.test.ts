// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { describe, expect, it } from 'vitest';
import { annotationProblem, bindingLabel, bindingOptions, cacheLimitText, formatAnnotations, formatBytes, formatSeconds, parseAnnotations, parseGiB, runImageLabel } from './runPlacement';
import type { IdentityBinding } from '@/api/runPlacement';

describe('run placement helpers', () => {
  it('reads annotations one key=value per line and writes them back', () => {
    const parsed = parseAnnotations('eks.amazonaws.com/role-arn = arn:aws:iam::1:role/x\n\n=no-key\nflag=\nbare');
    expect(parsed).toEqual({ 'eks.amazonaws.com/role-arn': 'arn:aws:iam::1:role/x', flag: '' });
    expect(parseAnnotations(formatAnnotations(parsed))).toEqual(parsed);
  });

  it('writes durations and sizes the short way', () => {
    expect(formatSeconds(5400)).toBe('1h 30m');
    expect(formatSeconds(7200)).toBe('2h');
    expect(formatSeconds(0)).toBe('none');
    expect(formatBytes(50 * 1024 ** 3)).toBe('50 GiB');
    expect(formatBytes(1536)).toBe('1.5 KiB');
  });

  it('names the platform image and identity for an empty value', () => {
    expect(runImageLabel([], null)).toBe('the platform image');
    expect(bindingLabel([], null)).toBe('the platform identity');
    expect(runImageLabel([{ id: 'a', name: 'tofu-aws', kind: 'tofu', image: '', digest: '', registry_credential_id: null, description: '', created_at: '', updated_at: '' }], 'a')).toBe('tofu-aws');
  });
});

describe('parseGiB', () => {
  it('reads empty as the platform default and GiB as bytes', () => {
    expect(parseGiB('')).toEqual({ bytes: 0 });
    expect(parseGiB('1.5')).toEqual({ bytes: 1.5 * 1024 ** 3 });
  });

  it('refuses a negative size and text that is not a number', () => {
    expect(parseGiB('-1').error).toMatch(/negative/);
    expect(parseGiB('lots').error).toBeDefined();
  });
});

describe('cacheLimitText', () => {
  it.each([1, 50 * 1024 ** 2, 1.04 * 1024 ** 3])('shows a limit of %s bytes so that it reads back the same', (limit) => {
    const bytes = Math.round(limit);
    expect(parseGiB(cacheLimitText(bytes)).bytes).toBe(bytes);
  });
});

describe('annotationProblem', () => {
  it('accepts key=value lines and blank lines', () => {
    expect(annotationProblem('eks.amazonaws.com/role-arn=arn:aws:iam::1:role/x\n\nflag=')).toBeUndefined();
  });

  it('names a line that would be dropped instead of saving without it', () => {
    expect(annotationProblem('a=b\nbare')).toMatch(/line 2/);
    expect(annotationProblem('=no-key')).toMatch(/line 1/);
  });
});

describe('bindingOptions', () => {
  const binding = (id: string, pool: string, hosted: boolean): IdentityBinding => ({
    id, agent_pool_id: pool, name: id, mechanism: 'azure-workload-identity', service_account: 'sw', annotations: {}, azure_subscription_id: '', per_job_sa: false,
    reference: hosted, declared_externally: false, external_manager: '', object_present: null, reported_at: null, created_at: '',
    hosted, deployment_managed: hosted,
  });

  it('names a customer binding by its pool and the hosted one as hosted capacity', () => {
    const options = bindingOptions([binding('deploy', 'pool-1', false), binding('hosted', 'pool-h', true)], new Map([['pool-1', 'build-pool']]));
    expect(options.map(o => o.poolName)).toEqual(['build-pool', 'hosted capacity']);
    expect(bindingLabel(options, 'hosted')).toBe('hosted (hosted capacity)');
  });
});
