// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The new-run dialog (#844, AC14 and AC15).
//
// A destroy removes every resource the workspace manages, and on a workspace that applies runs
// automatically nothing stands between the click and the removal. So the dialog never queues a
// destroy from a single click: it asks for the workspace's name first, says what will happen,
// and refuses the choice outright when the workspace does not allow destroy plans.

import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CreateRunDialog, type CreateRunDialogWorkspace } from './CreateRunDialog';

const manual: CreateRunDialogWorkspace = { name: 'network-prod', auto_apply: false, allow_destroy_plan: true };
const autoApply: CreateRunDialogWorkspace = { name: 'network-prod', auto_apply: true, allow_destroy_plan: true };
const destroyOff: CreateRunDialogWorkspace = { name: 'network-prod', auto_apply: false, allow_destroy_plan: false };

function setup(workspace: CreateRunDialogWorkspace = manual, isCreatingRun = false, offersEmptyApply = true, runCreateMeta?: unknown) {
  const onCreateRun = vi.fn();
  const onOpenChange = vi.fn();
  const props = { onOpenChange, workspace, onCreateRun, offersEmptyApply, runCreateMeta };
  const view = render(<CreateRunDialog open isCreatingRun={isCreatingRun} {...props} />);
  const rerender = (next: { open?: boolean; isCreatingRun?: boolean }) => {
    view.rerender(
      <CreateRunDialog open={next.open ?? true} isCreatingRun={next.isCreatingRun ?? false} {...props} />,
    );
  };
  return { user: userEvent.setup(), onCreateRun, onOpenChange, rerender };
}

const dialog = () => within(screen.getByRole('dialog'));
const destroyChoice = () => dialog().getByRole('button', { name: /^Destroy/ });
const queueButton = () => dialog().getByRole('button', { name: 'Queue destroy run' });
const nameInput = () => dialog().getByRole('textbox', { name: 'Workspace name' });

describe('saved plans', () => {
  const capability = { 'run-create-attributes': ['save-plan'] };

  it('can save a plan on an auto-applying workspace', async () => {
    const { user, onCreateRun } = setup(autoApply, false, true, capability);
    await user.click(dialog().getByRole('checkbox', { name: 'Apply even if the plan has no changes' }));
    await user.click(dialog().getByRole('button', { name: /^Save the plan for later/ }));
    expect(onCreateRun).toHaveBeenCalledWith('save-plan', { allowEmptyApply: false });
  });

  it('hides the choice when the API omits save-plan', () => {
    setup(autoApply);
    expect(dialog().queryByRole('button', { name: /^Save the plan for later/ })).toBeNull();
  });

  it('hides the choice for a workspace with a repository', () => {
    setup({ ...autoApply, vcs_repository: 'acme/network' }, false, true, capability);
    expect(dialog().queryByRole('button', { name: /^Save the plan for later/ })).toBeNull();
  });
});

describe('CreateRunDialog: the three choices', () => {
  it('offers Plan & Apply, Plan Only and Destroy', () => {
    setup();
    expect(dialog().getByRole('button', { name: /^Plan & Apply/ })).toBeEnabled();
    expect(dialog().getByRole('button', { name: /^Plan Only/ })).toBeEnabled();
    expect(destroyChoice()).toBeEnabled();
    expect(dialog().queryByRole('textbox')).toBeNull();
  });

  it('starts a plan-and-apply or a plan-only run straight from its choice', async () => {
    const { user, onCreateRun } = setup();

    await user.click(dialog().getByRole('button', { name: /^Plan & Apply/ }));
    await user.click(dialog().getByRole('button', { name: /^Plan Only/ }));

    expect(onCreateRun.mock.calls).toEqual([['plan-and-apply', { allowEmptyApply: false }], ['plan-only']]);
  });

  it('disables every choice while a run is being created', () => {
    setup(manual, true);
    expect(dialog().getByRole('button', { name: /^Plan & Apply/ })).toBeDisabled();
    expect(dialog().getByRole('button', { name: /^Plan Only/ })).toBeDisabled();
    expect(destroyChoice()).toBeDisabled();
  });
});

