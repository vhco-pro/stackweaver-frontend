// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Pins where the Ansible settings page keeps the organization's job retention and ad hoc module
// allowlist (#896, the same defect as the job templates list).
//
// The page used to fill the two inputs from inside a `queryFn` that returned null. The query
// cache held null, so a second mount inside the 30 second stale window fetched nothing and showed
// both inputs empty: an allowlist that reads as "use the built-in default" while the organization
// has one, one keystroke and a Save away from being overwritten.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { organizationsApi, projectsApi } from '@/api/client';
import { ansibleConfigApi } from '@/api/ansible';
import { toast } from '@/lib/toast';
import AnsibleConfiguration from './AnsibleConfig';

vi.mock('@/api/client', () => ({
  organizationsApi: { get: vi.fn(), update: vi.fn() },
  projectsApi: { list: vi.fn() },
}));

vi.mock('@/api/ansible', () => ({
  ansibleConfigApi: {
    getByOrganization: vi.fn(),
    getByProject: vi.fn(),
    upsertByOrganization: vi.fn(),
    upsertByProject: vi.fn(),
    deleteByOrganization: vi.fn(),
    deleteByProject: vi.fn(),
  },
}));

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

type Organization = Awaited<ReturnType<typeof organizationsApi.get>>;

// What the server holds; an update changes it, and the next read sees the change.
let serverOrg: Pick<Organization, 'ansible_job_retention_days' | 'ansible_adhoc_modules'>;

// The application keeps query results fresh for 30 seconds (see the QueryClient in App.tsx), so
// within that window a query that already ran answers from the cache without a new request.
const cachingClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });

