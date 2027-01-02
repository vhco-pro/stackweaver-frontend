// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

/**
 * Ansible JSON:API Helper Functions
 * 
 * These transform JSON:API resources to flat objects for backward compatibility.
 * Separated from jsonapi.ts to avoid circular dependency with ansible.ts
 */

import type {
  AnsibleAgentPoolSource,
  AnsibleJob,
  AnsibleJobStatus,
  AnsibleJobType,
  AnsibleJobWait,
  AnsibleLaunchPool,
  AnsibleLaunchPools,
  AnsibleTemplateJobType,
  AnsiblePlaybook,
  AnsibleInventory,
  AnsibleCredential,
  AnsibleCredentialType,
  CredentialInputValue,
  CredentialTypeInputs,
  AnsibleJobTemplate,
  AnsibleTemplateRun,
  AnsibleInventoryHost,
  AnsibleInventoryGroup,
  AnsibleJobEvent,
  AnsibleInventorySource,
  AnsibleSchedule,
  AnsibleWorkflow,
  EffectiveVariablesPreview,
  PlaybookFileEntry,
  InventoryType,
  CredentialType,
  InventorySourceType,
  InventorySourceStatus,
  ScheduleType,
  ScheduleRunKind,
  ScheduleRunStatus,
  ScheduleRunCounts,
  ScheduleStatus,
  PlaybookSourceMode,
} from '@/api/ansible';
import { placementFromAttributes } from '@/lib/placement';

import type { JsonApiListResponse, JsonApiResource } from './jsonapi';
import { getAttribute, getRelationship, getRelationships } from './jsonapi';

/**
 * Transform JSON:API resource to flat AnsibleJob object
 */

/**
 * An attribute the API may not report: undefined when the key is absent, so a page can tell an
 * older API from an empty value and hide what the attribute feeds.
 */
function presentAttribute<T>(resource: JsonApiResource, name: string): T | undefined {
  const attrs = resource.attributes ?? {};
  return name in attrs ? (attrs[name] as T) : undefined;
}

/** A template's `recent-runs`: undefined when absent, null when the caller may not read its jobs. */
function templateRuns(resource: JsonApiResource): AnsibleTemplateRun[] | null | undefined {
  const raw = presentAttribute<Record<string, unknown>[] | null>(resource, 'recent-runs');
  if (raw === undefined || raw === null) return raw;
  return raw.map((r) => ({
    id: typeof r.id === 'string' ? r.id : '',
    status: typeof r.status === 'string' ? r.status : '',
    created_at: typeof r['created-at'] === 'string' ? r['created-at'] : '',
    finished_at: typeof r['finished-at'] === 'string' ? r['finished-at'] : undefined,
    job_count: typeof r['job-count'] === 'number' ? r['job-count'] : 1,
    failed_job_id: typeof r['failed-job-id'] === 'string' ? r['failed-job-id'] : undefined,
  }));
}

/** One inventory-sync warning as the job resource's `inventory-sync-warnings` attribute carries it. */
interface InventorySyncWarningAttributes {
  kind?: string;
  'source-id'?: string;
  'source-name'?: string;
  'failed-at'?: string;
  error?: string;
  'last-successful-sync-at'?: string | null;
}

/** What JSON.parse and JSON offer beyond their types here: the text a number was written as, and a value written as given. */
type SourceReviver = (key: string, value: unknown, context?: { source?: string }) => unknown;
const rawJSON = (JSON as { rawJSON?: (text: string) => { readonly rawJSON: string } }).rawJSON;

/** A scalar in the query cache, emitted as a JSON number when serialized. */
export class ExactNumber {
  readonly token: string;

  constructor(token: string) {
    this.token = token;
  }

  toJSON() {
    return rawJSON?.(this.token);
  }
}

/** Leave ordinary numbers as primitives and keep tokens that JSON.stringify would change. */
export function exactNumber(value: number, token: string): number | ExactNumber {
  return rawJSON && JSON.stringify(value) !== token ? new ExactNumber(token) : value;
}

export function parseExactNumbers(text: string): unknown {
  const asWritten: SourceReviver = (_, value, context) =>
    typeof value === 'number' && context?.source ? exactNumber(value, context.source) : value;
  return JSON.parse(text, asWritten);
}

/** Restore the exact values only in the extra-vars fields of Ansible API resources. */
export function parseExtraVarsDocument(text: string): unknown {
  return parseAnsibleDocument(text, false);
}

/** The template preview puts extra vars beside entries from other sources. */
export function parseEffectiveVariablesDocument(text: string): unknown {
  type Document = { meta?: { 'effective-variables'?: EffectiveVariablesPreview } } | null;
  const entriesFrom = (doc: Document) => doc?.meta?.['effective-variables']?.entries ?? [];
  const doc = JSON.parse(text) as Document;
  const entries = entriesFrom(doc);
  if (!rawJSON || !entries.some((entry) => entry.source === 'template-extra-vars')) return doc;

  const exact = entriesFrom(parseExactNumbers(text) as Document);
  for (const [index, entry] of entries.entries()) {
    if (entry.source === 'template-extra-vars') entry.value = exact[index].value;
  }
  return doc;
}

