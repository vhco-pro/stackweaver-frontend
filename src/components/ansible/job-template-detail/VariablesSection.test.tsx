// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// The job template's Variables section (#1312, AC-03 and AC-09): one row per name in All from the
// effective-variables preview, per-source views, the Template variables view with its actions, and
// the separate lists against an API without the preview.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ansibleJobTemplatesApi, type EffectiveVariablesPreview } from '@/api/ansible';
import { VariablesSection, type VariablesSectionProps } from './VariablesSection';

vi.mock('@/api/ansible', () => ({ ansibleJobTemplatesApi: { effectiveVariables: vi.fn() } }));

type Entry = EffectiveVariablesPreview['entries'][number];
const entry = (name: string, source: Entry['source'], value: unknown, extra: Partial<Entry> = {}): Entry => ({
  name,
  source,
  'source-id': null,
  'source-name': null,
  priority: false,
  sensitive: false,
  value,
  wins: true,
  'overridden-by': null,
  ...extra,
});

const preview: EffectiveVariablesPreview = {
  complete: false,
  reason: "the project's variable sets could not be read",
  withheld: true,
  entries: [
    entry('stackweaver_project_id', 'platform', 'proj-1'),
    entry('stackweaver_job_template_id', 'platform', 'tpl-1'),
    entry('stackweaver_inventory_id', 'platform', 'inv-1'),
    entry('stackweaver_playbook_id', 'platform', 'pb-1'),
    entry('region', 'variable-set', 'us-east-1', {
      'source-id': 'varset-a', 'source-name': 'regional', wins: false,
      'overridden-by': { source: 'template-extra-vars', 'source-name': null },
    }),
    entry('ansible_python_interpreter', 'variable-set', '/usr/bin/python3.12', { 'source-id': 'varset-p', 'source-name': 'pinned', priority: true }),
    entry('db_admin_password', 'template-variable', null, { 'source-id': 'var-1', sensitive: true }),
    entry('region', 'template-extra-vars', 'eu-west-1'),
  ],
};

const saved = [
  { id: 'var-1', key: 'db_admin_password', value: '', category: 'env' as const, sensitive: true, hcl: false, encrypted: false },
  { id: 'var-2', key: 'terraform_hint', value: 'prod', category: 'terraform' as const, sensitive: false, hcl: false, encrypted: false },
];

function renderSection(props: Partial<VariablesSectionProps> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onEdit = vi.fn();
  const onDelete = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <VariablesSection
          orgName="acme"
          templateId="tpl-1"
          templateVariables={saved}
          extraVars={{ region: 'eu-west-1' }}
          variableSets={[{ id: 'varset-a', name: 'regional', variables: [{ key: 'region', value: 'us-east-1', category: 'env' }] }]}
          canManage
          onEditVariable={onEdit}
          onDeleteVariable={onDelete}
          {...props}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { onEdit, onDelete };
}

beforeEach(() => {
  vi.mocked(ansibleJobTemplatesApi.effectiveVariables).mockReset();
  vi.mocked(ansibleJobTemplatesApi.effectiveVariables).mockResolvedValue({ meta: { 'effective-variables': preview } });
});

