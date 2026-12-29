// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiClient, runsApi } from '@/api/client';
import { CreateRunDialog, type ApplyableRunOptions } from '@/components/workspace/CreateRunDialog';

const optionsMeta = {
  'run-create-attributes': ['target-addrs', 'replace-addrs', 'refresh', 'refresh-only', 'variables'],
};

function setup(meta: unknown, canWriteRunVariables = true) {
  const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: { id: 'run-created', type: 'runs' } });
  const user = userEvent.setup();
  render(
    <CreateRunDialog
      open
      onOpenChange={vi.fn()}
      workspace={{ name: 'network-prod', allow_destroy_plan: true }}
      isCreatingRun={false}
      offersEmptyApply={false}
      runCreateMeta={meta}
      canWriteRunVariables={canWriteRunVariables}
      onCreateRun={(kind, options?: ApplyableRunOptions) => {
        void runsApi.create({
          workspaceId: 'ws-network',
          intent: kind === 'plan-only' ? { kind } : { kind, autoApply: false },
          options: options?.planOptions,
        });
      }}
    />,
  );
  return { user, post };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('run options in the start-run dialog', () => {
  it('explains why an incomplete run variable prevents queuing a run', async () => {
    const { user, post } = setup(optionsMeta);
    const message = 'Enter a key and an HCL value, or remove this variable to start the run.';
    const planOnly = screen.getByRole('button', { name: /^Plan Only/ });
    await user.click(screen.getByRole('button', { name: 'Add run variable' }));
    await user.type(screen.getByLabelText('Key'), 'node');

    expect(planOnly).toBeDisabled();
    expect(screen.getByRole('button', { name: /^Plan & Apply/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^Destroy/ })).toBeDisabled();
    expect(screen.getByLabelText('HCL value')).toHaveAccessibleDescription(message);
    expect(screen.getByText(message)).toBeVisible();
    expect(post).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText('HCL value'), '42');

    expect(screen.queryByText(message)).toBeNull();
    expect(planOnly).toBeEnabled();
  });

  it('sends targets, replacements, skip refresh and HCL variables in a plan-only request', async () => {
    const { user, post } = setup(optionsMeta);
    await user.click(screen.getByLabelText('Target addresses'));
    await user.paste('module.net\nterraform_data.peer[1]');
    await user.click(screen.getByLabelText('Replace addresses'));
    await user.paste('terraform_data.peer[0]');
    await user.click(screen.getByRole('checkbox', { name: 'Skip refresh' }));
    await user.click(screen.getByRole('button', { name: 'Add run variable' }));
    await user.type(screen.getByLabelText('Key'), 'node');
    await user.type(screen.getByLabelText('HCL value'), '{{ name = "test" }');
    await user.click(screen.getByRole('button', { name: /^Plan Only/ }));

    expect(post).toHaveBeenCalledWith('/runs', {
      data: {
        type: 'runs',
        attributes: {
          'plan-only': true,
          'target-addrs': ['module.net', 'terraform_data.peer[1]'],
          'replace-addrs': ['terraform_data.peer[0]'],
          refresh: false,
          variables: [{ key: 'node', value: '{ name = "test" }' }],
        },
        relationships: { workspace: { data: { id: 'ws-network', type: 'workspaces' } } },
      },
    });
  });

  it('sends refresh-only and disables incompatible choices', async () => {
    const { user, post } = setup(optionsMeta);
    await user.click(screen.getByRole('checkbox', { name: 'Skip refresh' }));
    await user.click(screen.getByRole('checkbox', { name: 'Refresh only' }));
    expect(screen.getByRole('checkbox', { name: 'Skip refresh' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^Destroy/ })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: /^Plan & Apply/ }));
    expect(post).toHaveBeenCalledWith('/runs', expect.objectContaining({
      data: expect.objectContaining({ attributes: { 'auto-apply': false, 'refresh-only': true } }),
    }));
  });

  it('keeps target and skip refresh when confirming a destroy run', async () => {
    const { user, post } = setup(optionsMeta);
    await user.type(screen.getByLabelText('Target addresses'), 'module.net');
    await user.click(screen.getByRole('checkbox', { name: 'Skip refresh' }));
    await user.click(screen.getByRole('button', { name: /^Destroy/ }));
    await user.type(screen.getByLabelText('Workspace name'), 'network-prod');
    await user.click(screen.getByRole('button', { name: 'Queue destroy run' }));
    expect(post).toHaveBeenCalledWith('/runs', expect.objectContaining({
      data: expect.objectContaining({
        attributes: { 'auto-apply': false, 'is-destroy': true, 'target-addrs': ['module.net'], refresh: false },
      }),
    }));
  });

  it('offers only attributes advertised by the API and hides run variables without write access', () => {
    setup({ 'run-create-attributes': ['target-addrs', 'variables'] }, false);
    expect(screen.getByRole('group', { name: 'Options' })).toBeVisible();
    expect(screen.getByLabelText('Target addresses')).toBeVisible();
    expect(screen.queryByLabelText('Replace addresses')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add run variable' })).toBeNull();
  });

  it('omits the section and every new attribute when the API does not advertise any', async () => {
    const { user, post } = setup(undefined);
    expect(screen.queryByRole('group', { name: 'Options' })).toBeNull();
    await user.click(screen.getByRole('button', { name: /^Plan Only/ }));
    expect(post).toHaveBeenCalledWith('/runs', expect.objectContaining({
      data: expect.objectContaining({ attributes: { 'plan-only': true } }),
    }));
  });
});