/**
 * Parses the document of one job. JSON.parse rounds a large integer, so what the job's play published is
 * also kept as formatted text, in `artifacts-text`. A browser that cannot tell how a number was written
 * leaves that out.
 */
export function parseJobDocument(text: string): unknown {
  return parseAnsibleDocument(text, true);
}

/**
 * Parses the document of one inventory. Its own variables are also kept as formatted text with every digit
 * of a number, in `variables-text`, for the form that edits them. A browser that cannot tell how a number
 * was written leaves that out.
 */
export function parseInventoryDocument(text: string): unknown {
  type Document = { data?: { attributes?: Record<string, unknown> } } | null;
  const doc = JSON.parse(text) as Document;
  const attributes = doc?.data?.attributes;
  if (!rawJSON || !attributes?.variables) return doc;
  const exact = (parseExactNumbers(text) as Document)?.data?.attributes?.variables;
  attributes['variables-text'] = JSON.stringify(exact, null, 2);
  return doc;
}

function parseAnsibleDocument(text: string, showArtifacts: boolean): unknown {
  type Attributes = Record<string, unknown> & { config?: Record<string, unknown> };
  type Resource = { attributes?: Attributes };
  type Document = { data?: Resource | Resource[]; included?: Resource[] } | null;
  const resources = (doc: Document) => [
    ...(Array.isArray(doc?.data) ? doc.data : doc?.data ? [doc.data] : []),
    ...(doc?.included ?? []),
  ];
  const doc = JSON.parse(text) as Document;
  const items = resources(doc);
  const objectExtraVars = (attrs: Attributes | undefined) =>
    attrs?.['extra-vars'] !== null && typeof attrs?.['extra-vars'] === 'object';
  if (!rawJSON || !items.some(({ attributes: attrs }) =>
    objectExtraVars(attrs) || attrs?.config?.extra_vars || (showArtifacts && attrs?.artifacts))) return doc;

  const exact = resources(parseExactNumbers(text) as Document);
  for (const [index, { attributes }] of items.entries()) {
    const source = exact[index]?.attributes;
    if (!attributes || !source) continue;
    if (objectExtraVars(attributes)) attributes['extra-vars'] = source['extra-vars'];
    if (attributes.config?.extra_vars && source.config) attributes.config.extra_vars = source.config.extra_vars;
    if (showArtifacts && attributes.artifacts) attributes['artifacts-text'] = JSON.stringify(source.artifacts, null, 2);
  }
  return doc;
}

/**
 * Parses a page of a job's events. A large integer in a task's result, such as an ID, becomes the text of its
 * digits, because a number would round it: where a result is shown as JSON it stands in quotes. A browser
 * that cannot tell how a number was written shows it rounded.
 */
export function parseJobEvents(text: string): unknown {
  // A shorter integer is exact, and a reviver makes a large page slow to read.
  if (!/\d{16}/.test(text)) return JSON.parse(text);
  const exactIntegers: SourceReviver = (_, value, context) =>
    typeof value === 'number' && context?.source && /^-?\d+$/.test(context.source) && String(value) !== context.source
      ? context.source
      : value;
  return JSON.parse(text, exactIntegers);
}

