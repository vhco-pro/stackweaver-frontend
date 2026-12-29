// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Pins the job page's notice for a job that ran on inventory its update-on-launch syncs did not
// refresh: one line per source, naming it, its sync's error and the hosts the job ran against,
// and nothing at all for a job whose inventory was refreshed. Also pins how the page shows the
// playbook a job ran once that playbook is deleted: the recorded name marked deleted, no link to
// it, and no relaunch.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ansibleInventoriesApi, ansibleJobsApi, ansiblePlaybooksApi, ansibleWorkflowsApi } from '@/api/ansible';
import { toast } from '@/lib/toast';
import { parseJobDocument } from '@/utils/ansible-jsonapi';
import JobDetail from './JobDetail';

vi.mock('@/api/ansible', () => ({
  ansibleJobsApi: {
    get: vi.fn(),
    getEvents: vi.fn(),
    listSliceGroup: vi.fn(),
    cancel: vi.fn(),
    relaunch: vi.fn(),
  },
  ansiblePlaybooksApi: { get: vi.fn().mockRejectedValue(new Error('not needed')) },
  ansibleInventoriesApi: { get: vi.fn().mockRejectedValue(new Error('not needed')) },
  ansibleWorkflowsApi: { getJob: vi.fn() },
}));

// The run viewer draws the events; this test is about the page's own alerts.
vi.mock('./run-viewer/RunView', () => ({ RunView: () => null }));

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function jobResource(warnings: unknown[]) {
  return {
    id: 'job-1',
    type: 'ansible-jobs',
    attributes: {
      name: 'deploy web',
      status: 'successful',
      'created-at': '2026-10-16T10:00:00Z',
      'updated-at': '2026-10-16T10:05:00Z',
      'inventory-sync-warnings': warnings,
    },
    relationships: {
      project: { data: { id: 'proj-1', type: 'projects' } },
      inventory: { data: { id: 'inv-1', type: 'ansible-inventories' } },
    },
  };
}