describe('CreateRunDialog: confirming a destroy (AC14)', () => {
  it('does not queue a destroy from the choice itself: it asks for the workspace name', async () => {
    const { user, onCreateRun } = setup();

    await user.click(destroyChoice());

    expect(onCreateRun).not.toHaveBeenCalled();
    expect(dialog().getByText('network-prod', { selector: 'strong' })).toBeInTheDocument();
    expect(dialog().getByText(/to confirm\./)).toBeInTheDocument();
    expect(nameInput()).toHaveAttribute('placeholder', 'network-prod');
    expect(nameInput()).toHaveFocus();
    expect(queueButton()).toBeDisabled();
    // The three choices are gone: the only ways on are Back and the queue button.
    expect(dialog().queryByRole('button', { name: /^Plan Only/ })).toBeNull();
  });

  it('says the destroy waits for a confirmation when the workspace does not auto-apply', async () => {
    const { user } = setup(manual);
    await user.click(destroyChoice());
    expect(dialog().getByText(
      'The destroy will plan first and wait for your confirmation before it removes anything.',
    )).toBeInTheDocument();
  });

  it('says the destroy removes resources as soon as its plan finishes on an auto-apply workspace', async () => {
    const { user } = setup(autoApply);
    await user.click(destroyChoice());
    expect(dialog().getByText(
      'This workspace applies runs automatically, so the destroy will remove all managed resources as soon as its plan finishes.',
    )).toBeInTheDocument();
  });

  it('says a narrow policy holds destructive changes for confirmation', async () => {
    const { user } = setup({ ...autoApply, auto_apply_policy: 'creates-only' });
    await user.click(destroyChoice());
    expect(dialog().getByText('The workspace policy holds plans that destroy resources for confirmation.')).toBeInTheDocument();
  });

  it.each([
    ['a prefix', 'network-pro'],
    ['another case', 'Network-Prod'],
    ['a trailing space', 'network-prod '],
    ['another workspace', 'network-staging'],
  ])('keeps the queue button disabled for %s', async (_label, typed) => {
    const { user, onCreateRun } = setup();
    await user.click(destroyChoice());

    await user.type(nameInput(), typed);

    expect(queueButton()).toBeDisabled();
    await user.click(queueButton());
    expect(onCreateRun).not.toHaveBeenCalled();
  });

  it('enables the queue button for the exact name and queues one destroy', async () => {
    const { user, onCreateRun } = setup(autoApply);
    await user.click(destroyChoice());

    await user.type(nameInput(), 'network-prod');
    expect(queueButton()).toBeEnabled();
    await user.click(queueButton());

    expect(onCreateRun).toHaveBeenCalledTimes(1);
    expect(onCreateRun).toHaveBeenCalledWith('destroy', { allowEmptyApply: false });
  });

  it('disables the queue button and Back, and shows progress, while the run is being created', async () => {
    const { user, rerender } = setup();
    await user.click(destroyChoice());
    await user.type(nameInput(), 'network-prod');

    rerender({ isCreatingRun: true });

    expect(queueButton()).toBeDisabled();
    expect(dialog().getByRole('button', { name: 'Back' })).toBeDisabled();
    expect(queueButton().querySelector('.animate-spin')).not.toBeNull();
  });

  it('stays on the confirmation with the button enabled again when creating the run fails', async () => {
    const { user, rerender } = setup();
    await user.click(destroyChoice());
    await user.type(nameInput(), 'network-prod');

    // The page reports the failure and clears its busy flag; the dialog stays open.
    rerender({ isCreatingRun: true });
    rerender({ isCreatingRun: false });

    expect(nameInput()).toHaveValue('network-prod');
    expect(queueButton()).toBeEnabled();
  });

  it('Back returns to the three choices and discards the typed name', async () => {
    const { user, onCreateRun } = setup();
    await user.click(destroyChoice());
    await user.type(nameInput(), 'network-prod');

    await user.click(dialog().getByRole('button', { name: 'Back' }));

    expect(dialog().getByRole('button', { name: /^Plan Only/ })).toBeInTheDocument();
    expect(dialog().queryByRole('textbox')).toBeNull();

    await user.click(destroyChoice());
    expect(nameInput()).toHaveValue('');
    expect(queueButton()).toBeDisabled();
    expect(onCreateRun).not.toHaveBeenCalled();
  });

  it('closing the dialog discards the typed name, and the next opening starts on the choices', async () => {
    const { user, onOpenChange, rerender } = setup();
    await user.click(destroyChoice());
    await user.type(nameInput(), 'network-prod');

    await user.keyboard('{Escape}');
    expect(onOpenChange).toHaveBeenCalledWith(false);

    rerender({ open: false });
    rerender({ open: true });

    expect(dialog().getByRole('button', { name: /^Plan Only/ })).toBeInTheDocument();
    expect(dialog().queryByRole('textbox')).toBeNull();
    await user.click(destroyChoice());
    expect(nameInput()).toHaveValue('');
  });

  it('starts on the choices again after the page closes the dialog on success', async () => {
    const { user, rerender } = setup();
    await user.click(destroyChoice());
    await user.type(nameInput(), 'network-prod');
    await user.click(queueButton());

    // The page closes the dialog itself once the run exists; no close event comes from inside.
    rerender({ open: false });
    rerender({ open: true });

    expect(dialog().queryByRole('textbox')).toBeNull();
    expect(destroyChoice()).toBeEnabled();
  });
});