export function getAnsibleJobFromJsonApi(resource: JsonApiResource): AnsibleJob {
  return {
    id: resource.id,
    project_id: getRelationship(resource, 'project')?.id || '',
    playbook_id: getRelationship(resource, 'playbook')?.id || '',
    playbook_name: getAttribute<string>(resource, 'playbook-name'),
    source_commit: presentAttribute<string>(resource, 'source-commit'),
    source_mode: presentAttribute<PlaybookSourceMode | ''>(resource, 'source-mode'),
    source_vcs_provider: presentAttribute<string>(resource, 'source-vcs-provider'),
    source_repository: presentAttribute<string>(resource, 'source-repository'),
    source_vcs_account: presentAttribute<string>(resource, 'source-vcs-account'),
    callback_address: presentAttribute<string>(resource, 'callback-address'),
    job_type: getAttribute<AnsibleJobType>(resource, 'job-type'),
    check_mode: presentAttribute<boolean>(resource, 'check-mode'),
    inventory_id: getRelationship(resource, 'inventory')?.id || '',
    job_template_id: getRelationship(resource, 'template')?.id,
    credential_ids: getRelationships(resource, 'credentials').map((r) => r.id),
    name: getAttribute<string>(resource, 'name', '') || '',
    status: (getAttribute<string>(resource, 'status', 'pending') || 'pending') as AnsibleJobStatus,
    extra_vars: getAttribute<Record<string, unknown>>(resource, 'extra-vars'),
    extra_vars_withheld: getAttribute<boolean>(resource, 'extra-vars-withheld'),
    limit: getAttribute<string>(resource, 'limit'),
    tags: getAttribute<string>(resource, 'tags'),
    skip_tags: getAttribute<string>(resource, 'skip-tags'),
    verbosity: getAttribute<number>(resource, 'verbosity', 0) || 0,
    forks: getAttribute<number>(resource, 'forks', 0) ?? 0,
    become: getAttribute<boolean>(resource, 'become-enabled', false) || false,
    become_user: getAttribute<string>(resource, 'become-user'),
    hosts_ok: getAttribute<number>(resource, 'hosts-ok', 0) || 0,
    hosts_changed: getAttribute<number>(resource, 'hosts-changed', 0) || 0,
    hosts_failed: getAttribute<number>(resource, 'hosts-failed', 0) || 0,
    hosts_skipped: getAttribute<number>(resource, 'hosts-skipped', 0) || 0,
    hosts_unreachable: getAttribute<number>(resource, 'hosts-unreachable', 0) || 0,
    hosts_rescued: getAttribute<number>(resource, 'hosts-rescued'),
    hosts_ignored: getAttribute<number>(resource, 'hosts-ignored'),
    has_warnings: getAttribute<boolean>(resource, 'has-warnings'),
    warnings_count: getAttribute<number>(resource, 'warnings-count'),
    started_at: getAttribute<string>(resource, 'started-at'),
    finished_at: getAttribute<string>(resource, 'finished-at'),
    output: getAttribute<string>(resource, 'output'),
    error_message: getAttribute<string>(resource, 'error-message'),
    timeout_seconds: getAttribute<number>(resource, 'timeout-seconds'),
    timeout_level: getAttribute<string>(resource, 'timeout-level'),
    timed_out: getAttribute<boolean>(resource, 'timed-out'),
    timeout_phase: getAttribute<AnsibleJob['timeout_phase']>(resource, 'timeout-phase'),
    created_by: getRelationship(resource, 'created-by')?.id,
    created_at: getAttribute<string>(resource, 'created-at', '') || '',
    updated_at: getAttribute<string>(resource, 'updated-at', '') || '',
    schedule_id: getRelationship(resource, 'schedule')?.id,
    inventory_sync_id: getRelationship(resource, 'inventory-sync')?.id,
    scheduled_for: getAttribute<string | null>(resource, 'scheduled-for'),
    launch_type: presentAttribute<string>(resource, 'launch-type'),
    workflow_job_id: getRelationship(resource, 'workflow-job')?.id,
    agent_pool_id: getRelationship(resource, 'agent-pool')?.id,
    agent_pool_name: getAttribute<string>(resource, 'agent-pool-name'),
    agent_pool_source: presentAttribute<AnsibleAgentPoolSource>(resource, 'agent-pool-source'),
    runner_id: getRelationship(resource, 'runner')?.id,
    runner_name: getAttribute<string>(resource, 'runner-name'),
    slice_group_id: getAttribute<string>(resource, 'slice-group-id'),
    slice_number: getAttribute<number>(resource, 'slice-number'),
    slice_count: getAttribute<number>(resource, 'slice-count'),
    inventory_sync_warnings: (getAttribute<InventorySyncWarningAttributes[]>(resource, 'inventory-sync-warnings') || []).map(w => ({
      kind: w.kind ?? '',
      source_id: w['source-id'] ?? '',
      source_name: w['source-name'] ?? '',
      failed_at: w['failed-at'] ?? '',
      error: w.error ?? '',
      last_successful_sync_at: w['last-successful-sync-at'] ?? null,
    })),
    waiting_for: getAttribute<AnsibleJobWait[]>(resource, 'waiting-for'),
    artifacts: getAttribute<Record<string, unknown>>(resource, 'artifacts'),
    artifacts_text: getAttribute<string>(resource, 'artifacts-text'),
    artifacts_hidden: getAttribute<boolean>(resource, 'artifacts-hidden'),
    artifacts_dropped: getAttribute<boolean>(resource, 'artifacts-dropped'),
    placement: placementFromAttributes(getAttribute<unknown>(resource, 'placement')),
  };
}

/**
 * Transform JSON:API resource to flat AnsiblePlaybook object
 */
export function getAnsiblePlaybookFromJsonApi(resource: JsonApiResource): AnsiblePlaybook {
  return {
    id: resource.id,
    project_id: getRelationship(resource, 'project')?.id || '',
    name: getAttribute<string>(resource, 'name', '') || '',
    description: getAttribute<string>(resource, 'description'),
    vcs_connection_id: getRelationship(resource, 'vcs-connection')?.id,
    vcs_repository: getAttribute<string>(resource, 'vcs-repository'),
    vcs_repository_id: getAttribute<string>(resource, 'vcs-repository-id'),
    vcs_repository_current: getAttribute<string>(resource, 'vcs-repository-current'),
    vcs_status: getAttribute<AnsiblePlaybook['vcs_status']>(resource, 'vcs-status'),
    vcs_branch: getAttribute<string>(resource, 'vcs-branch'),
    vcs_provider: getAttribute<string>(resource, 'vcs-provider'),
    vcs_account_name: getAttribute<string>(resource, 'vcs-account-name'),
    playbook_path: getAttribute<string>(resource, 'playbook-path', '') || '',
    source_mode: getAttribute<string>(resource, 'source-mode'),
    update_cache_timeout: presentAttribute<number>(resource, 'update-cache-timeout'),
    cached_commit_subject: presentAttribute<string>(resource, 'cached-commit-subject'),
    cached_commit_author: presentAttribute<string>(resource, 'cached-commit-author'),
    snapshot_current: presentAttribute<boolean>(resource, 'snapshot-current'),
    last_synced_at: getAttribute<string>(resource, 'last-sync-at'),
    last_sync_status: getAttribute<string>(resource, 'last-sync-status'),
    last_sync_commit: getAttribute<string>(resource, 'last-sync-commit'),
    sync_image_pull: getAttribute<string>(resource, 'sync-image-pull'),
    last_sync_error: getAttribute<string>(resource, 'last-sync-error'),
    cached_commit: getAttribute<string>(resource, 'cached-commit'),
    cached_at: getAttribute<string>(resource, 'cached-at'),
    cached_size_bytes: getAttribute<number>(resource, 'cached-size-bytes'),
    created_at: getAttribute<string>(resource, 'created-at', '') || '',
    updated_at: getAttribute<string>(resource, 'updated-at', '') || '',
  };
}