function renderPage(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/acme/ansible/jobs/job-1']}>
        <Routes>
          <Route path="/app/:orgName/ansible/jobs/:jobId" element={<JobDetail />} />
          <Route path="/app/acme/ansible/jobs" element={<Link to="job-1">Return to job</Link>} />
          <Route path="/app/acme/ansible/inventories/inv-1" element={<h1>Production inventory</h1>} />
          <Route path="/app/acme/ansible/playbooks/pb-1" element={<h1>Deploy playbook</h1>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it('shows exact extra vars again when returning to the cached job', async () => {
  const vars = '{"nested":{"values":[9007199254740993,1.0,0.1234567890123456789,0.00001230,"9007199254740993",null,true]}}';
  const resource = finishedJob({});
  const response = JSON.stringify({ data: resource }).replace('"attributes":{', `"attributes":{"extra-vars":${vars},`);
  vi.mocked(ansibleJobsApi.get).mockClear().mockResolvedValue(parseJobDocument(response) as { data: typeof resource });
  vi.mocked(ansibleJobsApi.getEvents).mockResolvedValue({ data: [] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryDefaults(['jobDetail'], { staleTime: Infinity });
  renderPage(client);

  const user = userEvent.setup();
  const openExtraVars = async () => {
    await user.click(await screen.findByRole('tab', { name: 'Details' }));
    const region = await screen.findByRole('region', { name: 'Extra variables' });
    return region.textContent?.replace(/\s/g, '');
  };
  expect(await openExtraVars()).toBe(vars);
  await user.click(screen.getByRole('link', { name: 'Back to jobs' }));
  await user.click(await screen.findByRole('link', { name: 'Return to job' }));
  expect(await openExtraVars()).toBe(vars);
  expect(ansibleJobsApi.get).toHaveBeenCalledTimes(1);
});

describe('JobDetail inventory sync warnings', () => {
  beforeEach(() => {
    vi.mocked(ansibleJobsApi.getEvents).mockResolvedValue({ data: [] });
  });

  it('reports an unreadable inventory and retries it while showing the job', async () => {
    vi.mocked(ansibleJobsApi.get).mockResolvedValue({ data: jobResource([]) });
    vi.mocked(ansibleInventoriesApi.get).mockRejectedValueOnce(new Error('Unavailable')).mockResolvedValueOnce({
      data: { id: 'inv-1', type: 'ansible-inventories', attributes: { name: 'production' } },
    });
    renderPage();
    expect(await screen.findByRole('heading', { name: 'deploy web' })).toBeVisible();
    const alert = (await screen.findByText('Could not load inventory')).closest('[role="alert"]')!;
    await userEvent.click(within(alert as HTMLElement).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTitle('Inventory: production')).toBeVisible();
  });

  it('names every source whose sync did not refresh the inventory', async () => {
    vi.mocked(ansibleJobsApi.get).mockResolvedValue({
      data: jobResource([
        {
          'source-id': 'src-1',
          'source-name': 'aws-prod',
          'failed-at': '2026-10-16T09:59:00Z',
          error: 'credentials expired',
          'last-successful-sync-at': '2026-10-15T08:00:00Z',
        },
        {
          'source-id': 'src-2',
          'source-name': 'azure-dev',
          'failed-at': '2026-10-16T09:59:30Z',
          error: 'plugin not found',
          'last-successful-sync-at': null,
        },
      ]),
    });

    renderPage();

    const alert = await screen.findByRole('alert', { name: /ran on inventory that was not refreshed/i });
    expect(within(alert).getByText('aws-prod')).toBeInTheDocument();
    expect(within(alert).getByText(/credentials expired/)).toBeInTheDocument();
    expect(within(alert).getByText(/last successful sync/i)).toBeInTheDocument();
    expect(within(alert).getByText('azure-dev')).toBeInTheDocument();
    expect(within(alert).getByText(/plugin not found/)).toBeInTheDocument();
    expect(within(alert).getByText(/never synced successfully/i)).toBeInTheDocument();
  });

  it('shows no notice when every source refreshed', async () => {
    vi.mocked(ansibleJobsApi.get).mockResolvedValue({ data: jobResource([]) });

    renderPage();

    expect(await screen.findByText('deploy web')).toBeInTheDocument();
    expect(screen.queryByRole('alert', { name: /ran on inventory that was not refreshed/i })).not.toBeInTheDocument();
  });
});

function finishedJob(attributes: Record<string, unknown>, playbookId?: string) {
  const resource = jobResource([]);
  return {
    ...resource,
    attributes: { ...resource.attributes, ...attributes },
    relationships: {
      ...resource.relationships,
      ...(playbookId ? { playbook: { data: { id: playbookId, type: 'ansible-playbooks' } } } : {}),
    },
  };
}

it.each([
  ['Playbook: site-deploy', 'Deploy playbook'],
  ['Inventory: production', 'Production inventory'],
])('shows the job facts and opens %s in the app', async (title, destination) => {
  vi.mocked(ansibleJobsApi.getEvents).mockResolvedValue({ data: [] });
  vi.mocked(ansibleJobsApi.get).mockResolvedValue({
    data: finishedJob({
      'job-type': 'run',
      'runner-name': 'launcher-1',
      'agent-pool-name': 'production-pool',
      'started-at': '2026-10-16T10:00:00Z',
      'finished-at': '2026-10-16T10:01:30Z',
    }, 'pb-1'),
  });
  vi.mocked(ansiblePlaybooksApi.get).mockResolvedValueOnce({
    data: { id: 'pb-1', type: 'ansible-playbooks', attributes: { name: 'site-deploy' } },
  });
  vi.mocked(ansibleInventoriesApi.get).mockResolvedValueOnce({
    data: { id: 'inv-1', type: 'ansible-inventories', attributes: { name: 'production' } },
  });

  renderPage();

  expect(await screen.findByTitle('Duration')).toHaveTextContent('1m 30s');
  expect(screen.getByTitle('Launcher: launcher-1 (production-pool)')).toHaveTextContent('launcher-1 (production-pool)');
  await userEvent.setup().click(await screen.findByTitle(title));
  expect(await screen.findByRole('heading', { name: destination })).toBeVisible();
});

/** The Playbook row of the Details tab, which the test opens first. */
async function detailsPlaybookRow() {
  await userEvent.setup().click(screen.getByRole('tab', { name: /details/i }));
  const term = await screen.findByText('Playbook', { selector: 'dt' });
  return within(term.parentElement!);
}

describe('JobDetail playbook of a job', () => {
  beforeEach(() => {
    vi.mocked(ansibleJobsApi.getEvents).mockResolvedValue({ data: [] });
    vi.mocked(ansiblePlaybooksApi.get).mockReset();
  });

  it('shows a deleted playbook by its recorded name, without a link or relaunch', async () => {
    vi.mocked(ansibleJobsApi.get).mockResolvedValue({
      data: finishedJob({ 'job-type': 'run', 'playbook-name': 'site-deploy' }),
    });

    renderPage();

    expect(await screen.findByText('site-deploy')).toBeInTheDocument();
    expect(screen.getByText('Deleted')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'site-deploy' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /relaunch/i })).toBeDisabled();
    expect(ansiblePlaybooksApi.get).not.toHaveBeenCalled();

    const row = await detailsPlaybookRow();
    expect(row.getByText('site-deploy')).toBeInTheDocument();
    expect(row.getByText('Deleted')).toBeInTheDocument();
    expect(row.queryByRole('button')).not.toBeInTheDocument();
  });

  it('says deleted playbook for a job that recorded no name', async () => {
    vi.mocked(ansibleJobsApi.get).mockResolvedValue({ data: finishedJob({ 'job-type': 'run' }) });

    renderPage();

    expect(await screen.findByText('Deleted playbook')).toBeInTheDocument();
    const row = await detailsPlaybookRow();
    expect(row.getByText('Deleted playbook')).toBeInTheDocument();
  });

  it('does not call an ad hoc job one of a deleted playbook', async () => {
    vi.mocked(ansibleJobsApi.get).mockResolvedValue({
      data: finishedJob({ 'job-type': 'adhoc', 'playbook-name': '' }),
    });

    renderPage();

    expect(await screen.findByText('Ad hoc command')).toBeInTheDocument();
    expect(screen.queryByText(/deleted/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /relaunch/i })).toBeEnabled();
    const row = await detailsPlaybookRow();
    expect(row.getByText('Ad hoc command')).toBeInTheDocument();
  });

  it('links a playbook that still exists', async () => {
    vi.mocked(ansibleJobsApi.get).mockResolvedValue({
      data: finishedJob({ 'job-type': 'run', 'playbook-name': 'site-deploy' }, 'pb-1'),
    });
    vi.mocked(ansiblePlaybooksApi.get).mockResolvedValue({
      data: { id: 'pb-1', type: 'ansible-playbooks', attributes: { name: 'site-deploy' } },
    });

    renderPage();

    expect(await screen.findByRole('button', { name: 'site-deploy' })).toBeInTheDocument();
    expect(screen.queryByText('Deleted')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /relaunch/i })).toBeEnabled();
    const row = await detailsPlaybookRow();
    expect(row.getByRole('button', { name: 'site-deploy' })).toBeInTheDocument();
  });
});

