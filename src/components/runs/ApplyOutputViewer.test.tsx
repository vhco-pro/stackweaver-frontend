// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Net for the failed-apply render loop (#861). When an apply failed with an error that names
// no resource (a stale saved plan, a state lock, a plan file that cannot be loaded), the viewer
// marked every planned resource failed from an effect that ran after every render and always
// produced a new status map, so the component never stopped rendering and React logged
// "Maximum update depth exceeded" continuously. The per-resource status is now computed from
// the props instead of being written back into state, so the viewer has to settle in a handful
// of commits whatever the logs say. The remaining cases pin the statuses that computation has
// to keep producing.

import { Component, Profiler, type ComponentProps, type ReactNode } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RunDisplayPreferencesProvider } from '@/contexts/RunDisplayPreferencesContext';
import { toast } from '@/lib/toast';
import { ApplyOutputViewer } from './ApplyOutputViewer';

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

type ViewerProps = ComponentProps<typeof ApplyOutputViewer>;

// A healthy mount commits a handful of times while the remaining effects seed their state.
const SETTLED_COMMITS = 10;
// A runaway viewer never returns control to the test, so the harness unmounts it once it is
// far past React's own nested-update limit (50), which is where React logs the warning.
const RUNAWAY_COMMITS = 120;

// Unmounts the viewer when the commit counter trips, which is what ends a runaway loop.
class Fuse extends Component<{ children: ReactNode }, { blown: boolean }> {
  state = { blown: false };

  static getDerivedStateFromError() {
    return { blown: true };
  }

  render() {
    return this.state.blown ? null : this.props.children;
  }
}

const planOutput = {
  resource_changes: [
    { address: 'terraform_data.first', type: 'terraform_data', name: 'first', change: { actions: ['create'] } },
    { address: 'terraform_data.second', type: 'terraform_data', name: 'second', change: { actions: ['create'] } },
  ],
};

// What OpenTofu prints when the state moved between plan and apply: no "with <address>" line
// and no source location, so the parsed error carries no resource.
const staleSavedPlan = [
  '╷',
  '│ Error: Saved plan is stale',
  '│ ',
  '│ The given plan file can no longer be applied because the state was changed',
  '│ by another operation after the plan was created.',
  '╵',
].join('\n');

const provisionerFailure = [
  'terraform_data.first: Creating...',
  '╷',
  '│ Error: local-exec provisioner error',
  '│ ',
  '│   with terraform_data.first,',
  '│   on main.tf line 2, in resource "terraform_data" "first":',
  '│    2:   provisioner "local-exec" {',
  '│ ',
  '│ Error running command: exit status 1.',
  '╵',
].join('\n');

const successfulApply = [
  'terraform_data.first: Creating...',
  'terraform_data.first: Creation complete after 0s [id=11111111-aaaa]',
  'terraform_data.second: Creating...',
  'terraform_data.second: Creation complete after 0s [id=22222222-bbbb]',
  '',
  'Apply complete! Resources: 2 added, 0 changed, 0 destroyed.',
].join('\n');

function storedState(statuses: Record<string, string>): NonNullable<ViewerProps['applyState']> {
  const resources = Object.entries(statuses).map(([address, status]) => ({ address, status, action: 'create' }));
  return { resources };
}

function setup(props: Partial<ViewerProps>) {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  let commits = 0;
  const onRender = () => {
    commits += 1;
    if (commits > RUNAWAY_COMMITS) {
      throw new Error(`ApplyOutputViewer was still rendering after ${RUNAWAY_COMMITS} commits`);
    }
  };

  render(
    <RunDisplayPreferencesProvider>
      <Fuse>
        <Profiler id="apply-output-viewer" onRender={onRender}>
          <ApplyOutputViewer logs="" planOutput={planOutput} showJsonViewer={false} isApplied={false} {...props} />
        </Profiler>
      </Fuse>
    </RunDisplayPreferencesProvider>,
  );

  const updateDepthErrors = consoleError.mock.calls
    .map((args) => String(args[0]))
    .filter((message) => message.includes('Maximum update depth exceeded'));

  return { commits: () => commits, updateDepthErrors };
}

