// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// A repository file can be registered in any project of the organization, and the file list names
// one such playbook. The create dialog uses it, because the playbook decides the template's project.
// The edit dialog, whose project is fixed, may use it only when it is one of the playbooks it offers.

import { beforeAll, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type AnsiblePlaybook } from '@/api/ansible';
import { PlaybookSourcePicker } from './PlaybookSourcePicker';

vi.mock('@/components/vcs/VcsRepoBranchPicker', () => ({ VcsRepoBranchPicker: () => null }));
vi.mock('./useVcsRepoBrowser', () => ({
  useVcsRepoBrowser: () => ({
    connectionId: 'vcs-1',
    repository: 'acme/infra',
    branch: 'main',
    loadingFiles: false,
    files: [
      { path: 'site.yml', registered: true, playbook_id: 'pb-own' },
      { path: 'billing.yml', registered: true, playbook_id: 'pb-other' },
    ],
  }),
}));

const offered = [{ id: 'pb-own', name: 'site', project_id: 'proj-1' } as AnsiblePlaybook];
const billingFile = { kind: 'file', connectionId: 'vcs-1', repository: 'acme/infra', branch: 'main', path: 'billing.yml' };

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.scrollIntoView = () => undefined;
});

async function pick(path: RegExp, offeredOnly: boolean) {
  const onChange = vi.fn();
  const user = userEvent.setup();
  render(<PlaybookSourcePicker organizationName="acme" playbooks={offered} value={null} onChange={onChange} offeredOnly={offeredOnly} />);
  await user.click(screen.getByText('From repository'));
  await user.click(screen.getByRole('combobox'));
  const option = await screen.findByRole('option', { name: path });
  const label = option.textContent;
  await user.click(option);
  return { onChange, label };
}

it('registers a file whose playbook is not offered in the template\'s own project', async () => {
  const { onChange, label } = await pick(/billing\.yml/, true);
  expect(onChange).toHaveBeenCalledWith(billingFile);
  expect(label).not.toMatch(/registered/);
});

it('uses the playbook of a file when it is offered', async () => {
  const { onChange, label } = await pick(/site\.yml/, true);
  expect(onChange).toHaveBeenCalledWith({ kind: 'registered', playbookId: 'pb-own' });
  expect(label).toMatch(/registered as/);
});

it('uses a registered playbook of any project when the playbook decides the project', async () => {
  const { onChange, label } = await pick(/billing\.yml/, false);
  expect(onChange).toHaveBeenCalledWith({ kind: 'registered', playbookId: 'pb-other' });
  expect(label).toMatch(/already registered/);
});

it('asks for a playbook when the selected one is not offered', () => {
  render(<PlaybookSourcePicker organizationName="acme" playbooks={offered} value={{ kind: 'registered', playbookId: 'pb-other' }} onChange={vi.fn()} offeredOnly />);
  expect(screen.getByRole('combobox')).toHaveTextContent('Select a playbook');
});