describe('JobDetail relaunch', () => {
  beforeEach(() => {
    vi.mocked(ansibleJobsApi.getEvents).mockResolvedValue({ data: [] });
    vi.mocked(ansibleJobsApi.get).mockResolvedValue({ data: finishedJob({ 'job-type': 'adhoc' }) });
    vi.mocked(toast.error).mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it.each([
    { name: 'the reason of a refusal', status: 409, description: 'A provisioning callback started this job.' },
    { name: 'no detail of a server error', status: 500, description: undefined },
  ])('shows $name', async ({ status, description }) => {
    const answer = Object.assign(new Error('A provisioning callback started this job.'), { status });
    vi.mocked(ansibleJobsApi.relaunch).mockRejectedValue(answer);

    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /relaunch/i }));

    await waitFor(() => { expect(toast.error).toHaveBeenCalledWith('Failed to relaunch job', { description }); });
    expect(screen.getByRole('button', { name: /relaunch/i })).toBeEnabled();
  });
});

// The Details tab names where the job ran with the standard names (one-launcher spec, AC28): a job
// on no agent pool ran on Hosted capacity, and the process that started it is its launcher.
describe('JobDetail placement', () => {
  beforeEach(() => {
    vi.mocked(ansibleJobsApi.getEvents).mockResolvedValue({ data: [] });
  });

  it('shows Hosted capacity for a job on no agent pool, and the launcher that ran it', async () => {
    vi.mocked(ansibleJobsApi.get).mockResolvedValue({
      data: finishedJob({ 'job-type': 'run', 'runner-name': 'hosted-launcher-1' }),
    });
    renderPage();
    await screen.findByText('deploy web');
    await userEvent.setup().click(screen.getByRole('tab', { name: /details/i }));
    const pool = within((await screen.findByText('Agent pool', { selector: 'dt' })).parentElement!);
    expect(pool.getByText('Hosted capacity')).toBeInTheDocument();
    const launcher = within(screen.getByText('Launcher', { selector: 'dt' }).parentElement!);
    expect(launcher.getByText('hosted-launcher-1')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/server-side|built-in runner/i);
    expect(screen.queryByText('Runner', { selector: 'dt' })).not.toBeInTheDocument();
  });
});

// A running job's duration counts from the API's started-at, the UTC instant ending in Z, to now,
// and is never negative. It went negative (-7197s) when the API wrote the local wall clock
// followed by a Z, which named an instant two hours in the future (utc-timestamps spec, AC4).
describe('JobDetail running job duration', () => {
  beforeEach(() => {
    vi.mocked(ansibleJobsApi.getEvents).mockResolvedValue({ data: [] });
  });

  it('counts a running job from its UTC start to now', async () => {
    const startedAt = new Date(Date.now() - 90_000).toISOString().replace(/\.\d{3}Z$/, 'Z');
    vi.mocked(ansibleJobsApi.get).mockResolvedValue({
      data: finishedJob({ status: 'running', 'started-at': startedAt, 'finished-at': null }),
    });

    renderPage();

    const duration = await screen.findByText(/^\d+m \d+s$/);
    const [minutes, seconds] = (duration.textContent ?? '').split(' ').map(part => Number.parseInt(part, 10));
    expect(minutes * 60 + seconds).toBeGreaterThanOrEqual(89);
    expect(screen.queryByText(/^-\d/)).not.toBeInTheDocument();
  });
});

