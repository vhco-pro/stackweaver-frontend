// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Wire-shape tests for the Ansible endpoints that read or answer a JSON:API document. The server
// refuses a flat body, so these pin the exact bytes the client puts on the wire rather than the
// arguments it was called with, and what the client makes of the answer.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import {
  ansibleAdHocApi,
  ansibleCredentialsApi,
  ansibleInventoriesApi,
  ansibleJobTemplatesApi,
  ansibleJobsApi,
  ansibleNotificationsApi,
  ansiblePlaybooksApi,
  ansibleSchedulesApi,
  ansibleWorkflowsApi,
} from './ansible';
import { getAnsibleCredentialFromJsonApi, getAnsibleInventoryFromJsonApi } from '../utils/ansible-jsonapi';
import { changedExtraVars, parseExtraVars } from '../components/ansible/launch-prompts';


interface Captured {
  url: string;
  method: string;
  /** The raw body, `undefined` when the request carried none. */
  rawBody: string | undefined;
}

const launchAnswer = { data: { id: 'job-1', type: 'ansible-jobs', attributes: { status: 'pending' } } };

// Stub fetch with a canned response (a JSON:API document by default) and return what the client sent.
function captureRequest(
  answer: unknown = launchAnswer,
  init: { status?: number; contentType?: string } = {},
): () => Captured {
  const contentType = init.contentType ?? 'application/json; charset=utf-8';
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(typeof answer === 'string' ? answer : JSON.stringify(answer), {
      status: init.status ?? 201,
      // The content type the API answers with; the client parses no other as JSON.
      headers: { 'Content-Type': contentType },
    }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return () => {
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    return {
      url,
      method: init.method ?? 'GET',
      rawBody: typeof init.body === 'string' ? init.body : undefined,
    };
  };
}

describe('ansibleJobTemplatesApi.create', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends the inventory change setting when supplied on create', async () => {
    const sent = captureRequest();

    await ansibleJobTemplatesApi.create('acme', {
      name: 'Configure new hosts',
      playbook_id: 'playbook-1',
      inventory_id: 'inventory-1',
      launch_on_inventory_change: true,
    });

    const request = sent();
    expect(request.method).toBe('POST');
    expect(request.url).toMatch(/\/organizations\/acme\/ansible\/job-templates$/);
    expect(JSON.parse(request.rawBody ?? 'null')).toMatchObject({
      data: { attributes: { 'launch-on-inventory-change': true } },
    });
  });
});

describe('ansibleJobTemplatesApi.launch', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sends the overrides as the attributes of an ansible-jobs document', async () => {
    const sent = captureRequest();

    await ansibleJobTemplatesApi.launch('tpl-1', {
      extra_vars: { app_version: '1.1.0' },
      limit: 'web:&production',
      tags: 'deploy,config',
      skip_tags: 'slow',
    });

    const request = sent();
    expect(request.method).toBe('POST');
    expect(request.url).toMatch(/\/ansible\/job-templates\/tpl-1\/launch$/);
    expect(JSON.parse(request.rawBody ?? 'null')).toEqual({
      data: {
        type: 'ansible-jobs',
        attributes: {
          'extra-vars': { app_version: '1.1.0' },
          limit: 'web:&production',
          tags: 'deploy,config',
          'skip-tags': 'slow',
        },
      },
    });
  });

  it('leaves an override that was not given out of the document', async () => {
    const sent = captureRequest();

    await ansibleJobTemplatesApi.launch('tpl-1', { limit: 'db' });

    expect(JSON.parse(sent().rawBody ?? 'null')).toEqual({
      data: { type: 'ansible-jobs', attributes: { limit: 'db' } },
    });
  });

  // An empty string is how a launch drops a value the template carries, so it must reach the
  // server as an empty string rather than be dropped as "not given".
  it('sends an override that was given as an empty string', async () => {
    const sent = captureRequest();

    await ansibleJobTemplatesApi.launch('tpl-1', { limit: '', tags: '', skip_tags: '' });

    expect(JSON.parse(sent().rawBody ?? 'null')).toEqual({
      data: { type: 'ansible-jobs', attributes: { limit: '', tags: '', 'skip-tags': '' } },
    });
  });

  it('sends no body when there are no overrides', async () => {
    const sent = captureRequest();

    await ansibleJobTemplatesApi.launch('tpl-1');

    expect(sent().rawBody).toBeUndefined();
  });
});

