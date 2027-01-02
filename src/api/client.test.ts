// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Wire-shape tests for the two write calls whose endpoints accept a JSON:API document and
// nothing else: organization create and run create. Both reject a body without `data`, and run
// create also rejects any top-level key beside it, so these pin the exact bytes the client puts
// on the wire rather than the arguments it was called with.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  stateVersionsApi,
  accountApi,
  activitiesApi,
  agentTokensApi,
  changeRequestsApi,
  dashboardApi,
  hostedCapacityApi,
  notificationsApi,
  oidcConfigApi,
  organizationInvitationsApi,
  organizationMembershipsApi,
  organizationsApi,
  preparationApi,
  registryApi,
  registryStorageApi,
  registryProvidersApi,
  runnersApi,
  runsApi,
  offersRunCreateAttribute,
  settingsApi,
  teamsApi,
  tokensApi,
  adminUsersApi,
  adminOrganizationsApi,
  platformSettingsApi,
  projectsApi,
  twoFactorApi,
  variablesApi,
  variableSetsApi,
  vcsConnectionsApi,
  workspacesApi,
  type RunIntent,
} from './client';
import { gitCredentialsApi } from './gitCredentials';
import { refusalsAt, refusedAttribute } from '@/lib/attributeRefusal';
import { onAuthenticationRequired } from '@/lib/zitadel';


interface Captured {
  url: string;
  method: string;
  body: Record<string, unknown>;
}

// Stub fetch with one canned JSON:API response and return what the client sent.
function captureRequest(responseBody: unknown): () => Captured {
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(JSON.stringify(responseBody), {
      status: 201,
      // The content type the API answers with; the client parses no other.
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return () => {
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    return {
      url,
      method: init.method ?? 'GET',
      body: JSON.parse(init.body as string) as Record<string, unknown>,
    };
  };
}

// Stub fetch with one canned error response.
function stubErrorResponse(status: number, body: string, contentType = 'application/json; charset=utf-8'): void {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(new Response(body, { status, headers: { 'Content-Type': contentType } })),
  );
}

describe('JSON:API attribute readers', () => {
  afterEach(() => vi.unstubAllGlobals());

  const tokenAttributes = { 'created-at': '2026-12-01', 'expired-at': '2026-12-02' };

  it.each([
    ['organization', () => organizationsApi.getToken('acme'), { data: { id: 'token-1', attributes: tokenAttributes } },
      { id: 'token-1', token: undefined, created_at: '2026-12-01', expired_at: '2026-12-02' }],
    ['team', () => teamsApi.getToken('team-1'), { data: { id: 'token-1', attributes: tokenAttributes } },
      { id: 'token-1', token: undefined, created_at: '2026-12-01', expired_at: '2026-12-02' }],
    ['agent', () => agentTokensApi.list('pool-1'), { data: [{ id: 'token-1', attributes: { ...tokenAttributes, description: 'Runner' } }] },
      [{ id: 'token-1', token: undefined, description: 'Runner', created_at: '2026-12-01', expired_at: '2026-12-02' }]],
  ] as const)('maps %s token timestamps and an omitted token', async (_name, read, response, expected) => {
    captureRequest(response);
    await expect(read()).resolves.toMatchObject(expected);
  });

  it('reads notification attributes and keeps disabled notifications disabled', async () => {
    captureRequest({ data: [{ id: 'notification-1', attributes: {
      name: 'Run status', 'destination-type': 'email', 'email-addresses': ['ops@example.test'],
      enabled: false, triggers: ['run:completed'],
    } }] });
    await expect(notificationsApi.list('workspaces', 'ws-1')).resolves.toMatchObject([{
      id: 'notification-1', name: 'Run status', destination_type: 'email',
      email_addresses: ['ops@example.test'], enabled: false, triggers: ['run:completed'],
    }]);
  });

  it('reads the hosted pool and its queue reason', async () => {
    captureRequest({ data: { attributes: { 'pool-id': 'pool-1', 'placement-group': 'eu', queued: 3, 'queue-reason': 'capacity' } } });
    await expect(hostedCapacityApi.get('acme')).resolves.toMatchObject({
      pool_id: 'pool-1', placement_group: 'eu', queued: 3, queue_reason: 'capacity',
    });
  });

  it('reads runner status and uses the registration time when creation time is absent', async () => {
    captureRequest({ data: { id: 'runner-1', attributes: { name: 'Runner', status: 'online', 'registered-at': '2026-12-01' } } });
    await expect(runnersApi.get('runner-1')).resolves.toMatchObject({
      id: 'runner-1', name: 'Runner', status: 'online', created_at: '2026-12-01', last_heartbeat_at: null,
    });
  });

  it('reads the change request and its workspace relationship', async () => {
    captureRequest({ data: [{ id: 'change-1', attributes: {
      subject: 'Update capacity', 'workspace-name': 'Production', 'archived-at': null,
    }, relationships: { workspace: { data: { id: 'ws-1', type: 'workspaces' } } } }] });
    await expect(changeRequestsApi.listByOrg('acme')).resolves.toMatchObject([{
      id: 'change-1', subject: 'Update capacity', workspace_id: 'ws-1', workspace_name: 'Production', archived_at: null,
    }]);
  });

  it('reads a workspace run from included resources and preserves false flags', async () => {
    captureRequest({
      data: [{
        id: 'ws-1', type: 'workspaces', attributes: { name: 'Production' },
        relationships: { 'current-run': { data: { id: 'run-1', type: 'runs' } } },
      }],
      included: [{ id: 'run-1', type: 'runs', attributes: {
        status: 'planned', operation: 'plan', 'plan-only': true, 'has-changes': false, 'created-at': '2026-12-01',
      } }],
    });
    await expect(workspacesApi.list('acme', 1)).resolves.toMatchObject({
      data: [{ latest_run: { id: 'run-1', status: 'planned', operation: 'plan', plan_only: true, has_changes: false, created_at: '2026-12-01' } }],
    });
  });

  it('reads provider-specific identity configuration attributes', async () => {
    const connections = [
      { type: 'azure-oidc-configurations', attributes: { 'client-id': 'client-1', 'subscription-id': 'sub-1', 'tenant-id': 'tenant-1' } },
      { type: 'aws-oidc-configurations', attributes: { 'role-arn': 'arn:aws:iam::123456789012:role/runner' } },
      { type: 'gcp-oidc-configurations', attributes: { 'project-number': '12345', 'service-account-email': 'runner@example.test' } },
      { type: 'vault-oidc-configurations', attributes: { address: 'https://vault.example.test', role: 'runner', 'auth-path': 'jwt' } },
    ];
    captureRequest({ data: connections.map((connection, index) => ({ id: String(index), ...connection })) });
    await expect(oidcConfigApi.list('acme')).resolves.toMatchObject([
      { provider: 'azure', client_id: 'client-1', subscription_id: 'sub-1', tenant_id: 'tenant-1' },
      { provider: 'aws', role_arn: 'arn:aws:iam::123456789012:role/runner' },
      { provider: 'gcp', project_number: '12345', service_account_email: 'runner@example.test' },
      { provider: 'vault', address: 'https://vault.example.test', role: 'runner', auth_path: 'jwt' },
    ]);
  });

  it('reads workspace variables and preserves false, empty and absent values', async () => {
    captureRequest({ data: [{ id: 'var-1', attributes: { key: 'REGION', value: '', category: 'env', hcl: false, sensitive: true } }] });
    await expect(variablesApi.list('ws-1')).resolves.toMatchObject([{
      id: 'var-1', workspace_id: 'ws-1', key: 'REGION', value: '', category: 'env', hcl: false, sensitive: true,
    }]);
  });

  it('reads dashboard attributes as the statistics object', async () => {
    captureRequest({ data: { attributes: { terraform_workspaces: 2 } } });
    await expect(dashboardApi.getStats()).resolves.toEqual({ data: { terraform_workspaces: 2 } });
  });

  it('reads project and workspace tag bindings with an empty value', async () => {
    const body = { data: [{ id: 'tag-1', attributes: { key: 'environment', value: '' } }] };
    const expected = [{ key: 'environment', value: '' }];
    captureRequest(body);
    await expect(projectsApi.getTags('project-1')).resolves.toEqual(expected);
    captureRequest(body);
    await expect(workspacesApi.getTags('ws-1')).resolves.toEqual(expected);
  });

  it('reads project names for the variable set owner picker', async () => {
    captureRequest({ data: [{ id: 'project-1', attributes: { name: 'Platform' } }] });
    await expect(projectsApi.listVariableSetOwners('acme')).resolves.toEqual([{ id: 'project-1', name: 'Platform' }]);
  });

  it('reads the update time for a variable set inherited by a job template', async () => {
    captureRequest({ data: [{ id: 'varset-1', attributes: { name: 'Regional', 'updated-at': '2026-12-01' } }] });
    await expect(variableSetsApi.listByJobTemplate('template-1')).resolves.toMatchObject([
      { id: 'varset-1', name: 'Regional', updated_at: '2026-12-01' },
    ]);
  });

  it('reads invitation attributes', async () => {
    captureRequest({ data: [{ id: 'invite-1', attributes: { 'organization-name': 'acme', 'created-at': '2026-12-01' } }] });
    await expect(organizationInvitationsApi.list()).resolves.toEqual([
      { id: 'invite-1', organizationName: 'acme', createdAt: '2026-12-01' },
    ]);
  });

  it('reads membership attributes and joins included users on team and organization responses', async () => {
    const membership = {
      id: 'membership-1', type: 'organization-memberships',
      attributes: { role: 'member', status: 'invited', 'created-at': '2026-12-01' },
      relationships: { user: { data: { id: 'user-1', type: 'users' } } },
    };
    const user = { id: 'user-1', type: 'users', attributes: { email: 'member@example.test', name: 'Member' } };
    const expected = { id: 'membership-1', role: 'member', created_at: '2026-12-01' };
    const expectedUser = { id: 'user-1', email: 'member@example.test', name: 'Member' };

    captureRequest({ data: membership });
    await expect(organizationMembershipsApi.create('acme', { email: expectedUser.email })).resolves.toMatchObject(expected);
    captureRequest({ data: membership, included: [user] });
    await expect(organizationMembershipsApi.get(membership.id)).resolves.toMatchObject({ ...expected, status: 'invited', user: expectedUser });
    captureRequest({ data: membership, included: [user] });
    await expect(organizationMembershipsApi.update(membership.id, { role: 'member' })).resolves.toMatchObject({ ...expected, status: 'invited', user: expectedUser });

    captureRequest({ data: { id: 'team-1', type: 'teams', attributes: {} }, included: [membership, user] });
    await expect(teamsApi.listMembers('team-1')).resolves.toMatchObject({ data: [{ ...expected, user: expectedUser }], withoutMembership: [] });
    captureRequest({ data: { id: 'team-1', attributes: { name: 'Platform' } }, included: [membership, user] });
    await expect(teamsApi.get('team-1', true)).resolves.toMatchObject({
      'organization-memberships': [{ ...expected, user: expectedUser }],
    });
  });

  it('reads preparation settings, status and tool attributes', async () => {
    captureRequest({ data: { attributes: { tool: 'cdktf', 'resolved-command': 'synth' } } });
    await expect(preparationApi.settings('ws-1')).resolves.toMatchObject({ tool: 'cdktf', resolvedCommand: 'synth' });
    captureRequest({ data: { id: 'prep-1', attributes: { status: 'completed', 'output-withheld': true } } });
    await expect(preparationApi.get('prep-1')).resolves.toMatchObject({ id: 'prep-1', status: 'completed', outputWithheld: true });
    captureRequest({ data: [{ id: 'cdktf', attributes: { name: 'CDKTF', 'needs-own-settings': true } }] });
    await expect(preparationApi.tools()).resolves.toEqual([{ id: 'cdktf', name: 'CDKTF', needsOwnSettings: true }]);
  });
});

it('keeps which attribute an error is about', async () => {
  stubErrorResponse(422, JSON.stringify({ errors: [{ status: '422', detail: 'refused', source: { pointer: '/data/attributes/ansible-image-collections/1' } }] }));
  await expect(projectsApi.get('acme', 'platform')).rejects.toMatchObject({ message: 'refused', status: 422, pointer: '/data/attributes/ansible-image-collections/1' });
  vi.unstubAllGlobals();
});

const organizationResponse = {
  data: { id: 'acme', type: 'organizations', attributes: { name: 'acme', 'external-id': 'org-1' } },
};
const runResponse = { data: { id: 'run-1', type: 'runs', attributes: { status: 'pending' } } };

describe('run request cancellation and deadlines', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('keeps the JSON request deadline active while the body is read without a caller signal', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn((_url: string, init: RequestInit) => {
      const response = new Response(JSON.stringify(runResponse), {
        headers: { 'Content-Type': 'application/json' },
      });
      vi.spyOn(response, 'text').mockImplementation(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
        expect(init.signal?.aborted).toBe(true);
        return JSON.stringify(runResponse);
      });
      return Promise.resolve(response);
    });
    vi.stubGlobal('fetch', fetchMock);
    await expect(runsApi.get('run-1')).resolves.toEqual(runResponse);
  });

  it('returns the caller abort reason without retrying an in-flight request', async () => {
    vi.useFakeTimers();
    const caller = new AbortController();
    const reason = new DOMException('Run changed', 'AbortError');
    const fetchMock = vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_, reject) => {
      init.signal?.addEventListener('abort', () => { reject(reason); }, { once: true });
    }));
    vi.stubGlobal('fetch', fetchMock);
    const result = runsApi.get('run-1', caller.signal).catch((error: unknown) => error);
    caller.abort(reason);
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(0);
    await expect(result).resolves.toBe(reason);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not send another request if the caller aborts during retry backoff', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const caller = new AbortController();
    const reason = new DOMException('Run changed', 'AbortError');
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Network unavailable'));
    vi.stubGlobal('fetch', fetchMock);
    const rejection = expect(runsApi.get('run-1', caller.signal)).rejects.toBe(reason);
    await vi.advanceTimersByTimeAsync(0);
    caller.abort(reason);
    await vi.runAllTimersAsync();
    await rejection;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('ends a stalled apply log body read after 20 seconds', async () => {
    vi.useFakeTimers();
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(ms => {
      const controller = new AbortController();
      setTimeout(() => { controller.abort(new DOMException('Log read timed out', 'TimeoutError')); }, ms);
      return controller.signal;
    });
    vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => {
      const response = new Response('apply log');
      vi.spyOn(response, 'arrayBuffer').mockImplementation(() => new Promise((_, reject) => {
        init.signal?.addEventListener('abort', () => {
          const reason: unknown = init.signal?.reason;
          reject(reason instanceof DOMException ? reason : new Error('Missing log abort reason'));
        }, { once: true });
      }));
      return Promise.resolve(response);
    }));
    const caller = new AbortController();
    let completed = false;
    const result = runsApi.getApplyLogs('run-1', { signal: caller.signal })
      .catch((error: unknown) => error)
      .finally(() => { completed = true; });
    await vi.advanceTimersByTimeAsync(19_999);
    expect(completed).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(completed).toBe(true);
    await expect(result).resolves.toMatchObject({ name: 'TimeoutError' });
  });
});

