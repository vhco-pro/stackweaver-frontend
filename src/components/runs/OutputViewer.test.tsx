// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// A plan whose only changes are `moved` or `import` blocks marks every resource no-op, yet
// applying it changes the state, and the run waits for a confirmation. The plan view has to show
// those resources and must not tell the user the plan makes no changes next to the Apply button.

import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { RunDisplayPreferencesProvider } from '@/contexts/RunDisplayPreferencesContext';
import { OutputViewer } from './OutputViewer';

function renderPlan(data: Record<string, unknown>, refreshDriftCount?: number, confirmable = false) {
  return render(
    <RunDisplayPreferencesProvider>
      <OutputViewer data={data} showJsonViewer={false} refreshDriftCount={refreshDriftCount} confirmable={confirmable} />
    </RunDisplayPreferencesProvider>,
  );
}

const noOp = { actions: ['no-op'], before: {}, after: {} };

describe('OutputViewer', () => {
  it('explains what applying a drift-only refresh plan saves', () => {
    renderPlan({ resource_changes: [] }, 1, true);

    expect(screen.getByText('Applying updates the state for 1 drifted resource.')).toBeVisible();
    expect(screen.queryByText('No changes detected')).toBeNull();
  });

  it('shows a resource the plan only moves, with its earlier address', () => {
    renderPlan({
      format_version: '1.2',
      resource_changes: [
        {
          address: 'terraform_data.renamed',
          previous_address: 'terraform_data.original',
          type: 'terraform_data',
          name: 'renamed',
          mode: 'managed',
          change: noOp,
        },
      ],
    });

    expect(screen.queryByText('No changes detected')).toBeNull();
    expect(screen.getByText('terraform_data.renamed')).toBeTruthy();
    expect(screen.getByText('terraform_data.original')).toBeTruthy();
    expect(screen.getByText('To Move')).toBeTruthy();
  });

  it('shows a resource the plan only imports', () => {
    renderPlan({
      format_version: '1.2',
      resource_changes: [
        {
          address: 'terraform_data.adopted',
          type: 'terraform_data',
          name: 'adopted',
          mode: 'managed',
          change: { ...noOp, importing: { id: 'abc' } },
        },
      ],
    });

    expect(screen.queryByText('No changes detected')).toBeNull();
    expect(screen.getByText('terraform_data.adopted')).toBeTruthy();
    expect(screen.getByText('To Import')).toBeTruthy();
  });

  it('still reports no changes for a plan of unchanged resources', () => {
    renderPlan({
      format_version: '1.2',
      resource_changes: [
        {
          address: 'terraform_data.same',
          previous_address: 'terraform_data.same',
          type: 'terraform_data',
          name: 'same',
          mode: 'managed',
          change: noOp,
        },
      ],
    });

    expect(screen.getByText('No changes detected')).toBeTruthy();
    expect(screen.queryByText('terraform_data.same')).toBeNull();
  });

  it('hides sensitive outputs and data source values and shows known ones', () => {
    const { container } = renderPlan({
      resource_changes: [{
        address: 'data.vault_secret.app', type: 'vault_secret', name: 'app', mode: 'data',
        change: { actions: ['read'], before: null, after: { path: 'app/db', value: 'canary-data' }, after_unknown: {}, after_sensitive: { value: true } },
      }],
      output_changes: {
        password: { actions: ['update'], before: 'canary-old', after: 'canary-new', after_unknown: false, before_sensitive: true, after_sensitive: true },
        region: { actions: ['create'], before: null, after: 'eu-west-1', after_unknown: false, before_sensitive: false, after_sensitive: false },
      },
    });
    const dataSources = screen.queryByText('Show data sources');
    if (dataSources) fireEvent.click(dataSources);
    for (const button of screen.getAllByRole('button', { name: /^Expand details/ })) fireEvent.click(button);

    expect(screen.getByText('data.vault_secret.app')).toBeVisible();
    expect(container.textContent).toContain('app/db');
    expect(container.textContent).toContain('eu-west-1');
    expect(container.textContent).toContain('(sensitive value, changed)');
    expect(container.textContent).not.toContain('canary');
  });
});