describe('Ansible extra vars on the wire', () => {
  const vars = '{"nested":{"values":[9007199254740993,1.0,0.1234567890123456789,1.230e-5,"9007199254740993",null,true]}}';
  const edited = vars.replace('[9007199254740993', '[9007199254740992');
  const document = (type: string, attributes: string) =>
    `{"data":{"type":"${type}","id":"one","attributes":${attributes}}}`;

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('keeps template prefill exact and sends only the edited launch value', async () => {
    captureRequest(document('ansible-job-templates', `{"extra-vars":${vars}}`));
    const template = await ansibleJobTemplatesApi.get('one');
    const stored = template.data.attributes?.['extra-vars'] as Record<string, unknown>;
    expect(JSON.stringify(stored)).toBe(vars);
    expect(changedExtraVars(stored, parseExtraVars(JSON.stringify(stored)))).toBeUndefined();

    const sent = captureRequest();
    await ansibleJobTemplatesApi.launch('one', { extra_vars: changedExtraVars(stored, parseExtraVars(edited)) });
    expect(sent().rawBody).toContain(`"extra-vars":${edited}`);
  });

  it('keeps the numbers on the job Details page without changing other job attributes', async () => {
    captureRequest(document('ansible-jobs', `{"extra-vars":${vars},"verbosity":1.0}`));
    const job = await ansibleJobsApi.get('one');
    expect(JSON.stringify(job.data.attributes?.['extra-vars'])).toBe(vars);
    expect(job.data.attributes?.verbosity).toBe(1);
  });

  it('keeps exact extra vars in the canceled job returned to the Details page', async () => {
    captureRequest(document('ansible-jobs', `{"status":"canceled","extra-vars":${vars},"verbosity":1.0}`));
    const job = await ansibleJobsApi.cancel('one');
    expect(job.data.attributes?.status).toBe('canceled');
    expect(JSON.stringify(job.data.attributes?.['extra-vars'])).toBe(vars);
    expect(job.data.attributes?.verbosity).toBe(1);
  });

  it('keeps extra vars exact in the template preview', async () => {
    captureRequest(`{"meta":{"effective-variables":{"entries":[{"source":"template-extra-vars","value":${vars}},{"source":"variable-set","value":1.0}]}}}`);
    const preview = await ansibleJobTemplatesApi.effectiveVariables('one');
    const entries = preview.meta?.['effective-variables']?.entries;
    expect(JSON.stringify(entries?.[0].value)).toBe(vars);
    expect(entries?.[1].value).toBe(1);
  });

  it('keeps stored schedule vars when a different launch value is edited', async () => {
    captureRequest(document('schedules', `{"config":{"extra_vars":${vars},"limit":"web","other":1.0}}`));
    const schedule = await ansibleSchedulesApi.get('one');
    const config = schedule.data.attributes?.config as Record<string, unknown>;
    expect(config.other).toBe(1);
    const sent = captureRequest();
    await ansibleSchedulesApi.update('one', { config: { ...config, limit: 'db' } });
    expect(sent().rawBody).toContain(`"extra_vars":${vars},"limit":"db","other":1`);
  });

  it('keeps an updated number when the query cache merges successive reads', async () => {
    const key = ['schedule', 'one'];
    const cache = new QueryClient();
    for (const fixture of [vars, vars.replace('1.0', '1.00')]) {
      captureRequest(document('schedules', `{"config":{"extra_vars":${fixture}}}`));
      cache.setQueryData(key, (await ansibleSchedulesApi.get('one')).data);
    }
    expect(JSON.stringify(cache.getQueryData(key))).toContain(`"extra_vars":${vars.replace('1.0', '1.00')}`);
  });

  it('sends workflow launch vars as exact JSON numbers', async () => {
    const sent = captureRequest();
    await ansibleWorkflowsApi.launch('one', parseExtraVars(vars));
    expect(sent().rawBody).toContain(`"extra-vars":${vars}`);
  });

  it.each([
    ['workflow', ansibleWorkflowsApi.update],
    ['node', ansibleWorkflowsApi.updateNode],
  ] as const)('leaves the %s variables in a JSON string', async (_, update) => {
    const sent = captureRequest();
    await update('one', { extra_vars: vars });
    expect(sent().rawBody).toContain(`"extra-vars":${JSON.stringify(vars)}`);
  });
});