// The API has one error contract, the JSON:API error document, and the client reads that and
// nothing else. A flat {"error": "..."} body has no producer on any route this client calls, so
// it is treated like any other body the client does not understand: the status fallback.
describe('error messages', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('takes the message from errors[0].detail and carries the status', async () => {
    stubErrorResponse(
      400,
      JSON.stringify({
        errors: [{ status: '400', title: 'Bad Request', detail: 'invalid cron expression: expected exactly 5 fields, found 4: [* * * *]' }],
      }),
    );

    const failure: unknown = await organizationsApi.create({ name: 'acme' }).catch((err: unknown) => err);

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe('invalid cron expression: expected exactly 5 fields, found 4: [* * * *]');
    expect((failure as Error & { status?: number }).status).toBe(400);
  });

  it('carries the attribute the error points at, which a form shows the message at', async () => {
    const refusedBy = async (error: Record<string, unknown>) => {
      stubErrorResponse(422, JSON.stringify({ errors: [{ status: '422', detail: 'refused', ...error }] }));
      return refusedAttribute(await organizationsApi.create({ name: 'acme' }).catch((err: unknown) => err));
    };
    expect(await refusedBy({ source: { pointer: '/data/attributes/ssh-port' } })).toBe('ssh-port');
    expect(await refusedBy({ source: { pointer: '/data/relationships/project' } })).toBeUndefined();
    expect(await refusedBy({})).toBeUndefined();
  });

  it('splits a refusal into the message of each field and a summary of what belongs to none', async () => {
    const refusedBy = async (errors: Record<string, unknown>[]) => {
      stubErrorResponse(400, JSON.stringify({ errors }));
      const failure: unknown = await organizationsApi.create({ name: 'acme' }).catch((err: unknown) => err);
      return refusalsAt(failure, { limit: 'limit', 'extra-vars': 'variables' }, 'Failed');
    };
    const at = (attribute: string, detail: string) => ({ status: '400', detail, source: { pointer: `/data/attributes/${attribute}` } });
    expect(await refusedBy([at('extra-vars', 'no variables'), at('limit', 'no limit')]))
      .toEqual({ fields: { variables: 'no variables', limit: 'no limit' } });
    expect(await refusedBy([at('limit', 'no limit'), at('limit', 'nor a file')]))
      .toEqual({ fields: { limit: 'no limit; nor a file' } });
    // A member the form does not show, and an error about no member, go to the summary.
    expect(await refusedBy([at('limit', 'no limit'), at('forks', 'no forks'), { status: '400', title: 'Bad Request' }]))
      .toEqual({ fields: { limit: 'no limit' }, summary: 'no forks; Bad Request' });
    expect(await refusedBy([])).toEqual({ fields: {}, summary: 'HTTP error! status: 400' });
    expect(refusalsAt('gone', { limit: 'limit' }, 'Failed')).toEqual({ fields: {}, summary: 'Failed' });
  });

  it('does not read a flat error key: the message is the status fallback', async () => {
    stubErrorResponse(500, JSON.stringify({ error: 'x' }));

    await expect(organizationsApi.create({ name: 'acme' })).rejects.toThrow('HTTP error! status: 500');
  });

  it('does not read a flat error key on a 401 either', async () => {
    stubErrorResponse(401, JSON.stringify({ error: 'x' }));

    const failure: unknown = await organizationsApi.create({ name: 'acme' }).catch((err: unknown) => err);

    expect((failure as Error).message).toBe('Unauthorized');
    expect((failure as Error & { status?: number }).status).toBe(401);
  });

  it('falls back to the status for a body that is not JSON', async () => {
    stubErrorResponse(502, '<html>Bad Gateway</html>', 'text/html');

    await expect(organizationsApi.create({ name: 'acme' })).rejects.toThrow('HTTP error! status: 502');
  });

  it('applies the same rule to the multipart uploads', async () => {
    const file = new File(['x'], 'module.tar.gz');

    stubErrorResponse(500, JSON.stringify({ error: 'x' }));
    await expect(registryApi.modules.publishVersion('acme', 'vpc', 'aws', '1.0.0', file)).rejects.toThrow(
      'HTTP error! status: 500',
    );

    stubErrorResponse(500, JSON.stringify({ error: 'x' }));
    await expect(
      registryApi.providers.publishPlatform('acme', 'private', 'acme', 'widget', '1.0.0', 'linux', 'amd64', file, {
        keyId: '1234ABCD1234ABCD',
        shasums: new File([], 'SHA256SUMS'),
        signature: new File([], 'SHA256SUMS.sig'),
        protocols: '5.0',
      }),
    ).rejects.toThrow('HTTP error! status: 500');

    stubErrorResponse(413, JSON.stringify({ errors: [{ status: '413', title: 'Request Entity Too Large', detail: 'request body too large' }] }));
    await expect(registryApi.modules.publishVersion('acme', 'vpc', 'aws', '1.0.0', file)).rejects.toThrow(
      'request body too large',
    );

    stubErrorResponse(404, JSON.stringify({ errors: [{ status: '404', title: 'Not Found' }] }));
    await expect(registryApi.modules.publishVersion('acme', 'vpc', 'aws', '1.0.0', file)).rejects.toThrow('Not Found');
  });

  // jsonapi.WriteErrorNoDetail sends a title and no detail (#856): the toast then names the error
  // ("Launcher not found") instead of a status code.
  it('falls back to errors[0].title when there is no detail, and keeps the status', async () => {
    stubErrorResponse(404, JSON.stringify({ errors: [{ status: '404', title: 'Launcher not found' }] }));

    const failure: unknown = await runnersApi.delete('r-1').catch((err: unknown) => err);

    expect((failure as Error).message).toBe('Launcher not found');
    expect((failure as Error & { status?: number }).status).toBe(404);
  });

  it('prefers the detail over the title', async () => {
    stubErrorResponse(404, JSON.stringify({ errors: [{ status: '404', title: 'Not Found', detail: 'Agent pool not found' }] }));

    await expect(organizationsApi.create({ name: 'acme' })).rejects.toThrow('Agent pool not found');
  });
});