/**
 * Transform an `ansible-playbook-files` resource (a playbook candidate file in a
 * repository, its id the file path) to a flat PlaybookFileEntry. A registered
 * file relates to its playbook, which names the playbook by id only.
 */
export function getPlaybookFileFromJsonApi(resource: JsonApiResource): PlaybookFileEntry {
  return {
    path: resource.id,
    name: getAttribute<string>(resource, 'name', '') || '',
    registered: getAttribute<boolean>(resource, 'registered', false) || false,
    playbook_id: getRelationship(resource, 'playbook')?.id,
  };
}

/**
 * Transform JSON:API resource to flat AnsibleInventory object
 */
export function getAnsibleInventoryFromJsonApi(resource: JsonApiResource): AnsibleInventory {
  const typeAttr = getAttribute<string>(resource, 'inventory-type') || getAttribute<string>(resource, 'type') || 'static';
  // Map "scm" to "vcs" for backward compatibility
  const type = typeAttr === 'scm' ? 'vcs' : typeAttr;
  return {
    id: resource.id,
    organization_id: getRelationship(resource, 'organization')?.id || '',
    project_id: getRelationship(resource, 'project')?.id,
    name: getAttribute<string>(resource, 'name', '') || '',
    description: getAttribute<string>(resource, 'description'),
    type: type as InventoryType,
    variables: getAttribute<Record<string, unknown>>(resource, 'variables'),
    variables_text: presentAttribute<string>(resource, 'variables-text'),
    synced_variables: getAttribute<Record<string, unknown>>(resource, 'synced-variables'),
    variables_display: presentAttribute<Record<string, string>>(resource, 'variables-display'),
    synced_variables_display: presentAttribute<Record<string, string>>(resource, 'synced-variables-display'),
    vcs_connection_id: getRelationship(resource, 'vcs-connection')?.id ?? getAttribute<string>(resource, 'vcs-connection-id'),
    vcs_provider: getAttribute<string>(resource, 'vcs-provider'),
    vcs_account_name: getAttribute<string>(resource, 'vcs-account-name'),
    vcs_repository: getAttribute<string>(resource, 'vcs-repository'),
    vcs_repository_id: getAttribute<string>(resource, 'vcs-repository-id'),
    vcs_repository_current: getAttribute<string>(resource, 'vcs-repository-current'),
    vcs_status: getAttribute<AnsiblePlaybook['vcs_status']>(resource, 'vcs-status'),
    vcs_branch: getAttribute<string>(resource, 'vcs-branch'),
    inventory_path: getAttribute<string>(resource, 'inventory-path'),
    identity_binding_id: getAttribute<string | null>(resource, 'identity-binding-id') ?? null,
    credential_id: resource.relationships?.credential ? getRelationship(resource, 'credential')?.id ?? null : undefined,
    credential_name: getAttribute<string>(resource, 'credential-name'),
    last_sync_at: getAttribute<string>(resource, 'last-sync-at'),
    last_sync_status: getAttribute<string>(resource, 'last-sync-status'),
    last_sync_error: getAttribute<string>(resource, 'last-sync-error'),
    last_sync_hosts_discovered: getAttribute<number>(resource, 'last-sync-hosts-discovered'),
    last_sync_log: getAttribute<string>(resource, 'last-sync-log'),
    update_on_launch: getAttribute<boolean>(resource, 'update-on-launch'),
    update_cache_timeout: getAttribute<number>(resource, 'update-cache-timeout'),
    require_refresh: getAttribute<boolean>(resource, 'require-refresh'),
    sync_schedulable: getAttribute<boolean>(resource, 'sync-schedulable'),
    source_vars: getAttribute<string>(resource, 'source-vars'),
    constructed_limit: getAttribute<string>(resource, 'constructed-limit'),
    constructed_cache_timeout: getAttribute<number>(resource, 'constructed-cache-timeout', 0) || 0,
    input_inventories: getAttribute<{ id: string; name: string }[]>(resource, 'input-inventories'),
    created_at: getAttribute<string>(resource, 'created-at', '') || '',
    updated_at: getAttribute<string>(resource, 'updated-at', '') || '',
  };
}

/**
 * Transform JSON:API resource to flat AnsibleCredential object
 */