describe('Ansible request documents', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const body = (c: Captured) => JSON.parse(c.rawBody ?? 'null') as unknown;

  it('updates a schedule with only the attributes given', async () => {
    const sent = captureRequest({ data: { id: 's-1', type: 'schedules', attributes: {} } }, { status: 200 });

    await ansibleSchedulesApi.update('s-1', { cron: '0 3 * * *' });

    const request = sent();
    expect(request.method).toBe('PATCH');
    expect(body(request)).toEqual({ data: { type: 'schedules', attributes: { 'cron-expression': '0 3 * * *' } } });
  });

  // #1112: a create sends only the selected type's target key, so neither an inventory_sync schedule
  // nor an existing type carries another type's key.
  it('creates an inventory_sync schedule with only inventory-id', async () => {
    const sent = captureRequest({ data: { id: 's-1', type: 'schedules', attributes: {} } });

    await ansibleSchedulesApi.create('acme', { name: 'refresh', type: 'inventory_sync', inventory_id: 'inv-1', job_template_id: 'tmpl-1', cron: '0 * * * *' });

    const attributes = (body(sent()) as { data: { attributes: Record<string, unknown> } }).data.attributes;
    expect(attributes['schedule-type']).toBe('inventory_sync');
    expect(attributes['inventory-id']).toBe('inv-1');
    for (const key of ['job-template-id', 'inventory-source-id', 'playbook-id', 'workflow-id']) {
      expect(attributes).not.toHaveProperty(key);
    }
  });

  it('creates a job template schedule with only job-template-id', async () => {
    const sent = captureRequest({ data: { id: 's-1', type: 'schedules', attributes: {} } });

    await ansibleSchedulesApi.create('acme', { name: 'nightly', type: 'job_template', job_template_id: 'tmpl-1', inventory_id: 'inv-1', cron: '0 2 * * *' });

    const attributes = (body(sent()) as { data: { attributes: Record<string, unknown> } }).data.attributes;
    expect(attributes['job-template-id']).toBe('tmpl-1');
    for (const key of ['inventory-id', 'inventory-source-id', 'playbook-id', 'workflow-id']) {
      expect(attributes).not.toHaveProperty(key);
    }
  });

  it.each([
    ['enable', ansibleSchedulesApi.enable],
    ['disable', ansibleSchedulesApi.disable],
    ['run-now', ansibleSchedulesApi.runNow],
  ] as const)('posts the %s action with no body and reads the schedule back', async (action, call) => {
    const schedule = { data: { id: 's-1', type: 'schedules', attributes: { status: 'enabled' } } };
    const sent = captureRequest(schedule, { status: 200 });

    const res = await call('s-1');

    const request = sent();
    expect(request.url).toMatch(new RegExp(`/ansible/schedules/s-1/actions/${action}$`));
    expect(request.rawBody).toBeUndefined();
    expect(res).toEqual(schedule);
  });

  // #1459: the API refuses the snake_case names.
  it('creates a VCS inventory with kebab-case VCS members', async () => {
    const sent = captureRequest({ data: { id: 'inv-1', type: 'ansible-inventories', attributes: {} } });

    await ansibleInventoriesApi.create('acme', {
      name: 'cloud', type: 'vcs', vcs_connection_id: 'conn-1', vcs_repository: 'acme/inventory', vcs_branch: 'main', inventory_path: 'hosts.yml',
    });

    expect(body(sent())).toEqual({
      data: {
        type: 'ansible-inventories',
        attributes: {
          name: 'cloud', description: '', 'inventory-type': 'vcs', variables: {},
          'vcs-repository': 'acme/inventory', 'vcs-branch': 'main', 'inventory-path': 'hosts.yml',
        },
        relationships: { 'vcs-connection': { data: { id: 'conn-1', type: 'vcs-connections' } } },
      },
    });
  });

  it.each([
    ['create', () => ansibleCredentialsApi.create('acme', { name: 'machine', type: 'ssh' })],
    ['update', () => ansibleCredentialsApi.update('cred-1', { name: 'machine' })],
  ])('sends ansible-credentials on %s', async (_operation, write) => {
    const sent = captureRequest();
    await write();
    expect(body(sent())).toMatchObject({ data: { type: 'ansible-credentials' } });
  });

  it('creates a notification template as a document', async () => {
    const sent = captureRequest({ data: { id: 'nt-1', type: 'ansible-notification-templates', attributes: {} } });

    await ansibleNotificationsApi.create('acme', {
      name: 'ops',
      notification_type: 'webhook',
      config: { url: 'https://hooks.example.com' },
      secret: 's3cret',
    });

    expect(body(sent())).toEqual({
      data: {
        type: 'ansible-notification-templates',
        attributes: {
          name: 'ops',
          'notification-type': 'webhook',
          config: { url: 'https://hooks.example.com' },
          secret: 's3cret',
        },
      },
    });
  });

  it('attaches a notification with its triggers and relationships', async () => {
    const sent = captureRequest({ data: { id: 'na-1', type: 'ansible-notification-attachments', attributes: {} } });

    await ansibleNotificationsApi.attach('acme', {
      notification_template_id: 'nt-1',
      job_template_id: 'jt-1',
      triggers: { started: true, success: false, failure: true },
    });

    expect(body(sent())).toEqual({
      data: {
        type: 'ansible-notification-attachments',
        attributes: { 'on-started': true, 'on-success': false, 'on-failure': true },
        relationships: {
          'notification-template': { data: { type: 'ansible-notification-templates', id: 'nt-1' } },
          'job-template': { data: { type: 'ansible-job-templates', id: 'jt-1' } },
        },
      },
    });
  });

  it('leaves the triggers not given to the server defaults and relates a workflow', async () => {
    const sent = captureRequest({ data: { id: 'na-1', type: 'ansible-notification-attachments', attributes: {} } });

    await ansibleNotificationsApi.attach('acme', { notification_template_id: 'nt-1', workflow_id: 'wf-1' });

    expect(body(sent())).toEqual({
      data: {
        type: 'ansible-notification-attachments',
        attributes: {},
        relationships: {
          'notification-template': { data: { type: 'ansible-notification-templates', id: 'nt-1' } },
          workflow: { data: { type: 'ansible-workflows', id: 'wf-1' } },
        },
      },
    });
  });

  it('attaches a credential by a resource identifier', async () => {
    const sent = captureRequest({ data: { id: 'cred-1', type: 'ansible-credentials', attributes: {} } });

    await ansibleJobTemplatesApi.attachCredential('jt-1', 'cred-1');

    const request = sent();
    expect(request.url).toMatch(/\/ansible\/job-templates\/jt-1\/credentials$/);
    expect(body(request)).toEqual({ data: { type: 'ansible-credentials', id: 'cred-1' } });
  });

  it('launches a workflow with its variables as a document', async () => {
    const sent = captureRequest();

    await ansibleWorkflowsApi.launch('wf-1', { env: 'prod' });

    expect(body(sent())).toEqual({
      data: { type: 'ansible-workflow-jobs', attributes: { 'extra-vars': { env: 'prod' } } },
    });
  });

  // An empty object is refused, so a launch without variables must carry no body at all.
  it('launches a workflow without variables with no body', async () => {
    const sent = captureRequest();

    await ansibleWorkflowsApi.launch('wf-1');

    expect(sent().rawBody).toBeUndefined();
  });

  it('bulk imports playbooks as a document and reads the playbooks and the outcome', async () => {
    const answer = {
      data: [{ id: 'pb-1', type: 'ansible-playbooks', attributes: { name: 'site', 'playbook-path': 'site.yml' } }],
      meta: { created: 1, skipped: 0, failed: 1, 'failed-rows': [{ path: 'bad.yml', error: 'path is required' }] },
    };
    const sent = captureRequest(answer, { status: 200 });

    const res = await ansiblePlaybooksApi.bulkImport('acme', {
      vcs_connection_id: 'vcs-1',
      repository: 'org/repo',
      branch: 'main',
      source_mode: 'cached',
      playbooks: [{ path: 'site.yml' }, { path: 'bad.yml' }],
    });

    expect(body(sent())).toEqual({
      data: {
        type: 'ansible-playbooks',
        attributes: {
          'vcs-connection-id': 'vcs-1',
          repository: 'org/repo',
          branch: 'main',
          'source-mode': 'cached',
          playbooks: [{ path: 'site.yml' }, { path: 'bad.yml' }],
        },
      },
    });
    expect(res).toEqual(answer);
  });

  it('finds or creates a playbook from a document', async () => {
    const sent = captureRequest({ data: { id: 'pb-1', type: 'ansible-playbooks', attributes: {} }, meta: { created: true } });

    await ansiblePlaybooksApi.findOrCreate('acme', {
      project_id: 'proj-1',
      vcs_connection_id: 'vcs-1',
      repository: 'org/repo',
      branch: 'main',
      path: 'site.yml',
    });

    expect(body(sent())).toEqual({
      data: {
        type: 'ansible-playbooks',
        attributes: {
          'project-id': 'proj-1',
          'vcs-connection-id': 'vcs-1',
          repository: 'org/repo',
          branch: 'main',
          path: 'site.yml',
        },
      },
    });
  });

  it('reads the job output as plain text', async () => {
    const sent = captureRequest('PLAY [all] ***\nok: [web1]\n', { status: 200, contentType: 'text/plain; charset=utf-8' });

    const output = await ansibleJobsApi.getOutput('job-1');

    expect(sent().url).toMatch(/\/ansible\/jobs\/job-1\/output$/);
    expect(output).toBe('PLAY [all] ***\nok: [web1]\n');
  });
});