describe('organizationsApi.create', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sends a JSON:API document with data as the only top-level key', async () => {
    const sent = captureRequest(organizationResponse);

    const org = await organizationsApi.create({ name: 'acme', description: 'Platform team' });

    const request = sent();
    expect(request.method).toBe('POST');
    expect(request.url).toMatch(/\/organizations$/);
    expect(Object.keys(request.body)).toEqual(['data']);
    expect(request.body).toEqual({
      data: {
        type: 'organizations',
        attributes: { name: 'acme', description: 'Platform team', 'cost-estimation-enabled': false },
      },
    });
    expect(org.name).toBe('acme');
  });

  // The create form has no cost-estimation control. The value is sent rather than left to the
  // server's default for an absent attribute, so what the form creates does not move if that
  // default does: a new organization starts with cost estimation off.
  it('omits the description attribute when there is none, and always sends cost estimation off', async () => {
    const sent = captureRequest(organizationResponse);

    await organizationsApi.create({ name: 'acme' });

    expect(sent().body).toEqual({
      data: { type: 'organizations', attributes: { name: 'acme', 'cost-estimation-enabled': false } },
    });
  });
});

describe('workspacesApi.get', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const workspaceResponse = (attributes: Record<string, unknown>) => ({
    data: { id: 'ws-abc', type: 'workspaces', attributes: { name: 'network', ...attributes } },
  });

  // The new-run dialog disables its Destroy choice from this field, so a workspace whose
  // setting is off must not read as "allowed" because the attribute was never mapped.
  it.each([
    { sent: false, want: false },
    { sent: true, want: true },
  ])('maps allow-destroy-plan $sent to allow_destroy_plan', async ({ sent, want }) => {
    captureRequest(workspaceResponse({ 'allow-destroy-plan': sent, 'auto-apply': true }));

    const ws = await workspacesApi.get('acme', 'network');

    expect(ws.allow_destroy_plan).toBe(want);
    expect(ws.auto_apply).toBe(true);
  });

  it('leaves allow_destroy_plan undefined when the API does not send the attribute', async () => {
    captureRequest(workspaceResponse({}));

    const ws = await workspacesApi.get('acme', 'network');

    expect(ws.allow_destroy_plan).toBeUndefined();
    expect(ws.auto_apply_policy).toBeUndefined();
    expect(ws.plan_expiry_hours).toBeUndefined();
  });

  it('reads and writes run-trigger auto-apply', async () => {
    const sent = captureRequest(workspaceResponse({ 'auto-apply-run-trigger': true }));
    const workspace = await workspacesApi.update('acme', 'network', { auto_apply_run_trigger: false });
    expect(sent().body).toEqual({ data: { type: 'workspaces', attributes: { 'auto-apply-run-trigger': false } } });
    expect(workspace.auto_apply_run_trigger).toBe(true);
  });

  it('round-trips an auto-apply policy and a zero confirmation window', async () => {
    const sent = captureRequest(workspaceResponse({ 'auto-apply-policy': 'creates-only', 'plan-expiry-hours': 0 }));
    const workspace = await workspacesApi.update('acme', 'network', { auto_apply_policy: 'creates-only', plan_expiry_hours: 0 });
    expect(sent().body).toEqual({ data: { type: 'workspaces', attributes: { 'auto-apply-policy': 'creates-only', 'plan-expiry-hours': 0 } } });
    expect(workspace.auto_apply_policy).toBe('creates-only');
    expect(workspace.plan_expiry_hours).toBe(0);
  });
});

// The create and edit workspace dialogs send the "Allow destroy plans" checkbox through these two
// calls. The attribute is go-tfe's name for it, and false has to reach the wire as false: a
// client that dropped a falsy value would create a workspace with the setting on.
describe('workspacesApi.create and update: allow-destroy-plan', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const workspaceResponse = {
    data: { id: 'ws-abc', type: 'workspaces', attributes: { name: 'network' } },
  };
  const attributesOf = (body: Record<string, unknown>) =>
    (body.data as { attributes: Record<string, unknown> }).attributes;

  it.each([false, true])('create sends allow-destroy-plan %s', async (value) => {
    const sent = captureRequest(workspaceResponse);

    await workspacesApi.create('acme', { name: 'network', allow_destroy_plan: value });

    const request = sent();
    expect(request.method).toBe('POST');
    expect(request.url).toMatch(/\/organizations\/acme\/workspaces$/);
    expect(attributesOf(request.body)['allow-destroy-plan']).toBe(value);
  });

  it.each([false, true])('update sends allow-destroy-plan %s', async (value) => {
    const sent = captureRequest(workspaceResponse);

    await workspacesApi.update('acme', 'network', { allow_destroy_plan: value });

    const request = sent();
    expect(request.method).toBe('PATCH');
    expect(request.url).toMatch(/\/organizations\/acme\/workspaces\/network$/);
    expect(attributesOf(request.body)).toEqual({ 'allow-destroy-plan': value });
  });

  it('update leaves the attribute out when it is not given, so the setting is left alone', async () => {
    const sent = captureRequest(workspaceResponse);

    await workspacesApi.update('acme', 'network', { description: 'core network' });

    expect(attributesOf(sent().body)).toEqual({ description: 'core network' });
  });
});

// TFE setting-overwrites for the execution mode and agent pool: read back from the workspace and
// sent as both keys together, the way go-tfe sends them.
describe('workspacesApi: execution setting-overwrites', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const workspaceResponse = (attributes: Record<string, unknown> = {}) => ({
    data: { id: 'ws-abc', type: 'workspaces', attributes: { name: 'network', ...attributes } },
  });
  const attributesOf = (body: Record<string, unknown>) =>
    (body.data as { attributes: Record<string, unknown> }).attributes;

  // execution-overwritten is the extension only an API that stores the flag sends; an earlier API
  // sends a setting-overwrites derived from the mode, which must read as "unknown", not as inherit.
  it.each([
    { attrs: { 'execution-overwritten': true, 'setting-overwrites': { 'execution-mode': true, 'agent-pool': true } }, want: true },
    { attrs: { 'execution-overwritten': false, 'setting-overwrites': { 'execution-mode': false, 'agent-pool': false } }, want: false },
    { attrs: { 'setting-overwrites': { 'execution-mode': false, 'agent-pool': false } }, want: undefined },
  ])('maps $attrs to execution_overwritten $want', async ({ attrs, want }) => {
    captureRequest(workspaceResponse({ 'execution-mode': 'remote', ...attrs }));

    const ws = await workspacesApi.get('acme', 'network');

    expect(ws.execution_overwritten).toBe(want);
  });

  it.each([false, true])('create sends setting-overwrites %s for both keys', async (value) => {
    const sent = captureRequest(workspaceResponse());

    await workspacesApi.create('acme', { name: 'network', execution_overwritten: value });

    expect(attributesOf(sent().body)['setting-overwrites']).toEqual({ 'execution-mode': value, 'agent-pool': value });
  });

  it('update sends setting-overwrites with the mode, and leaves it out when not given', async () => {
    const sent = captureRequest(workspaceResponse());
    await workspacesApi.update('acme', 'network', { execution_mode: 'remote', execution_overwritten: true });
    expect(attributesOf(sent().body)).toEqual({
      'execution-mode': 'remote',
      'setting-overwrites': { 'execution-mode': true, 'agent-pool': true },
    });

    const sentAgain = captureRequest(workspaceResponse());
    await workspacesApi.update('acme', 'network', { description: 'core network' });
    expect(attributesOf(sentAgain().body)).toEqual({ description: 'core network' });
  });
});

describe('runsApi.list', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // The workspace run list leaves plan-only runs out unless filter[operation] names them, as
  // Terraform Enterprise's does, so the workspace page asks for every operation it shows.
  it('asks for every operation, plan-only runs included', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await runsApi.list('ws-abc');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = new URL((fetchMock.mock.calls[0] as [string])[0], 'http://localhost');
    expect(url.pathname).toMatch(/\/workspaces\/ws-abc\/runs$/);
    expect(url.searchParams.get('filter[operation]')).toBe('plan_only,plan_and_apply,destroy,empty_apply,save_plan');
    expect(url.searchParams.has('filter[status]')).toBe(false);
    expect(url.searchParams.has('search[basic]')).toBe(false);
  });

  it("filters and searches with Terraform Enterprise's parameters", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await runsApi.list('ws-abc', 2, { statuses: ['applied', 'planned_and_finished'], search: 'fix & ship' });

    const url = new URL((fetchMock.mock.calls[0] as [string])[0], 'http://localhost');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      'filter[operation]': 'plan_only,plan_and_apply,destroy,empty_apply,save_plan',
      'filter[status]': 'applied,planned_and_finished',
      'search[basic]': 'fix & ship',
      'page[number]': '2',
      'page[size]': '20',
    });
  });
});

it('preserves the blocking run in the confirmation error metadata', async () => {
  const errorMeta = { 'blocking-run-id': 'run-blocker' };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
    new Response(JSON.stringify({ errors: [{ status: '409', detail: 'Another run has started.', meta: errorMeta }] }), {
      status: 409,
      headers: { 'Content-Type': 'application/vnd.api+json' },
    }),
  ));
  try {
    await expect(runsApi.apply('run-saved')).rejects.toMatchObject({ status: 409, errorMeta });
  } finally {
    vi.unstubAllGlobals();
  }
});