export function getAnsibleCredentialFromJsonApi(resource: JsonApiResource): AnsibleCredential {
  return {
    id: resource.id,
    organization_id: getRelationship(resource, 'organization')?.id || '',
    project_id: resource.relationships?.project ? getRelationship(resource, 'project')?.id ?? null : undefined,
    name: getAttribute<string>(resource, 'name', '') || '',
    description: getAttribute<string>(resource, 'description'),
    type: (getAttribute<string>(resource, 'credential-type') || getAttribute<string>(resource, 'type')) as CredentialType,
    username: getAttribute<string>(resource, 'username'),
    azure_subscription_id: getAttribute<string>(resource, 'azure-subscription-id'),
    azure_cloud_environment: getAttribute<string>(resource, 'azure-cloud-environment'),
    ssh_become_user: getAttribute<string>(resource, 'ssh-become-user'),
    become_method: getAttribute<string>(resource, 'become-method'),
    ssh_port: getAttribute<number | null>(resource, 'ssh-port'),
    has_ssh_private_key: getAttribute<boolean>(resource, 'has-ssh-private-key'),
    has_ssh_passphrase: getAttribute<boolean>(resource, 'has-ssh-passphrase'),
    has_password: getAttribute<boolean>(resource, 'has-password'),
    has_become_password: getAttribute<boolean>(resource, 'has-become-password'),
    ssh_certificate: getAttribute<string>(resource, 'ssh-certificate'),
    has_aws_session_token: getAttribute<boolean>(resource, 'has-aws-session-token'),
    applies_connection_settings: getAttribute<boolean>(resource, 'applies-connection-settings'),
    vault_id: getAttribute<string>(resource, 'vault-id'),
    credential_type_id: getRelationship(resource, 'credential-type')?.id,
    credential_type_name: getAttribute<string>(resource, 'credential-type-name'),
    inputs: getAttribute<Record<string, CredentialInputValue>>(resource, 'inputs'),
    secret_inputs_set: getAttribute<string[]>(resource, 'secret-inputs-set'),
    created_at: getAttribute<string>(resource, 'created-at', '') || '',
    updated_at: getAttribute<string>(resource, 'updated-at', '') || '',
  };
}

/**
 * Transform JSON:API resource to flat AnsibleCredentialType object
 */
export function getAnsibleCredentialTypeFromJsonApi(resource: JsonApiResource): AnsibleCredentialType {
  return {
    id: resource.id,
    name: getAttribute<string>(resource, 'name', '') || '',
    description: getAttribute<string>(resource, 'description', '') || '',
    inputs: getAttribute<CredentialTypeInputs>(resource, 'inputs') ?? {},
    inputs_version: getAttribute<string>(resource, 'inputs-version'),
    injectors: getAttribute<Record<string, unknown>>(resource, 'injectors') ?? {},
    credential_count: getAttribute<number>(resource, 'credential-count', 0) ?? 0,
  };
}

/**
 * Transform JSON:API resource to flat AnsibleJobTemplate object
 */
export function getAnsibleJobTemplateFromJsonApi(resource: JsonApiResource): AnsibleJobTemplate {
  return {
    id: resource.id,
    project_id: getRelationship(resource, 'project')?.id || '',
    playbook_id: getRelationship(resource, 'playbook')?.id || '',
    inventory_id: getRelationship(resource, 'inventory')?.id || '',
    credential_ids: getRelationships(resource, 'credentials').map((r) => r.id),
    agent_pool_id: getRelationship(resource, 'agent-pool')?.id,
    name: getAttribute<string>(resource, 'name', '') || '',
    description: getAttribute<string>(resource, 'description'),
    extra_vars: getAttribute<Record<string, unknown>>(resource, 'extra-vars'),
    limit: getAttribute<string>(resource, 'limit'),
    tags: getAttribute<string>(resource, 'tags'),
    skip_tags: getAttribute<string>(resource, 'skip-tags'),
    verbosity: getAttribute<number>(resource, 'verbosity', 0) || 0,
    forks: getAttribute<number>(resource, 'forks', 0) ?? 0,
    become: getAttribute<boolean>(resource, 'become-enabled', false) || false,
    become_user: getAttribute<string>(resource, 'become-user'),
    enabled: getAttribute<boolean>(resource, 'enabled', true) ?? true,
    diff_mode: getAttribute<boolean>(resource, 'diff-mode', false) ?? false,
    timeout_seconds: getAttribute<number>(resource, 'timeout-seconds', 0) || 0,
    run_image_id: getAttribute<string | null>(resource, 'run-image-id', null) ?? null,
    identity_binding_id: getAttribute<string | null>(resource, 'identity-binding-id', null) ?? null,
    allow_simultaneous: getAttribute<boolean>(resource, 'allow-simultaneous', false) || false,
    retention_days: getAttribute<number | null>(resource, 'retention-days', null),
    job_slice_count: getAttribute<number>(resource, 'job-slice-count', 1) || 1,
    allow_callbacks: getAttribute<boolean>(resource, 'allow-callbacks', false) || false,
    launch_on_webhook: getAttribute<boolean>(resource, 'launch-on-webhook', false) || false,
    launch_on_inventory_change: presentAttribute<boolean>(resource, 'launch-on-inventory-change'),
    inventory_change_launch_error: presentAttribute<{ message: string; at: string } | null>(resource, 'inventory-change-launch-error'),
    host_config_key: getAttribute<string>(resource, 'host-config-key'),
    // Absent on an API without template job types, which is how the pages detect one (#1376).
    job_type: presentAttribute<AnsibleTemplateJobType>(resource, 'job-type'),
    ask_job_type_on_launch: presentAttribute<boolean>(resource, 'ask-job-type-on-launch'),
    ask_diff_mode_on_launch: presentAttribute<boolean>(resource, 'ask-diff-mode-on-launch'),
    // Absent on an API without launch prompts, which is how the pages detect one (#1118).
    ask_variables_on_launch: presentAttribute<boolean>(resource, 'ask-variables-on-launch'),
    ask_limit_on_launch: presentAttribute<boolean>(resource, 'ask-limit-on-launch'),
    ask_tags_on_launch: presentAttribute<boolean>(resource, 'ask-tags-on-launch'),
    ask_skip_tags_on_launch: presentAttribute<boolean>(resource, 'ask-skip-tags-on-launch'),
    ask_source_mode_on_launch: presentAttribute<boolean>(resource, 'ask-source-mode-on-launch'),
    playbook_source_mode: presentAttribute<PlaybookSourceMode | null>(resource, 'playbook-source-mode'),
    recent_runs: templateRuns(resource),
    created_at: getAttribute<string>(resource, 'created-at', '') || '',
    updated_at: getAttribute<string>(resource, 'updated-at', '') || '',
  };
}

