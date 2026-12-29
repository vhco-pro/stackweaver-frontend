// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// A plan whose only changes are `moved` or `import` blocks marks every resource no-op, yet
// applying it changes the state, and the run waits for a confirmation. The plan view has to show
// those resources and must not tell the user the plan makes no changes next to the Apply button.

import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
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
});