describe('runsApi.create', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const workspace = { data: { type: 'workspaces', id: 'ws-abc' } };

  // The attributes are go-tfe's RunCreateOptions vocabulary and nothing else: plan-only,
  // is-destroy and auto-apply. A plan-and-apply run carries no marker of its own, because a run
  // that is neither speculative nor a destroy is applyable by default.
  const cases: { name: string; intent: RunIntent; attributes: Record<string, boolean> }[] = [
    { name: 'plan-only', intent: { kind: 'plan-only' }, attributes: { 'plan-only': true } },
    { name: 'saved plan', intent: { kind: 'save-plan' }, attributes: { 'save-plan': true, 'auto-apply': false } },
    {
      name: 'plan-and-apply that waits for confirmation',
      intent: { kind: 'plan-and-apply', autoApply: false },
      attributes: { 'auto-apply': false },
    },
    {
      name: 'plan-and-apply on an auto-apply workspace',
      intent: { kind: 'plan-and-apply', autoApply: true },
      attributes: { 'auto-apply': true },
    },
    {
      name: 'destroy',
      intent: { kind: 'destroy', autoApply: false },
      attributes: { 'is-destroy': true, 'auto-apply': false },
    },
    {
      name: 'plan-and-apply that applies an empty plan',
      intent: { kind: 'plan-and-apply', autoApply: false, allowEmptyApply: true },
      attributes: { 'auto-apply': false, 'allow-empty-apply': true },
    },
    {
      name: 'destroy that applies an empty plan',
      intent: { kind: 'destroy', autoApply: true, allowEmptyApply: true },
      attributes: { 'is-destroy': true, 'auto-apply': true, 'allow-empty-apply': true },
    },
  ];

  it.each(cases)('$name sends only a JSON:API document', async ({ intent, attributes }) => {
    const sent = captureRequest(runResponse);

    await runsApi.create({ workspaceId: 'ws-abc', intent });

    const request = sent();
    expect(request.method).toBe('POST');
    expect(request.url).toMatch(/\/runs$/);
    // The endpoint answers 400 to workspace_id, configuration_version_id, operation or
    // auto_apply_after_plan at top level, so `data` must be the only key.
    expect(Object.keys(request.body)).toEqual(['data']);
    expect(request.body).toEqual({
      data: { type: 'runs', attributes, relationships: { workspace } },
    });
  });

  // A destroy carries the workspace's auto-apply setting, like Terraform Enterprise: on an
  // auto-apply workspace it removes resources as soon as its plan finishes. The dialog asks for
  // the workspace's name before it gets here; the body itself is the same either way.
  it.each([true, false])('destroy with autoApply %s sends is-destroy and that auto-apply, nothing else', async (autoApply) => {
    const sent = captureRequest(runResponse);

    await runsApi.create({ workspaceId: 'ws-abc', intent: { kind: 'destroy', autoApply } });

    const request = sent();
    expect(Object.keys(request.body)).toEqual(['data']);
    expect(request.body).toEqual({
      data: {
        type: 'runs',
        attributes: { 'is-destroy': true, 'auto-apply': autoApply },
        relationships: { workspace },
      },
    });
  });

  it('adds the configuration version as a relationship when one is given', async () => {
    const sent = captureRequest(runResponse);

    await runsApi.create({
      workspaceId: 'ws-abc',
      configurationVersionId: 'cv-123',
      intent: { kind: 'plan-only' },
    });

    const request = sent();
    expect(Object.keys(request.body)).toEqual(['data']);
    expect(request.body).toEqual({
      data: {
        type: 'runs',
        attributes: { 'plan-only': true },
        relationships: {
          workspace,
          'configuration-version': { data: { type: 'configuration-versions', id: 'cv-123' } },
        },
      },
    });
  });
});

// The platform endpoints #858 converted (Phase 3): the writes send documents, the VCS listings
// answer resources, the URL-issuing install steps and the platform variables answer meta-only
// documents, and the registry delete-all answers 204.
interface Sent {
  url: string;
  method: string;
  body: unknown;
}

// Stub fetch with a canned response per call, in order, and return what the client sent.
function stubResponses(...responses: { status?: number; body?: unknown }[]): () => Sent[] {
  const fetchMock = vi.fn();
  for (const r of responses) {
    fetchMock.mockResolvedValueOnce(
      new Response(r.body === undefined ? null : JSON.stringify(r.body), {
        status: r.status ?? 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      }),
    );
  }
  vi.stubGlobal('fetch', fetchMock);
  return () =>
    (fetchMock.mock.calls as [string, RequestInit][]).map(([url, init]) => ({
      url,
      method: init.method ?? 'GET',
      body: typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    }));
}

function providerBlock(current: number, size: number, next: number | null) {
  return {
    pagination: {
      'current-page': current,
      'page-size': size,
      'prev-page': current > 1 ? current - 1 : null,
      'next-page': next,
      'total-pages': null,
      'total-count': null,
    },
  };
}

function repositoryResource(id: number) {
  return {
    id: String(id),
    type: 'vcs-repositories',
    attributes: {
      name: `repo-${id}`,
      'full-name': `acme/repo-${id}`,
      description: 'd',
      private: true,
      'default-branch': 'main',
      url: `https://github.com/acme/repo-${id}`,
      'clone-url': `https://github.com/acme/repo-${id}.git`,
      'ssh-url': `git@github.com:acme/repo-${id}.git`,
    },
  };
}

// #855: the organization list pages at 20, and every caller treats the result as the caller's
// complete membership, so the client walks every page rather than returning the first.
describe('projectsApi.update: ansible-image-collections (#1600)', () => {
  const answer = (attributes: Record<string, unknown>) => ({ data: { id: 'prj-1', type: 'projects', attributes: { name: 'platform', ...attributes } } });

  it('sends the list, an empty one included, and reads it back', async () => {
    const sent = captureRequest(answer({ 'ansible-image-collections': ['azure.azcollection'] }));
    const project = await projectsApi.update('prj-1', { ansible_image_collections: [] });
    expect(sent().body).toEqual({ data: { type: 'projects', id: 'prj-1', attributes: { 'ansible-image-collections': [] } } });
    expect(project.ansible_image_collections).toEqual(['azure.azcollection']);
  });

  it('tells an API without the setting from an empty list', async () => {
    const sent = captureRequest(answer({}));
    const project = await projectsApi.update('prj-1', { name: 'platform' });
    expect(sent().body).toEqual({ data: { type: 'projects', id: 'prj-1', attributes: { name: 'platform' } } });
    expect(project.ansible_image_collections).toBeUndefined();
  });
});

describe('organizationsApi.list', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  const org = (name: string) => ({ id: `org-${name}`, type: 'organizations', attributes: { name } });
  const block = (current: number, next: number | null) => ({
    pagination: { 'current-page': current, 'page-size': 100, 'prev-page': current > 1 ? current - 1 : null, 'next-page': next, 'total-pages': 2, 'total-count': 3 },
  });

  it('follows next-page and returns every organization', async () => {
    const sent = stubResponses(
      { body: { data: [org('acme'), org('beta')], meta: block(1, 2) } },
      { body: { data: [org('demo')], meta: block(2, null) } },
    );

    const res = await organizationsApi.list();

    expect(res.data.map(o => o.name)).toEqual(['acme', 'beta', 'demo']);
    expect(res.total).toBe(3);
    const urls = sent().map(r => decodeURIComponent(r.url));
    expect(urls).toHaveLength(2);
    expect(urls[0]).toMatch(/\/organizations\?page\[number\]=1&page\[size\]=100$/);
    expect(urls[1]).toMatch(/\/organizations\?page\[number\]=2&page\[size\]=100$/);
  });
});

