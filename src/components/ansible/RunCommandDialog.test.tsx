// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Pins the run command dialog's placement choice against both API versions (#1376, AC-12, AC-13).
//
// Against an API with the inventory's launch-pools read, the choices are that read's: the project
// default first, named after its pool, then Hosted capacity when it is not the default, then the
// other pools the project may use. The organization's pool list, which needs pool management, is
// not read. Against an older API, whose launch-pools read answers 404, the dialog keeps its
// earlier choices: Hosted capacity and the organization's agent pools (one-launcher spec, B1,
// AC28), and the field is no longer called "Runner". The last group pins the check and diff mode
// switches.

import { useState } from 'react';
import { beforeAll, beforeEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ansibleAdHocApi, type AnsibleCredential } from '@/api/ansible';
import { agentPoolsApi, organizationsApi } from '@/api/client';
import { RunCommandDialog } from './RunCommandDialog';

const launchPools = vi.hoisted(() => ({ forProject: vi.fn(), forInventory: vi.fn() }));

vi.mock('@/api/ansible', () => ({
  ansibleAdHocApi: { listModules: vi.fn(), runCommand: vi.fn() },
  ansibleLaunchPoolsApi: launchPools,
}));
vi.mock('@/api/client', () => ({
  agentPoolsApi: { list: vi.fn() },
  organizationsApi: { get: vi.fn() },
  projectsApi: { getById: vi.fn((id: string) => Promise.resolve({ id })) },
}));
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