function statuses(): Record<string, string | null> {
  const cards = document.querySelectorAll('[data-resource-address]');
  return Object.fromEntries(
    Array.from(cards).map((card) => [
      card.getAttribute('data-resource-address') ?? '',
      card.getAttribute('data-resource-status'),
    ]),
  );
}

const failedBadge = () => screen.queryByText('Failed')?.parentElement ?? null;

afterEach(() => {
  vi.restoreAllMocks();
});

it('reports a refused resource address copy without claiming success', async () => {
  userEvent.setup();
  vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'));
  setup({});
  fireEvent.click(screen.getByRole('button', { name: 'Copy address terraform_data.first' }));
  expect(toast.success).not.toHaveBeenCalled();
  await waitFor(() => { expect(toast.error).toHaveBeenCalledWith('Copying resource address failed'); });
});

it('confirms that applying a refresh-only plan saved the drift to state', () => {
  setup({ planOutput: { resource_changes: [] }, refreshedResourceCount: 1, isApplied: true });

  expect(screen.getByText('Updated the state for 1 drifted resource.')).toBeVisible();
  expect(screen.queryByText('No resources were modified')).toBeNull();
});

describe('ApplyOutputViewer: an apply that failed without naming a resource', () => {
  it('settles when the stored apply state already has every resource failed', () => {
    const view = setup({
      logs: staleSavedPlan,
      isFailed: true,
      applyState: storedState({ 'terraform_data.first': 'failed', 'terraform_data.second': 'failed' }),
    });

    expect(view.updateDepthErrors).toEqual([]);
    expect(view.commits()).toBeLessThanOrEqual(SETTLED_COMMITS);
    expect(statuses()).toEqual({ 'terraform_data.first': 'failed', 'terraform_data.second': 'failed' });
    expect(failedBadge()).toHaveTextContent('2');
  });

  it('settles and marks every planned resource failed when there is no stored apply state', () => {
    const view = setup({ logs: staleSavedPlan, isFailed: true });

    expect(view.updateDepthErrors).toEqual([]);
    expect(view.commits()).toBeLessThanOrEqual(SETTLED_COMMITS);
    expect(statuses()).toEqual({ 'terraform_data.first': 'failed', 'terraform_data.second': 'failed' });
    expect(failedBadge()).toHaveTextContent('2');
  });

  it('keeps a resource that completed before the error', () => {
    const view = setup({
      logs: staleSavedPlan,
      isFailed: true,
      applyState: storedState({ 'terraform_data.first': 'completed', 'terraform_data.second': 'pending' }),
    });

    expect(view.updateDepthErrors).toEqual([]);
    expect(view.commits()).toBeLessThanOrEqual(SETTLED_COMMITS);
    expect(statuses()).toEqual({ 'terraform_data.first': 'completed', 'terraform_data.second': 'failed' });
    expect(failedBadge()).toHaveTextContent('1');
  });
});

describe('ApplyOutputViewer: the statuses the other outcomes keep', () => {
  it('fails only the resource a resource-specific error names', () => {
    const view = setup({ logs: provisionerFailure, isFailed: true });

    expect(view.commits()).toBeLessThanOrEqual(SETTLED_COMMITS);
    expect(statuses()).toEqual({ 'terraform_data.first': 'failed', 'terraform_data.second': 'pending' });
    expect(failedBadge()).toHaveTextContent('1');
  });

  it('shows a cancelled run as cancelled even when its log carries an error', () => {
    const view = setup({ logs: staleSavedPlan, isCancelled: true });

    expect(view.commits()).toBeLessThanOrEqual(SETTLED_COMMITS);
    expect(statuses()).toEqual({ 'terraform_data.first': 'cancelled', 'terraform_data.second': 'cancelled' });
    expect(failedBadge()).toBeNull();
  });

  it('shows a successful apply as completed with nothing failed', () => {
    const view = setup({ logs: successfulApply });

    expect(view.commits()).toBeLessThanOrEqual(SETTLED_COMMITS);
    expect(statuses()).toEqual({ 'terraform_data.first': 'completed', 'terraform_data.second': 'completed' });
    expect(failedBadge()).toBeNull();
    expect(screen.getByText('Added').parentElement).toHaveTextContent('2');
  });
});

