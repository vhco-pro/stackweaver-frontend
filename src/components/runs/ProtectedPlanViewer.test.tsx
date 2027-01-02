// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runsApi } from '@/api/client';
import { ProtectedPlanViewer } from './ProtectedPlanViewer';

const summary = {
  resource_changes: [{ address: 'terraform_data.fixture', resource_index: 0, change: { actions: ['update'] } }],
  output_changes: { region: { actions: ['create'] } },
};

describe('ProtectedPlanViewer', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('explains the state update from drift without requesting raw values', () => {
    const getPrivatePlan = vi.spyOn(runsApi, 'getPrivatePlan');
    render(<ProtectedPlanViewer runId="run-fixture" summary={{ resource_changes: [] }} canReadValues={false} refreshDriftCount={2} confirmable />);

    expect(screen.getByText('Applying updates the state for 2 drifted resources.')).toBeVisible();
    expect(screen.queryByText('No resource or output changes.')).toBeNull();
    expect(getPrivatePlan).not.toHaveBeenCalled();
  });

  it('lets an ordinary reader see structure without requesting raw values', () => {
    const getPrivatePlan = vi.spyOn(runsApi, 'getPrivatePlan');
    render(<ProtectedPlanViewer runId="run-fixture" summary={summary} canReadValues={false} />);
    expect(screen.getByText('terraform_data.fixture')).toBeVisible();
    expect(screen.getByText('region')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Values' })).toBeNull();
    expect(getPrivatePlan).not.toHaveBeenCalled();
  });

  it('names a move and an import, which the plan marks no-op', () => {
    render(<ProtectedPlanViewer runId="run-fixture" canReadValues={false} summary={{ resource_changes: [
      { address: 'terraform_data.new', previous_address: 'terraform_data.old', resource_index: 0, change: { actions: ['no-op'] } },
      { address: 'terraform_data.item[…]', previous_address: 'terraform_data.item[…]', resource_index: 1, change: { actions: ['no-op'] } },
      { address: 'terraform_data.adopted', resource_index: 2, change: { actions: ['no-op'], importing: {} } },
      { address: 'terraform_data.changed', previous_address: 'terraform_data.before', resource_index: 3, change: { actions: ['update'] } },
    ] }} />);
    const row = (address: string) => screen.getByText(address, { selector: 'code' }).closest('li')!;
    expect(row('terraform_data.new')).toHaveTextContent(/move.*Moved from terraform_data\.old/);
    expect(row('terraform_data.item[…]')).toHaveTextContent('move');
    expect(row('terraform_data.adopted')).toHaveTextContent('import');
    expect(row('terraform_data.changed')).toHaveTextContent(/update.*Moved from terraform_data\.before/);
    expect(screen.queryByText(/no-op/)).toBeNull();
  });

  it('names the import of a resource that the plan also changes', () => {
    render(<ProtectedPlanViewer runId="run-fixture" canReadValues={false} summary={{ resource_changes: [
      { address: 'terraform_data.updated', resource_index: 0, change: { actions: ['update'], importing: {} } },
      { address: 'terraform_data.replaced', resource_index: 1, change: { actions: ['delete', 'create'], importing: {} } },
      { address: 'terraform_data.moved', previous_address: 'terraform_data.before', resource_index: 2, change: { actions: ['no-op'], importing: {} } },
    ] }} />);
    const row = (address: string) => screen.getByText(address, { selector: 'code' }).closest('li')!;
    expect(row('terraform_data.updated')).toHaveTextContent('import, update');
    expect(row('terraform_data.replaced')).toHaveTextContent('import, delete → create');
    expect(row('terraform_data.moved')).toHaveTextContent(/import.*Moved from terraform_data\.before/);
    expect(screen.queryByText(/no-op/)).toBeNull();
  });

  it('requests values on demand and reveals only the selected entry', async () => {
    const getPrivatePlan = vi.spyOn(runsApi, 'getPrivatePlan').mockResolvedValue({
      resource_changes: [{ change: { before: 'prior-resource', after: 'private-resource' } }],
      output_changes: { region: { after: 'private-output' } },
    });
    render(<ProtectedPlanViewer runId="run-fixture" summary={summary} canReadValues />);
    expect(getPrivatePlan).not.toHaveBeenCalled();
    const resource = screen.getByText('terraform_data.fixture').closest('li')!;
    fireEvent.click(within(resource).getByRole('button', { name: 'Values' }));
    expect(await screen.findByText('"private-resource"')).toBeVisible();
    expect(screen.queryByText('"private-output"')).toBeNull();
    const output = screen.getByText('region').closest('li')!;
    fireEvent.click(within(output).getByRole('button', { name: 'Values' }));
    expect(await screen.findByText('"private-output"')).toBeVisible();
    expect(screen.queryByText('"private-resource"')).toBeNull();
    expect(getPrivatePlan).toHaveBeenNthCalledWith(2, 'run-fixture');
  });

  it('hides sensitive values and names unknown ones in the values of an entry', async () => {
    vi.spyOn(runsApi, 'getPrivatePlan').mockResolvedValue({
      resource_changes: [{ change: {
        before: null, after: { user: 'app', password: 'canary' }, after_unknown: { id: true }, after_sensitive: { password: true },
      } }],
    });
    const { container } = render(<ProtectedPlanViewer runId="run-fixture" summary={summary} canReadValues />);
    fireEvent.click(within(screen.getByText('terraform_data.fixture').closest('li')!).getByRole('button', { name: 'Values' }));
    expect(await screen.findByText('"app"')).toBeVisible();
    expect(container.textContent).toContain('(sensitive value)');
    expect(container.textContent).toContain('unknown (computed at apply time)');
    expect(container.textContent).not.toContain('canary');
  });
});