describe('platform documents (Phase 3)', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('tokensApi.create sends a tokens document and reads the token once', async () => {
    const sent = stubResponses({
      status: 201,
      body: {
        data: {
          id: 'at-1',
          type: 'tokens',
          attributes: { token: 'tfe-abc', description: 'ci', expires_at: '2027-01-01T00:00:00Z', created_at: '2026-10-17T00:00:00Z' },
        },
      },
    });

    const created = await tokensApi.create({ description: 'ci', expires_at: '2027-01-01T00:00:00Z' });

    const [request] = sent();
    expect(request.method).toBe('POST');
    expect(request.url).toMatch(/\/tokens$/);
    expect(request.body).toEqual({
      data: { type: 'tokens', attributes: { description: 'ci', expires_at: '2027-01-01T00:00:00Z' } },
    });
    expect(created.token).toBe('tfe-abc');
  });

  it('tokensApi.create sends platform_admin and reads it back', async () => {
    const sent = stubResponses({
      status: 201,
      body: {
        data: {
          id: 'at-2',
          type: 'tokens',
          attributes: { token: 'tfe-def', description: 'admin', created_at: '2026-10-24T00:00:00Z', platform_admin: true },
        },
      },
    });

    const created = await tokensApi.create({ description: 'admin', platform_admin: true });

    expect(sent()[0].body).toEqual({ data: { type: 'tokens', attributes: { description: 'admin', platform_admin: true } } });
    expect(created.platform_admin).toBe(true);
  });

  it('adminUsersApi asks only the two lookups the route answers and posts the actions with no body', async () => {
    const admin = {
      id: 'user-1',
      type: 'users',
      attributes: { username: 'ada', email: 'ada@example.com', name: 'Ada', 'is-admin': true, 'platform-admin-declared': true },
    };
    const sent = stubResponses(
      { body: { data: [admin], meta: { pagination: { 'current-page': 1, 'page-size': 100, 'total-pages': 1, 'total-count': 1 } } } },
      { body: { data: [] } },
      { body: { data: { ...admin, attributes: { ...admin.attributes, 'platform-admin-declared': false } } } },
      { body: { data: admin } },
    );

    const admins = await adminUsersApi.lookupAdmins();
    const nobody = await adminUsersApi.lookupByEmail('Nobody@Example.com');
    const granted = await adminUsersApi.grantAdmin('user-1');
    await adminUsersApi.revokeAdmin('user-1');

    const [list, lookup, grant, revoke] = sent();
    expect(list.url).toContain('/admin/users?filter%5Badmin%5D=true&page%5Bsize%5D=100');
    expect(admins.data[0]).toMatchObject({ id: 'user-1', email: 'ada@example.com', platform_admin_declared: true });
    expect(lookup.url).toContain('/admin/users?q=Nobody%40Example.com');
    expect(nobody).toBeNull();
    expect(grant.method).toBe('POST');
    expect(grant.url).toMatch(/\/admin\/users\/user-1\/actions\/grant_admin$/);
    expect(grant.body).toBeUndefined();
    expect(granted.is_admin).toBe(true);
    expect(revoke.url).toMatch(/\/admin\/users\/user-1\/actions\/revoke_admin$/);
  });

  it('reads storage usage and the effective limit', async () => {
    const sent = stubResponses({ body: { data: { id: 'org-1', type: 'registry-storage', attributes: {
      'used-bytes': 100, 'removing-bytes': 30, 'limit-bytes': 200, 'limit-level': 'organization',
    } } } });

    await expect(registryStorageApi.get('acme')).resolves.toEqual({
      usedBytes: 100, removingBytes: 30, limitBytes: 200, limitLevel: 'organization',
    });
    expect(sent()[0].url).toMatch(/\/organizations\/acme\/registry\/storage$/);
  });

  it.each([
    ['modules', registryApi.modules, 'registry/modules'],
    ['providers', registryApi.providers, 'registry-providers'],
  ] as const)('lists %s beyond the first registry page', async (kind, api, path) => {
    const resource = (index: number) => ({
      id: `${kind}-${index}`,
      type: `registry-${kind}`,
      attributes: { name: `entry-${index}`, namespace: 'acme', provider: 'local', 'registry-name': 'private' },
    });
    const firstPage = Array.from({ length: 100 }, (_, index) => resource(index + 1));
    const last = resource(101);
    const sent = stubResponses(
      { body: { data: firstPage, meta: { pagination: { 'next-page': 2 } } } },
      { body: { data: [last], meta: { pagination: { 'next-page': null } } } },
    );

    const entries = await api.list('acme');

    expect(entries).toHaveLength(101);
    expect(entries[100]).toMatchObject({ id: last.id, name: last.attributes.name });
    const pages = sent().map(({ url }) => new URL(url, 'https://stackweaver.test'));
    expect(pages.map((url) => url.pathname)).toEqual(Array(2).fill(`/api/v2/organizations/acme/${path}`));
    expect(pages.map((url) => url.searchParams.get('page[number]'))).toEqual(['1', '2']);
  });

  it('lists every provider version with its size and deletes by version on the composite path', async () => {
    const first = { id: 'v1', type: 'registry-provider-versions', attributes: {
      version: '1.0.0', protocols: ['5.0', '6.0'], 'size-bytes': 2048, permissions: { 'can-delete': true }, 'created-at': '2026-06-01T00:00:00Z',
    } };
    const second = { id: 'v2', type: first.type, attributes: {
      ...first.attributes, version: '2.0.0', 'size-bytes': 512, permissions: { 'can-delete': false },
    } };
    const sent = stubResponses(
      { body: { data: [first], meta: { pagination: { 'next-page': 2 } } } },
      { body: { data: [second], meta: { pagination: { 'next-page': null } } } },
      { status: 204 },
    );

    const versions = await registryProvidersApi.listVersions('acme', 'public', 'vendor', 'cloud');
    expect(versions).toMatchObject([
      { id: 'v1', version: '1.0.0', protocols: ['5.0', '6.0'], size_bytes: 2048, can_delete: true },
      { id: 'v2', version: '2.0.0', size_bytes: 512, can_delete: false },
    ]);
    await registryProvidersApi.deleteVersion('acme', 'public', 'vendor', 'cloud', '2.0.0+build');

    const [pageOne, pageTwo, deletion] = sent();
    const path = '/organizations/acme/registry-providers/public/vendor/cloud/versions';
    expect(new URL(pageOne.url, 'https://stackweaver.test').pathname).toBe('/api/v2' + path);
    expect(new URL(pageTwo.url, 'https://stackweaver.test').searchParams.get('page[number]')).toBe('2');
    expect(deletion.url.endsWith(path + '/2.0.0%2Bbuild')).toBe(true);
    expect(deletion.method).toBe('DELETE');
  });

  it('writes only the storage limit for an owner or administrator and preserves its absence', async () => {
    const withLimit = { data: { ...organizationResponse.data, attributes: {
      ...organizationResponse.data.attributes, 'registry-storage-limit': 0,
    } } };
    const sent = stubResponses(
      { body: organizationResponse }, { body: withLimit }, { body: withLimit },
    );

    expect(await organizationsApi.get('acme')).not.toHaveProperty('registry_storage_limit');
    await expect(organizationsApi.updateRegistryStorageLimit('acme', 0)).resolves.toMatchObject({ registry_storage_limit: 0 });
    await expect(adminOrganizationsApi.update('acme', { registryStorageLimit: 0 })).resolves.toMatchObject({ registry_storage_limit: 0 });

    const [, owner, admin] = sent();
    for (const request of [owner, admin]) {
      expect(request.method).toBe('PATCH');
      expect(request.body).toEqual({ data: { type: 'organizations', attributes: { 'registry-storage-limit': 0 } } });
    }
    expect(owner.url).toMatch(/\/organizations\/acme$/);
    expect(admin.url).toMatch(/\/admin\/organizations\/acme$/);
  });

  it('adminOrganizationsApi and platformSettingsApi read their resources', async () => {
    const sent = stubResponses(
      {
        body: {
          data: [{ id: 'demo', type: 'organizations', attributes: { name: 'demo', 'notification-email': 'ops@example.com', 'member-count': 4, 'workspace-count': 6, 'created-at': '2026-06-01T00:00:00Z' } }],
          meta: { pagination: { 'current-page': 2, 'page-size': 20, 'total-pages': 3, 'total-count': 41 } },
        },
      },
      {
        body: {
          data: {
            type: 'platform-settings',
            id: 'platform',
            attributes: {
              'organization-creation': 'platform-admins',
              deployment: {
                'images-allowed-registries': ['ghcr.io/acme'],
                'hosted-default-max-concurrent-jobs': 4,
                'run-timeout-default': 7200,
                'run-timeout-max': 172800,
                'sync-timeout': 3600,
                'job-log-max-bytes': 67108864,
                'cache-size-limit': 53687091200,
                'registry-storage-limit': 53687091200,
                'registry-max-concurrent-publishes': 4,
                'registry-max-concurrent-publishes-per-organization': 2,
                'runner-rate-limit': { rps: 20, burst: 40 },
                'job-rate-limit': { rps: 10, burst: 20 },
                mirror: {
                  'tofu-releases-url': 'https://mirror.internal/tofu',
                  'galaxy-servers': [{ name: 'hub', url: 'https://hub.internal/', 'has-token': true }],
                  'has-ca-certificates': true,
                },
              },
            },
          },
        },
      },
    );

    const orgs = await adminOrganizationsApi.list({ search: 'de', page: 2, pageSize: 20 });
    const settings = await platformSettingsApi.get();

    const [list] = sent();
    expect(list.url).toContain('/admin/organizations?q=de&page%5Bnumber%5D=2&page%5Bsize%5D=20');
    expect(orgs.data[0]).toEqual({
      name: 'demo',
      external_id: undefined,
      notification_email: 'ops@example.com',
      created_at: '2026-06-01T00:00:00Z',
      member_count: 4,
      workspace_count: 6,
    });
    expect(orgs.pagination?.['total-count']).toBe(41);
    // The deployment's runner settings read back beside the creation policy (#933, D15).
    expect(settings.organization_creation).toBe('platform-admins');
    expect(settings.deployment).toMatchObject({
      images_allowed_registries: ['ghcr.io/acme'],
      hosted_default_max_concurrent_jobs: 4,
      run_timeout_default: 7200,
      run_timeout_max: 172800,
      cache_size_limit: 53687091200,
      registry_storage_limit: 53687091200,
      registry_max_concurrent_publishes: 4,
      registry_max_concurrent_publishes_per_organization: 2,
      job_rate_limit: { rps: 10, burst: 20 },
    });
    expect(settings.deployment.mirror).toMatchObject({
      tofu_releases_url: 'https://mirror.internal/tofu',
      provider_network_mirror: '',
      galaxy_servers: [{ name: 'hub', url: 'https://hub.internal/', has_token: true }],
      has_ca_certificates: true,
    });
  });

  it('vcsConnectionsApi.create sends a vcs-connections document with snake_case attributes', async () => {
    const sent = stubResponses({ status: 201, body: { data: { id: 'vc-1', type: 'vcs-connections', attributes: {} } } });

    await vcsConnectionsApi.create('acme', {
      provider: 'azure_devops',
      access_token: 'ado-x',
      account_name: 'acme',
      account_type: 'organization',
    });

    const [request] = sent();
    expect(request.url).toMatch(/\/organizations\/acme\/vcs-connections$/);
    expect(request.body).toEqual({
      data: {
        type: 'vcs-connections',
        attributes: { provider: 'azure_devops', access_token: 'ado-x', account_name: 'acme', account_type: 'organization' },
      },
    });
  });

  it('createConnectionFromInstallation sends the code in a vcs-connections document, the state in the query', async () => {
    const sent = stubResponses({ status: 201, body: { data: { id: 'vc-1', type: 'vcs-connections', attributes: {} } } });

    await vcsConnectionsApi.createConnectionFromInstallation('acme', '4242', 'gh-code', 's.t');

    const [request] = sent();
    expect(request.url).toMatch(/\/organizations\/acme\/vcs-connections\/github\/installations\/4242\?state=s\.t$/);
    expect(request.body).toEqual({ data: { type: 'vcs-connections', attributes: { code: 'gh-code' } } });
  });

  it('completeAzureDevOpsInstallation sends the code in a vcs-connections document, the state in the query', async () => {
    const sent = stubResponses({ status: 201, body: { data: { id: 'vc-1', type: 'vcs-connections', attributes: {} } } });

    await vcsConnectionsApi.completeAzureDevOpsInstallation('ado-code', 's.t');

    const [request] = sent();
    expect(request.url).toMatch(/\/vcs-connections\/azure-devops\/callback\?state=s\.t$/);
    expect(request.body).toEqual({ data: { type: 'vcs-connections', attributes: { code: 'ado-code' } } });
  });

  it('the install and authorize steps read the URL from meta', async () => {
    const sent = stubResponses(
      { body: { meta: { 'install-url': 'https://github.com/apps/sw/installations/new?state=a' } } },
      { body: { meta: { 'auth-url': 'https://github.com/login/oauth/authorize?state=b' } } },
      { body: { meta: { 'auth-url': 'https://app.vssps.visualstudio.com/oauth2/authorize?state=c' } } },
    );

    await expect(vcsConnectionsApi.initiateInstallationWithRedirect('acme', 'https://sw.example/stack/back', '/back?tab=vcs#connections')).resolves.toBe(
      'https://github.com/apps/sw/installations/new?state=a',
    );
    await expect(vcsConnectionsApi.authorizeGitHubInstallation('acme', '4242', 's')).resolves.toBe(
      'https://github.com/login/oauth/authorize?state=b',
    );
    await expect(vcsConnectionsApi.initiateAzureDevOpsInstallation('acme', 'contoso', '/back')).resolves.toBe(
      'https://app.vssps.visualstudio.com/oauth2/authorize?state=c',
    );
    const installQuery = new URL(sent()[0].url).searchParams;
    expect(installQuery.get('redirect')).toBe('https://sw.example/stack/back');
    expect(installQuery.get('return')).toBe('/back?tab=vcs#connections');
  });

  it('sends a VCS project filter and reads scope with the relationship total', async () => {
    const sent = stubResponses({ body: { data: [{
      type: 'vcs-connections', id: 'vc-1', attributes: { 'organization-scoped': false },
      relationships: { 'allowed-projects': { data: [{ id: 'project-one', type: 'projects' }], meta: { total: 2 } } },
    }] } });
    await expect(vcsConnectionsApi.list('acme', 'project-one,project-two')).resolves.toEqual([
      expect.objectContaining({ 'organization-scoped': false, allowedProjectIds: ['project-one'], allowedProjectCount: 2 }),
    ]);
    expect(new URL(sent()[0].url, 'http://x').searchParams.get('filter[project]')).toBe('project-one,project-two');
  });

  it('listAllRepositories follows next-page and maps vcs-repositories back onto Repository', async () => {
    const sent = stubResponses(
      { body: { data: Array.from({ length: 100 }, (_, i) => repositoryResource(i + 1)), meta: providerBlock(1, 100, 2) } },
      { body: { data: [{ ...repositoryResource(101), id: "7f02dd6a-33ee-441f-8fd5-d76da526be32" }], meta: providerBlock(2, 100, null) } },
    );

    const repos = await vcsConnectionsApi.listAllRepositories('vc-1', 'Platform');

    const requests = sent();
    expect(requests.map(r => new URL(r.url, 'http://x').searchParams.get('page[number]'))).toEqual(['1', '2']);
    expect(new URL(requests[0].url, 'http://x').searchParams.get('page[size]')).toBe('100');
    expect(new URL(requests[0].url, 'http://x').searchParams.get('project')).toBe('Platform');
    expect(repos).toHaveLength(101);
    expect(repos[0].id).toBe('1');
    expect(repos[100]).toEqual({
      id: '7f02dd6a-33ee-441f-8fd5-d76da526be32',
      name: 'repo-101',
      full_name: 'acme/repo-101',
      description: 'd',
      private: true,
      default_branch: 'main',
      url: 'https://github.com/acme/repo-101',
      clone_url: 'https://github.com/acme/repo-101.git',
      ssh_url: 'git@github.com:acme/repo-101.git',
    });
  });

  it('relinks a registry module and decodes the identity in the answer', async () => {
    const sent = stubResponses({ body: { data: {
      id: 'module-1', type: 'registry-modules',
      attributes: {
        name: 'network', provider: 'azurerm', vcs_repository: 'project/infra',
        'vcs-repository-id': '42', 'vcs-repository-current': 'project/renamed', 'vcs-status': 'connected',
      },
    } } });

    await expect(registryApi.modules.update('acme', 'network', 'azurerm', {
      vcs_connection_id: 'vc-1', vcs_repository: 'project/infra', vcs_repository_id: '42',
    })).resolves.toMatchObject({
      id: 'module-1', vcs_repository: 'project/infra', vcs_repository_id: '42',
      vcs_repository_current: 'project/renamed', vcs_status: 'connected',
    });
    expect(sent()[0]).toMatchObject({
      method: 'PATCH',
      body: { data: { type: 'registry-modules', attributes: {
        vcs_connection_id: 'vc-1', vcs_repository: 'project/infra', 'vcs-repository-id': '42',
      } } },
    });
  });

  it('listBranches and listProjects map vcs-branches and vcs-projects', async () => {
    stubResponses(
      {
        body: {
          data: [{ id: 'aaa', type: 'vcs-branches', attributes: { protected: false, 'commit-sha': 'def', 'commit-url': '' } }],
          meta: providerBlock(1, 1, 2),
        },
      },
      {
        body: {
          data: [{ id: 'main', type: 'vcs-branches', attributes: { protected: true, 'commit-sha': 'abc', 'commit-url': 'https://c/abc' } }],
          meta: providerBlock(2, 1, null),
        },
      },
      { body: { data: [{ id: 'p-1', type: 'vcs-projects', attributes: { name: 'Platform' } }], meta: providerBlock(1, 1, 2) } },
      { body: { data: [{ id: 'p-2', type: 'vcs-projects', attributes: { name: 'Shared' } }], meta: providerBlock(2, 1, null) } },
    );

    await expect(vcsConnectionsApi.listBranches('vc-1', 'acme', 'infra')).resolves.toEqual([
      { name: 'aaa', protected: false, commit: { sha: 'def', url: '' } },
      { name: 'main', protected: true, commit: { sha: 'abc', url: 'https://c/abc' } },
    ]);
    await expect(vcsConnectionsApi.listProjects('vc-1')).resolves.toEqual([{ id: 'p-1', name: 'Platform' }, { id: 'p-2', name: 'Shared' }]);
  });

  it('listGitBranches reads every page of the branches of a typed repository', async () => {
    const branch = (id: string) => ({ id, type: 'vcs-branches', attributes: { protected: false, 'commit-sha': id, 'commit-url': '' } });
    const sent = stubResponses(
      { body: { data: [branch('aaa')], meta: providerBlock(1, 1, 2) } },
      { body: { data: [branch('main')], meta: providerBlock(2, 1, null) } },
    );

    const branches = await vcsConnectionsApi.listGitBranches('vc-1', 'team/infra.git');
    expect(branches.map(({ name }) => name)).toEqual(['aaa', 'main']);
    expect(sent().every(({ url }) => url.includes('repository=team%2Finfra.git'))).toBe(true);
  });

  it('getFileContent reads one vcs-files resource and listInventoryFiles reads the paths', async () => {
    stubResponses(
      { body: { data: { id: 'inventory/hosts.yml', type: 'vcs-files', attributes: { content: 'all: {}', ref: 'main' } } } },
      {
        body: {
          data: [
            { id: 'inventory/hosts.yml', type: 'vcs-files' },
            { id: 'inventory/prod.ini', type: 'vcs-files' },
          ],
          meta: providerBlock(1, 2, null),
        },
      },
    );

    await expect(vcsConnectionsApi.getFileContent('vc-1', 'acme', 'infra', 'inventory/hosts.yml', 'main')).resolves.toEqual({
      path: 'inventory/hosts.yml',
      content: 'all: {}',
      ref: 'main',
    });
    await expect(vcsConnectionsApi.listInventoryFiles('vc-1', 'acme', 'infra', 'main')).resolves.toEqual([
      'inventory/hosts.yml',
      'inventory/prod.ini',
    ]);
  });

  it('registryApi.modules.create sends a registry-modules document', async () => {
    const sent = stubResponses({ status: 201, body: { data: { id: 'm-1', type: 'registry-modules', attributes: { name: 'vpc' } } } });

    await registryApi.modules.create('acme', {
      name: 'vpc',
      provider: 'aws',
      vcs_connection_id: 'vc-1',
      vcs_repository: 'acme/terraform-aws-vpc',
      auto_publish_tags: true,
    });

    const [request] = sent();
    expect(request.body).toEqual({
      data: {
        type: 'registry-modules',
        attributes: {
          name: 'vpc',
          provider: 'aws',
          vcs_connection_id: 'vc-1',
          vcs_repository: 'acme/terraform-aws-vpc',
          auto_publish_tags: true,
        },
      },
    });
  });

  it('registryApi.modules.deleteAll accepts a 204 with no body', async () => {
    const sent = stubResponses({ status: 204 });

    await expect(registryApi.modules.deleteAll('acme')).resolves.toBeUndefined();
    expect(sent()[0].method).toBe('DELETE');
  });

  it('getPlatformVariableKeys reads meta', async () => {
    stubResponses({ body: { meta: { 'platform-variable-keys': ['STACKWEAVER_ORG', 'STACKWEAVER_WORKSPACE'] } } });

    await expect(variablesApi.getPlatformVariableKeys('ws-1')).resolves.toEqual(['STACKWEAVER_ORG', 'STACKWEAVER_WORKSPACE']);
  });

  it('activitiesApi.list pages by page[number] and page[size] and returns the block', async () => {
    const sent = stubResponses({
      body: {
        data: [],
        meta: { pagination: { 'current-page': 2, 'page-size': 50, 'prev-page': 1, 'next-page': 3, 'total-pages': 4, 'total-count': 170 } },
      },
    });

    const res = await activitiesApi.list({ page: 2, pageSize: 50 });

    const params = new URL(sent()[0].url, 'http://x').searchParams;
    expect(params.get('page[number]')).toBe('2');
    expect(params.get('page[size]')).toBe('50');
    expect(params.has('limit')).toBe(false);
    expect(params.has('offset')).toBe(false);
    expect(res.meta?.pagination?.['next-page']).toBe(3);
    expect(res.meta?.pagination?.['total-count']).toBe(170);
  });
});