function renderDialog(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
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
  launchPools.forInventory.mockRejectedValue(notFound());
  vi.mocked(organizationsApi.get).mockReset();
  vi.mocked(organizationsApi.get).mockResolvedValue({ id: 'acme', name: 'acme', default_project_id: 'prj-default', created_at: '', updated_at: '' });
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

describe('RunCommandDialog credentials', () => {
  const credential = (name: string, project_id: string | null) => ({ id: name, name, type: 'ssh', project_id }) as AnsibleCredential;
  const credentials = [credential('shared', null), credential('web-key', 'prj-1'), credential('default-key', 'prj-default')];
  const failure = (status: number) => Object.assign(new Error('refused'), { status });

  // The client the app uses: a value read moments ago counts as fresh.
  const client = () => new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  const dialog = (c: QueryClient, props: { open?: boolean; projectId?: string } = {}) => (
    <QueryClientProvider client={c}>
      <MemoryRouter>
        <RunCommandDialog open onOpenChange={vi.fn()} inventoryId="inv-1" orgName="acme" credentials={credentials} {...props} />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const run = () => screen.getByRole('button', { name: 'Run' });
  const offered = async () => {
    await userEvent.click(screen.getByRole('combobox', { name: 'Machine credential' }));
    const names = (await screen.findAllByRole('option')).map((option) => option.textContent);
    await userEvent.keyboard('{Escape}');
    return names;
  };

  beforeEach(() => {
    vi.mocked(ansibleAdHocApi.listModules).mockResolvedValue({ data: { attributes: { modules: ['ping'] } } });
    vi.mocked(ansibleAdHocApi.runCommand).mockResolvedValue({ data: { id: 'job-1' } } as never);
    vi.mocked(agentPoolsApi.list).mockResolvedValue({ data: [] } as never);
  });

  it("are the inventory's project's, without a lookup", async () => {
    render(dialog(client(), { projectId: 'prj-1' }));
    expect(await offered()).toEqual(['None', 'shared', 'web-key']);
    expect(organizationsApi.get).not.toHaveBeenCalled();
  });

  // The API picks the default project at launch, so the command names none.
  it('are those of the default project for an organization-wide inventory, which runs there', async () => {
    render(dialog(client()));
    await waitFor(() => expect(run()).toBeEnabled());
    expect(await offered()).toEqual(['None', 'shared', 'default-key']);
    await userEvent.click(screen.getByRole('combobox', { name: 'Machine credential' }));
    await userEvent.click(await screen.findByRole('option', { name: 'default-key' }));
    await userEvent.click(run());
    await waitFor(() => expect(ansibleAdHocApi.runCommand).toHaveBeenCalledWith(
      'inv-1', expect.objectContaining({ credential_id: 'default-key', project_id: undefined })));
  });

  it('are the organization-wide ones when there is no default project', async () => {
    vi.mocked(organizationsApi.get).mockRejectedValue(failure(404));
    render(dialog(client()));
    await waitFor(() => expect(run()).toBeEnabled());
    expect(await offered()).toEqual(['None', 'shared']);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('are the organization-wide ones, with a retry, when the lookup fails', async () => {
    vi.mocked(organizationsApi.get).mockRejectedValueOnce(failure(500));
    render(dialog(client()));
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded');
    expect(await offered()).toEqual(['None', 'shared']);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(await offered()).toEqual(['None', 'shared', 'default-key']);
  });

  it('are looked up again, and a pick that no longer fits is dropped, when the dialog reopens', async () => {
    const c = client();
    const view = render(dialog(c));
    await waitFor(() => expect(run()).toBeEnabled());
    await userEvent.click(screen.getByRole('combobox', { name: 'Machine credential' }));
    await userEvent.click(await screen.findByRole('option', { name: 'default-key' }));

    view.rerender(dialog(c, { open: false }));
    vi.mocked(organizationsApi.get).mockResolvedValue({ id: 'acme', name: 'acme', default_project_id: 'prj-1', created_at: '', updated_at: '' });
    view.rerender(dialog(c));

    await waitFor(() => expect(organizationsApi.get).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(run()).toBeEnabled());
    expect(screen.getByRole('combobox', { name: 'Machine credential' })).toHaveTextContent('None');
    expect(await offered()).toEqual(['None', 'shared', 'web-key']);
  });
});

describe('RunCommandDialog placement against an API with launch pools', () => {
  it.each([
    ['403', Object.assign(new Error("You don't have permission to launch Ansible jobs in this project"), { status: 403 })],
    ['422', Object.assign(new Error('project-id is required: this inventory is org-scoped and the organization has no default project'), { status: 422 })],
    ['500', Object.assign(new Error('Internal Server Error'), { status: 500 })],
    ['a network error', new TypeError('Network request failed')],
  ])('offers a retry instead of legacy pool choices after %s', async (_label, error) => {
    launchPools.forInventory.mockRejectedValueOnce(error).mockResolvedValue(launchPoolsDoc([
      { id: 'pool-prod', name: 'production-agents', kind: 'customer', default: true },
    ], 'project'));
    renderDialog();

    expect(await screen.findByRole('alert')).toHaveTextContent(error.message);
    expect(screen.queryByRole('combobox', { name: 'Runs on' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Run' })).toBeDisabled();
    expect(agentPoolsApi.list).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('combobox', { name: 'Runs on' })).toHaveTextContent('Project default (production-agents)');
    expect(screen.getByRole('button', { name: 'Run' })).toBeEnabled();
  });

  it('keeps the pool picker and Run available after a failed refresh', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    launchPools.forInventory.mockResolvedValueOnce(launchPoolsDoc([
      { id: 'pool-prod', name: 'production-agents', kind: 'customer', default: true },
    ], 'project')).mockRejectedValue(new Error('Connection lost'));
    renderDialog(client);

    expect(await screen.findByRole('combobox', { name: 'Runs on' })).toHaveTextContent('Project default (production-agents)');
    const refresh = client.refetchQueries({ queryKey: ['ansibleLaunchPools', 'inventory', 'inv-1'] }, { throwOnError: true });
    await waitFor(() => expect(refresh).rejects.toThrow('Connection lost'));

    expect(screen.getByRole('combobox', { name: 'Runs on' })).toHaveTextContent('Project default (production-agents)');
    expect(screen.getByRole('button', { name: 'Run' })).toBeEnabled();
    expect(agentPoolsApi.list).not.toHaveBeenCalled();
  });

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

// #1400, AC-08: the two switches exist only against an API that reports support for them, and each
// attribute is sent only while its switch is on.
describe('RunCommandDialog check and diff mode', () => {
  const CHECK = 'Check mode (dry run)';
  const DIFF = 'Show differences';

  const supported = (support: Record<string, boolean>) => {
    vi.mocked(ansibleAdHocApi.listModules).mockResolvedValue({ data: { attributes: { modules: ['ping'], ...support } } });
  };
  const sent = () => vi.mocked(ansibleAdHocApi.runCommand).mock.calls[0][1];
  const run = async () => {
    const button = screen.getByRole('button', { name: 'Run' });
    await waitFor(() => { expect(button).toBeEnabled(); });
    await userEvent.click(button);
    await waitFor(() => { expect(ansibleAdHocApi.runCommand).toHaveBeenCalledTimes(1); });
  };

  /** The inventory page's use of the dialog: it stays mounted, and reopens for the same limit. */
  function Reopenable() {
    const [open, setOpen] = useState(true);
    return (
      <>
        <button type="button" onClick={() => { setOpen(true); }}>Reopen</button>
        <RunCommandDialog open={open} onOpenChange={setOpen} inventoryId="inv-1" orgName="acme" credentials={[]} initialLimit="web1" />
      </>
    );
  }
  const renderReopenable = () => render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><Reopenable /></MemoryRouter>
    </QueryClientProvider>,
  );

  it('offers both switches, off, and sends neither attribute while they are off', async () => {
    supported({ 'supports-check-mode': true, 'supports-diff-mode': true });
    renderDialog();
    expect(await screen.findByRole('switch', { name: CHECK })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: DIFF })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: CHECK })).toHaveAccessibleDescription(/command and shell are skipped unless they have creates or removes\. .* one that ignores it can change the hosts/);
    expect(screen.getByRole('switch', { name: DIFF })).toHaveAccessibleDescription(/changes to files and templates.*show file contents to everyone who can read the job/);
    await run();
    expect(sent()).not.toHaveProperty('check_mode');
    expect(sent()).not.toHaveProperty('diff_mode');
  });

  it.each([
    [CHECK, 'check_mode', 'diff_mode'],
    [DIFF, 'diff_mode', 'check_mode'],
  ])('sends only the attribute of the switch that is on: %s', async (name, on, off) => {
    supported({ 'supports-check-mode': true, 'supports-diff-mode': true });
    renderDialog();
    await userEvent.click(await screen.findByRole('switch', { name }));
    await run();
    expect(sent()).toHaveProperty(on, true);
    expect(sent()).not.toHaveProperty(off);
  });

  it.each(['Cancel', 'Close'])('turns both off when %s closes it and it reopens for the same limit', async (close) => {
    supported({ 'supports-check-mode': true, 'supports-diff-mode': true });
    renderReopenable();
    const limit = screen.getByRole('textbox', { name: 'Limit' });
    expect(limit).toHaveValue('web1');
    await userEvent.clear(limit);
    await userEvent.type(limit, 'db-1');
    await userEvent.click(await screen.findByRole('switch', { name: CHECK }));
    await userEvent.click(screen.getByRole('switch', { name: DIFF }));
    await userEvent.click(screen.getByRole('button', { name: close }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    await userEvent.click(screen.getByRole('button', { name: 'Reopen' }));
    expect(await screen.findByRole('switch', { name: CHECK })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: DIFF })).not.toBeChecked();
    await run();
    expect(sent()).toHaveProperty('limit', 'web1');
    expect(sent()).not.toHaveProperty('check_mode');
    expect(sent()).not.toHaveProperty('diff_mode');
  });

  it('turns both off after a launch too', async () => {
    supported({ 'supports-check-mode': true, 'supports-diff-mode': true });
    renderReopenable();
    await userEvent.click(await screen.findByRole('switch', { name: CHECK }));
    await userEvent.click(screen.getByRole('switch', { name: DIFF }));
    await run();
    expect(sent()).toMatchObject({ check_mode: true, diff_mode: true });
    await userEvent.click(await screen.findByRole('button', { name: 'Reopen' }));
    expect(await screen.findByRole('switch', { name: CHECK })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: DIFF })).not.toBeChecked();
  });

  it('shows neither switch against an API that does not report support', async () => {
    supported({});
    renderDialog();
    await userEvent.click(await screen.findByRole('combobox', { name: 'Module *' }));
    await userEvent.click(await screen.findByRole('option', { name: 'ping' }));
    expect(screen.queryByRole('switch', { name: CHECK })).toBeNull();
    expect(screen.queryByRole('switch', { name: DIFF })).toBeNull();
    await run();
    expect(sent()).not.toHaveProperty('check_mode');
    expect(sent()).not.toHaveProperty('diff_mode');
  });
});