// #1376, AC-12: a check or syntax job is marked as one, and the details name where its pool came
// from. A job from before the pool source was stored shows its pool alone.
describe('JobDetail job type and pool source', () => {
  beforeEach(() => {
    vi.mocked(ansibleJobsApi.getEvents).mockResolvedValue({ data: [] });
  });

  it.each([
    ['check', 'Check'],
    ['syntax', 'Syntax'],
  ])('marks a %s job in the header', async (jobType, badge) => {
    vi.mocked(ansibleJobsApi.get).mockResolvedValue({ data: finishedJob({ 'job-type': jobType }) });
    renderPage();
    await screen.findByText('deploy web');
    expect(document.querySelector('[data-slot="job-type-badge"]')?.textContent).toBe(badge);
  });

  it.each(['run', 'adhoc'])('marks no %s job', async (jobType) => {
    vi.mocked(ansibleJobsApi.get).mockResolvedValue({ data: finishedJob({ 'job-type': jobType }) });
    renderPage();
    await screen.findByText('deploy web');
    expect(document.querySelector('[data-slot="job-type-badge"]')).toBeNull();
  });

  // #1400, AC-09: the badge says how the job was launched, not what it did to its hosts.
  it.each([
    ['adhoc', true, 'Check mode: launched with --check'],
    ['check', true, 'Check job: launched with --check'],
    ['adhoc', false, null],
  ])('titles the badge of a job of type %s with check mode %s', async (jobType, checkMode, title) => {
    vi.mocked(ansibleJobsApi.get).mockResolvedValue({
      data: finishedJob({ 'job-type': jobType, 'check-mode': checkMode }),
    });
    renderPage();
    await screen.findByText('deploy web');
    expect(document.querySelector('[data-slot="job-type-badge"]')?.getAttribute('title') ?? null).toBe(title);
  });

  it('names the pool source beside the pool', async () => {
    vi.mocked(ansibleJobsApi.get).mockResolvedValue({
      data: finishedJob({ 'job-type': 'check', 'agent-pool-name': 'production-agents', 'agent-pool-source': 'project' }),
    });
    renderPage();
    await screen.findByText('deploy web');
    await userEvent.setup().click(screen.getByRole('tab', { name: /details/i }));
    const pool = (await screen.findByText('Agent pool', { selector: 'dt' })).parentElement!;
    expect(pool).toHaveTextContent('production-agents');
    expect(pool).toHaveTextContent('Project default');
  });

  it('shows the pool alone for a job without a pool source', async () => {
    vi.mocked(ansibleJobsApi.get).mockResolvedValue({
      data: finishedJob({ 'job-type': 'run', 'agent-pool-name': 'production-agents', 'agent-pool-source': '' }),
    });
    renderPage();
    await screen.findByText('deploy web');
    await userEvent.setup().click(screen.getByRole('tab', { name: /details/i }));
    const pool = (await screen.findByText('Agent pool', { selector: 'dt' })).parentElement!;
    expect(pool.querySelector('dd')?.textContent?.trim()).toBe('production-agents');
  });
});

describe('JobDetail time limit (#1618, AC-10)', () => {
  const EVIDENCE = 'Nothing is rolled back: hosts may be partly changed. Check the output and the hosts before running it again.';

  function serve(attributes: Record<string, unknown>) {
    const resource = jobResource([]);
    vi.mocked(ansibleJobsApi.get).mockResolvedValue({ data: { ...resource, attributes: { ...resource.attributes, ...attributes } } });
  }

  async function openDetails() {
    renderPage();
    await userEvent.setup().click(await screen.findByRole('tab', { name: 'Details' }));
  }

  beforeEach(() => {
    vi.mocked(ansibleJobsApi.getEvents).mockResolvedValue({ data: [] });
  });

  it.each(['pending', 'running'])('shows the limit of a %s job and who set it', async (status) => {
    serve({ status, 'timeout-seconds': 7200, 'timeout-level': 'organization', 'timed-out': false, 'timeout-phase': '' });
    await openDetails();
    const line = await screen.findByTestId('job-time-limit');
    expect(line.textContent).toBe('Time limit: 2 h from its start, set by the organization');
    expect(line).toHaveAttribute('title', 'The job is stopped when it has run this long, preparation included');
    expect(screen.queryByTestId('job-timed-out')).not.toBeInTheDocument();
  });

  it('leaves out who set it when the caller may not know', async () => {
    serve({ status: 'running', 'timeout-seconds': 5400, 'timeout-level': '', 'timed-out': false, 'timeout-phase': '' });
    await openDetails();
    expect((await screen.findByTestId('job-time-limit')).textContent).toBe('Time limit: 1 h 30 m from its start');
  });

  it.each([
    ['job', 'project', `This job was stopped when it reached its time limit of 2 h. ${EVIDENCE} The limit is set by the project.`],
    ['play', '', `This job was stopped when its play had run for its whole time limit of 2 h. ${EVIDENCE}`],
    ['job', 'maximum', `This job was stopped when it reached its time limit of 2 h. ${EVIDENCE} The limit is the installation's maximum; only its operator can raise it.`],
  ])('explains a job stopped in phase %s with level %j', async (phase, level, text) => {
    serve({ status: 'failed', 'error-message': 'The API message', 'timeout-seconds': 7200, 'timeout-level': level, 'timed-out': true, 'timeout-phase': phase });
    renderPage();
    expect((await screen.findByTestId('job-timed-out')).textContent).toBe(text);
    // The notice says what the stored message says, so the failure banner is not shown as well.
    expect(screen.queryByText('The API message')).not.toBeInTheDocument();
  });

  it('shows none of it against an API without the members', async () => {
    serve({ status: 'failed', 'error-message': 'boom' });
    await openDetails();
    expect(await screen.findByText('boom')).toBeInTheDocument();
    expect(screen.queryByTestId('job-time-limit')).not.toBeInTheDocument();
    expect(screen.queryByTestId('job-timed-out')).not.toBeInTheDocument();
  });
});