describe('account and settings documents (Phase 4)', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const userResource = {
    id: 'user-1',
    type: 'users',
    attributes: {
      username: 'ada',
      email: 'ada@example.com',
      name: 'Ada Lovelace',
      bio: '',
      company: 'Analytical Engines',
      location: 'London',
      'avatar-url': 'https://example.com/ada.png',
      'is-service-account': false,
      'v2-only': true,
      'created-at': '2026-06-01T10:00:00Z',
      'updated-at': '2026-06-02T10:00:00Z',
    },
  };

  it('accountApi.details reads the users resource onto the profile', async () => {
    const sent = stubResponses({ body: { data: userResource } });

    const profile = await accountApi.details();

    expect(sent()[0].url).toMatch(/\/account\/details$/);
    expect(profile).toEqual({
      id: 'user-1',
      email: 'ada@example.com',
      name: 'Ada Lovelace',
      username: 'ada',
      bio: '',
      company: 'Analytical Engines',
      location: 'London',
      avatar: 'https://example.com/ada.png',
      created_at: '2026-06-01T10:00:00Z',
      updated_at: '2026-06-02T10:00:00Z',
      // The resource carries no platform attributes, so the profile reads an ordinary user
      // who may create organizations.
      is_site_admin: false,
      platform_admin_declared: false,
      can_create_organizations: true,
    });
  });

  it('accountApi.details reads the platform administrator attributes and permissions', async () => {
    stubResponses({
      body: {
        data: {
          ...userResource,
          attributes: {
            ...userResource.attributes,
            'is-site-admin': true,
            'platform-admin-declared': true,
            permissions: { 'can-create-organizations': false },
          },
        },
      },
    });

    const profile = await accountApi.details();

    expect(profile.is_site_admin).toBe(true);
    expect(profile.platform_admin_declared).toBe(true);
    expect(profile.can_create_organizations).toBe(false);
  });

  it('accountApi.update sends a users document with only the attributes given', async () => {
    const sent = stubResponses({ body: { data: userResource } });

    const profile = await accountApi.update({ company: '', location: 'London' });

    const [request] = sent();
    expect(request.method).toBe('PATCH');
    expect(request.url).toMatch(/\/account\/update$/);
    expect(request.body).toEqual({ data: { type: 'users', attributes: { company: '', location: 'London' } } });
    expect(profile.username).toBe('ada');
  });

  it('settingsApi.changePassword sends a users document and takes the 204', async () => {
    const sent = stubResponses({ status: 204 });

    await expect(settingsApi.changePassword('old-pw', 'new-pw')).resolves.toBeUndefined();

    const [request] = sent();
    expect(request.url).toMatch(/\/settings\/password$/);
    expect(request.body).toEqual({
      data: { type: 'users', attributes: { 'current-password': 'old-pw', 'new-password': 'new-pw' } },
    });
  });

  it('twoFactorApi reads the two-factor resource, the enrolment from meta and sends the code in a document', async () => {
    const sent = stubResponses(
      { body: { data: { id: 'user-1', type: 'two-factor', attributes: { enabled: false } } } },
      { body: { meta: { secret: 'JBSWY3DP', url: 'otpauth://totp/sw:ada?secret=JBSWY3DP' } } },
      { body: { data: { id: 'user-1', type: 'two-factor', attributes: { enabled: true } } } },
      { status: 204 },
    );

    await expect(twoFactorApi.getStatus()).resolves.toEqual({ enabled: false });
    await expect(twoFactorApi.start()).resolves.toEqual({ secret: 'JBSWY3DP', url: 'otpauth://totp/sw:ada?secret=JBSWY3DP' });
    await expect(twoFactorApi.verify('123456')).resolves.toEqual({ enabled: true });
    await expect(twoFactorApi.remove()).resolves.toBeUndefined();

    const requests = sent();
    expect(requests[1].method).toBe('POST');
    expect(requests[1].url).toMatch(/\/settings\/2fa\/start$/);
    expect(requests[2].url).toMatch(/\/settings\/2fa\/verify$/);
    expect(requests[2].body).toEqual({ data: { type: 'two-factor', attributes: { code: '123456' } } });
    expect(requests[3].method).toBe('DELETE');
  });

  it('twoFactorApi.listDevices maps mfa-devices resources onto the devices', async () => {
    stubResponses({
      body: {
        data: [{ id: 'dev-1', type: 'mfa-devices', attributes: { 'device-type': 'TOTP', name: 'Authenticator', state: 'AUTH_FACTOR_STATE_READY' } }],
      },
    });

    await expect(twoFactorApi.listDevices()).resolves.toEqual([
      { id: 'dev-1', type: 'TOTP', name: 'Authenticator', state: 'AUTH_FACTOR_STATE_READY' },
    ]);
  });

  it('settingsApi.listSessions maps sessions resources onto the sessions', async () => {
    stubResponses({
      body: {
        data: [
          {
            id: 's1',
            type: 'sessions',
            attributes: {
              'user-agent': 'Firefox on Linux',
              'ip-address': '10.0.0.1',
              'creation-date': '2026-06-01T10:00:00Z',
              'expiration-date': '2026-06-08T10:00:00Z',
              factors: ['password'],
              'is-current': true,
            },
          },
        ],
      },
    });

    await expect(settingsApi.listSessions()).resolves.toEqual([
      {
        id: 's1',
        user_agent: 'Firefox on Linux',
        ip_address: '10.0.0.1',
        creation_date: '2026-06-01T10:00:00Z',
        expiration_date: '2026-06-08T10:00:00Z',
        factors: ['password'],
        is_current: true,
      },
    ]);
  });

  it('settingsApi.listApiKeys reads the scope from the relationships', async () => {
    stubResponses({
      body: {
        data: [
          {
            id: 'key-1',
            type: 'api-keys',
            attributes: {
              name: 'ci',
              'key-prefix': 'sw_abc',
              scopes: ['org:read'],
              'expires-at': null,
              'last-used-at': '2026-06-03T10:00:00Z',
              'created-at': '2026-06-01T10:00:00Z',
            },
            relationships: { organization: { data: { id: 'org-uuid', type: 'organizations' } } },
          },
        ],
      },
    });

    await expect(settingsApi.listApiKeys()).resolves.toEqual([
      {
        id: 'key-1',
        name: 'ci',
        key_prefix: 'sw_abc',
        scopes: ['org:read'],
        organization_id: 'org-uuid',
        project_id: undefined,
        expires_at: undefined,
        last_used_at: '2026-06-03T10:00:00Z',
        created_at: '2026-06-01T10:00:00Z',
      },
    ]);
  });

  it('settingsApi.createApiKey sends an api-keys document and reads the key once', async () => {
    const sent = stubResponses({
      status: 201,
      body: {
        data: {
          id: 'key-2',
          type: 'api-keys',
          attributes: {
            name: 'deploy',
            key: 'sw_plaintext',
            'key-prefix': 'sw_pla',
            scopes: ['org:write'],
            'expires-at': '2027-01-01T00:00:00Z',
            'last-used-at': null,
            'created-at': '2026-10-17T00:00:00Z',
          },
        },
      },
    });

    const created = await settingsApi.createApiKey({ name: 'deploy', scopes: ['org:write'], expires_at: '2027-01-01T00:00:00Z' });

    const [request] = sent();
    expect(request.method).toBe('POST');
    expect(request.url).toMatch(/\/settings\/api-keys$/);
    expect(request.body).toEqual({
      data: { type: 'api-keys', attributes: { name: 'deploy', scopes: ['org:write'], 'expires-at': '2027-01-01T00:00:00Z' } },
    });
    expect(created.id).toBe('key-2');
    expect(created.key).toBe('sw_plaintext');
    expect(created.expires_at).toBe('2027-01-01T00:00:00Z');
  });

  it('the deletes take the 204', async () => {
    const sent = stubResponses({ status: 204 }, { status: 204 });

    await expect(settingsApi.deleteApiKey('key-1')).resolves.toBeUndefined();
    await expect(settingsApi.revokeSession('s1')).resolves.toBeUndefined();

    const requests = sent();
    expect(requests.map((r) => r.method)).toEqual(['DELETE', 'DELETE']);
    expect(requests[0].url).toMatch(/\/settings\/api-keys\/key-1$/);
    expect(requests[1].url).toMatch(/\/settings\/sessions\/s1$/);
  });
});