/**
 * Transform JSON:API resource to flat AnsibleInventoryHost object
 */
export function getAnsibleHostFromJsonApi(resource: JsonApiResource): AnsibleInventoryHost {
  return {
    id: resource.id,
    inventory_id: getRelationship(resource, 'inventory')?.id || '',
    name: getAttribute<string>(resource, 'name', '') || '',
    description: getAttribute<string>(resource, 'description'),
    hostname: getAttribute<string>(resource, 'hostname'),
    port: getAttribute<number | null>(resource, 'port', null) ?? null,
    variables: getAttribute<Record<string, unknown>>(resource, 'variables'),
    variables_display: presentAttribute<Record<string, string>>(resource, 'variables-display'),
    enabled: getAttribute<boolean>(resource, 'enabled') ?? true,
    enabled_by_source_id: resource.relationships && 'enabled-by-source' in resource.relationships
      ? getRelationship(resource, 'enabled-by-source')?.id ?? null
      : undefined,
    created_at: getAttribute<string>(resource, 'created-at', '') || '',
    updated_at: getAttribute<string>(resource, 'updated-at', '') || '',
  };
}

/**
 * Transform JSON:API resource to flat AnsibleInventoryGroup object
 */
export function getAnsibleGroupFromJsonApi(resource: JsonApiResource): AnsibleInventoryGroup {
  return {
    id: resource.id,
    inventory_id: getRelationship(resource, 'inventory')?.id || '',
    parent_id: getRelationship(resource, 'parent')?.id,
    name: getAttribute<string>(resource, 'name', '') || '',
    description: getAttribute<string>(resource, 'description'),
    variables: getAttribute<Record<string, unknown>>(resource, 'variables'),
    synced_variables: getAttribute<Record<string, unknown>>(resource, 'synced-variables'),
    variables_display: presentAttribute<Record<string, string>>(resource, 'variables-display'),
    synced_variables_display: presentAttribute<Record<string, string>>(resource, 'synced-variables-display'),
    created_at: getAttribute<string>(resource, 'created-at', '') || '',
    updated_at: getAttribute<string>(resource, 'updated-at', '') || '',
  };
}

/**
 * Transform JSON:API resource to flat AnsibleJobEvent object
 */
export function getAnsibleJobEventFromJsonApi(resource: JsonApiResource): AnsibleJobEvent {
  return {
    id: resource.id,
    job_id: getRelationship(resource, 'job')?.id || '',
    event_type: getAttribute<string>(resource, 'event-type', '') || '',
    event_data: getAttribute<Record<string, unknown>>(resource, 'event-data'),
    host: getAttribute<string>(resource, 'host'),
    task: getAttribute<string>(resource, 'task'),
    play: getAttribute<string>(resource, 'play'),
    role: getAttribute<string>(resource, 'role'),
    counter: getAttribute<number>(resource, 'counter', 0) || 0,
    stdout: getAttribute<string>(resource, 'stdout'),
    stderr: getAttribute<string>(resource, 'stderr'),
    changed: getAttribute<boolean>(resource, 'changed'),
    failed: getAttribute<boolean>(resource, 'failed'),
    skipped: getAttribute<boolean>(resource, 'skipped'),
    timestamp: getAttribute<string>(resource, 'timestamp'),
    created_at: getAttribute<string>(resource, 'created-at', '') || '',
  };
}

/**
 * Transform JSON:API resource to flat AnsibleInventorySource object
 */