// #914: a template's or a playbook's recent jobs are narrowed by the server, across every page of
// the organization's jobs, not filtered from the first page in the browser.
describe('ansibleJobsApi.listByOrganization filters', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('asks for one template\'s jobs, one page of ten', async () => {
    const sent = captureRequest({ data: [] }, { status: 200 });
    await ansibleJobsApi.listByOrganization('acme', { page: 1, pageSize: 10 }, { jobTemplateId: 'tpl-1' });
    const url = new URL(sent().url, 'http://localhost');
    expect(url.pathname).toMatch(/\/organizations\/acme\/ansible\/jobs$/);
    expect(url.searchParams.get('filter[job-template-id]')).toBe('tpl-1');
    expect(url.searchParams.get('filter[playbook-id]')).toBeNull();
    expect(url.searchParams.get('page[size]')).toBe('10');
  });

  it('asks for one playbook\'s jobs', async () => {
    const sent = captureRequest({ data: [] }, { status: 200 });
    await ansibleJobsApi.listByOrganization('acme', undefined, { playbookId: 'pb-1' });
    const url = new URL(sent().url, 'http://localhost');
    expect(url.searchParams.get('filter[playbook-id]')).toBe('pb-1');
    expect(url.searchParams.get('filter[job-template-id]')).toBeNull();
  });
});