describe('state versions (Phase 5)', () => {
  const resource = {
    id: 'sv-1',
    type: 'state-versions',
    attributes: {
      'state-version': 3,
      serial: 2,
      lineage: 'l-1',
      'vcs-commit-sha': 'abc1234def',
      committer: 'ada@example.com',
      'created-at': '2026-10-16T12:00:00Z',
      status: 'finalized',
      'hosted-state-download-url': 'http://api/api/v2/state-versions/sv-1/download',
    },
    relationships: {
      workspace: { data: { id: 'ws-1', type: 'workspaces' } },
      run: { data: { id: 'run-1', type: 'runs' } },
      outputs: { data: [] },
    },
  };

  it('maps the state-versions projection onto the model the pages read', async () => {
    stubResponses({ body: { data: [resource], meta: { pagination: {} } } });
    const { data: [v] } = await stateVersionsApi.list('ws-1');
    expect(v).toEqual({
      id: 'sv-1', workspace_id: 'ws-1', run_id: 'run-1', version: 3, serial: 2, lineage: 'l-1',
      commit_hash: 'abc1234def', committer: 'ada@example.com', created_at: '2026-10-16T12:00:00Z',
    });
  });

  it('removes a resource with a state-versions document and reads the version it wrote', async () => {
    const sent = stubResponses({ status: 201, body: { data: resource } });
    const v = await stateVersionsApi.removeResource('ws-1', 'null_resource.a', 'sv-0');
    expect(sent()[0].body).toEqual({ data: { type: 'state-versions', attributes: { address: 'null_resource.a', 'state-version-id': 'sv-0' } } });
    expect(v.id).toBe('sv-1');
  });
});

// The browser's credential is the httpOnly session cookie (backend-for-frontend-session-plan.md,
// AC1, AC24): requests carry the CSRF header and no Authorization, and only the authentication
// layer's 401 ends the session.
describe('the session cookie', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('sends the cookie and the CSRF header, never an Authorization header', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    await organizationsApi.list().catch(() => undefined);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.credentials).toBe('include');
    expect((init.headers as Record<string, string>)['X-Stackweaver-CSRF']).toBe('1');
    expect(init.headers).not.toHaveProperty('Authorization');
  });

  it('the multipart uploads carry the CSRF header too', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 201, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    await registryApi.modules.publishVersion('acme', 'vpc', 'aws', '1.0.0', new File(['x'], 'm.tgz'));
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>)['X-Stackweaver-CSRF']).toBe('1');
    expect(init.headers).not.toHaveProperty('Authorization');
  });

  it('reports a 401 carrying authentication-required', async () => {
    const ended = vi.fn();
    const stop = onAuthenticationRequired(ended);
    stubErrorResponse(401, JSON.stringify({ errors: [{ status: '401', code: 'authentication-required', detail: 'not signed in' }] }));
    await organizationsApi.create({ name: 'acme' }).catch(() => undefined);
    stop();
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('does not report a 401 passed through from another service', async () => {
    const ended = vi.fn();
    const stop = onAuthenticationRequired(ended);
    stubErrorResponse(401, JSON.stringify({ errors: [{ status: '401', detail: 'the registry refused the credentials' }] }));
    await organizationsApi.create({ name: 'acme' }).catch(() => undefined);
    stop();
    expect(ended).not.toHaveBeenCalled();
  });
});

// The workspace run list names the optional run-create attributes the API honours, so the
// new-run dialog can hide an option an older API would ignore (#1076).
describe('offersRunCreateAttribute', () => {
  it('is true only when the run list meta names the attribute', () => {
    expect(offersRunCreateAttribute({ 'run-create-attributes': ['allow-empty-apply'] }, 'allow-empty-apply')).toBe(true);
    expect(offersRunCreateAttribute({ 'run-create-attributes': [] }, 'allow-empty-apply')).toBe(false);
    expect(offersRunCreateAttribute({ pagination: {} }, 'allow-empty-apply')).toBe(false);
    expect(offersRunCreateAttribute({ 'run-create-attributes': 'allow-empty-apply' }, 'allow-empty-apply')).toBe(false);
    expect(offersRunCreateAttribute(undefined, 'allow-empty-apply')).toBe(false);
  });
});

// "Include submodules" of the workspace dialogs is TFE's vcs-repo.ingress-submodules (#1628, D7).
describe('workspacesApi: ingress-submodules', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const workspaceResponse = (vcsRepo?: Record<string, unknown>) => ({
    data: { id: 'ws-abc', type: 'workspaces', attributes: { name: 'network', 'vcs-repo': vcsRepo ?? null } },
  });
  const attributesOf = (body: Record<string, unknown>) =>
    (body.data as { attributes: Record<string, unknown> }).attributes;

  it.each([false, true])('reads vcs-repo.ingress-submodules %s', async (value) => {
    captureRequest(workspaceResponse({ identifier: 'acme/network', 'ingress-submodules': value }));

    expect((await workspacesApi.get('acme', 'network')).ingress_submodules).toBe(value);
  });

  it('leaves it undefined for a workspace without a repository', async () => {
    captureRequest(workspaceResponse());

    expect((await workspacesApi.get('acme', 'network')).ingress_submodules).toBeUndefined();
  });

  it.each([false, true])('create and update send %s inside vcs-repo', async (value) => {
    let sent = captureRequest(workspaceResponse());
    await workspacesApi.create('acme', { name: 'network', ingress_submodules: value });
    expect(attributesOf(sent().body)['vcs-repo']).toEqual({ 'ingress-submodules': value });

    sent = captureRequest(workspaceResponse());
    await workspacesApi.update('acme', 'network', {
      vcs_connection_id: 'conn-1', vcs_repo: { identifier: 'acme/network', 'ingress-submodules': value },
    });
    expect(attributesOf(sent().body)).toEqual({
      'vcs-connection-id': 'conn-1', 'vcs-repo': { identifier: 'acme/network', 'ingress-submodules': value },
    });
  });

  it.each([
    [{ vcs_branch: '' }, { 'vcs-branch': '' }],
    [{ vcs_connection_id: null }, { 'vcs-connection-id': null }],
  ])('serializes an explicit repository update %o', async (data, expected) => {
    const sent = captureRequest(workspaceResponse());
    await workspacesApi.update('acme', 'network', data);
    expect(attributesOf(sent().body)).toEqual(expected);
  });

  it('leaves vcs-repo out when it is not given, so the setting is left alone', async () => {
    let sent = captureRequest(workspaceResponse());
    await workspacesApi.create('acme', { name: 'network' });
    expect(attributesOf(sent().body)).not.toHaveProperty('vcs-repo');

    sent = captureRequest(workspaceResponse());
    await workspacesApi.update('acme', 'network', { description: 'core' });
    expect(attributesOf(sent().body)).toEqual({ description: 'core' });
  });
});