export function getAnsibleInventorySourceFromJsonApi(resource: JsonApiResource): AnsibleInventorySource {
  return {
    id: resource.id,
    inventory_id: getRelationship(resource, 'inventory')?.id || '',
    name: getAttribute<string>(resource, 'name', '') || '',
    description: getAttribute<string>(resource, 'description'),
    type: (getAttribute<string>(resource, 'source-type') || getAttribute<string>(resource, 'type') || 'aws') as InventorySourceType,
    credential_id: getRelationship(resource, 'credential')?.id,
    config: getAttribute<Record<string, unknown>>(resource, 'config') || {},
    update_on_launch: getAttribute<boolean>(resource, 'update-on-launch', true) ?? true,
    update_cache_timeout: getAttribute<number>(resource, 'update-cache-timeout', 0) || 0,
    sync_timeout: getAttribute<number>(resource, 'sync-timeout', 0) || 0,
    run_image_id: getAttribute<string | null>(resource, 'run-image-id', null) ?? null,
    identity_binding_id: getAttribute<string | null>(resource, 'identity-binding-id', null) ?? null,
    overwrite: getAttribute<boolean>(resource, 'overwrite', false) ?? false,
    overwrite_vars: getAttribute<boolean>(resource, 'overwrite-vars', false) ?? false,
    verbosity: getAttribute<number>(resource, 'verbosity', 0) || 0,
    group_by_instance_id: getAttribute<boolean>(resource, 'group-by-instance-id', false) ?? false,
    group_by_region: getAttribute<boolean>(resource, 'group-by-region', true) ?? true,
    group_by_availability_zone: getAttribute<boolean>(resource, 'group-by-availability-zone', false) ?? false,
    group_by_tag: getAttribute<string>(resource, 'group-by-tag'),
    hostname_var: getAttribute<string>(resource, 'hostname-var', 'public_ip') || 'public_ip',
    instance_filters: getAttribute<string>(resource, 'instance-filters'),
    enabled_var: presentAttribute<string>(resource, 'enabled-var'),
    enabled_value: presentAttribute<string>(resource, 'enabled-value'),
    // Sync status
    status: (getAttribute<string>(resource, 'status') || 'never_synced') as InventorySourceStatus,
    last_sync_at: getAttribute<string>(resource, 'last-sync-at'),
    last_sync_error: getAttribute<string>(resource, 'last-sync-error'),
    last_sync_log: getAttribute<string>(resource, 'last-sync-log'),
    hosts_count: getAttribute<number>(resource, 'hosts-count', 0) || 0,
    enabled: getAttribute<boolean>(resource, 'enabled', true) ?? true,
    created_at: getAttribute<string>(resource, 'created-at', '') || '',
    updated_at: getAttribute<string>(resource, 'updated-at', '') || '',
  };
}

interface RawScheduleRun {
  kind: ScheduleRunKind;
  id: string;
  status: ScheduleRunStatus;
  'created-at': string;
  'scheduled-for'?: string | null;
  'started-at'?: string | null;
  'finished-at'?: string | null;
  reason?: string;
}

/**
 * A schedule's recent runs (the Schedules spec, S2), or nothing against an API without them: the
 * fields stay undefined, which is the pages' detection signal.
 */
function scheduleRunsOf(resource: JsonApiResource): Pick<AnsibleSchedule, 'recent_runs' | 'recent_runs_truncated' | 'recent_run_counts' | 'latest_failure' | 'last_run_followed'> {
  const followed = getAttribute<boolean>(resource, 'last-run-followed');
  const counts = getAttribute<ScheduleRunCounts>(resource, 'recent-run-counts');
  if (counts === undefined) return followed === undefined ? {} : { last_run_followed: followed };
  const runs = getAttribute<RawScheduleRun[]>(resource, 'recent-runs') ?? [];
  const failure = getAttribute<{ kind: ScheduleRunKind; id: string; 'created-at': string } | null>(resource, 'latest-failure');
  return {
    recent_runs: runs.map((r) => ({
      kind: r.kind, id: r.id, status: r.status, createdAt: r['created-at'],
      scheduledFor: r['scheduled-for'] ?? null, finishedAt: r['finished-at'] ?? null,
      ...(r['started-at'] === undefined ? {} : { startedAt: r['started-at'] }),
      ...(r.reason === undefined ? {} : { reason: r.reason }),
    })),
    recent_runs_truncated: getAttribute<boolean>(resource, 'recent-runs-truncated') ?? false,
    recent_run_counts: counts,
    latest_failure: failure ? { kind: failure.kind, id: failure.id, createdAt: failure['created-at'] } : null,
    ...(followed === undefined ? {} : { last_run_followed: followed }),
  };
}

/**
 * Transform JSON:API resource to flat AnsibleSchedule object
 */