describe('ApplyOutputViewer: a run that finishes while its page is open', () => {
  const done = { 'terraform_data.first': 'completed', 'terraform_data.second': 'completed' };
  const pending = storedState({ 'terraform_data.first': 'pending', 'terraform_data.second': 'pending' });
  const viewer = (props: Partial<ViewerProps>) => (
    <RunDisplayPreferencesProvider>
      <ApplyOutputViewer logs="" planOutput={planOutput} showJsonViewer={false} isApplied={false} {...props} />
    </RunDisplayPreferencesProvider>
  );

  // The stored state read when the apply began still says pending when the run finishes.
  it.each([
    ['says pending', pending],
    ['is empty', storedState({})],
  ])('shows every resource completed when the stored state %s', (_, applyState) => {
    const { rerender } = render(viewer({ isApplying: true, applyState, logs: 'terraform_data.first: Creating...\n' }));
    rerender(viewer({ isApplied: true, applyState, logs: 'Apply complete! Resources: 2 added, 0 changed, 0 destroyed.' }));
    expect(statuses()).toEqual(done);
  });

  it('keeps a resource that failed before the run stopped', () => {
    const { rerender } = render(viewer({ isApplying: true, applyState: pending, logs: 'terraform_data.first: Creating...\n' }));
    rerender(viewer({ isFailed: true, applyState: storedState({ 'terraform_data.first': 'failed', 'terraform_data.second': 'pending' }), logs: provisionerFailure }));
    expect(statuses()).toEqual({ 'terraform_data.first': 'failed', 'terraform_data.second': 'pending' });
  });
});

describe('ApplyOutputViewer phone controls', () => {
  it.each(['Copy address terraform_data.first', 'Expand details for terraform_data.first'])(
    'gives %s a 44px square on phones', (name) => {
      setup({ logs: successfulApply });

      expect(screen.getByRole('button', { name })).toHaveClass('max-sm:size-11');
    },
  );

  it.each(['Terminal', 'JSON'])('gives the %s tab a 44px minimum size on phones', (name) => {
    setup({ logs: successfulApply, showJsonViewer: true });
    fireEvent.click(screen.getByRole('button', { name: 'View Raw Output' }));

    expect(screen.getByRole('button', { name })).toHaveClass('max-sm:min-h-11', 'max-sm:min-w-11');
  });
});

// A plan that only moves or imports resources lists nothing to create, change or destroy, yet the
// apply changes the state, so the view must not say that it changed nothing.
describe('ApplyOutputViewer: an apply whose plan only moves or imports resources', () => {
  const noOp = { actions: ['no-op'] };
  const stateOnlyApply = 'Apply complete! Resources: 0 added, 0 changed, 0 destroyed.';

  it('says what the plan moved and imported', () => {
    setup({
      isApplied: true,
      logs: stateOnlyApply,
      planOutput: {
        resource_changes: [
          { address: 'terraform_data.renamed', previous_address: 'terraform_data.original', type: 'terraform_data', name: 'renamed', change: noOp },
          { address: 'terraform_data.adopted', type: 'terraform_data', name: 'adopted', change: { ...noOp, importing: { id: 'abc' } } },
        ],
      },
    });

    expect(screen.queryByText('No resources were modified')).toBeNull();
    expect(screen.getByText('The plan moves 1 resource to a new address and imports 1 resource in the state.')).toBeInTheDocument();
  });

  it('still says nothing changed for a plan of unchanged resources', () => {
    setup({
      isApplied: true,
      logs: stateOnlyApply,
      planOutput: {
        resource_changes: [
          { address: 'terraform_data.same', previous_address: 'terraform_data.same', type: 'terraform_data', name: 'same', change: noOp },
        ],
      },
    });

    expect(screen.getByText('No resources were modified')).toBeInTheDocument();
  });
});