describe('ansibleCredentialsApi project', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([
    ['null for an organization-wide credential', null, { project: { data: null } }],
    ['a project', 'prj-1', { project: { data: { id: 'prj-1', type: 'projects' } } }],
    ['nothing when the caller names none', undefined, undefined],
  ])('sends %s', async (_, projectId, relationships) => {
    const relationshipsOf = (rawBody?: string) => (JSON.parse(rawBody ?? '{}') as { data: { relationships?: unknown } }).data.relationships;
    let sent = captureRequest();
    await ansibleCredentialsApi.create('acme', { name: 'key', type: 'ssh', project_id: projectId });
    expect(relationshipsOf(sent().rawBody)).toEqual(relationships);
    sent = captureRequest();
    await ansibleCredentialsApi.update('cred-1', { name: 'key', project_id: projectId });
    expect(relationshipsOf(sent().rawBody)).toEqual(relationships);
  });
});

describe('ansibleCredentialsApi with an Azure subscription ID', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const attributesOf = (sent: Captured) =>
    (JSON.parse(sent.rawBody ?? '{}') as { data: { attributes: Record<string, unknown> } }).data.attributes;

  it('sends it when a credential is created', async () => {
    const sent = captureRequest();
    await ansibleCredentialsApi.create('acme', { name: 'az', type: 'azure', azure_subscription_id: ' sub-1 ' });
    expect(attributesOf(sent())['azure-subscription-id']).toBe('sub-1');
  });

  it('leaves out one typed before the credential type was changed', async () => {
    const sent = captureRequest();
    await ansibleCredentialsApi.create('acme', { name: 'key', type: 'ssh', azure_subscription_id: 'sub-1' });
    expect(attributesOf(sent())['azure-subscription-id']).toBe('');
  });

  it('sends an empty value on update, which clears it, and nothing when it is not given', async () => {
    let sent = captureRequest();
    await ansibleCredentialsApi.update('cred-1', { name: 'az', azure_subscription_id: '' });
    expect(attributesOf(sent())['azure-subscription-id']).toBe('');
    sent = captureRequest();
    await ansibleCredentialsApi.update('cred-1', { name: 'az' });
    expect(attributesOf(sent())).not.toHaveProperty('azure-subscription-id');
  });
});