export function getAnsibleScheduleFromJsonApi(resource: JsonApiResource): AnsibleSchedule {
  return {
    id: resource.id,
    organization_id: getRelationship(resource, 'organization')?.id || '',
    name: getAttribute<string>(resource, 'name', '') || '',
    description: getAttribute<string>(resource, 'description'),
    type: (getAttribute<string>(resource, 'schedule-type') || getAttribute<string>(resource, 'type') || 'job_template') as ScheduleType,
    status: (getAttribute<string>(resource, 'status') || 'enabled') as ScheduleStatus,
    job_template_id: getRelationship(resource, 'job-template')?.id,
    inventory_source_id: getRelationship(resource, 'inventory-source')?.id,
    playbook_id: getRelationship(resource, 'playbook')?.id,
    workflow_id: getRelationship(resource, 'workflow')?.id,
    inventory_id: getAttribute<string>(resource, 'inventory-id') || getRelationship(resource, 'inventory')?.id,
    cron: getAttribute<string>(resource, 'cron-expression', '') || '',
    timezone: getAttribute<string>(resource, 'timezone', 'UTC') || 'UTC',
    start_date_time: getAttribute<string>(resource, 'start-date-time'),
    end_date_time: getAttribute<string>(resource, 'end-date-time'),
    misfire_grace: getAttribute<number>(resource, 'misfire-grace'),
    config: getAttribute<Record<string, unknown>>(resource, 'config'),
    next_run_at: getAttribute<string>(resource, 'next-run-at'),
    last_run_at: getAttribute<string>(resource, 'last-run-at'),
    last_job_id: getRelationship(resource, 'last-job')?.id,
    last_work_item_id: getRelationship(resource, 'last-work-item')?.id,
    last_workflow_job_id: resource.relationships && 'last-workflow-job' in resource.relationships
      ? getRelationship(resource, 'last-workflow-job')?.id ?? null
      : undefined,
    last_run_status: getAttribute<string>(resource, 'last-run-status'),
    last_run_error: getAttribute<string>(resource, 'last-run-error'),
    last_skipped_at: getAttribute<string>(resource, 'last-skipped-at'),
    last_skip_reason: getAttribute<string>(resource, 'last-skip-reason'),
    last_occurrence_skipped: getAttribute<boolean>(resource, 'last-occurrence-skipped'),
    run_count: getAttribute<number>(resource, 'run-count', 0) || 0,
    ...scheduleRunsOf(resource),
    created_by: getRelationship(resource, 'created-by')?.id,
    created_at: getAttribute<string>(resource, 'created-at', '') || '',
    updated_at: getAttribute<string>(resource, 'updated-at', '') || '',
  };
}

/**
 * Transform JSON:API resource to flat AnsibleWorkflow object
 */
export function getAnsibleWorkflowFromJsonApi(resource: JsonApiResource): AnsibleWorkflow {
  return {
    id: resource.id,
    organization_id: getRelationship(resource, 'organization')?.id || '',
    project_id: getRelationship(resource, 'project')?.id,
    inventory_id: getRelationship(resource, 'inventory')?.id,
    name: getAttribute<string>(resource, 'name', '') || '',
    description: getAttribute<string>(resource, 'description'),
    allow_simultaneous: getAttribute<boolean>(resource, 'allow-simultaneous', false) || false,
    ask_variables_on_launch: getAttribute<boolean>(resource, 'ask-variables-on-launch', false) || false,
    ask_inventory_on_launch: getAttribute<boolean>(resource, 'ask-inventory-on-launch', false) || false,
    ask_limit_on_launch: getAttribute<boolean>(resource, 'ask-limit-on-launch', false) || false,
    extra_vars: getAttribute<Record<string, unknown>>(resource, 'extra-vars'),
    limit: getAttribute<string>(resource, 'limit'),
    survey_enabled: getAttribute<boolean>(resource, 'survey-enabled', false) || false,
    survey_spec: getAttribute<Record<string, unknown>>(resource, 'survey-spec'),
    created_at: getAttribute<string>(resource, 'created-at', '') || '',
    updated_at: getAttribute<string>(resource, 'updated-at', '') || '',
  };
}

/**
 * Transform a launch-pools read (#1376) to the pools a launch may use and its default's source.
 */
export function getAnsibleLaunchPoolsFromJsonApi(doc: JsonApiListResponse<JsonApiResource>): AnsibleLaunchPools {
  const source = doc.meta?.['default-source'];
  return {
    pools: (doc.data ?? []).map((resource): AnsibleLaunchPool => ({
      id: resource.id,
      name: getAttribute<string>(resource, 'name', '') || '',
      kind: getAttribute<string>(resource, 'kind') === 'hosted' ? 'hosted' : 'customer',
      default: getAttribute<boolean>(resource, 'default', false) || false,
    })),
    default_source: source === 'project' || source === 'organization' ? source : 'hosted',
  };
}

/**
 * Maps the launch-pools response. A 404 signals an API without the read.
 */
export async function readLaunchPools(
  read: () => Promise<JsonApiListResponse<JsonApiResource>>,
): Promise<AnsibleLaunchPools | null> {
  try {
    return getAnsibleLaunchPoolsFromJsonApi(await read());
  } catch (error: unknown) {
    if (error instanceof Error && 'status' in error && error.status === 404) return null;
    throw error;
  }
}

/** The label of a launch's "project default" choice: the default pool's name, or hosted capacity. */
export function projectDefaultPoolLabel(launchPools: AnsibleLaunchPools): string {
  const pool = launchPools.pools.find((p) => p.default);
  if (!pool || pool.kind === 'hosted') return 'Project default (hosted capacity)';
  return `Project default (${pool.name})`;
}

/**
 * The pools a launch may name besides the project default, in the order the dialogs list them:
 * hosted capacity first, then the agent pools. The default pool is left out, because the default
 * choice already runs there, unless it is the value already chosen.
 */
export function namedLaunchPoolChoices(launchPools: AnsibleLaunchPools, chosen = ''): AnsibleLaunchPool[] {
  const listed = launchPools.pools.filter((p) => !p.default || p.id === chosen);
  return [...listed.filter((p) => p.kind === 'hosted'), ...listed.filter((p) => p.kind !== 'hosted')];
}