describe('RunCommandDialog forks (#1607)', () => {
  it('refuses malformed forks text like an incomplete exponent without launching', async () => {
    const user = userEvent.setup();
    renderDialog();
    const run = screen.getByRole('button', { name: 'Run' });
    await waitFor(() => { expect(run).toBeEnabled(); });

    const forksInput = screen.getByLabelText(/^Forks/);
    await user.type(forksInput, '1e');
    await user.click(run);

    expect(forksInput).toHaveValue('1e');
    expect(forksInput).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent(/whole number/i);
    expect(ansibleAdHocApi.runCommand).not.toHaveBeenCalled();
  });

  it('sends forks 0 when left empty and refuses negative forks', async () => {
    const user = userEvent.setup();
    renderDialog();
    const run = screen.getByRole('button', { name: 'Run' });
    await waitFor(() => { expect(run).toBeEnabled(); });

    const forksInput = screen.getByLabelText(/^Forks/);
    await user.type(forksInput, '-2');
    await user.click(run);
    expect(screen.getByRole('alert')).toHaveTextContent(/negative/i);
    expect(ansibleAdHocApi.runCommand).not.toHaveBeenCalled();

    await user.clear(forksInput);
    await user.click(run);
    await waitFor(() => { expect(ansibleAdHocApi.runCommand).toHaveBeenCalledTimes(1); });
    expect(vi.mocked(ansibleAdHocApi.runCommand).mock.calls[0][1]).toMatchObject({ forks: 0 });
  });
});

it('marks a 501-character Limit without running a command', async () => {
  const user = userEvent.setup();
  renderDialog();
  const run = screen.getByRole('button', { name: 'Run' });
  await waitFor(() => { expect(run).toBeEnabled(); });

  const limit = screen.getByLabelText('Limit');
  fireEvent.change(limit, { target: { value: 'x'.repeat(501) } });
  await user.click(run);

  expect(limit).toHaveAccessibleDescription('Limit must be at most 500 characters.');
  expect(ansibleAdHocApi.runCommand).not.toHaveBeenCalled();
});
