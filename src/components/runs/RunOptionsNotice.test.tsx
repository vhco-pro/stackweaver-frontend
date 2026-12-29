// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { getRunFromJsonApi } from '@/utils/jsonapi';
import { RunOptionsNotice } from './RunOptionsNotice';

function show(attributes: Record<string, unknown>, planOutput?: Record<string, unknown>) {
  const run = getRunFromJsonApi({ type: 'runs', id: 'run-options', attributes });
  render(<RunOptionsNotice run={run} planOutput={planOutput} />);
}

describe('RunOptionsNotice', () => {
  it('omits the notice for a default run', () => {
    show({ 'target-addrs': null, 'replace-addrs': null, refresh: true, 'refresh-only': false, variables: [] });
    expect(screen.queryByRole('region', { name: 'Run options' })).toBeNull();
  });

  it('shows exact target and replacement addresses and warns that targeting is partial', () => {
    show({ 'target-addrs': ['module.network["private"]'], 'replace-addrs': ['terraform_data.peer[1]'] });
    expect(screen.getByText('module.network["private"]')).toBeVisible();
    expect(screen.getByText('terraform_data.peer[1]')).toBeVisible();
    expect(screen.getByText('This plan covers only part of the configuration.')).toBeVisible();
  });

  it('identifies projected addresses, including different instances with the same projection', () => {
    show({ 'target-addrs': ['terraform_data.peer[\u2026]', 'terraform_data.peer[\u2026]'], 'addresses-redacted': true });
    expect(screen.getAllByText('terraform_data.peer[\u2026]')).toHaveLength(2);
    expect(screen.getByText('Some instance keys are hidden.')).toBeVisible();
  });

  it('shows refresh-only and the number of resources with drift', () => {
    show({ 'refresh-only': true }, { resource_drift_count: 2 });
    expect(screen.getByText('Refresh only')).toBeVisible();
    expect(screen.getByText('2 resources drifted.')).toBeVisible();
  });

  it('shows skip refresh and only the keys of run variables', () => {
    show({ refresh: false, variables: [{ key: 'input', value: 'value-canary' }] });
    expect(screen.getByText('Refresh skipped')).toBeVisible();
    expect(screen.getByText('input')).toBeVisible();
    expect(screen.queryByText('value-canary')).toBeNull();
  });
});