describe('JobDetail waiting line', () => {
  beforeEach(() => {
    vi.mocked(ansibleJobsApi.getEvents).mockResolvedValue({ data: [] });
  });

  const hostedHint = { 'queue-reason': 'hosted_capacity_cap', 'queue-in-flight': 3, 'queue-cap': 5 };

  async function renderPending(attributes: Record<string, unknown>) {
    vi.mocked(ansibleJobsApi.get).mockResolvedValue({ data: finishedJob({ status: 'pending', ...attributes }) });
    renderPage();
    await screen.findByText('deploy web');
  }

  it.each([
    [['inventory-refresh'], 'Waiting for an inventory refresh'],
    [['playbook-capture'], "Waiting for the playbook's capture"],
    [['template-job'], 'Waiting for another job of this template'],
    [['template-disabled'], 'Waiting for its template to be enabled'],
    [['launcher'], 'Waiting for a launcher'],
    [['inventory-refresh', 'playbook-capture'], "Waiting for an inventory refresh and the playbook's capture"],
    [['inventory-refresh', 'template-job', 'template-disabled'], 'Waiting for an inventory refresh, another job of this template and its template to be enabled'],
  ])('says what a job with %j waits for', async (waitingFor, text) => {
    await renderPending({ 'waiting-for': waitingFor });
    expect(screen.getByTestId('waiting-for')).toHaveTextContent(new RegExp(`^${text}$`));
  });

  it.each([
    ['an empty list', { 'waiting-for': [] }],
    ['an API without the member', {}],
  ])('shows no line for %s', async (_, attributes) => {
    await renderPending(attributes);
    expect(screen.queryByTestId('waiting-for')).not.toBeInTheDocument();
  });

  it.each([
    ['a held job', { 'waiting-for': ['inventory-refresh'] }, false],
    ['a held job the next pass releases', { 'waiting-for': [] }, false],
    ['a job that waits for a launcher', { 'waiting-for': ['launcher'] }, true],
    ['a job of an API without the member', {}, true],
  ])('shows the hosted queue hint for %s: %s', async (_, attributes, shown) => {
    await renderPending({ ...attributes, placement: hostedHint });
    expect(screen.queryAllByTestId('queue-reason')).toHaveLength(shown ? 1 : 0);
  });
});

describe('JobDetail provisioning callback', () => {
  const started = 'Started by a provisioning callback from 192.0.2.7';
  const waiting = 'Waiting for the inventory to list the host that called';

  it.each<[string, Record<string, unknown>, string[]]>([
    ['a callback job with its host', { status: 'pending', limit: 'web1', 'callback-address': '192.0.2.7' }, [started]],
    ['a callback job that waits for its host', { status: 'pending', limit: '', 'callback-address': '192.0.2.7' }, [started, waiting]],
    ['a callback job that failed without its host', { status: 'failed', limit: '', 'callback-address': '192.0.2.7' }, [started]],
    ['a job no callback started', { status: 'pending', limit: '', 'callback-address': '' }, []],
    ['an API without the member', { status: 'pending', limit: '' }, []],
  ])('shows the lines of %s', async (_, attributes, lines) => {
    vi.mocked(ansibleJobsApi.getEvents).mockResolvedValue({ data: [] });
    vi.mocked(ansibleJobsApi.get).mockResolvedValue({ data: finishedJob(attributes) });
    renderPage();
    await screen.findByRole('tab', { name: /details/i });
    for (const line of [started, waiting]) {
      expect(screen.queryAllByText(line)).toHaveLength(lines.includes(line) ? 1 : 0);
    }
  });
});