describe('All', () => {
  it('shows one row per name with the winning value and source, and keeps platform variables closed', async () => {
    renderSection();
    const table = await screen.findByTestId('variables-all');
    const rows = within(table).getAllByTestId(/^effective-row-/);
    expect(rows.map((r) => r.dataset.name)).toEqual(['ansible_python_interpreter', 'db_admin_password', 'region']);
    const region = within(table).getByTestId('effective-row-region');
    expect(within(region).getByText('eu-west-1')).toBeInTheDocument();
    expect(within(region).getByText('Extra vars')).toBeInTheDocument();
    expect(within(within(table).getByTestId('effective-row-ansible_python_interpreter')).getByText('priority')).toBeInTheDocument();
    expect(within(within(table).getByTestId('effective-row-db_admin_password')).getByText('sensitive')).toBeInTheDocument();
    const platform = screen.getByText(/4 platform variables/);
    expect(platform.closest('details')).not.toHaveAttribute('open');
  });

  it('tells a number from the text of that number', async () => {
    vi.mocked(ansibleJobTemplatesApi.effectiveVariables).mockResolvedValue({
      meta: { 'effective-variables': { ...preview, entries: [entry('retries', 'variable-set', 3), entry('code', 'variable-set', '3'), entry('ports', 'variable-set', [80, 443])] } },
    });
    renderSection();
    const table = await screen.findByTestId('variables-all');
    expect(within(within(table).getByTestId('effective-row-retries')).getByText('3')).toBeInTheDocument();
    expect(within(within(table).getByTestId('effective-row-code')).getByText('"3"')).toBeInTheDocument();
    expect(within(within(table).getByTestId('effective-row-ports')).getByText('[80,443]')).toBeInTheDocument();
  });

  it('lists what a name replaced when its replaces control opens', async () => {
    const user = userEvent.setup();
    renderSection();
    const toggle = await screen.findByRole('button', { name: /replaces 1/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('us-east-1')).toBeInTheDocument();
  });

  it('says the preview is incomplete and that some sets were withheld', async () => {
    renderSection();
    expect(await screen.findByText(/This preview is incomplete: the project's variable sets could not be read\. A launch may pass different values\./)).toBeInTheDocument();
    expect(screen.getByText('Some variables come from variable sets you cannot read and are not shown.')).toBeInTheDocument();
  });
});

describe('source filters', () => {
  it('lists every entry of a source and marks the overridden ones', async () => {
    const user = userEvent.setup();
    renderSection();
    await user.click(await screen.findByRole('button', { name: /Variable sets/ }));
    const table = screen.getByTestId('variables-source');
    expect(within(table).getByText('regional')).toBeInTheDocument();
    expect(within(table).getByText(/overridden by Extra vars/)).toBeInTheDocument();
    expect(within(table).getByText('pinned')).toBeInTheDocument();
  });

  it('keeps edit and delete for every saved template variable, including one the merge does not pass', async () => {
    const user = userEvent.setup();
    const { onEdit, onDelete } = renderSection();
    await user.click(await screen.findByRole('button', { name: /Template variables/ }));
    const hint = screen.getByTestId('template-variable-var-2');
    expect(within(hint).getByText('not passed to Ansible')).toBeInTheDocument();
    await user.click(within(hint).getByRole('button', { name: 'Edit terraform_hint' }));
    expect(onEdit).toHaveBeenCalledWith(saved[1]);
    await user.click(within(screen.getByTestId('template-variable-var-1')).getByRole('button', { name: 'Delete db_admin_password' }));
    expect(onDelete).toHaveBeenCalledWith(saved[0]);
  });
});

describe('an overridden template variable', () => {
  it('marks the saved variable with what overrides it and keeps its actions', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleJobTemplatesApi.effectiveVariables).mockResolvedValue({
      meta: {
        'effective-variables': {
          ...preview,
          entries: [
            entry('region', 'template-variable', 'us-west-2', {
              'source-id': 'var-3', wins: false,
              'overridden-by': { source: 'template-extra-vars', 'source-name': null },
            }),
            entry('region', 'template-extra-vars', 'eu-west-1'),
          ],
        },
      },
    });
    const region = { id: 'var-3', key: 'region', value: 'us-west-2', category: 'env' as const, sensitive: false, hcl: false, encrypted: false };
    renderSection({ templateVariables: [region] });
    await user.click(await screen.findByRole('button', { name: /Template variables/ }));
    const row = screen.getByTestId('template-variable-var-3');
    expect(within(row).getByText(/overridden by Extra vars/)).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Edit region' })).toBeInTheDocument();
  });
});

describe('a preview that fails', () => {
  it('says the effective values could not be loaded and retries, instead of showing the separate lists', async () => {
    const user = userEvent.setup();
    vi.mocked(ansibleJobTemplatesApi.effectiveVariables).mockRejectedValue(Object.assign(new Error('Internal Server Error'), { status: 500 }));
    renderSection();
    expect(await screen.findByText(/could not load the variables a launch passes/i)).toBeInTheDocument();
    expect(screen.queryByTestId('variables-fallback')).not.toBeInTheDocument();
    vi.mocked(ansibleJobTemplatesApi.effectiveVariables).mockResolvedValue({ meta: { 'effective-variables': preview } });
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('button', { name: /^All/ })).toBeInTheDocument();
  });
});

describe('an API without the preview', () => {
  it('shows the separate lists with their actions and no error', async () => {
    vi.mocked(ansibleJobTemplatesApi.effectiveVariables).mockRejectedValue(Object.assign(new Error('Not Found'), { status: 404 }));
    const errors = vi.spyOn(console, 'error');
    renderSection();
    expect(await screen.findByTestId('variables-fallback')).toBeInTheDocument();
    expect(screen.getByText('regional')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit db_admin_password' })).toBeInTheDocument();
    expect(screen.getByText(/This previews what a launch without overrides passes to Ansible/)).toBeInTheDocument();
    expect(errors).not.toHaveBeenCalled();
  });
});