it('sends Git credential scope and grants together on the wire', async () => {
  const sent = captureRequest({ data: { id: 'gitcred-1', type: 'git-credentials', attributes: {} } });
  await gitCredentialsApi.update('gitcred-1', {
    vcs_connection_id: 'vc-1', global: false, project_ids: ['project-one'], workspace_ids: [],
  });
  const request = sent();
  expect(request.method).toBe('PATCH');
  expect(request.url).toMatch(/\/git-credentials\/gitcred-1$/);
  expect(request.body).toEqual({ data: {
    id: 'gitcred-1',
    type: 'git-credentials',
    attributes: { global: false },
    relationships: {
      'vcs-connection': { data: { id: 'vc-1', type: 'vcs-connections' } },
      projects: { data: [{ id: 'project-one', type: 'projects' }] },
      workspaces: { data: [] },
    },
  } });
});

describe('workspace fleet search', () => {
  const pagination = {
    'current-page': 2, 'page-size': 20, 'prev-page': 1, 'next-page': 3, 'total-pages': 3, 'total-count': 55,
  };

  function stubList(document: unknown) {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(document), {
      headers: { 'Content-Type': 'application/json' },
    }));
    vi.stubGlobal('fetch', fetch);
    return () => {
      expect(fetch).toHaveBeenCalledTimes(1);
      const [url] = fetch.mock.calls[0] as [string];
      return new URL(url, 'http://localhost');
    };
  }

  afterEach(() => { vi.unstubAllGlobals(); });

  it('sends the fleet filters and reads the counts, projects and effective tags', async () => {
    const counts = { all: 63, needs_attention: 1, on_hold: 5, errored: 55, running: 1, success: 1 };
    const url = stubList({
      data: [{
        id: 'ws-1', type: 'workspaces', attributes: { name: 'platform', 'latest-change-at': '2026-12-27T00:00:00Z' },
        relationships: {
          project: { data: { id: 'project-1', type: 'projects' } },
          'effective-tag-bindings': { data: [{ id: 'tag-1', type: 'effective-tag-bindings' }] },
        },
      }],
      included: [
        { id: 'project-1', type: 'projects', attributes: { name: 'Foundation' } },
        { id: 'tag-1', type: 'effective-tag-bindings', attributes: { key: 'team=name', value: 'blue=green' } },
      ],
      meta: { pagination, 'fleet-search': true, 'status-group-counts': counts },
    });

    const result = await workspacesApi.search('org name', {
      q: 'net + west', statusGroup: 'errored', projectId: 'project-1',
      tag: { key: 'team=name', value: 'blue=green' }, page: 2, pageSize: 20,
      counts: true, include: ['effective_tag_bindings', 'project'],
    });

    const request = url();
    expect(request.pathname).toMatch(/\/organizations\/org%20name\/workspaces$/);
    expect(Object.fromEntries(request.searchParams)).toEqual({
      q: 'net + west', 'filter[status-group]': 'errored', 'filter[project][id]': 'project-1',
      'filter[tagged][0][key]': 'team=name', 'filter[tagged][0][value]': 'blue=green',
      'page[number]': '2', 'page[size]': '20', 'status-group-counts': 'true', include: 'effective_tag_bindings,project',
    });
    expect(result.meta).toEqual({ pagination, 'fleet-search': true, 'status-group-counts': counts });
    expect(result.projects).toEqual([{ id: 'project-1', name: 'Foundation' }]);
    expect(result.data).toMatchObject([{
      name: 'platform', latest_change_at: '2026-12-27T00:00:00Z',
      tags: [{ key: 'team=name', value: 'blue=green' }],
    }]);
  });

  it('sends an empty q to detect support and preserves a missing signal', async () => {
    const url = stubList({ data: [], meta: { pagination } });
    const result = await workspacesApi.search('acme');
    expect(url().searchParams.get('q')).toBe('');
    expect(result.meta['fleet-search']).toBeUndefined();
  });

  it('requests an exact match when the selected tag value is empty', async () => {
    const url = stubList({ data: [], meta: { pagination } });
    await workspacesApi.search('acme', { tag: { key: 'owner', value: '' } });
    const params = url().searchParams;
    expect(params.get('filter[tagged][0][key]')).toBe('owner');
    expect(params.get('filter[tagged][0][value]')).toBe('');
    expect(params.get('filter[tagged][0][match-empty]')).toBe('true');
  });

  it('reads the workspace and its organization by workspace ID', async () => {
    const url = stubList({
      data: {
        id: 'ws-120', type: 'workspaces', attributes: { name: 'platform' },
        relationships: { organization: { data: { id: 'acme', type: 'organizations' } } },
      },
    });
    const result = await workspacesApi.getById('ws-120');
    expect(url().pathname).toMatch(/\/workspaces\/ws-120$/);
    expect(result).toMatchObject({ id: 'ws-120', name: 'platform', organization_name: 'acme' });
  });

  it('searches and pages tag values without splitting keys or values on equals signs', async () => {
    const url = stubList({
      data: [{
        id: 'team%3Dname=blue%3Dgreen', type: 'workspace-tag-values',
        attributes: { key: 'team=name', value: 'blue=green', 'workspace-count': 41 },
      }],
      meta: { pagination },
    });
    const result = await workspacesApi.tagValues('acme', { q: 'blue=', page: 2, pageSize: 20 });
    const request = url();
    expect(request.pathname).toMatch(/\/organizations\/acme\/workspace-tag-values$/);
    expect(Object.fromEntries(request.searchParams)).toEqual({ q: 'blue=', 'page[number]': '2', 'page[size]': '20' });
    expect(result).toEqual({
      data: [{ id: 'team%3Dname=blue%3Dgreen', key: 'team=name', value: 'blue=green', workspaceCount: 41 }],
      meta: { pagination },
    });
  });
});

describe('variable set ownership and attachments', () => {
  const resource = (id: string, type: string, parentId: string) => ({
    id, type: 'varsets', attributes: { name: id, global: false },
    relationships: { parent: { data: { type, id: parentId } } },
  });

  it('uses the parent relationship to identify project owners in the list', async () => {
    captureRequest({ data: [resource('varset-1', 'projects', 'prj-1'), resource('varset-2', 'organizations', 'acme')] });
    expect(await variableSetsApi.list('acme')).toEqual([
      expect.objectContaining({ project_id: 'prj-1' }),
      expect.objectContaining({ project_id: undefined }),
    ]);
  });

  it('uses the parent relationship to identify the owner when opening a set', async () => {
    captureRequest({ data: resource('varset-1', 'projects', 'prj-1') });
    expect(await variableSetsApi.get('acme', 'varset-1')).toEqual(expect.objectContaining({ project_id: 'prj-1' }));
  });

  it('reads embedded variables and accepts identifier-only attachments', async () => {
    captureRequest({ data: {
      id: 'varset-1', type: 'varsets',
      attributes: { name: 'Regional', global: true, priority: true },
      relationships: {
        vars: { data: [{ id: 'var-1', type: 'vars', attributes: { key: 'REGION', value: 'eu', category: 'env', hcl: true } }] },
        projects: { data: [{ id: 'prj-1', type: 'projects' }] },
        workspaces: { data: [{ id: 'ws-1', type: 'workspaces' }] },
      },
    } });

    await expect(variableSetsApi.get('acme', 'varset-1')).resolves.toMatchObject({
      name: 'Regional', scope: 'organization', priority: true,
      variables: [{ id: 'var-1', variable_set_id: 'varset-1', key: 'REGION', value: 'eu', category: 'env', hcl: true, sensitive: false }],
      projects: [{ id: 'prj-1', name: '' }], workspaces: [{ id: 'ws-1', name: '' }],
    });
  });

  it('reads timestamps on variable set variables and defaults absent values', async () => {
    captureRequest({ data: [{ id: 'var-1', type: 'vars', attributes: { key: 'REGION', 'created-at': '2026-12-01', 'updated-at': '2026-12-02' } }] });

    await expect(variableSetsApi.listVariables('acme', 'varset-1')).resolves.toMatchObject([{
      id: 'var-1', variable_set_id: 'varset-1', key: 'REGION', value: '', category: 'terraform',
      hcl: false, sensitive: false, created_at: '2026-12-01', updated_at: '2026-12-02',
    }]);
  });

  it('sends the project owner, attachments, and initial variables in one create request', async () => {
    const captured = captureRequest({ data: resource('varset-1', 'projects', 'prj-1') });
    const data = {
      name: 'Regional', scope: 'workspace' as const, parentType: 'projects' as const, parentId: 'prj-1',
      projectIds: ['prj-1'], workspaceIds: ['ws-1'],
      variables: [{ key: 'REGION', value: 'eu', category: 'env' as const, sensitive: false, description: '' }],
    };
    await variableSetsApi.create('acme', data);
    expect(captured().body).toMatchObject({
      data: {
        attributes: { global: false },
        relationships: {
          parent: { data: { type: 'projects', id: 'prj-1' } },
          projects: { data: [{ type: 'projects', id: 'prj-1' }] },
          workspaces: { data: [{ type: 'workspaces', id: 'ws-1' }] },
          vars: { data: [{ type: 'vars', attributes: data.variables[0] }] },
        },
      },
    });
  });

  it('replaces only the attachment lists supplied to PATCH, including an empty list', async () => {
    const captured = captureRequest({ data: resource('varset-1', 'projects', 'prj-1') });
    const update = { name: 'Regional', workspaceIds: [], expectedWorkspaceIds: ['ws-1'] };
    await variableSetsApi.update('acme', 'varset-1', update);
    expect(captured().body).toEqual({
      data: {
        type: 'varsets',
        attributes: { name: 'Regional' },
        meta: { 'expected-workspace-ids': ['ws-1'] },
        relationships: { workspaces: { data: [] } },
      },
    });
  });
});

describe('replacing tags', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it.each([
    { type: 'projects', id: 'prj-1', setTags: projectsApi.setTags },
    { type: 'workspaces', id: 'ws-1', setTags: workspacesApi.setTags },
  ])('clears tags through the $type update', async ({ type, id, setTags }) => {
    const sent = captureRequest({ data: { id, type, attributes: {} } });

    await setTags(id, []);

    const request = sent();
    expect(request.url).toMatch(new RegExp(`/${type}/${id}$`));
    expect(request.method).toBe('PATCH');
    expect(request.body).toEqual({
      data: { type, id, relationships: { 'tag-bindings': { data: [] } } },
    });
  });
});