it('says that a job its inventory stopped did not run', async () => {
  vi.mocked(ansibleJobsApi.getEvents).mockResolvedValue({ data: [] });
  vi.mocked(ansibleJobsApi.get).mockResolvedValue({
    data: finishedJob({
      status: 'failed',
      'error-message': 'This job did not run. Its inventory requires a successful refresh, and this was not refreshed: aws-prod (the sync failed)',
      'inventory-sync-warnings': [
        { kind: '', 'source-id': 'src-1', 'source-name': 'aws-prod', 'failed-at': '2026-12-26T09:59:00Z', error: 'the sync failed', 'last-successful-sync-at': null },
      ],
    }),
  });
  renderPage();
  expect(await screen.findByRole('alert', { name: 'This job did not run. Its inventory requires a successful refresh:' })).toBeInTheDocument();
  expect(screen.queryByText(/ran on inventory that was not refreshed/)).not.toBeInTheDocument();
});

it('says why a job cannot be relaunched', async () => {
  const reason = 'Cannot relaunch job: the run image it was launched with no longer exists.';
  vi.mocked(ansibleJobsApi.getEvents).mockResolvedValue({ data: [] });
  vi.mocked(ansibleJobsApi.get).mockResolvedValue({ data: finishedJob({ 'job-type': 'adhoc' }) });
  vi.mocked(ansibleJobsApi.relaunch).mockRejectedValue(Object.assign(new Error(reason), { status: 409 }));
  renderPage();
  await userEvent.setup().click(await screen.findByRole('button', { name: /relaunch/i }));
  await waitFor(() => { expect(toast.error).toHaveBeenCalledWith('Failed to relaunch job', { description: reason }); });
});

/** The Commit row of the Details tab, which the test opens first; null when the page has none. */
async function detailsCommitRow() {
  await userEvent.setup().click(await screen.findByRole('tab', { name: /details/i }));
  await screen.findByText('Job ID', { selector: 'dt' });
  const term = screen.queryByText('Commit', { selector: 'dt' });
  return term && within(term.parentElement!);
}

describe('JobDetail playbook source of a job (#725)', () => {
  it.each([
    ['cached', 'Cached snapshot'],
    ['fresh', 'Fresh from remote'],
    ['', null],
    [undefined, null],
  ])('for a source mode of %j shows %j', async (mode, shown) => {
    vi.mocked(ansibleJobsApi.getEvents).mockResolvedValue({ data: [] });
    vi.mocked(ansibleJobsApi.get).mockResolvedValue({ data: finishedJob({ 'job-type': 'run', ...(mode === undefined ? {} : { 'source-mode': mode }) }, 'pb-1') });
    renderPage();
    await detailsCommitRow();
    const term = screen.queryByText('Playbook source', { selector: 'dt' });
    expect(term?.nextElementSibling?.textContent ?? null).toBe(shown);
  });
});