describe('ansibleCredentialsApi with a vault ID', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const attributesOf = (sent: Captured) =>
    (JSON.parse(sent.rawBody ?? '{}') as { data: { attributes: Record<string, unknown> } }).data.attributes;

  it('sends the one of a vault credential', async () => {
    const sent = captureRequest();
    await ansibleCredentialsApi.create('acme', { name: 'prod', type: 'vault', vault_id: 'prod' });
    expect(attributesOf(sent())['vault-id']).toBe('prod');
  });

  it.each([
    ['an empty field', { type: 'vault', vault_id: '' }],
    ['a field nobody filled', { type: 'vault' }],
    ['one typed before the credential type was changed', { type: 'ssh', vault_id: 'prod' }],
  ] as const)('sends no member for %s', async (_, input) => {
    const sent = captureRequest();
    await ansibleCredentialsApi.create('acme', { name: 'key', ...input });
    expect(attributesOf(sent())).not.toHaveProperty('vault-id');
  });

  it('maps the stored one, empty when the credential has none', () => {
    const read = (attributes: Record<string, unknown>) =>
      getAnsibleCredentialFromJsonApi({ id: 'cred-1', type: 'ansible-credentials', attributes }).vault_id;
    expect(read({ 'vault-id': 'prod' })).toBe('prod');
    expect(read({ 'vault-id': '' })).toBe('');
  });
});

// #1400, AC-08.
describe('ansibleAdHocApi.runCommand', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([
    [{}, {}],
    [{ check_mode: false, diff_mode: false }, {}],
    [{ check_mode: true }, { 'check-mode': true }],
    [{ diff_mode: true }, { 'diff-mode': true }],
  ])('given %o sends the modes %o', async (modes, expected) => {
    const sent = captureRequest();
    await ansibleAdHocApi.runCommand('inv-1', { module: 'ping', ...modes });
    const body = JSON.parse(sent().rawBody ?? '') as { data: { type: string; attributes: Record<string, unknown> } };
    expect(body.data.type).toBe('ansible-jobs');
    const { 'check-mode': check, 'diff-mode': diff } = body.data.attributes;
    expect({ ...(check === undefined ? {} : { 'check-mode': check }), ...(diff === undefined ? {} : { 'diff-mode': diff }) }).toEqual(expected);
  });
});


describe('Ansible inventory repository update', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends the variables with every digit of a number', async () => {
    const sent = captureRequest();
    await ansibleInventoriesApi.update('inv-1', { variables: parseExtraVars('{"account":9007199254740993}') });
    expect(sent().rawBody).toBe('{"data":{"type":"ansible-inventories","attributes":{"variables":{"account":9007199254740993}}}}');
  });

  it('reads the variables as text with every digit of a number', async () => {
    captureRequest('{"data":{"id":"inv-1","type":"ansible-inventories","attributes":{"variables":{"account":9007199254740993}}}}', { status: 200 });
    const { data } = await ansibleInventoriesApi.get('inv-1');
    expect(getAnsibleInventoryFromJsonApi(data).variables_text).toBe('{\n  "account": 9007199254740993\n}');
  });

  it('sends the selected repository identity and connection', async () => {
    const sent = captureRequest();
    const id = '7f02dd6a-33ee-441f-8fd5-d76da526be32';

    await ansibleInventoriesApi.update('inv-1', {
      vcs_connection_id: 'conn-2',
      vcs_repository: 'project/infra',
      vcs_repository_id: id,
      vcs_branch: 'main',
      inventory_path: 'hosts.yml',
    });

    expect(JSON.parse(sent().rawBody ?? 'null')).toEqual({
      data: {
        type: 'ansible-inventories',
        attributes: {
          'vcs-repository': 'project/infra',
          'vcs-repository-id': id,
          'vcs-branch': 'main',
          'inventory-path': 'hosts.yml',
        },
        relationships: { 'vcs-connection': { data: { id: 'conn-2', type: 'vcs-connections' } } },
      },
    });
  });
});