describe('CreateRunDialog: a workspace that does not allow destroy plans (AC15)', () => {
  it('disables the Destroy choice and explains why', () => {
    setup(destroyOff);

    expect(destroyChoice()).toBeDisabled();
    expect(dialog().getByText(
      'Destroy plans are not allowed on this workspace. Turn on Allow destroy plans under Edit to queue one.',
    )).toBeInTheDocument();
    expect(dialog().queryByText('Remove all managed resources')).toBeNull();
  });

  it('sends nothing and opens no confirmation when the disabled choice is clicked', async () => {
    const { user, onCreateRun } = setup(destroyOff);

    await user.click(destroyChoice());

    expect(onCreateRun).not.toHaveBeenCalled();
    expect(dialog().queryByRole('textbox')).toBeNull();
  });

  it('leaves Plan & Apply and Plan Only working', async () => {
    const { user, onCreateRun } = setup(destroyOff);

    await user.click(dialog().getByRole('button', { name: /^Plan & Apply/ }));
    await user.click(dialog().getByRole('button', { name: /^Plan Only/ }));

    expect(onCreateRun.mock.calls).toEqual([['plan-and-apply', { allowEmptyApply: false }], ['plan-only']]);
  });

  it('treats a workspace that does not report the setting as allowing destroy plans', () => {
    // The setting is on unless it was turned off, and the API always sends it.
    setup({ name: 'network-prod', auto_apply: false });
    expect(destroyChoice()).toBeEnabled();
    expect(dialog().getByText('Remove all managed resources')).toBeInTheDocument();
  });
});

