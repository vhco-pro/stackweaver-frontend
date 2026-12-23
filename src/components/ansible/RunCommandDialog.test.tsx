// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// Pins the run command dialog's placement choice against both API versions (#1376, AC-12, AC-13).
//
// Against an API with the inventory's launch-pools read, the choices are that read's: the project
// default first, named after its pool, then Hosted capacity when it is not the default, then the
// other pools the project may use. The organization's pool list, which needs pool management, is
// not read. Against an older API, whose launch-pools read answers 404, the dialog keeps its
// earlier choices: Hosted capacity and the organization's agent pools (one-launcher spec, B1,
// AC28), and the field is no longer called "Runner".

import { beforeAll, beforeEach, describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ansibleAdHocApi } from '@/api/ansible';
import { agentPoolsApi } from '@/api/client';
import { RunCommandDialog } from './RunCommandDialog';

const launchPools = vi.hoisted(() => ({ forProject: vi.fn(), forInventory: vi.fn() }));

vi.mock('@/api/ansible', () => ({
  ansibleAdHocApi: { listModules: vi.fn(), runCommand: vi.fn() },
  ansibleLaunchPoolsApi: launchPools,
}));
vi.mock('@/api/client', () => ({ agentPoolsApi: { list: vi.fn() } }));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const retired = /built-in runner|server-side|platform runner|platform managed|runner pool|\brunner\b/i;

/** What an API without the launch-pools read answers for it. */
const notFound = () => Object.assign(new Error('Not Found'), { status: 404 });

/** A launch-pools document as the API answers it. */
function launchPoolsDoc(pools: { id: string; name: string; kind: 'hosted' | 'customer'; default: boolean }[], source: string) {
  return {
    data: pools.map(({ id, ...attributes }) => ({ id, type: 'ansible-launch-pools', attributes })),
    meta: {
      'default-source': source,
      pagination: {
        'current-page': 1, 'next-page': null, 'prev-page': null,
        'page-size': pools.length, 'total-count': pools.length, 'total-pages': 1,
      },
    },
  };
}

function renderDialog() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <RunCommandDialog open onOpenChange={vi.fn()} inventoryId="inv-1" orgName="acme" credentials={[]} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

// Radix Select drives its listbox with pointer capture and scrolls the chosen option into view;
// the test DOM implements neither.
beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
});

beforeEach(() => {
  vi.mocked(ansibleAdHocApi.listModules).mockResolvedValue({ data: { attributes: { modules: ['ping'] } } });
  vi.mocked(ansibleAdHocApi.runCommand).mockReset();
  vi.mocked(ansibleAdHocApi.runCommand).mockResolvedValue({ data: { id: 'job-9', type: 'ansible-jobs', attributes: {} } });
  vi.mocked(agentPoolsApi.list).mockReset();
  vi.mocked(agentPoolsApi.list).mockResolvedValue({ data: [{ id: 'pool-1', name: 'edge-pool' }] } as never);
  launchPools.forInventory.mockReset();
});

describe('RunCommandDialog placement against an API without launch pools', () => {
  it('offers Hosted capacity and the organization agent pools', async () => {
    launchPools.forInventory.mockRejectedValue(notFound());
    renderDialog();

    const trigger = await screen.findByRole('combobox', { name: 'Runs on' });
    expect(trigger).toHaveTextContent('Hosted capacity');
    await userEvent.setup().click(trigger);
    expect(await screen.findByRole('option', { name: 'Hosted capacity' })).toBeInTheDocument();
    expect(await screen.findByRole('option', { name: 'edge-pool (agent pool)' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /project default/i })).toBeNull();
    expect(document.body.textContent).not.toMatch(retired);
  });
});

describe('RunCommandDialog placement against an API with launch pools', () => {
  it('names the project default pool and lists only the pools the project may use', async () => {
    const user = userEvent.setup();
    launchPools.forInventory.mockResolvedValue(launchPoolsDoc([
      { id: 'pool-prod', name: 'production-agents', kind: 'customer', default: true },
      { id: 'pool-build', name: 'build-agents', kind: 'customer', default: false },
      { id: 'pool-hosted', name: 'Hosted capacity', kind: 'hosted', default: false },
    ], 'project'));
    renderDialog();

    const trigger = await screen.findByRole('combobox', { name: 'Runs on' });
    await waitFor(() => { expect(trigger).toHaveTextContent('Project default (production-agents)'); });
    expect(launchPools.forInventory).toHaveBeenCalledWith('inv-1');

    await user.click(trigger);
    const options = (await screen.findAllByRole('option')).map((option) => option.textContent?.trim());
    expect(options).toEqual(['Project default (production-agents)', 'Hosted capacity', 'build-agents']);
    // The organization's pool list needs pool management; this dialog does not read it.
    expect(agentPoolsApi.list).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toMatch(retired);

    // Hosted capacity is a pool of its own here: choosing it names it on the launch.
    await user.click(screen.getByRole('option', { name: 'Hosted capacity' }));
    await user.click(screen.getByRole('button', { name: 'Run' }));
    await waitFor(() => { expect(ansibleAdHocApi.runCommand).toHaveBeenCalledTimes(1); });
    expect(vi.mocked(ansibleAdHocApi.runCommand).mock.calls[0][1]).toEqual(
      expect.objectContaining({ agent_pool_id: 'pool-hosted' }),
    );
  });

  it('names hosted capacity as the default and leaves the pool unset on the launch', async () => {
    const user = userEvent.setup();
    launchPools.forInventory.mockResolvedValue(launchPoolsDoc([
      { id: 'pool-build', name: 'build-agents', kind: 'customer', default: false },
      { id: 'pool-hosted', name: 'Hosted capacity', kind: 'hosted', default: true },
    ], 'hosted'));
    renderDialog();

    const trigger = await screen.findByRole('combobox', { name: 'Runs on' });
    await waitFor(() => { expect(trigger).toHaveTextContent('Project default (hosted capacity)'); });
    await user.click(trigger);
    const options = (await screen.findAllByRole('option')).map((option) => option.textContent?.trim());
    expect(options).toEqual(['Project default (hosted capacity)', 'build-agents']);
    await user.click(screen.getByRole('option', { name: 'Project default (hosted capacity)' }));

    await user.click(screen.getByRole('button', { name: 'Run' }));
    await waitFor(() => { expect(ansibleAdHocApi.runCommand).toHaveBeenCalledTimes(1); });
    expect(vi.mocked(ansibleAdHocApi.runCommand).mock.calls[0][1].agent_pool_id).toBeUndefined();
  });
});