function renderPage(client: QueryClient) {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/settings/ansible']}>
        <Routes>
          <Route path="/app/:orgName/settings/ansible" element={<AnsibleConfiguration />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const retention = () => screen.findByLabelText('Retention (days)');
const allowlist = () => screen.findByLabelText('Allowed modules');
const missingConfig = (canWrite: boolean) => Object.assign(new Error('Ansible config not found'), {
  status: 404,
  meta: { 'can-write': canWrite },
});

beforeEach(() => {
  serverOrg = { ansible_job_retention_days: 30, ansible_adhoc_modules: 'ping,setup' };
  vi.mocked(organizationsApi.get).mockImplementation(() =>
    Promise.resolve({ id: 'org-1', name: 'acme', ...serverOrg } as Organization));
  vi.mocked(organizationsApi.update).mockImplementation((_name, body) => {
    const attrs = (body as { data: { attributes: Record<string, unknown> } }).data.attributes;
    if ('ansible-job-retention-days' in attrs) {
      serverOrg.ansible_job_retention_days = attrs['ansible-job-retention-days'] as number;
    }
    if ('ansible-adhoc-modules' in attrs) {
      serverOrg.ansible_adhoc_modules = attrs['ansible-adhoc-modules'] as string;
    }
    return Promise.resolve({ id: 'org-1', name: 'acme', ...serverOrg } as Organization);
  });
  vi.mocked(projectsApi.list).mockResolvedValue({ data: [] } as unknown as Awaited<ReturnType<typeof projectsApi.list>>);
  vi.mocked(ansibleConfigApi.getByOrganization).mockRejectedValue(missingConfig(true));
});

describe('AnsibleConfig: a return inside the stale window', () => {
  it('still shows the stored retention and allowlist, without asking for them again', async () => {
    const client = cachingClient();
    const view = renderPage(client);
    await waitFor(async () => { expect(await retention()).toHaveValue(30); });
    expect(await allowlist()).toHaveValue('ping,setup');

    view.unmount();
    renderPage(client);

    expect(await retention()).toHaveValue(30);
    expect(await allowlist()).toHaveValue('ping,setup');
    expect(organizationsApi.get).toHaveBeenCalledTimes(1);
  });

  it('refuses a negative retention, which the API would ignore', async () => {
    const user = userEvent.setup();
    renderPage(cachingClient());
    await waitFor(async () => { expect(await retention()).toHaveValue(30); });
    await user.clear(await retention());
    await user.type(await retention(), '-1');
    expect(await retention()).toHaveAccessibleDescription(/whole number of days/);
    expect(screen.getAllByRole('button', { name: 'Save' })[1]).toBeDisabled();
  });

  it('shows what was saved, and not what was fetched before the save', async () => {
    const user = userEvent.setup();
    const client = cachingClient();
    const view = renderPage(client);
    await waitFor(async () => { expect(await retention()).toHaveValue(30); });

    await user.clear(await retention());
    await user.type(await retention(), '45');
    await user.click(screen.getAllByRole('button', { name: 'Save' })[1]);
    await waitFor(() => {
      expect(organizationsApi.update).toHaveBeenCalledWith('acme', {
        data: { type: 'organizations', attributes: { 'ansible-job-retention-days': 45 } },
      });
    });

    await user.clear(await allowlist());
    await user.type(await allowlist(), 'ping');
    await user.click(screen.getAllByRole('button', { name: 'Save' })[2]);
    await waitFor(() => {
      expect(organizationsApi.update).toHaveBeenCalledWith('acme', {
        data: { type: 'organizations', attributes: { 'ansible-adhoc-modules': 'ping' } },
      });
    });
    // Saving one field must not put the other back to what it was when the page loaded.
    expect(await retention()).toHaveValue(45);

    view.unmount();
    renderPage(client);

    expect(await retention()).toHaveValue(45);
    expect(await allowlist()).toHaveValue('ping');
  });

  it('does not let a save of one field discard an unsaved edit of the other', async () => {
    const user = userEvent.setup();
    renderPage(cachingClient());
    await waitFor(async () => { expect(await retention()).toHaveValue(30); });

    await user.clear(await allowlist());
    await user.type(await allowlist(), 'ping,setup,command');
    await user.clear(await retention());
    await user.type(await retention(), '45');
    await user.click(screen.getAllByRole('button', { name: 'Save' })[1]);
    await waitFor(() => { expect(organizationsApi.update).toHaveBeenCalledTimes(1); });

    expect(await allowlist()).toHaveValue('ping,setup,command');
    expect(screen.getAllByRole('button', { name: 'Save' })[2]).toBeEnabled();
  });
});

// The API checks a file's Galaxy servers on save (#1648, D5). What it refuses is said at the editor,
// where the line it names is, and nothing the user typed is lost.
describe('AnsibleConfig: a save the API refuses', () => {
  const detail = 'The Galaxy settings cannot be used: section [galaxy_server.hub], line 4: a server needs a url';
  const refusal = () => Object.assign(new Error(detail), { status: 422 });
  const cfg = '[galaxy]\nserver_list = hub\n[galaxy_server.hub]\ntoken = abcdefgh\n';

  const typeAndSave = async (user: ReturnType<typeof userEvent.setup>) => {
    const editor = await screen.findByLabelText('ansible.cfg content');
    await user.click(editor);
    await user.paste(cfg);
    await user.click(screen.getAllByRole('button', { name: 'Save' })[0]);
    return editor;
  };

  const expectRefusalAt = async (editor: HTMLElement) => {
    expect(await screen.findByRole('alert')).toHaveTextContent(detail);
    expect(editor).toHaveAccessibleDescription(detail);
    expect(editor).toBeInvalid();
    expect(editor).toHaveValue(cfg);
    expect(toast.error).not.toHaveBeenCalled();
  };

  beforeEach(() => {
    vi.mocked(toast.error).mockClear();
    vi.mocked(projectsApi.list).mockResolvedValue({
      data: [{ id: 'prj-1', name: 'alpha' }, { id: 'prj-2', name: 'beta' }],
    } as unknown as Awaited<ReturnType<typeof projectsApi.list>>);
    vi.mocked(ansibleConfigApi.getByProject).mockRejectedValue(missingConfig(true));
  });

  it("shows the section, line and rule at the organization's editor until it is edited", async () => {
    vi.mocked(ansibleConfigApi.upsertByOrganization).mockRejectedValue(refusal());
    const user = userEvent.setup();
    renderPage(cachingClient());
    const editor = await typeAndSave(user);
    await expectRefusalAt(editor);

    await user.type(editor, 'x');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(editor).toBeValid();
  });

  it("shows it at the project's editor, and not at another project's", async () => {
    vi.mocked(ansibleConfigApi.upsertByProject).mockRejectedValue(refusal());
    const user = userEvent.setup();
    renderPage(cachingClient());
    await user.click(await screen.findByRole('tab', { name: 'Project' }));
    const choose = async (name: string) => {
      await user.click(screen.getByRole('combobox', { name: 'Select Project' }));
      await user.click(await screen.findByRole('option', { name }));
    };
    await choose('alpha');
    await expectRefusalAt(await typeAndSave(user));

    await choose('beta');
    await waitFor(() => { expect(screen.queryByRole('alert')).not.toBeInTheDocument(); });
  });

  it('keeps the general message for any other failure', async () => {
    vi.mocked(ansibleConfigApi.upsertByOrganization).mockRejectedValue(Object.assign(new Error('boom'), { status: 500 }));
    renderPage(cachingClient());
    await typeAndSave(userEvent.setup());
    await waitFor(() => { expect(toast.error).toHaveBeenCalledWith('Failed to save configuration'); });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('AnsibleConfig: what a stored file is for', () => {
  it("says it in the organization's and a project's editor", async () => {
    const user = userEvent.setup();
    renderPage(cachingClient());
    const rule = /A repository with its own ansible\.cfg uses that file for its plays\. This file configures plays of repositories without one\. Its Galaxy servers are available to every job's install and are not part of a play's configuration\./;
    expect(await screen.findByText(rule)).toHaveTextContent('Default ansible.cfg for this organization.');
    await user.click(screen.getByRole('tab', { name: /project/i }));
    expect(await screen.findByText(rule)).toHaveTextContent('ansible.cfg of one project');
  });
});

it('shows a masked configuration as read-only and keeps it out of the project editor', async () => {
  const content = '[defaults]\nforks = 10\nremote_user = ********\n';
  const attributes = {
    scope: 'organization',
    'config-content': content,
    'created-at': '2026-12-29T00:00:00Z',
    'updated-at': '2026-12-29T00:00:00Z',
    masked: true,
  };
  vi.mocked(ansibleConfigApi.getByOrganization).mockResolvedValue({
    data: { id: 'cfg-1', type: 'ansible-configs', attributes },
  });
  vi.mocked(projectsApi.list).mockResolvedValue({
    data: [{ id: 'prj-1', name: 'alpha' }, { id: 'prj-2', name: 'beta' }],
  } as unknown as Awaited<ReturnType<typeof projectsApi.list>>);
  vi.mocked(ansibleConfigApi.getByProject)
    .mockResolvedValueOnce({ data: { id: 'cfg-2', type: 'ansible-configs', attributes: { ...attributes, scope: 'project' } } })
    .mockRejectedValue(missingConfig(true));

  const user = userEvent.setup();
  renderPage(cachingClient());
  const editor = await screen.findByLabelText('ansible.cfg content');
  expect(editor).toHaveValue(content);
  expect(editor).toHaveAttribute('readonly');
  expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();

  await user.click(screen.getByRole('tab', { name: 'Project' }));
  await user.click(screen.getByRole('combobox', { name: 'Select Project' }));
  await user.click(await screen.findByRole('option', { name: 'alpha' }));
  expect(await screen.findByLabelText('ansible.cfg content')).toHaveAttribute('readonly');
  await user.click(screen.getByRole('combobox', { name: 'Select Project' }));
  await user.click(await screen.findByRole('option', { name: 'beta' }));
  expect(await screen.findByRole('button', { name: 'Use Default Template' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Copy from Organization' })).not.toBeInTheDocument();
});

it('offers a new file only in a scope where the caller can write', async () => {
  vi.mocked(ansibleConfigApi.getByOrganization).mockRejectedValue(missingConfig(false));
  vi.mocked(projectsApi.list).mockResolvedValue({
    data: [{ id: 'prj-1', name: 'alpha' }, { id: 'prj-2', name: 'beta' }],
  } as unknown as Awaited<ReturnType<typeof projectsApi.list>>);
  vi.mocked(ansibleConfigApi.getByProject).mockImplementation((id) =>
    Promise.reject(missingConfig(id === 'prj-1')));

  const user = userEvent.setup();
  renderPage(cachingClient());
  expect(await screen.findByLabelText('ansible.cfg content')).toHaveAttribute('readonly');
  expect(screen.queryByRole('button', { name: 'Use Default Template' })).not.toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: 'Save' })[0]).toBeDisabled();

  await user.click(screen.getByRole('tab', { name: 'Project' }));
  await user.click(screen.getByRole('combobox', { name: 'Select Project' }));
  await user.click(await screen.findByRole('option', { name: 'alpha' }));
  await user.click(await screen.findByRole('button', { name: 'Use Default Template' }));
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();

  await user.click(screen.getByRole('combobox', { name: 'Select Project' }));
  await user.click(await screen.findByRole('option', { name: 'beta' }));
  expect(await screen.findByLabelText('ansible.cfg content')).toHaveAttribute('readonly');
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
});

it.each([403, 500])('shows a configuration load error (%s) and offers a retry', async (status) => {
  vi.mocked(ansibleConfigApi.getByOrganization).mockRejectedValue(Object.assign(new Error('Reading Ansible configuration'), { status }));
  const user = userEvent.setup();
  renderPage(cachingClient());

  expect(await screen.findByRole('alert')).toHaveTextContent('Reading Ansible configuration');
  expect(screen.queryByLabelText('ansible.cfg content')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Use Default Template' })).not.toBeInTheDocument();
  vi.mocked(ansibleConfigApi.getByOrganization).mockRejectedValue(missingConfig(true));
  await user.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByRole('button', { name: 'Use Default Template' })).toBeEnabled();
});

describe('Ansible settings reads', () => {
  it('offers a retry when the stored configuration could not be read', async () => {
    vi.mocked(ansibleConfigApi.getByOrganization)
      .mockRejectedValueOnce(Object.assign(new Error('Unavailable'), { status: 503 }))
      .mockRejectedValue(missingConfig(true));
    renderPage(cachingClient());
    expect(await screen.findByText('Unavailable')).toBeInTheDocument();
    expect(screen.queryByLabelText('ansible.cfg content')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('button', { name: 'Use Default Template' })).toBeInTheDocument();
  });

  it('refuses an organization configuration response with no content', async () => {
    vi.mocked(ansibleConfigApi.getByOrganization).mockResolvedValue({
      data: { id: 'cfg-1', type: 'ansible-configs', attributes: {} },
    } as never);
    renderPage(cachingClient());
    expect(await screen.findByText('The configuration response has no content.')).toBeInTheDocument();
    expect(screen.queryByLabelText('ansible.cfg content')).not.toBeInTheDocument();
  });

  it('hides the retention and allowlist inputs when their stored values are unreadable', async () => {
    vi.mocked(organizationsApi.get).mockRejectedValue(new Error('Unavailable'));
    renderPage(cachingClient());
    expect(await screen.findByText('Could not load the job retention')).toBeInTheDocument();
    expect(screen.queryByLabelText('Retention (days)')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Allowed modules')).not.toBeInTheDocument();
  });

  it('keeps the retention and allowlist drafts visible when a refresh fails', async () => {
    const user = userEvent.setup();
    const client = cachingClient();
    renderPage(client);

    await user.clear(await retention());
    await user.type(await retention(), '45');
    await user.type(await allowlist(), ',command');
    vi.mocked(organizationsApi.get).mockRejectedValueOnce(Object.assign(new Error('Unavailable'), { status: 500 }));
    await act(() => client.invalidateQueries({ queryKey: ['ansibleOrgRetention', 'acme'] }));

    await screen.findAllByRole('alert');
    expect(screen.getByLabelText('Retention (days)')).toHaveValue(45);
    expect(screen.getByLabelText('Allowed modules')).toHaveValue('ping,setup,command');
    expect(screen.getByRole('alert')).toHaveTextContent('Could not refresh Ansible settings');

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => { expect(screen.queryByRole('alert')).not.toBeInTheDocument(); });
    expect(await retention()).toHaveValue(45);
    expect(await allowlist()).toHaveValue('ping,setup,command');
  });

  it('hides the loaded fields when a refresh is refused', async () => {
    const client = cachingClient();
    renderPage(client);
    expect(await retention()).toHaveValue(30);
    expect(await allowlist()).toHaveValue('ping,setup');

    vi.mocked(organizationsApi.get).mockRejectedValueOnce(Object.assign(new Error('Access refused'), { status: 403 }));
    await act(() => client.invalidateQueries({ queryKey: ['ansibleOrgRetention', 'acme'] }));

    expect(await screen.findByText('Could not load the job retention')).toBeInTheDocument();
    expect(screen.queryByLabelText('Retention (days)')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Allowed modules')).not.toBeInTheDocument();
  });
});