describe('JobDetail commit of a job', () => {
  const waiting = "The commit is fixed when the playbook's capture finishes";
  const playbook = (fromRepository: boolean) => ({
    data: {
      id: 'pb-1',
      type: 'ansible-playbooks',
      attributes: { name: 'site-deploy', ...(fromRepository ? { 'vcs-repository': 'acme/playbooks' } : {}) },
      ...(fromRepository ? { relationships: { 'vcs-connection': { data: { id: 'conn-1', type: 'vcs-connections' } } } } : {}),
    },
  });

  beforeEach(() => {
    vi.mocked(ansibleJobsApi.getEvents).mockResolvedValue({ data: [] });
    vi.mocked(ansiblePlaybooksApi.get).mockReset();
    vi.mocked(ansiblePlaybooksApi.get).mockResolvedValue(playbook(true));
  });

  it.each(['pending', 'canceled', 'successful'])('shows the commit a %s job is bound to, linked to its provider', async (status) => {
    vi.mocked(ansibleJobsApi.get).mockResolvedValue({
      data: finishedJob({
        status, 'job-type': 'run', 'source-commit': 'abc1234def5678',
        'source-vcs-provider': 'github', 'source-repository': 'acme/playbooks',
      }, 'pb-1'),
    });
    renderPage();

    const row = await detailsCommitRow();
    expect(row!.getByRole('link', { name: 'abc1234' })).toHaveAttribute('href', 'https://github.com/acme/playbooks/commit/abc1234def5678');
    expect(screen.queryByText(waiting)).not.toBeInTheDocument();
  });

  it('says when the commit of a job that waits for its capture is fixed', async () => {
    vi.mocked(ansibleJobsApi.get).mockResolvedValue({
      data: finishedJob({ status: 'pending', 'job-type': 'run', 'source-commit': '', 'waiting-for': ['playbook-capture'] }, 'pb-1'),
    });
    renderPage();

    expect((await detailsCommitRow())!.getByText(waiting)).toBeInTheDocument();
  });

  it('says it to a reader who may not see the playbook', async () => {
    vi.mocked(ansiblePlaybooksApi.get).mockRejectedValue(new Error('Not Found'));
    vi.mocked(ansibleJobsApi.get).mockResolvedValue({
      data: finishedJob({ status: 'pending', 'job-type': 'run', 'source-commit': '', 'waiting-for': ['playbook-capture', 'template-job'] }, 'pb-1'),
    });
    renderPage();

    expect((await detailsCommitRow())!.getByText(waiting)).toBeInTheDocument();
  });

  it.each([
    ['an ad hoc job', { status: 'pending', 'job-type': 'adhoc', 'source-commit': '' }, undefined, false],
    ['a playbook without a repository', { status: 'pending', 'job-type': 'run', 'source-commit': '' }, 'pb-1', false],
    ['a job that no longer waits for its capture', { status: 'pending', 'job-type': 'run', 'source-commit': '', 'waiting-for': ['template-job'] }, 'pb-1', true],
    ['an API that does not say what a job waits for', { status: 'pending', 'job-type': 'run', 'source-commit': '' }, 'pb-1', true],
    ['a job that ended before it was bound', { status: 'canceled', 'job-type': 'run', 'source-commit': '' }, 'pb-1', true],
    ['an API that does not report the commit', { status: 'pending', 'job-type': 'run' }, 'pb-1', true],
  ])('shows no commit for %s', async (_, attributes, playbookId, fromRepository) => {
    vi.mocked(ansiblePlaybooksApi.get).mockResolvedValue(playbook(fromRepository));
    vi.mocked(ansibleJobsApi.get).mockResolvedValue({ data: finishedJob(attributes, playbookId) });
    renderPage();

    expect(await detailsCommitRow()).toBeNull();
    expect(screen.queryByText(waiting)).not.toBeInTheDocument();
  });
});

// #1620, AC-10: how the job was launched, in words, and the workflow run it belongs to.
describe('JobDetail launch', () => {
  const show = async (attributes: Record<string, unknown>, workflowJobId?: string) => {
    vi.mocked(ansibleJobsApi.getEvents).mockResolvedValue({ data: [] });
    const resource = finishedJob(attributes);
    vi.mocked(ansibleJobsApi.get).mockResolvedValue({
      data: {
        ...resource,
        relationships: {
          ...resource.relationships,
          ...(workflowJobId ? { 'workflow-job': { data: { id: workflowJobId, type: 'ansible-workflow-jobs' } } } : {}),
        },
      },
    });
    renderPage();
    await userEvent.click(await screen.findByRole('tab', { name: /details/i }));
    await screen.findByText('Job ID');
  };

  beforeEach(() => { vi.mocked(ansibleWorkflowsApi.getJob).mockReset(); });

  it.each([
    ['manual', 'Launched manually'],
    ['relaunch', 'Relaunched'],
    ['scheduled', 'Launched by a schedule'],
    ['workflow', 'Launched by a workflow'],
    ['webhook', 'Launched by a push'],
    ['callback', 'Launched by a provisioning callback'],
    ['x', 'Unknown'],
    ['', 'Unknown'],
    ['toString', 'Unknown'],
    ['constructor', 'Unknown'],
    ['__proto__', 'Unknown'],
  ])('says %s as "%s"', async (launchType, words) => {
    await show({ 'launch-type': launchType });
    expect(within(screen.getByTestId('job-launch')).getByText(words)).toBeInTheDocument();
    expect(ansibleWorkflowsApi.getJob).not.toHaveBeenCalled();
  });

  it('shows no launch line when the API does not report one', async () => {
    await show({});
    expect(screen.queryByTestId('job-launch')).not.toBeInTheDocument();
  });

  it('links to the workflow run the job belongs to', async () => {
    vi.mocked(ansibleWorkflowsApi.getJob).mockResolvedValue({
      data: { id: 'run-1', type: 'ansible-workflow-jobs', attributes: { name: 'release-train #1' }, relationships: { workflow: { data: { id: 'wf-1', type: 'ansible-workflows' } } } },
    });
    await show({ 'launch-type': 'workflow' }, 'run-1');
    const link = await within(screen.getByTestId('job-launch')).findByRole('link', { name: 'release-train #1' });
    expect(link).toHaveAttribute('href', '/app/acme/ansible/workflows?workflow=wf-1&run=run-1');
    expect(ansibleWorkflowsApi.getJob).toHaveBeenCalledWith('run-1');
  });

  it('names no run when its workflow cannot be read', async () => {
    vi.mocked(ansibleWorkflowsApi.getJob).mockRejectedValue(Object.assign(new Error('Forbidden'), { status: 403 }));
    await show({ 'launch-type': 'workflow' }, 'run-1');
    await waitFor(() => { expect(ansibleWorkflowsApi.getJob).toHaveBeenCalled(); });
    expect(within(screen.getByTestId('job-launch')).queryByRole('link')).not.toBeInTheDocument();
  });
});