describe('CreateRunDialog: allow empty apply (#1076)', () => {
  const option = () => dialog().getByRole('checkbox', { name: 'Apply even if the plan has no changes' });

  it('is off by default and says an empty apply never waits for a confirmation', () => {
    setup();
    expect(option()).not.toBeChecked();
    expect(dialog().getByText(/applies without a confirmation/)).toBeInTheDocument();
  });

  it('is sent with Plan & Apply and Destroy, never with Plan Only', async () => {
    const { user, onCreateRun } = setup();

    await user.click(option());
    await user.click(dialog().getByRole('button', { name: /^Plan & Apply/ }));
    await user.click(dialog().getByRole('button', { name: /^Plan Only/ }));
    await user.click(destroyChoice());
    await user.type(nameInput(), 'network-prod');
    await user.click(queueButton());

    expect(onCreateRun.mock.calls).toEqual([
      ['plan-and-apply', { allowEmptyApply: true }],
      ['plan-only'],
      ['destroy', { allowEmptyApply: true }],
    ]);
  });

  it.each([
    ['confirms every apply', manual],
    ['holds destroys for confirmation', { ...autoApply, auto_apply_policy: 'creates-only' as const }],
  ])('is repeated in the destroy confirmation of a workspace that %s', async (_label, workspace) => {
    const { user } = setup(workspace);
    const warning = /still applies without a confirmation and writes a new state version/;
    await user.click(destroyChoice());
    expect(dialog().queryByText(warning)).toBeNull();
    await user.click(dialog().getByRole('button', { name: 'Back' }));
    await user.click(option());
    await user.click(destroyChoice());
    expect(dialog().getByText(warning)).toBeInTheDocument();
  });

  it('is hidden, and never sent, when the API does not honour it', async () => {
    const { user, onCreateRun } = setup(manual, false, false);

    expect(dialog().queryByRole('checkbox', { name: 'Apply even if the plan has no changes' })).toBeNull();
    await user.click(dialog().getByRole('button', { name: /^Plan & Apply/ }));
    await user.click(destroyChoice());
    await user.type(nameInput(), 'network-prod');
    await user.click(queueButton());

    expect(onCreateRun.mock.calls).toEqual([
      ['plan-and-apply', { allowEmptyApply: false }],
      ['destroy', { allowEmptyApply: false }],
    ]);
  });

  it('is cleared when the dialog closes', async () => {
    const { user, rerender } = setup();
    await user.click(option());
    rerender({ open: false });
    rerender({ open: true });
    expect(option()).not.toBeChecked();
  });
});

describe('CreateRunDialog: a caller who can plan but not apply (#1217)', () => {
  const waits = 'This run waits for someone who can apply runs.';

  it('offers no Destroy and no empty apply, says the run waits, and never sends an empty apply', async () => {
    const onCreateRun = vi.fn();
    render(
      <CreateRunDialog open isCreatingRun={false} onOpenChange={vi.fn()} workspace={autoApply}
        onCreateRun={onCreateRun} offersEmptyApply canQueueApply={false} />,
    );
    expect(dialog().getByText(waits)).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(`Select the run type for this workspace. ${waits}`);
    expect(dialog().queryByRole('button', { name: /^Destroy/ })).toBeNull();
    expect(dialog().queryByRole('checkbox', { name: 'Apply even if the plan has no changes' })).toBeNull();

    await userEvent.setup().click(dialog().getByRole('button', { name: /^Plan & Apply/ }));
    expect(onCreateRun.mock.calls).toEqual([['plan-and-apply', { allowEmptyApply: false }]]);
  });

  it('leaves an open destroy confirmation when the apply right is lost', async () => {
    const props = { open: true, isCreatingRun: false, onOpenChange: vi.fn(), workspace: autoApply, onCreateRun: vi.fn(), offersEmptyApply: true };
    const { rerender } = render(<CreateRunDialog {...props} canQueueApply />);
    await userEvent.setup().click(destroyChoice());
    expect(dialog().getByRole('button', { name: 'Queue destroy run' })).toBeInTheDocument();
    rerender(<CreateRunDialog {...props} canQueueApply={false} />);
    expect(dialog().queryByRole('button', { name: 'Queue destroy run' })).toBeNull();
    expect(dialog().getByText(waits)).toBeInTheDocument();
  });

  it('keeps the full dialog when the API does not send the flag', () => {
    render(
      <CreateRunDialog open isCreatingRun={false} onOpenChange={vi.fn()} workspace={autoApply}
        onCreateRun={vi.fn()} offersEmptyApply />,
    );
    expect(dialog().queryByText(waits)).toBeNull();
    expect(destroyChoice()).toBeEnabled();
    expect(dialog().getByRole('checkbox', { name: 'Apply even if the plan has no changes' })).toBeInTheDocument();
  });
});