it('updates a replacement with an indexed address as each complete lifecycle line arrives', () => {
  const address = 'module.net.terraform_data.route["10.0.0.0/16"]';
  const planOutput = { resource_changes: [{ address, change: { actions: ['create', 'delete'] } }] };
  const view = (logs: string) => <RunDisplayPreferencesProvider>
    <ApplyOutputViewer logs={logs} planOutput={planOutput} isApplied={false} isApplying />
  </RunDisplayPreferencesProvider>;
  const { container, rerender } = render(view(`${address}: Creating...\n${address}: Creation complete aft`));
  const row = () => container.querySelector('[data-resource-address]');
  expect(row()).toHaveAttribute('data-resource-status', 'applying');
  const created = `${address}: Creating...\n${address}: Creation complete after 0s [id=new]\n`;
  rerender(view(created));
  expect(row()).toHaveAttribute('data-resource-status', 'applying');
  rerender(view(created + `${address} (deposed object deadbeef): Destruction complete after 0s\n`));
  expect(row()).toHaveAttribute('data-resource-status', 'completed');
  expect(screen.getByText('Replaced')).toBeVisible();
});

it('uses stored rows when the plan has no values and ignores a partial log line', () => {
  const { container } = render(<RunDisplayPreferencesProvider>
    <ApplyOutputViewer logs={'terraform_data.first: Creating...\nterraform_data.first: Creation complete after 0s [id=par'}
      isApplied={false} isApplying applyState={storedState({
        'terraform_data.first': 'pending', 'terraform_data.stored_only': 'completed',
      })} />
  </RunDisplayPreferencesProvider>);
  expect(container.querySelector('[data-resource-address="terraform_data.first"]')).toHaveAttribute('data-resource-status', 'applying');
  expect(container.querySelector('[data-resource-address="terraform_data.stored_only"]')).toHaveAttribute('data-resource-status', 'completed');
});

it('keeps an indexed diagnostic on its exact row even when the file names the unindexed resource', () => {
  const first = 'module.net.terraform_data.item["a,b"]';
  const second = 'module.other.terraform_data.item["a,b"]';
  setup({
    planOutput: { resource_changes: [first, second].map(address => ({ address, change: { actions: ['create'] } })) },
    isFailed: true,
    logs: ['╷', '│ Error: local-exec provisioner error', `│   with ${first},`,
      '│   on main.tf line 2, in resource "terraform_data" "item":', '╵'].join('\n'),
  });
  expect(statuses()).toEqual({ [first]: 'failed', [second]: 'pending' });
});

it.each([true, false])('keeps distinct protected resource progress with plan indexes %s', (indexed) => {
  const address = 'terraform_data.example[…]';
  setup({
    logs: 'Execution failed.',
    isFailed: true,
    planOutput: { resource_changes: [0, 1, 2].map(resource_index => ({
      address, resource_index, change: { actions: ['create'] },
    })) },
    applyState: { resources: [
      { address, action: 'create', status: 'failed', ...(indexed && { resource_index: 1 }) },
      { address, action: 'create', status: 'completed', ...(indexed && { resource_index: 0 }) },
    ] },
  });
  expect(screen.getByText('Added').parentElement).toHaveTextContent('1');
  expect(screen.getByText('Failed', { selector: 'span.text-muted-foreground' }).parentElement).toHaveTextContent('1');
  if (indexed) {
    const cards = document.querySelectorAll(`[data-resource-address="${address}"]`);
    expect(Array.from(cards, card => card.getAttribute('data-resource-status'))).toEqual(['completed', 'failed', 'pending']);
    expect(screen.getByText('Not started')).toBeVisible();
  } else {
    expect(screen.queryByText(address)).not.toBeInTheDocument();
    expect(screen.getByText('Progress for 3 resources with hidden instance keys')).toBeVisible();
    expect(screen.getByText('1 completed · 1 failed · 1 not started')).toBeVisible();
  }
});

it('matches a literal mask inside an unprotected instance key', () => {
  const address = 'terraform_data.example["literal[…]key"]';
  setup({
    planOutput: { resource_changes: [{ address, change: { actions: ['create'] } }] },
    applyState: { resources: [{ address, status: 'completed', action: 'create' }] },
  });

  expect(statuses()).toEqual({ [address]: 'completed' });
});