describe('JobDetail published data (#1629, AC-14)', () => {
  const show = async (attributes: Record<string, unknown>) => {
    vi.mocked(ansibleJobsApi.getEvents).mockResolvedValue({ data: [] });
    vi.mocked(ansibleJobsApi.get).mockResolvedValue({ data: finishedJob(attributes) });
    renderPage();
    await userEvent.click(await screen.findByRole('tab', { name: /details/i }));
    await screen.findByText('Job ID');
  };
  const panel = () => screen.queryByRole('region', { name: 'Published by this job (set_stats)' });

  it('shows what the job published as formatted JSON', async () => {
    await show({ artifacts: { build: { id: 17 } }, 'artifacts-hidden': false, 'artifacts-dropped': false });
    expect(within(panel()!).getByRole('region', { name: 'Published data' }).textContent).toBe('{\n  "build": {\n    "id": 17\n  }\n}');
  });

  it('shows and copies numbers as the play wrote them', async () => {
    const user = userEvent.setup();
    const body = JSON.stringify({ data: finishedJob({ artifacts: 'HERE', 'artifacts-hidden': false, 'artifacts-dropped': false, 'hosts-ok': 3 }) })
      .replace('"HERE"', '{"big":9007199254740993,"list":[1.10,1e-7],"text":"9007199254740993"}');
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(body, { headers: { 'content-type': 'application/vnd.api+json, application/json' } }))));
    const { ansibleJobsApi: real } = await vi.importActual<typeof import('@/api/ansible')>('@/api/ansible');
    vi.mocked(ansibleJobsApi.getEvents).mockResolvedValue({ data: [] });
    vi.mocked(ansibleJobsApi.get).mockImplementation((id) => real.get(id));
    renderPage();
    await user.click(await screen.findByRole('tab', { name: /details/i }));
    const want = '{\n  "big": 9007199254740993,\n  "list": [\n    1.10,\n    1e-7\n  ],\n  "text": "9007199254740993"\n}';
    expect((await within(await screen.findByRole('region', { name: 'Published by this job (set_stats)' })).findByRole('region', { name: 'Published data' })).textContent).toBe(want);
    await user.click(within(panel()!).getByRole('button', { name: /copy/i }));
    expect(await navigator.clipboard.readText()).toBe(want);
    vi.unstubAllGlobals();
  });

  it('says that hidden data is not shown', async () => {
    await show({ artifacts: {}, 'artifacts-hidden': true, 'artifacts-dropped': false });
    expect(panel()).toHaveTextContent('This job published data that is not to be logged: its play marked it so, or it holds a secret value of the job. It is not shown here. In a workflow it can be passed to later nodes of this project.');
    expect(within(panel()!).queryByRole('region')).not.toBeInTheDocument();
  });

  it('says that a publication was not kept', async () => {
    await show({ artifacts: {}, 'artifacts-hidden': false, 'artifacts-dropped': true });
    expect(panel()).toHaveTextContent('The data this play published with set_stats was not kept and is not passed to later workflow nodes. The job\'s output says why.');
    expect(within(panel()!).queryByRole('region')).not.toBeInTheDocument();
  });

  it('says that part of a publication was not kept, beside the rest', async () => {
    await show({ artifacts: { build: 17 }, 'artifacts-hidden': false, 'artifacts-dropped': true });
    expect(panel()).toHaveTextContent('Part of the data this play published with set_stats was not kept and is not passed to later workflow nodes.');
    expect(within(panel()!).getByRole('region', { name: 'Published data' })).toHaveTextContent('"build": 17');
  });

  it.each([
    ['a job that published nothing', { artifacts: {}, 'artifacts-hidden': false, 'artifacts-dropped': false }],
    ['an API without the members', {}],
  ])('shows nothing for %s', async (_, attributes) => {
    await show(attributes);
    expect(panel()).not.toBeInTheDocument();
  });
});

it('shows the image pull reason while a job is running or returned to the pool', async () => {
  const reason = 'Waiting for image registry.example.test/team/runner:1: access refused';
  for (const status of ['running', 'pending']) {
    const resource = jobResource([]);
    vi.mocked(ansibleJobsApi.get).mockResolvedValue({
      data: { ...resource, attributes: { ...resource.attributes, status, placement: { 'image-pull': reason } } },
    });
    vi.mocked(ansibleJobsApi.getEvents).mockResolvedValue({ data: [] });
    const page = renderPage();
    expect(await screen.findByText(reason)).toBeVisible();
    page.unmount();
  }
});
