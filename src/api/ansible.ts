// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { apiClient, type RepositoryIdentity } from './client';
import { parseEffectiveVariablesDocument, parseExtraVarsDocument, parseInventoryDocument, parseJobDocument, parseJobEvents } from '@/utils/ansible-jsonapi';
import type { JsonApiResource, JsonApiResponse, JsonApiListResponse } from '@/utils/jsonapi';
import type { CaptureContentAttributes } from '@/lib/captureContent';
import type { Placement } from '@/lib/placement';

// ============================================================================
// Types - These are the FLAT interfaces for use in components after parsing
// ============================================================================

export type CredentialType = 
  | 'ssh' 
  | 'machine-ssh' 
  | 'vault' 
  | 'aws' 
  | 'azure' 
  | 'gcp' 
  | 'vmware'
  | 'registry'
  | 'custom';

/** The value of a custom credential's field. */
export type CredentialInputValue = string | boolean;

/** A field that a credential type declares. The members are AWX's. */
export interface CredentialTypeField {
  id: string;
  label: string;
  /** Absent means a string. */
  type?: 'string' | 'boolean';
  help_text?: string;
  format?: 'ssh_private_key' | 'url';
  secret?: boolean;
  multiline?: boolean;
  choices?: string[];
  default?: CredentialInputValue;
}

/** What a credential type asks of its credentials: AWX's inputs document. */
export interface CredentialTypeInputs {
  fields?: CredentialTypeField[];
  required?: string[];
}

/** A credential type that an organization defines (#991). */
export interface AnsibleCredentialType {
  id: string;
  name: string;
  description: string;
  inputs: CredentialTypeInputs;
  /** Names these inputs. Absent from an API that does not version them. */
  inputs_version?: string;
  /** AWX's injectors document: env, extra_vars and file. */
  injectors: Record<string, unknown>;
  /** While credentials use the type, its inputs cannot change and it cannot be deleted. */
  credential_count: number;
}

/** What a write of a credential type sends. The API checks the two documents. */
export interface CredentialTypeInput {
  name?: string;
  description?: string;
  inputs?: Record<string, unknown>;
  injectors?: Record<string, unknown>;
}

export type InventoryType = 'static' | 'dynamic' | 'vcs' | 'constructed';

export type AnsibleJobStatus = 
  | 'pending' 
  | 'running' 
  | 'successful' 
  | 'failed' 
  | 'canceled' 
  | 'error';

/** How a job runs its playbook. `adhoc` runs one module through a transient playbook. */
export type AnsibleJobType = 'run' | 'check' | 'syntax' | 'adhoc';

/** The job types a job template may run: a real run, or a check (`--check`) that changes nothing. */
export type AnsibleTemplateJobType = 'run' | 'check';

/**
 * Where a job's agent pool came from (#1376): named on the launch, set on the template, or the
 * project's, the organization's or the hosted default. Empty for a job stored before the source was.
 */
export type AnsibleAgentPoolSource = 'job' | 'template' | 'project' | 'organization' | 'hosted' | '';

// Flat interface types (for use after JSON:API parsing)
export interface AnsibleInventory extends RepositoryIdentity {
  id: string;
  organization_id: string;
  project_id?: string;
  name: string;
  description?: string;
  type: InventoryType;
  variables?: Record<string, unknown>;
  /** The variables as JSON text with every digit of a number, on the read of one inventory. */
  readonly variables_text?: string;
  /** What the inventory's syncs set on every host, read-only; undefined from an API without it (#1478). */
  synced_variables?: Record<string, unknown>;
  /** The variables as text, with every digit of a number; undefined from an API without it. */
  readonly variables_display?: Record<string, string>;
  readonly synced_variables_display?: Record<string, string>;
  vcs_connection_id?: string;
  vcs_provider?: string;
  vcs_account_name?: string;
  vcs_repository?: string;
  vcs_branch?: string;
  inventory_path?: string;
  /** The identity binding a VCS inventory's file syncs run with; null inherits (#1113, D1). */
  identity_binding_id?: string | null;
  /** The cloud credential a VCS inventory's file syncs use, null for none; undefined from an API without it (#1320). */
  credential_id?: string | null;
  /** That credential's name, also for a caller who may not read credentials. */
  credential_name?: string;
  last_sync_at?: string;
  last_sync_status?: string;
  last_sync_error?: string;
  last_sync_hosts_discovered?: number;
  last_sync_log?: string;
  /** A job waits for a sync of a VCS inventory's file; undefined from an API without the setting (#1321). */
  update_on_launch?: boolean;
  /** How old, in seconds, a successful sync a launch may reuse; 0 reuses no finished sync. */
  update_cache_timeout?: number;
  /** A job fails when a refresh before it did not succeed; undefined from an API without the setting (#1610). */
  require_refresh?: boolean;
  /** Whether an inventory_sync schedule may target the inventory; undefined from an API without it (#1333). */
  sync_schedulable?: boolean;
  // Constructed inventory fields
  source_vars?: string;
  constructed_limit?: string;
  constructed_cache_timeout?: number;
  input_inventories?: { id: string; name: string }[];
  created_at: string;
  updated_at: string;
}

export interface AnsibleInventoryHost {
  id: string;
  inventory_id: string;
  name: string;
  description?: string;
  hostname?: string;
  port?: number | null;
  variables?: Record<string, unknown>;
  readonly variables_display?: Record<string, string>;
  enabled: boolean;
  /**
   * The source whose enabled variable last set `enabled` (#1627): null when none did, undefined
   * against an API without the relationship.
   */
  enabled_by_source_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface AnsibleInventoryGroup {
  id: string;
  inventory_id: string;
  parent_id?: string;
  name: string;
  description?: string;
  variables?: Record<string, unknown>;
  /** What the inventory's syncs set on the group, read-only; undefined from an API without it (#1478). */
  synced_variables?: Record<string, unknown>;
  /** The variables as text, with every digit of a number; undefined from an API without it. */
  readonly variables_display?: Record<string, string>;
  readonly synced_variables_display?: Record<string, string>;
  created_at: string;
  updated_at: string;
}

export interface AnsibleCredential {
  id: string;
  organization_id: string;
  /** Null for an organization-wide credential; absent when the API does not say. */
  project_id?: string | null;
  name: string;
  description?: string;
  type: CredentialType;
  username?: string;
  /** Absent when the API does not store a subscription for Azure credentials. */
  azure_subscription_id?: string;
  /** The Azure cloud of an Azure credential, empty for none. */
  azure_cloud_environment?: string;
  /** The defaults a machine credential offers a play: empty and null for none. */
  ssh_become_user?: string;
  become_method?: string;
  ssh_port?: number | null;
  has_ssh_private_key?: boolean;
  has_ssh_passphrase?: boolean;
  has_password?: boolean;
  has_become_password?: boolean;
  /** The signed certificate of a machine credential's key, empty without one. It is no secret. */
  ssh_certificate?: string;
  /** Whether an AWS credential holds the session token of a temporary key. */
  has_aws_session_token?: boolean;
  applies_connection_settings?: boolean;
  /** The label of a vault credential, empty for none. Fixed at creation. */
  vault_id?: string;
  /** The type of a custom credential, and its name. Fixed at creation. */
  credential_type_id?: string;
  credential_type_name?: string;
  /** The values of a custom credential's fields that are not secret, by field ID. */
  inputs?: Record<string, CredentialInputValue>;
  /** The IDs of a custom credential's secret fields that hold a value. The API never returns the values. */
  secret_inputs_set?: string[];
  created_at: string;
  updated_at: string;
}

export interface CreateCredentialInput {
  name: string;
  description?: string;
  type: CredentialType;
  /** Null makes the credential organization-wide; absent leaves the choice to the API. */
  project_id?: string | null;
  username?: string;
  password?: string;
  ssh_private_key?: string;
  /** Empty removes the stored passphrase. */
  ssh_key_passphrase?: string;
  /** The signed certificate of the private key. Empty removes the stored one. */
  ssh_certificate?: string;
  /** Empty and null clear the setting. */
  ssh_become_user?: string;
  become_method?: string;
  ssh_port?: number | null;
  /** Empty removes the stored one. */
  become_password?: string;
  vault_password?: string;
  /** The label of a vault credential. An update cannot change it. */
  vault_id?: string;
  aws_access_key_id?: string;
  aws_secret_access_key?: string;
  /** The session token of a temporary AWS key. Empty removes the stored one. */
  aws_session_token?: string;
  azure_subscription_id?: string;
  /** The cloud of an Azure credential. Empty leaves it unset. */
  azure_cloud_environment?: string;
  azure_tenant_id?: string;
  azure_client_id?: string;
  azure_client_secret?: string;
  gcp_service_account?: string;
  /** The type of a custom credential. An update cannot change it. */
  credential_type_id?: string;
  /** Values of a custom credential's fields, by field ID. A field left out is kept, and null clears one. */
  inputs?: Record<string, CredentialInputValue | null>;
  /** The inputs_version of the type that inputs were entered for: the API refuses them once it has another. */
  inputs_version?: string;
}

export type UpdateCredentialInput = Partial<CreateCredentialInput>;

export interface AnsiblePlaybook extends RepositoryIdentity {
  id: string;
  project_id: string;
  name: string;
  description?: string;
  vcs_connection_id?: string;
  vcs_repository?: string;
  vcs_branch?: string;
  vcs_provider?: string;
  vcs_account_name?: string;
  playbook_path: string;
  source_mode?: string;
  /**
   * How old, in seconds, the snapshot may be for a fresh launch to run it; undefined when the API
   * does not report it.
   */
  update_cache_timeout?: number;
  /** The published snapshot's commit subject; undefined when the API does not report it. */
  cached_commit_subject?: string;
  /** The published snapshot's commit author name; undefined when the API does not report it. */
  cached_commit_author?: string;
  /**
   * True when a published snapshot exists and was captured from the playbook's current source;
   * undefined when the API does not report it.
   */
  snapshot_current?: boolean;
  last_synced_at?: string;
  last_sync_status?: string;
  last_sync_commit?: string;
  last_sync_error?: string;
  sync_image_pull?: string;
  cached_commit?: string;
  cached_at?: string;
  cached_size_bytes?: number;
  created_at: string;
  updated_at: string;
}

export interface CreatePlaybookInput {
  vcs_repository_id?: string;
  name: string;
  description?: string;
  vcs_connection_id?: string;
  vcs_repository?: string;
  vcs_branch?: string;
  playbook_path: string;
  source_mode?: string;
  update_cache_timeout?: number;
}

/** How a playbook's branch head compares with its published snapshot. */
export interface PlaybookSourceStatus extends CaptureContentAttributes {
  branch: string;
  'snapshot-commit': string;
  'head-commit': string;
  'ahead-by': number;
  'behind-by': number;
  state: 'current' | 'ahead' | 'rewound' | 'diverged' | 'unknown' | 'not-applicable';
  reason?: string;
  'checked-at': string;
}

/** The playbook file as the published snapshot holds it. */
export interface PlaybookSnapshotFile {
  path: string;
  commit: string;
  content: string;
  'size-bytes': number;
}

/** Where an entry of a job template's effective-variables preview comes from. */
export type EffectiveVariableSource = 'platform' | 'variable-set' | 'template-variable' | 'template-extra-vars';

/** One (name, source) entry of the merge a launch without overrides runs. */
export interface EffectiveVariableEntry {
  name: string;
  source: EffectiveVariableSource;
  'source-id': string | null;
  'source-name': string | null;
  priority: boolean;
  sensitive: boolean;
  /** Null for a sensitive entry: secrets never leave the server. */
  value: unknown;
  wins: boolean;
  'overridden-by': { source: EffectiveVariableSource; 'source-name': string | null } | null;
  /** True when only the platform gives a job a value under this name, so the entry is not passed to it. */
  reserved?: boolean;
}

/** A variable a job sets itself when it is queued, and when a job has it. */
export interface EffectiveJobVariable {
  name: string;
  condition: string;
}

/** What a launch of a job template without overrides passes to Ansible, entry by entry. */
export interface EffectiveVariablesPreview {
  /** False when a source could not be read; reason names it. */
  complete: boolean;
  reason: string | null;
  /** True when variable sets the caller may not read were left out, with every name they define. */
  withheld: boolean;
  entries: EffectiveVariableEntry[];
  /** Absent from an API whose jobs do not set variables; that one lists its platform's among the entries. */
  'job-variables'?: EffectiveJobVariable[];
}

export interface AnsibleJobTemplate {
  id: string;
  project_id: string;
  playbook_id: string;
  inventory_id: string;
  /** The template's credential set: at most one per type, vault may repeat. */
  credential_ids?: string[];
  agent_pool_id?: string;
  name: string;
  description?: string;
  extra_vars?: Record<string, unknown>;
  limit?: string;
  tags?: string;
  skip_tags?: string;
  verbosity: number;
  forks: number;
  become: boolean;
  become_user?: string;
  enabled: boolean;
  /** Whether jobs run with --diff; undefined when the API does not report it. */
  diff_mode?: boolean;
  timeout_seconds: number;
  /** The template's run image and identity binding (#933, D6, D8); null inherits. */
  run_image_id: string | null;
  identity_binding_id: string | null;
  allow_simultaneous: boolean;
  retention_days?: number | null;
  job_slice_count: number;
  allow_callbacks: boolean;
  launch_on_webhook: boolean;
  /**
   * Whether a commit that changes the template's VCS inventory launches it; undefined when the API
   * does not know the setting, and then nothing about it is shown or sent.
   */
  launch_on_inventory_change?: boolean;
  /** Why the last launch an inventory change started was refused; null when it was not. */
  inventory_change_launch_error?: { message: string; at: string } | null;
  host_config_key?: string;
  /**
   * The template's job type and whether a launch may change it or diff mode (#1376). The job type
   * is undefined when the API does not report it: such an API has none of the three.
   */
  job_type?: AnsibleTemplateJobType;
  ask_job_type_on_launch?: boolean;
  ask_diff_mode_on_launch?: boolean;
  /**
   * Whether a launch may set its own extra variables, limit, tags and skip tags (#1118). All four
   * are undefined when the API does not report them: such an API takes every value.
   */
  ask_variables_on_launch?: boolean;
  ask_limit_on_launch?: boolean;
  ask_tags_on_launch?: boolean;
  ask_skip_tags_on_launch?: boolean;
  /** Whether a launch may set the playbook source of its job (#725); undefined when the API has no such launches. */
  ask_source_mode_on_launch?: boolean;
  /**
   * The playbook source a launch runs when it chooses none: the playbook's own setting. Null when the
   * playbook is not from a repository, so that a launch has no source to choose; undefined when the API
   * does not report it.
   */
  playbook_source_mode?: PlaybookSourceMode | null;
  /**
   * Up to eight most recent runs, newest first; a sliced launch is one run. Null when the caller may
   * read the template but not its jobs; undefined when the API does not report run history.
   */
  recent_runs?: AnsibleTemplateRun[] | null;
  created_at: string;
  updated_at: string;
}

/** One run of a job template: a job, or the sibling slices of one sliced launch. */
export interface AnsibleTemplateRun {
  /** The run's first job. */
  id: string;
  status: string;
  created_at: string;
  finished_at?: string;
  job_count: number;
  /** For a failed run, its newest failed job (the failed slice of a sliced launch). */
  failed_job_id?: string;
}

export interface CreateJobTemplateInput {
  playbook_id: string;
  inventory_id: string;
  /** The template's credential set: at most one per type, vault may repeat. */
  credential_ids?: string[];
  agent_pool_id?: string;
  name: string;
  description?: string;
  extra_vars?: Record<string, unknown>;
  limit?: string;
  tags?: string;
  skip_tags?: string;
  verbosity?: number;
  forks?: number;
  become?: boolean;
  become_user?: string;
  enabled?: boolean;
  timeout_seconds?: number;
  /** An empty string clears the run image or binding back to the inherited one. */
  run_image_id?: string;
  identity_binding_id?: string;
  allow_simultaneous?: boolean;
  /** null/undefined = leave unchanged; -1 clears the override (inherit org). */
  retention_days?: number;
  job_slice_count?: number;
  allow_callbacks?: boolean;
  launch_on_webhook?: boolean;
  launch_on_inventory_change?: boolean;
  /** Sent only to an API that reports a template's job type (#1376). */
  job_type?: AnsibleTemplateJobType;
  diff_mode?: boolean;
  ask_job_type_on_launch?: boolean;
  ask_diff_mode_on_launch?: boolean;
  /** Sent only to an API that reports a template's launch prompts (#1118). */
  ask_variables_on_launch?: boolean;
  ask_limit_on_launch?: boolean;
  ask_tags_on_launch?: boolean;
  ask_skip_tags_on_launch?: boolean;
  /** Sent only to an API whose launches take a playbook source (#725). */
  ask_source_mode_on_launch?: boolean;
}

/** Where a job takes its playbook from: the playbook's snapshot, or a new capture of its branch. */
export type PlaybookSourceMode = 'cached' | 'fresh';

export interface AnsibleJob {
  id: string;
  project_id: string;
  /** Empty for an ad hoc job, and for a job whose playbook has been deleted. */
  playbook_id: string;
  /**
   * The name of the playbook the job ran, recorded at launch. It stays when the playbook is
   * deleted; empty for ad hoc jobs.
   */
  playbook_name?: string;
  job_type?: AnsibleJobType;
  /** Launched with `--check` (#1400); undefined from an API that does not report it. */
  check_mode?: boolean;
  inventory_id: string;
  job_template_id?: string;
  /** The schedule that started the job, by cron or Run now (the `schedule` relationship). */
  schedule_id?: string;
  /** The inventory sync whose applied change started the job (the `inventory-sync` relationship). */
  inventory_sync_id?: string;
  /** The slot the schedule's tick dispatched the job for; null for Run now. */
  scheduled_for?: string | null;
  /** How the job was launched, such as `manual`; undefined when the API does not report it. */
  launch_type?: string;
  /** The workflow run the job belongs to (the `workflow-job` relationship). */
  workflow_job_id?: string;
  /** The job's own credential set, snapshotted at launch. */
  credential_ids?: string[];
  name: string;
  status: AnsibleJobStatus;
  extra_vars?: Record<string, unknown>;
  extra_vars_withheld?: boolean;
  limit?: string;
  tags?: string;
  skip_tags?: string;
  verbosity: number;
  forks: number;
  become: boolean;
  become_user?: string;
  hosts_ok: number;
  hosts_changed: number;
  hosts_failed: number;
  hosts_skipped: number;
  hosts_unreachable: number;
  hosts_rescued?: number;
  hosts_ignored?: number;
  has_warnings?: boolean;
  warnings_count?: number;
  started_at?: string;
  finished_at?: string;
  output?: string;
  error_message?: string;
  /** The time limit the job was launched with, in seconds; undefined when the API does not report it. */
  timeout_seconds?: number;
  /** Where the limit was set; empty when the caller may not read that setting. */
  timeout_level?: string;
  /** True for a job its time limit stopped. */
  timed_out?: boolean;
  /** What had run for the whole limit of a timed-out job: the job itself or its play. */
  timeout_phase?: 'job' | 'play' | '';
  created_by?: string;
  created_at: string;
  updated_at: string;
  // Self-hosted runner info (Phase 3)
  agent_pool_id?: string;
  agent_pool_name?: string;
  /** Where the pool came from; undefined when the API does not report it (#1376). */
  agent_pool_source?: AnsibleAgentPoolSource;
  runner_id?: string;
  runner_name?: string;
  /**
   * The commit of the playbook snapshot the job is bound to, which is not proof that the job ran; empty
   * until it is bound, for ad hoc jobs and for older jobs, undefined when the API does not report it.
   */
  source_commit?: string;
  /** The playbook source the job was launched with; empty without one, undefined when the API does not report it. */
  source_mode?: PlaybookSourceMode | '';
  /**
   * The provider, repository and connection account the source commit came from, recorded with it;
   * empty when it is, undefined when the API does not report them.
   */
  source_vcs_provider?: string;
  source_repository?: string;
  source_vcs_account?: string;
  /** The address of the provisioning callback that started the job; empty for any other job, undefined when the API does not report it. */
  callback_address?: string;
  /** Set when this job is one slice of a sliced launch; ties the siblings together. */
  slice_group_id?: string;
  slice_number?: number;
  slice_count?: number;
  /** Update-on-launch sources whose sync did not refresh the inventory. A job its inventory stopped has them too, and never ran. */
  inventory_sync_warnings?: AnsibleJobInventorySyncWarning[];
  /**
   * What a job that has not started waits for; empty when nothing holds it. Only the read of one job
   * reports it: undefined in a list, and from an API without it (#1610).
   */
  waiting_for?: AnsibleJobWait[];
  /** What the job's play published with set_stats; empty when it is hidden or was dropped. Only the read of one job has the three. */
  artifacts?: Record<string, unknown>;
  /** The same as formatted JSON, with every number as the play wrote it, which a number of JavaScript may not be. */
  artifacts_text?: string;
  /** What the play published is not to be logged, and not returned. */
  artifacts_hidden?: boolean;
  /** The play published data that was not kept. */
  artifacts_dropped?: boolean;
  /** Where the job's latest attempt ran, and why it waits on a hosted pool (#933, AC56, AC77). */
  placement?: Placement;
}

/** One thing a job waits for: a refresh, its playbook's capture, its template, or a launcher. */
export type AnsibleJobWait = 'inventory-refresh' | 'playbook-capture' | 'template-job' | 'template-disabled' | 'launcher';

/**
 * One inventory source, or the inventory's own repository file, that did not refresh the inventory
 * before the job was released: its sync failed, was canceled, never finished or could not be
 * requested. A job that ran used the hosts the inventory held.
 */
export interface AnsibleJobInventorySyncWarning {
  /**
   * `inventory_file` for the inventory's own file and `constructed_rebuild` for a constructed
   * inventory's rebuild, which have no source; empty for a source.
   */
  kind: string;
  source_id: string;
  source_name: string;
  failed_at: string;
  error: string;
  /** Null when the source has never synced successfully. */
  last_successful_sync_at: string | null;
}

export interface CreateJobInput {
  playbook_id: string;
  inventory_id: string;
  credential_ids?: string[];
  name?: string;
  extra_vars?: Record<string, unknown>;
  limit?: string;
  tags?: string;
  skip_tags?: string;
  verbosity?: number;
  forks?: number;
  become?: boolean;
  become_user?: string;
}

export interface AnsibleJobEvent {
  id: string;
  job_id: string;
  event_type: string;
  event_data?: Record<string, unknown>;
  host?: string;
  task?: string;
  play?: string;
  role?: string;
  counter: number;
  stdout?: string;
  stderr?: string;
  changed?: boolean;
  failed?: boolean;
  skipped?: boolean;
  /**
   * The runner's own event timestamp. Historically never populated (it
   * serializes as `0001-01-01`), so treat it as a hint and fall back to
   * `event_data._timestamp` or `created_at`.
   */
  timestamp?: string;
  created_at: string;
}

// ============================================================================
// API Functions - Return raw JSON:API format (no parsing)
// Components should use helpers from @/utils/jsonapi to transform data
// ============================================================================

export interface PageParams { page?: number; pageSize?: number }

/** Build a `?page[number]=&page[size]=` query string (plus any extra params), or '' when empty. */
function pageQuery(params?: PageParams, extra?: Record<string, string>): string {
  const qp = new URLSearchParams(extra);
  if (params?.page) qp.append('page[number]', params.page.toString());
  if (params?.pageSize) qp.append('page[size]', params.pageSize.toString());
  const s = qp.toString();
  return s ? `?${s}` : '';
}

// Inventory API
export const ansibleInventoriesApi = {
  list: (organizationName: string, params?: { page?: number; pageSize?: number }) => {
    const queryParams = new URLSearchParams();
    if (params?.page) queryParams.append('page[number]', params.page.toString());
    if (params?.pageSize) queryParams.append('page[size]', params.pageSize.toString());
    const query = queryParams.toString();
    return apiClient.get<JsonApiListResponse<JsonApiResource>>(
      `/organizations/${organizationName}/ansible/inventories${query ? `?${query}` : ''}`
    );
  },

  get: (id: string) =>
    apiClient.get<JsonApiResponse<JsonApiResource>>(
      `/ansible/inventories/${id}`,
      parseInventoryDocument
    ),

  create: (organizationName: string, data: { name: string; description?: string; type?: InventoryType; variables?: Record<string, unknown>; vcs_connection_id?: string; vcs_repository?: string; vcs_repository_id?: string; vcs_branch?: string; inventory_path?: string; project_id?: string; source_vars?: string; constructed_limit?: string; constructed_cache_timeout?: number; input_inventory_ids?: string[] }) =>
    apiClient.post<JsonApiResponse<JsonApiResource>>(
      `/organizations/${organizationName}/ansible/inventories`,
      {
        data: {
          type: 'ansible-inventories',
          attributes: {
            name: data.name,
            description: data.description || '',
            'inventory-type': data.type || 'static',
            variables: data.variables || {},
            'vcs-repository': data.vcs_repository,
            'vcs-repository-id': data.vcs_repository_id,
            'vcs-branch': data.vcs_branch,
            'inventory-path': data.inventory_path,
            ...(data.type === 'constructed' ? {
              'source-vars': data.source_vars || '',
              'constructed-limit': data.constructed_limit || '',
              'constructed-cache-timeout': data.constructed_cache_timeout ?? 0,
              'input-inventory-ids': data.input_inventory_ids || [],
            } : {}),
          },
          relationships: {
            ...(data.vcs_connection_id ? {
              'vcs-connection': {
                data: {
                  id: data.vcs_connection_id,
                  type: 'vcs-connections',
                },
              },
            } : {}),
            ...(data.project_id ? {
              project: {
                data: {
                  id: data.project_id,
                  type: 'projects',
                },
              },
            } : {}),
          },
        },
      }
    ),

  /** expected_variables are the variables the edit started from: the API answers 409 when the inventory has others by then. */
  update: (id: string, data: Partial<AnsibleInventory> & { input_inventory_ids?: string[]; expected_variables?: Record<string, unknown> }) =>
    apiClient.patch<JsonApiResponse<JsonApiResource>>(
      `/ansible/inventories/${id}`,
      {
        data: {
          type: 'ansible-inventories',
          attributes: {
            name: data.name,
            description: data.description,
            variables: data.variables,
            'expected-variables': data.expected_variables,
            'vcs-repository': data.vcs_repository,
            'vcs-repository-id': data.vcs_repository_id,
            'vcs-branch': data.vcs_branch,
            'inventory-path': data.inventory_path,
            'source-vars': data.source_vars,
            'constructed-limit': data.constructed_limit,
            'constructed-cache-timeout': data.constructed_cache_timeout,
            'input-inventory-ids': data.input_inventory_ids,
            // Absent leaves the binding; null inherits it from the project and organization.
            'identity-binding-id': data.identity_binding_id === undefined ? undefined : (data.identity_binding_id || null),
            'update-on-launch': data.update_on_launch,
            'update-cache-timeout': data.update_cache_timeout,
            'require-refresh': data.require_refresh,
          },
          relationships: data.project_id || data.credential_id !== undefined || data.vcs_connection_id ? {
            ...(data.vcs_connection_id ? {
              'vcs-connection': { data: { id: data.vcs_connection_id, type: 'vcs-connections' } },
            } : {}),
            ...(data.project_id ? {
              project: {
                data: {
                  id: data.project_id,
                  type: 'projects',
                },
              },
            } : {}),
            // Absent leaves the credential; null removes it.
            ...(data.credential_id !== undefined ? {
              credential: { data: data.credential_id ? { id: data.credential_id, type: 'ansible-credentials' } : null },
            } : {}),
          } : undefined,
        },
      }
    ),

  delete: (id: string, opts?: { force?: boolean }) =>
    apiClient.delete(`/ansible/inventories/${id}${opts?.force ? '?force=true' : ''}`),

  sync: (id: string) =>
    apiClient.post<JsonApiResponse<JsonApiResource>>(
      `/ansible/inventories/${id}/actions/sync`
    ),

  // The INI export is plain text by design, not a document.
  exportINI: (id: string) =>
    apiClient.getText(`/ansible/inventories/${id}/ini`),

  exportJSON: (id: string) =>
    apiClient.get<{ data: Record<string, unknown> }>(`/ansible/inventories/${id}/json`).then(res => res.data),
};

// Host API
export const ansibleHostsApi = {
  list: (inventoryId: string, params?: { page?: number; pageSize?: number }) => {
    const queryParams = new URLSearchParams();
    if (params?.page) queryParams.append('page[number]', params.page.toString());
    if (params?.pageSize) queryParams.append('page[size]', params.pageSize.toString());
    const query = queryParams.toString();
    return apiClient.get<JsonApiListResponse<JsonApiResource>>(
      `/ansible/inventories/${inventoryId}/hosts${query ? `?${query}` : ''}`
    );
  },

  get: (id: string) =>
    apiClient.get<JsonApiResponse<JsonApiResource>>(
      `/ansible/hosts/${id}`
    ),

  create: (inventoryId: string, data: { 
    name: string; 
    description?: string; 
    hostname?: string; 
    port?: number | null;
    variables?: Record<string, unknown>;
    enabled?: boolean;
  }) =>
    apiClient.post<JsonApiResponse<JsonApiResource>>(
      `/ansible/inventories/${inventoryId}/hosts`,
      {
        data: {
          type: 'ansible-hosts',
          attributes: {
            name: data.name,
            description: data.description,
            hostname: data.hostname,
            port: data.port,
            variables: data.variables,
            enabled: data.enabled,
          },
        },
      }
    ),

  update: (id: string, data: Partial<AnsibleInventoryHost>) =>
    apiClient.patch<JsonApiResponse<JsonApiResource>>(
      `/ansible/hosts/${id}`,
      {
        data: {
          type: 'ansible-hosts',
          attributes: data,
        },
      }
    ),

  delete: (id: string) =>
    apiClient.delete(`/ansible/hosts/${id}`),

  /**
   * Group membership is not a host attribute: a host joins and leaves a group of its own
   * inventory through these two routes, and a host write that names groups is refused.
   */
  addToGroup: (hostId: string, groupId: string) =>
    apiClient.post(`/ansible/hosts/${hostId}/groups/${groupId}`),

  removeFromGroup: (hostId: string, groupId: string) =>
    apiClient.delete(`/ansible/hosts/${hostId}/groups/${groupId}`),
};

// Group API
export const ansibleGroupsApi = {
  list: (inventoryId: string, params?: { page?: number; pageSize?: number }) => {
    const queryParams = new URLSearchParams();
    if (params?.page) queryParams.append('page[number]', params.page.toString());
    if (params?.pageSize) queryParams.append('page[size]', params.pageSize.toString());
    const query = queryParams.toString();
    return apiClient.get<JsonApiListResponse<JsonApiResource>>(
      `/ansible/inventories/${inventoryId}/groups${query ? `?${query}` : ''}`
    );
  },

  get: (id: string) =>
    apiClient.get<JsonApiResponse<JsonApiResource>>(
      `/ansible/groups/${id}`
    ),

  create: (inventoryId: string, data: { 
    name: string; 
    description?: string; 
    parent_id?: string;
    variables?: Record<string, unknown>;
  }) =>
    apiClient.post<JsonApiResponse<JsonApiResource>>(
      `/ansible/inventories/${inventoryId}/groups`,
      {
        data: {
          type: 'ansible-groups',
          attributes: {
            name: data.name,
            description: data.description,
            parent_id: data.parent_id,
            variables: data.variables,
          },
        },
      }
    ),

  update: (id: string, data: Partial<AnsibleInventoryGroup>) =>
    apiClient.patch<JsonApiResponse<JsonApiResource>>(
      `/ansible/groups/${id}`,
      {
        data: {
          type: 'ansible-groups',
          attributes: data,
        },
      }
    ),

  delete: (id: string) =>
    apiClient.delete(`/ansible/groups/${id}`),
};

// Credential API
/** The project relationship of a credential write: null is sent as null, absent is left out. */
function credentialProject(projectId?: string | null) {
  return projectId === undefined
    ? undefined
    : { project: { data: projectId === null ? null : { id: projectId, type: 'projects' } } };
}

const credentialTypeDocument = (attributes: CredentialTypeInput) => ({ data: { type: 'ansible-credential-types', attributes } });

/** The credential types an organization defines (#991). An API without them answers 404. */
export const ansibleCredentialTypesApi = {
  list: (organizationName: string, params?: PageParams) =>
    apiClient.get<JsonApiListResponse<JsonApiResource>>(
      `/organizations/${organizationName}/ansible/credential-types${pageQuery(params)}`
    ),

  create: (organizationName: string, data: CredentialTypeInput) =>
    apiClient.post<JsonApiResponse<JsonApiResource>>(
      `/organizations/${organizationName}/ansible/credential-types`,
      credentialTypeDocument(data)
    ),

  update: (id: string, data: CredentialTypeInput) =>
    apiClient.patch<JsonApiResponse<JsonApiResource>>(`/ansible/credential-types/${id}`, credentialTypeDocument(data)),

  delete: (id: string) => apiClient.delete(`/ansible/credential-types/${id}`),
};

export const ansibleCredentialsApi = {
  list: (organizationName: string, type?: CredentialType, params?: PageParams) => {
    const query = pageQuery(params, type ? { 'filter[type]': type } : undefined);
    return apiClient.get<JsonApiListResponse<JsonApiResource>>(
      `/organizations/${organizationName}/ansible/credentials${query}`
    );
  },

  get: (id: string) =>
    apiClient.get<JsonApiResponse<JsonApiResource>>(
      `/ansible/credentials/${id}`
    ),

  create: (organizationName: string, data: CreateCredentialInput) => {
    // The API refuses these on any other type. Undefined members are not sent.
    const machine = data.type === 'ssh' || data.type === 'machine-ssh';
    const custom = data.type === 'custom';
    return apiClient.post<JsonApiResponse<JsonApiResource>>(
      `/organizations/${organizationName}/ansible/credentials`,
      {
        data: {
          type: 'ansible-credentials',
          attributes: {
            name: data.name,
            description: data.description || '',
            'credential-type': data.type,
            username: data.username || '',
            'ssh-private-key': (machine && data.ssh_private_key) || undefined,
            'ssh-passphrase': (machine && data.ssh_key_passphrase) || undefined,
            'ssh-certificate': (machine && data.ssh_certificate?.trim()) || undefined,
            'ssh-become-user': (machine && data.ssh_become_user) || undefined,
            'become-method': (machine && data.become_method) || undefined,
            'ssh-port': (machine && data.ssh_port) || undefined,
            'become-password': (machine && data.become_password) || undefined,
            password: data.password || '',
            'vault-password': data.vault_password || '',
            'vault-id': (data.type === 'vault' && data.vault_id) || undefined,
            'aws-access-key-id': data.aws_access_key_id || '',
            'aws-secret-access-key': data.aws_secret_access_key || '',
            'aws-session-token': (data.type === 'aws' && data.aws_session_token) || undefined,
            'azure-tenant-id': data.azure_tenant_id || '',
            'azure-client-id': data.azure_client_id || '',
            'azure-client-secret': data.azure_client_secret || '',
            'azure-subscription-id': (data.type === 'azure' && data.azure_subscription_id?.trim()) || '',
            'azure-cloud-environment': (data.type === 'azure' && data.azure_cloud_environment) || undefined,
            'gcp-service-account': data.gcp_service_account || '',
            inputs: custom ? data.inputs : undefined,
            'inputs-version': custom ? data.inputs_version : undefined,
          },
          relationships: custom ? {
            ...credentialProject(data.project_id),
            'credential-type': { data: { id: data.credential_type_id, type: 'ansible-credential-types' } },
          } : credentialProject(data.project_id),
        },
      }
    );
  },

  update: (id: string, data: UpdateCredentialInput) => {
    const attributes: Record<string, string | number | null | undefined | UpdateCredentialInput['inputs']> = {
      name: data.name,
      description: data.description,
      inputs: data.inputs,
      'inputs-version': data.inputs ? data.inputs_version : undefined,
    };
    for (const [attribute, value] of [
      ['ssh-private-key', data.ssh_private_key],
      ['ssh-passphrase', data.ssh_key_passphrase],
      ['ssh-certificate', data.ssh_certificate],
      ['ssh-become-user', data.ssh_become_user],
      ['become-method', data.become_method],
      ['ssh-port', data.ssh_port],
      ['become-password', data.become_password],
      ['aws-access-key-id', data.aws_access_key_id],
      ['aws-secret-access-key', data.aws_secret_access_key],
      ['aws-session-token', data.aws_session_token],
      ['azure-cloud-environment', data.azure_cloud_environment],
    ] as const) {
      if (value !== undefined) attributes[attribute] = value;
    }
    if (data.username !== undefined) {
      attributes.username = data.username;
    }
    if (data.password !== undefined && data.password !== '') {
      attributes.password = data.password;
    }
    if (data.azure_subscription_id !== undefined) {
      attributes['azure-subscription-id'] = data.azure_subscription_id.trim();
    }
    return apiClient.patch<JsonApiResponse<JsonApiResource>>(
      `/ansible/credentials/${id}`,
      {
        data: {
          type: 'ansible-credentials',
          attributes,
          relationships: credentialProject(data.project_id),
        },
      }
    );
  },

  delete: (id: string) =>
    apiClient.delete(`/ansible/credentials/${id}`),
};

// Playbook API
export const ansiblePlaybooksApi = {
  listByOrganization: (organizationName: string, params?: PageParams) =>
    apiClient.get<JsonApiListResponse<JsonApiResource>>(
      `/organizations/${organizationName}/ansible/playbooks${pageQuery(params)}`
    ),

  list: (projectId: string, params?: PageParams) =>
    apiClient.get<JsonApiListResponse<JsonApiResource>>(
      `/projects/${projectId}/ansible/playbooks${pageQuery(params)}`
    ),

  get: (id: string) =>
    apiClient.get<JsonApiResponse<JsonApiResource>>(
      `/ansible/playbooks/${id}`
    ),

  /**
   * How the playbook's branch head compares with its published snapshot, as JSON:API meta. 404 from
   * an API without the route.
   */
  sourceStatus: (id: string) =>
    apiClient.get<{ meta?: { 'source-status'?: PlaybookSourceStatus } }>(
      `/ansible/playbooks/${id}/source-status`
    ),

  /**
   * The playbook file from the published snapshot jobs run, as JSON:API meta. 404 when the playbook
   * has no published snapshot, or from an API without the route.
   */
  snapshotFile: (id: string) =>
    apiClient.get<{ meta?: { 'snapshot-file'?: PlaybookSnapshotFile } }>(
      `/ansible/playbooks/${id}/snapshot-file`
    ),

  create: (organizationName: string, data: CreatePlaybookInput & { project_id?: string }) =>
    apiClient.post<JsonApiResponse<JsonApiResource>>(
      `/organizations/${organizationName}/ansible/playbooks`,
      {
        data: {
          type: 'ansible-playbooks',
          attributes: {
            name: data.name,
            description: data.description || '',
            'vcs-repository': data.vcs_repository || '',
            'vcs-repository-id': data.vcs_repository_id,
            'vcs-branch': data.vcs_branch || 'main',
            'playbook-path': data.playbook_path || 'site.yml',
            'source-mode': data.source_mode || 'cached',
            'update-cache-timeout': data.update_cache_timeout,
          },
          relationships: {
            ...(data.project_id ? {
              project: {
                data: { id: data.project_id, type: 'projects' },
              },
            } : {}),
            ...(data.vcs_connection_id ? {
              'vcs-connection': {
                data: { id: data.vcs_connection_id, type: 'vcs-connections' },
              },
            } : {}),
          },
        },
      }
    ),

  update: (id: string, data: Partial<CreatePlaybookInput>) =>
    apiClient.patch<JsonApiResponse<JsonApiResource>>(
      `/ansible/playbooks/${id}`,
      {
        data: {
          type: 'ansible-playbooks',
          attributes: {
            name: data.name,
            description: data.description,
            'vcs-repository': data.vcs_repository,
            'vcs-repository-id': data.vcs_repository_id,
            'vcs-branch': data.vcs_branch,
            'playbook-path': data.playbook_path,
            'source-mode': data.source_mode,
            'update-cache-timeout': data.update_cache_timeout,
          },
          ...(data.vcs_connection_id !== undefined ? {
            relationships: {
              'vcs-connection': data.vcs_connection_id ? {
                data: { id: data.vcs_connection_id, type: 'vcs-connections' },
              } : { data: null },
            },
          } : {}),
        },
      }
    ),

  delete: (id: string, opts?: { force?: boolean }) =>
    apiClient.delete(`/ansible/playbooks/${id}${opts?.force ? '?force=true' : ''}`),

  sync: (id: string) =>
    apiClient.post<JsonApiResponse<JsonApiResource>>(
      `/ansible/playbooks/${id}/actions/sync`
    ),

  // Lists playbook candidate files in a connected repository as
  // `ansible-playbook-files` resources (id = the file path), a registered one
  // relating to its playbook (powers the bulk-import wizard and the job
  // template repository browser). Parse with getPlaybookFileFromJsonApi.
  listVcsFiles: (organizationName: string, params: {
    vcs_connection_id: string;
    repository: string;
    repository_id?: string;
    branch?: string;
    path?: string;
    project_id?: string;
  }) => {
    const query = new URLSearchParams({
      vcs_connection_id: params.vcs_connection_id,
      repository: params.repository,
    });
    if (params.repository_id) query.set('repository-id', params.repository_id);
    if (params.branch) query.set('branch', params.branch);
    if (params.project_id) query.set('project_id', params.project_id);
    if (params.path) query.set('path', params.path);
    return apiClient.get<JsonApiListResponse<JsonApiResource>>(
      `/organizations/${organizationName}/ansible/vcs-playbook-files?${query.toString()}`
    );
  },

  // Registers many files of one repository and branch. `data` holds the
  // playbooks that exist afterwards (created and already registered alike);
  // `meta` carries the tallies and the files that failed.
  bulkImport: (organizationName: string, payload: PlaybookImportSource & {
    playbooks: { path: string; name?: string }[];
  }) =>
    apiClient.post<{ data: JsonApiResource[]; meta: BulkImportMeta }>(
      `/organizations/${organizationName}/ansible/playbooks/actions/bulk-import`,
      {
        data: {
          type: 'ansible-playbooks',
          attributes: { ...playbookImportAttributes(payload), playbooks: payload.playbooks },
        },
      }
    ),

  // Returns the playbook registered for (project, connection, repository,
  // branch, path), creating it when absent.
  findOrCreate: (organizationName: string, payload: PlaybookImportSource & {
    path: string;
    name?: string;
  }) =>
    apiClient.post<JsonApiResponse<JsonApiResource> & { meta?: { created?: boolean } }>(
      `/organizations/${organizationName}/ansible/playbooks/actions/find-or-create`,
      {
        data: {
          type: 'ansible-playbooks',
          attributes: { ...playbookImportAttributes(payload), path: payload.path, name: payload.name },
        },
      }
    ),
};

// PlaybookImportSource names the repository and branch the two playbook import
// actions register files from.
export interface PlaybookImportSource {
  project_id?: string;
  vcs_connection_id: string;
  repository: string;
  repository_id?: string;
  branch?: string;
  source_mode?: string;
}

// The import document's attributes shared by bulk import and find-or-create.
function playbookImportAttributes(source: PlaybookImportSource) {
  return {
    'project-id': source.project_id,
    'vcs-connection-id': source.vcs_connection_id,
    repository: source.repository,
    'vcs-repository-id': source.repository_id,
    branch: source.branch,
    'source-mode': source.source_mode,
  };
}

// PlaybookFileEntry is one playbook candidate file from repository discovery,
// parsed from an `ansible-playbook-files` resource. A registered file carries
// the id of its playbook; the resource does not carry the playbook's name.
export interface PlaybookFileEntry {
  path: string;
  name: string;
  registered: boolean;
  playbook_id?: string;
}

// BulkImportMeta is the outcome of a bulk import beside the playbooks it answers with.
export interface BulkImportMeta {
  created: number;
  skipped: number;
  failed: number;
  'failed-rows': { path: string; error: string }[];
}

// Job Template API
export const ansibleJobTemplatesApi = {
  /** An organization's job templates, optionally narrowed to one playbook's. */
  listByOrganization: (organizationName: string, params?: PageParams, filter?: { playbookId?: string }) =>
    apiClient.get<JsonApiListResponse<JsonApiResource>>(
      `/organizations/${organizationName}/ansible/job-templates${pageQuery(params, {
        ...(filter?.playbookId && { 'filter[playbook-id]': filter.playbookId }),
      })}`,
      parseExtraVarsDocument
    ),

  list: (projectId: string, params?: PageParams) =>
    apiClient.get<JsonApiListResponse<JsonApiResource>>(
      `/projects/${projectId}/ansible/job-templates${pageQuery(params)}`,
      parseExtraVarsDocument
    ),

  get: (id: string) =>
    apiClient.get<JsonApiResponse<JsonApiResource>>(
      `/ansible/job-templates/${id}`,
      parseExtraVarsDocument
    ),

  create: (organizationName: string, data: CreateJobTemplateInput & { project_id?: string }) =>
    apiClient.post<JsonApiResponse<JsonApiResource>>(
      `/organizations/${organizationName}/ansible/job-templates`,
      {
        data: {
          type: 'ansible-job-templates',
          attributes: {
            name: data.name,
            description: data.description || '',
            'extra-vars': data.extra_vars || {},
            limit: data.limit || '',
            tags: data.tags || '',
            'skip-tags': data.skip_tags || '',
            verbosity: data.verbosity ?? 0,
            forks: data.forks ?? 0,
            'become-enabled': data.become ?? false,
            'launch-on-inventory-change': data.launch_on_inventory_change,
            ...templateRunModeAttributes(data),
          },
          relationships: {
            ...(data.project_id ? {
              project: {
                data: { id: data.project_id, type: 'projects' },
              },
            } : {}),
            playbook: {
              data: { id: data.playbook_id, type: 'ansible-playbooks' },
            },
            inventory: {
              data: { id: data.inventory_id, type: 'ansible-inventories' },
            },
            ...(data.credential_ids && data.credential_ids.length > 0 ? {
              credentials: {
                data: data.credential_ids.map((id) => ({ id, type: 'ansible-credentials' })),
              },
            } : {}),
            ...(data.agent_pool_id ? {
              'agent-pool': {
                data: { id: data.agent_pool_id, type: 'agent-pools' },
              },
            } : {}),
          },
        },
      },
      parseExtraVarsDocument
    ),

  // Multi-credential attachment set (AWX-style: one per type, multiple vaults
  // with distinct vault IDs).
  listCredentials: (id: string) =>
    apiClient.get<{ data: JsonApiResource[] }>(`/ansible/job-templates/${id}/credentials`),

  // The body is a resource identifier naming the credential to attach; the
  // answer is that credential.
  attachCredential: (id: string, credentialId: string) =>
    apiClient.post<{ data: JsonApiResource }>(`/ansible/job-templates/${id}/credentials`, {
      data: { type: 'ansible-credentials', id: credentialId },
    }),

  detachCredential: (id: string, credentialId: string) =>
    apiClient.delete(`/ansible/job-templates/${id}/credentials/${credentialId}`),

  update: (id: string, data: Partial<CreateJobTemplateInput>) =>
    apiClient.patch<JsonApiResponse<JsonApiResource>>(
      `/ansible/job-templates/${id}`,
      {
        data: {
          type: 'ansible-job-templates',
          attributes: {
            name: data.name,
            description: data.description,
            'extra-vars': data.extra_vars,
            limit: data.limit,
            tags: data.tags,
            'skip-tags': data.skip_tags,
            verbosity: data.verbosity,
            forks: data.forks,
            'become-enabled': data.become,
            enabled: data.enabled,
            'timeout-seconds': data.timeout_seconds,
            'run-image-id': data.run_image_id,
            'identity-binding-id': data.identity_binding_id,
            'allow-simultaneous': data.allow_simultaneous,
            'retention-days': data.retention_days,
            'job-slice-count': data.job_slice_count,
            'allow-callbacks': data.allow_callbacks,
            'launch-on-webhook': data.launch_on_webhook,
            'launch-on-inventory-change': data.launch_on_inventory_change,
            ...templateRunModeAttributes(data),
          },
          ...(data.playbook_id !== undefined || data.inventory_id !== undefined || data.credential_ids !== undefined || data.agent_pool_id !== undefined ? {
            relationships: {
              ...(data.playbook_id !== undefined ? {
                playbook: {
                  data: { id: data.playbook_id, type: 'ansible-playbooks' },
                },
              } : {}),
              ...(data.inventory_id !== undefined ? {
                inventory: {
                  data: { id: data.inventory_id, type: 'ansible-inventories' },
                },
              } : {}),
              ...(data.credential_ids !== undefined ? {
                // Sending the relationship replaces the set wholesale; an empty
                // array clears it. Omit it to leave the set alone.
                credentials: {
                  data: data.credential_ids.map((id) => ({ id, type: 'ansible-credentials' })),
                },
              } : {}),
              ...(data.agent_pool_id !== undefined ? {
                'agent-pool': {
                  data: data.agent_pool_id
                    ? { id: data.agent_pool_id, type: 'agent-pools' }
                    : { id: '', type: 'agent-pools' },
                },
              } : {}),
            },
          } : {}),
        },
      },
      parseExtraVarsDocument
    ),

  delete: (id: string) =>
    apiClient.delete(`/ansible/job-templates/${id}`),

  /**
   * What a launch without overrides passes to Ansible, as JSON:API meta. 404 from an API without
   * the route.
   */
  effectiveVariables: (id: string) =>
    apiClient.get<{ meta?: { 'effective-variables'?: EffectiveVariablesPreview } }>(
      `/ansible/job-templates/${id}/effective-variables`,
      parseEffectiveVariablesDocument
    ),

  // Template Variables API
  listVariables: (templateId: string) =>
    apiClient.get<{ data: Array<{ id: string; type: string; attributes: { key: string; value: string; description?: string; category?: string; hcl?: boolean; sensitive: boolean } }> }>(`/ansible/job-templates/${templateId}/vars`).then(res => {
      // Convert JSON:API format to simple Variable-like objects for frontend compatibility
      if (!res.data) return [];
      return res.data.map((item: JsonApiResource) => {
        const attrs = item.attributes as { key?: string; value?: string; description?: string; category?: string; hcl?: boolean; sensitive?: boolean };
        return {
          id: item.id,
          job_template_id: templateId,
          key: attrs?.key || '',
          value: attrs?.value || '',
          description: attrs?.description || '',
          category: attrs?.category || 'env',
          hcl: attrs?.hcl || false,
          encrypted: false, // Legacy field
          sensitive: attrs?.sensitive || false,
          created_at: '',
          updated_at: '',
        };
      });
    }),

  createVariable: (templateId: string, data: {
    key: string;
    value: string;
    description?: string;
    category?: string;
    hcl?: boolean;
    sensitive?: boolean;
  }) =>
    apiClient.post<{ data: { id: string; type: string; attributes: { key: string; value: string; description?: string; category?: string; hcl?: boolean; sensitive: boolean } } }>(`/ansible/job-templates/${templateId}/vars`, {
      data: {
        type: 'vars',
        attributes: {
          key: data.key,
          value: data.value,
          description: data.description || '',
          category: data.category || 'env',
          hcl: data.hcl || false,
          sensitive: data.sensitive || false,
        },
      },
    }).then(res => {
      // Convert JSON:API response to simple Variable-like object
      const attrs = res.data.attributes;
      return {
        id: res.data.id,
        job_template_id: templateId,
        key: attrs.key,
        value: attrs.value,
        description: attrs.description,
        category: attrs.category,
        hcl: attrs.hcl,
        encrypted: false,
        sensitive: attrs.sensitive,
        created_at: '',
        updated_at: '',
      };
    }),

  updateVariable: (templateId: string, variableId: string, data: {
    key?: string;
    value?: string;
    description?: string;
    category?: string;
    hcl?: boolean;
    sensitive?: boolean;
  }) =>
    apiClient.patch<{ data: { id: string; type: string; attributes: { key: string; value: string; description?: string; category?: string; hcl?: boolean; sensitive: boolean } } }>(`/ansible/job-templates/${templateId}/vars/${variableId}`, {
      data: {
        id: variableId,
        type: 'vars',
        attributes: {
          ...(data.key && { key: data.key }),
          ...(data.value && { value: data.value }),
          ...(data.description !== undefined && { description: data.description }),
          ...(data.category && { category: data.category }),
          ...(data.hcl !== undefined && { hcl: data.hcl }),
          ...(data.sensitive !== undefined && { sensitive: data.sensitive }),
        },
      },
    }).then(res => {
      // Convert JSON:API response to simple Variable-like object
      const attrs = res.data.attributes;
      return {
        id: res.data.id,
        job_template_id: templateId,
        key: attrs.key,
        value: attrs.value,
        description: attrs.description,
        category: attrs.category,
        hcl: attrs.hcl,
        encrypted: false,
        sensitive: attrs.sensitive,
        created_at: '',
        updated_at: '',
      };
    }),

  deleteVariable: (templateId: string, variableId: string) =>
    apiClient.delete(`/ansible/job-templates/${templateId}/vars/${variableId}`),

  /**
   * Launch a job from the template. Each override replaces the template's own value for this one
   * launch: `extra_vars` is merged over the template's variables, and `limit`, `tags` and
   * `skip_tags` replace the template's, the empty string included (that is how a launch runs
   * without a limit the template has). An override left `undefined` keeps the template's value.
   *
   * The endpoint reads the overrides from a JSON:API document and refuses them as top-level
   * keys; with no overrides the request carries no body.
   *
   * `job_type` and `diff_mode` are sent only when given (#1376). The API refuses a value that
   * differs from the template's unless the template prompts for it on launch, and an older API
   * refuses both as attributes it does not read, so the caller gives them only when the template
   * reports them, prompts for them and the user changed them. An API with launch prompts (#1118)
   * refuses the other four the same way, so the caller leaves out what the template does not prompt
   * for.
   */
  launch: (id: string, overrides?: {
    extra_vars?: Record<string, unknown>;
    limit?: string;
    tags?: string;
    skip_tags?: string;
    job_type?: AnsibleTemplateJobType;
    diff_mode?: boolean;
    /** The playbook source of this one job; undefined keeps the playbook's own setting. */
    source_mode?: PlaybookSourceMode;
  }) =>
    apiClient.post<JsonApiResponse<JsonApiResource>>(
      `/ansible/job-templates/${id}/launch`,
      overrides
        ? {
            data: {
              type: 'ansible-jobs',
              attributes: {
                'extra-vars': overrides.extra_vars,
                limit: overrides.limit,
                tags: overrides.tags,
                'skip-tags': overrides.skip_tags,
                ...(overrides.job_type !== undefined ? { 'job-type': overrides.job_type } : {}),
                ...(overrides.diff_mode !== undefined ? { 'diff-mode': overrides.diff_mode } : {}),
                ...(overrides.source_mode !== undefined ? { 'source-mode': overrides.source_mode } : {}),
              },
            },
          }
        : undefined,
      parseExtraVarsDocument
    ),
};

/**
 * The template's job type, diff mode and launch prompts as write attributes, each only when given,
 * so a write from a page that found no job type (#1376) or launch prompts (#1118) on the API sends
 * none of them.
 */
function templateRunModeAttributes(data: Partial<CreateJobTemplateInput>): Record<string, string | boolean> {
  return {
    ...(data.job_type !== undefined ? { 'job-type': data.job_type } : {}),
    ...(data.diff_mode !== undefined ? { 'diff-mode': data.diff_mode } : {}),
    ...(data.ask_job_type_on_launch !== undefined ? { 'ask-job-type-on-launch': data.ask_job_type_on_launch } : {}),
    ...(data.ask_diff_mode_on_launch !== undefined ? { 'ask-diff-mode-on-launch': data.ask_diff_mode_on_launch } : {}),
    ...(data.ask_variables_on_launch !== undefined ? { 'ask-variables-on-launch': data.ask_variables_on_launch } : {}),
    ...(data.ask_limit_on_launch !== undefined ? { 'ask-limit-on-launch': data.ask_limit_on_launch } : {}),
    ...(data.ask_tags_on_launch !== undefined ? { 'ask-tags-on-launch': data.ask_tags_on_launch } : {}),
    ...(data.ask_skip_tags_on_launch !== undefined ? { 'ask-skip-tags-on-launch': data.ask_skip_tags_on_launch } : {}),
    ...(data.ask_source_mode_on_launch !== undefined ? { 'ask-source-mode-on-launch': data.ask_source_mode_on_launch } : {}),
  };
}

/** One pool an Ansible launch in a project may use, as the launch-pools read lists it (#1376). */
export interface AnsibleLaunchPool {
  id: string;
  /** The hosted pool's name is "Hosted capacity". */
  name: string;
  kind: 'hosted' | 'customer';
  /** The pool a launch that names no pool, and no template pool, runs on. */
  default: boolean;
}

/** Where the default pool of a launch-pools read came from. */
export type AnsibleLaunchPoolDefaultSource = 'project' | 'organization' | 'hosted';

/** A launch-pools read: the pools a launch may use and the setting its default came from. */
export interface AnsibleLaunchPools {
  pools: AnsibleLaunchPool[];
  default_source: AnsibleLaunchPoolDefaultSource;
}

/**
 * The pools an Ansible launch may use (#1376), readable by anyone who may launch, run ad hoc
 * commands or manage job templates in the project, without pool management. An API without the
 * read answers 404; `readLaunchPools` in `@/utils/ansible-jsonapi` turns that into null.
 */
export const ansibleLaunchPoolsApi = {
  /** The pools for a launch in the project. */
  forProject: (projectId: string) =>
    apiClient.get<JsonApiListResponse<JsonApiResource>>(`/projects/${projectId}/ansible/launch-pools`),

  /** The pools for a Run Command on the inventory: those of the project it runs under. */
  forInventory: (inventoryId: string) =>
    apiClient.get<JsonApiListResponse<JsonApiResource>>(`/ansible/inventories/${inventoryId}/launch-pools`),
};

// Job API
export const ansibleJobsApi = {
  /** A project's jobs, newest first, optionally narrowed to one job template. */
  listByProject: (projectId: string, params?: PageParams, filter?: { jobTemplateId?: string }) =>
    apiClient.get<JsonApiListResponse<JsonApiResource>>(
      `/projects/${projectId}/ansible/jobs${pageQuery(params, {
        ...(filter?.jobTemplateId && { 'filter[job-template-id]': filter.jobTemplateId }),
      })}`,
      parseExtraVarsDocument
    ),

  /**
   * The sibling slices of one sliced launch, in slice order. Returns the whole
   * fan-out unpaginated - a caller asking for it wants to present them as the
   * single logical run they were.
   */
  listSliceGroup: (projectId: string, sliceGroupId: string) =>
    apiClient.get<JsonApiListResponse<JsonApiResource>>(
      `/projects/${projectId}/ansible/jobs?filter[slice-group-id]=${encodeURIComponent(sliceGroupId)}`,
      parseExtraVarsDocument
    ),

  /** An organization's jobs, newest first, optionally narrowed to one job template, playbook or schedule. */
  listByOrganization: (organizationName: string, params?: PageParams, filter?: { jobTemplateId?: string; playbookId?: string; scheduleId?: string }) =>
    apiClient.get<JsonApiListResponse<JsonApiResource>>(
      `/organizations/${organizationName}/ansible/jobs${pageQuery(params, {
        ...(filter?.jobTemplateId && { 'filter[job-template-id]': filter.jobTemplateId }),
        ...(filter?.playbookId && { 'filter[playbook-id]': filter.playbookId }),
        ...(filter?.scheduleId && { 'filter[schedule-id]': filter.scheduleId }),
      })}`,
      parseExtraVarsDocument
    ),

  getQueue: (organizationName: string, params?: PageParams) =>
    apiClient.get<JsonApiListResponse<JsonApiResource>>(
      `/organizations/${organizationName}/ansible/jobs/queue${pageQuery(params)}`,
      parseExtraVarsDocument
    ),

  get: (id: string) =>
    apiClient.get<JsonApiResponse<JsonApiResource>>(
      `/ansible/jobs/${id}`,
      parseJobDocument
    ),

  launch: (organizationName: string, data: CreateJobInput & { project_id?: string }) =>
    apiClient.post<JsonApiResponse<JsonApiResource>>(
      `/organizations/${organizationName}/ansible/jobs`,
      {
        data: {
          type: 'ansible-jobs',
          attributes: {
            name: data.name || '',
            'job-type': 'run',
            'extra-vars': data.extra_vars || {},
            limit: data.limit || '',
            tags: data.tags || '',
            'skip-tags': data.skip_tags || '',
            verbosity: data.verbosity ?? 0,
            forks: data.forks ?? 0,
            'become-enabled': data.become ?? false,
          },
          relationships: {
            ...(data.project_id ? {
              project: {
                data: { id: data.project_id, type: 'projects' },
              },
            } : {}),
            playbook: {
              data: { id: data.playbook_id, type: 'ansible-playbooks' },
            },
            inventory: {
              data: { id: data.inventory_id, type: 'ansible-inventories' },
            },
            ...(data.credential_ids && data.credential_ids.length > 0 ? {
              credentials: {
                data: data.credential_ids.map((id) => ({ id, type: 'ansible-credentials' })),
              },
            } : {}),
          },
        },
      },
      parseExtraVarsDocument
    ),

  cancel: (id: string) =>
    apiClient.post<JsonApiResponse<JsonApiResource>>(
      `/ansible/jobs/${id}/actions/cancel`, undefined,
      parseExtraVarsDocument
    ),

  relaunch: (id: string) =>
    apiClient.post<JsonApiResponse<JsonApiResource>>(
      `/ansible/jobs/${id}/actions/relaunch`, undefined,
      parseExtraVarsDocument
    ),

  delete: (id: string) =>
    apiClient.delete(`/ansible/jobs/${id}`),

  /**
   * Job events, optionally narrowed server-side.
   *
   * `filter` composes with `after` and with pagination, so a fleet-sized run can
   * ask for the rows it needs instead of paging the whole history. `summary`
   * requests the reduced projection (no stdout/stderr, no facts, no module args)
   * - fetch one full event afterwards with `filter: { counter }`.
   */
  getEvents: (
    id: string,
    opts?: {
      after?: number;
      page?: number;
      pageSize?: number;
      filter?: { host?: string; status?: string; task?: string; counter?: number };
      summary?: boolean;
    },
  ) => {
    const qs = new URLSearchParams();
    if (opts?.after !== undefined) qs.set('after', String(opts.after));
    if (opts?.page !== undefined) qs.set('page[number]', String(opts.page));
    if (opts?.pageSize !== undefined) qs.set('page[size]', String(opts.pageSize));
    if (opts?.filter?.host) qs.set('filter[host]', opts.filter.host);
    if (opts?.filter?.status) qs.set('filter[status]', opts.filter.status);
    if (opts?.filter?.task) qs.set('filter[task]', opts.filter.task);
    if (opts?.filter?.counter !== undefined) qs.set('filter[counter]', String(opts.filter.counter));
    if (opts?.summary) qs.set('fields[events]', 'summary');
    const q = qs.toString();
    return apiClient.get<JsonApiListResponse<JsonApiResource>>(
      `/ansible/jobs/${id}/events${q ? `?${q}` : ''}`,
      parseJobEvents
    );
  },

  // The job output is plain text by design, as the run logs are.
  getOutput: (id: string) =>
    apiClient.getText(`/ansible/jobs/${id}/output`),
};

// ============================================================================
// Inventory Source Types (Dynamic Inventories)
// ============================================================================

export type InventorySourceType = 'aws' | 'azure' | 'gcp' | 'vmware' | 'custom';
export type InventorySourceStatus = 'never_synced' | 'syncing' | 'successful' | 'failed' | 'canceled';

export interface AnsibleInventorySource {
  id: string;
  inventory_id: string;
  name: string;
  description?: string;
  type: InventorySourceType;
  credential_id?: string;
  config: Record<string, unknown>;
  update_on_launch: boolean;
  update_cache_timeout: number;
  /** Seconds a sync of this source may take; 0 uses the project's, then the organization's limit (#933). */
  sync_timeout: number;
  /** The source's run image and identity binding (#933, D6, D8); null inherits. */
  run_image_id: string | null;
  identity_binding_id: string | null;
  overwrite: boolean;
  overwrite_vars: boolean;
  verbosity: number;
  group_by_instance_id: boolean;
  group_by_region: boolean;
  group_by_availability_zone: boolean;
  group_by_tag?: string;
  /** The address hosts are connected to: auto (cloud sources only), public_ip, private_ip, name or dns_name. */
  hostname_var: string;
  instance_filters?: string;
  /**
   * The variable, a dotted path, and the value that say whether a host is enabled at each sync
   * (#1627). Empty when the source does not decide, undefined against an API without them.
   */
  enabled_var?: string;
  enabled_value?: string;
  // Sync status
  status: InventorySourceStatus;
  last_sync_at?: string;
  last_sync_error?: string;
  last_sync_log?: string;
  hosts_count: number;
  enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface CreateInventorySourceInput {
  name: string;
  description?: string;
  type: InventorySourceType;
  credential_id?: string;
  config?: Record<string, unknown>;
  update_on_launch?: boolean;
  update_cache_timeout?: number;
  sync_timeout?: number;
  /** An empty string clears the run image or binding back to the inherited one. */
  run_image_id?: string;
  identity_binding_id?: string;
  overwrite?: boolean;
  overwrite_vars?: boolean;
  verbosity?: number;
  group_by_instance_id?: boolean;
  group_by_region?: boolean;
  group_by_availability_zone?: boolean;
  group_by_tag?: string;
  hostname_var?: string;
  instance_filters?: string;
  /** An empty string clears either; a value needs a variable. */
  enabled_var?: string;
  enabled_value?: string;
  enabled?: boolean;
}

// ============================================================================
// Schedule Types
// ============================================================================

export type ScheduleType = 'job_template' | 'inventory_source' | 'playbook_sync' | 'workflow' | 'inventory_sync';
export type ScheduleStatus = 'enabled' | 'disabled';

export interface AnsibleSchedule {
  id: string;
  organization_id: string;
  name: string;
  description?: string;
  type: ScheduleType;
  status: ScheduleStatus;
  job_template_id?: string;
  inventory_source_id?: string;
  playbook_id?: string;
  /** The workflow a workflow schedule launches (the `workflow` relationship). */
  workflow_id?: string;
  /** The VCS inventory an inventory_sync schedule syncs (#1112). */
  inventory_id?: string;
  /** The schedule's cron expression (the `cron-expression` attribute). */
  cron: string;
  timezone: string;
  start_date_time?: string;
  end_date_time?: string;
  /**
   * How many seconds late an occurrence may be reached and still launch, 0 for however late.
   * Undefined against an API without the limit.
   */
  misfire_grace?: number;
  config?: Record<string, unknown>;
  next_run_at?: string;
  last_run_at?: string;
  last_job_id?: string;
  /** The sync work item the last run requested (the `last-work-item` relationship). */
  last_work_item_id?: string;
  /**
   * The workflow run the last run of a workflow schedule started (the `last-workflow-job`
   * relationship), null when it started none. Undefined when the API does not report the workflow's
   * runs: another schedule type, a caller who may not read them, or an API without them.
   */
  last_workflow_job_id?: string | null;
  last_run_status?: string;
  /** Why the last run of an inventory_sync schedule requested no sync (#1112). */
  last_run_error?: string;
  run_count: number;
  /**
   * The runs the schedule created in the last 24 hours, newest first and at most 100. Undefined
   * against an API without them (hasRecentRuns).
   */
  recent_runs?: ScheduleRun[];
  recent_runs_truncated?: boolean;
  /** Counts over every run in the window; its presence is the detection signal. */
  recent_run_counts?: ScheduleRunCounts;
  latest_failure?: ScheduleFailure | null;
  /** Whether the last work item is a sync the schedule followed, whatever its age; undefined against an API without it. */
  last_run_followed?: boolean;
  /**
   * When and why the schedule last skipped an occurrence. Undefined when it skipped none, for a
   * workflow schedule whose runs the caller may not read, and against an API that skips none.
   */
  last_skipped_at?: string;
  last_skip_reason?: string;
  /**
   * Whether the last occurrence the schedule decided was skipped; a Run now leaves it. Undefined for a
   * workflow schedule whose runs the caller may not read, and against an API that does not say.
   */
  last_occurrence_skipped?: boolean;
  created_by?: string;
  created_at: string;
  updated_at: string;
}

export type ScheduleRunKind = 'job' | 'inventory-sync' | 'playbook-sync' | 'inventory-file-sync' | 'workflow' | 'skipped';
export type ScheduleRunStatus = 'pending' | 'running' | 'successful' | 'failed' | 'canceled' | 'skipped';

/**
 * One run a schedule created: a job (a sliced launch once), a sync work item or a workflow run. Or an
 * occurrence it skipped: kind and status `skipped`, created when it was skipped.
 */
export interface ScheduleRun {
  kind: ScheduleRunKind;
  id: string;
  status: ScheduleRunStatus;
  createdAt: string;
  scheduledFor: string | null;
  /** Null while the run waits in the queue; absent on an API that does not report it. */
  startedAt?: string | null;
  finishedAt: string | null;
  /** Why the occurrence was skipped; only on a skip. */
  reason?: string;
}

export interface ScheduleRunCounts {
  pending: number;
  running: number;
  successful: number;
  failed: number;
  canceled: number;
  /** Absent from an API that records no skips. */
  skipped?: number;
}

export interface ScheduleFailure {
  kind: ScheduleRunKind;
  id: string;
  createdAt: string;
}

export interface CreateScheduleInput {
  name: string;
  description?: string;
  type: ScheduleType;
  job_template_id?: string;
  inventory_source_id?: string;
  playbook_id?: string;
  workflow_id?: string;
  inventory_id?: string;
  cron: string;
  timezone?: string;
  start_date_time?: string;
  end_date_time?: string;
  config?: Record<string, unknown>;
  /** Sent only when set: an API that does not list status in schedule-create-attributes ignores it (#1324). */
  status?: 'enabled' | 'disabled';
  /** Seconds, 0 for no limit; sent only to an API that lists misfire-grace for the operation. */
  misfire_grace?: number;
}

// UpdateScheduleInput is what a schedule PATCH can change; an omitted field is left as it is. The
// window's dates take null to clear them, and are sent only to an API that lists them in
// schedule-patch-attributes (scheduleListCapabilities).
export type UpdateScheduleInput = Partial<Pick<CreateScheduleInput, 'name' | 'description' | 'cron' | 'timezone' | 'config' | 'misfire_grace'>> & {
  start_date_time?: string | null;
  end_date_time?: string | null;
};

// Inventory Source API
export const ansibleInventorySourcesApi = {
  list: (inventoryId: string, params?: PageParams) =>
    apiClient.get<JsonApiListResponse<JsonApiResource>>(
      `/ansible/inventories/${inventoryId}/sources${pageQuery(params)}`
    ),

  get: (id: string) =>
    apiClient.get<JsonApiResponse<JsonApiResource>>(
      `/ansible/inventory-sources/${id}`
    ),

  create: (inventoryId: string, data: CreateInventorySourceInput) =>
    apiClient.post<JsonApiResponse<JsonApiResource>>(
      `/ansible/inventories/${inventoryId}/sources`,
      {
        data: {
          type: 'inventory-sources',
          attributes: {
            name: data.name,
            description: data.description || '',
            'source-type': data.type,
            'credential-id': data.credential_id || null,
            config: data.config || {},
            'update-on-launch': data.update_on_launch ?? true,
            'update-cache-timeout': data.update_cache_timeout ?? 0,
            'sync-timeout': data.sync_timeout ?? 0,
            ...(data.run_image_id ? { 'run-image-id': data.run_image_id } : {}),
            ...(data.identity_binding_id ? { 'identity-binding-id': data.identity_binding_id } : {}),
            overwrite: data.overwrite ?? false,
            'overwrite-vars': data.overwrite_vars ?? false,
            verbosity: data.verbosity ?? 0,
            'group-by-instance-id': data.group_by_instance_id ?? false,
            'group-by-region': data.group_by_region ?? true,
            'group-by-availability-zone': data.group_by_availability_zone ?? false,
            'group-by-tag': data.group_by_tag || '',
            // Left empty, the API applies the default of the source type.
            'hostname-var': data.hostname_var || '',
            'instance-filters': data.instance_filters || '',
            ...(data.enabled_var ? { 'enabled-var': data.enabled_var, 'enabled-value': data.enabled_value ?? '' } : {}),
            enabled: data.enabled ?? true,
          },
        },
      }
    ),

  update: (id: string, data: Partial<CreateInventorySourceInput>) =>
    apiClient.patch<JsonApiResponse<JsonApiResource>>(
      `/ansible/inventory-sources/${id}`,
      {
        data: {
          type: 'inventory-sources',
          attributes: {
            name: data.name,
            description: data.description,
            'source-type': data.type,
            'credential-id': data.credential_id !== undefined ? (data.credential_id || '') : undefined,
            config: data.config,
            'update-on-launch': data.update_on_launch,
            'update-cache-timeout': data.update_cache_timeout,
            'sync-timeout': data.sync_timeout,
            'run-image-id': data.run_image_id,
            'identity-binding-id': data.identity_binding_id,
            overwrite: data.overwrite,
            'overwrite-vars': data.overwrite_vars,
            verbosity: data.verbosity,
            'group-by-instance-id': data.group_by_instance_id,
            'group-by-region': data.group_by_region,
            'group-by-availability-zone': data.group_by_availability_zone,
            'group-by-tag': data.group_by_tag,
            'hostname-var': data.hostname_var,
            'instance-filters': data.instance_filters,
            'enabled-var': data.enabled_var,
            'enabled-value': data.enabled_value,
            enabled: data.enabled,
          },
        },
      }
    ),

  delete: (id: string) =>
    apiClient.delete(`/ansible/inventory-sources/${id}`),

  sync: (id: string) =>
    apiClient.post<JsonApiResponse<JsonApiResource>>(
      `/ansible/inventory-sources/${id}/actions/sync`
    ),
};

// ============================================================================
// Ad Hoc Commands (AWX-style Run Command)
// ============================================================================

export interface RunAdHocCommandInput {
  module: string;
  module_args?: string;
  limit?: string;
  project_id?: string;
  credential_id?: string;
  agent_pool_id?: string;
  verbosity?: number;
  forks?: number;
  become_enabled?: boolean;
  /** Ansible's --check and --diff (#1400). Sent only when on, so an API without them sees no change. */
  check_mode?: boolean;
  diff_mode?: boolean;
  extra_vars?: Record<string, unknown>;
}

/** The organization's module allowlist, with the support members an earlier API leaves out (#1400). */
export interface AdHocModulesAttributes {
  modules: string[];
  'supports-check-mode'?: boolean;
  'supports-diff-mode'?: boolean;
}

export const ansibleAdHocApi = {
  runCommand: (inventoryId: string, data: RunAdHocCommandInput) =>
    apiClient.post<JsonApiResponse<JsonApiResource>>(
      `/ansible/inventories/${inventoryId}/actions/run-command`,
      {
        data: {
          type: 'ansible-jobs',
          attributes: {
            module: data.module,
            'module-args': data.module_args || '',
            limit: data.limit || '',
            'project-id': data.project_id || '',
            'credential-id': data.credential_id || '',
            'agent-pool-id': data.agent_pool_id || '',
            verbosity: data.verbosity ?? 0,
            forks: data.forks ?? 0,
            'become-enabled': data.become_enabled ?? false,
            ...(data.check_mode ? { 'check-mode': true } : {}),
            ...(data.diff_mode ? { 'diff-mode': true } : {}),
            'extra-vars': data.extra_vars || {},
          },
        },
      },
      parseExtraVarsDocument
    ),

  listModules: (organizationName: string) =>
    apiClient.get<{ data: { attributes: AdHocModulesAttributes } }>(
      `/organizations/${organizationName}/ansible/adhoc-modules`
    ),
};

// ============================================================================
// Inventory Sync History (sync runs with captured output)
// ============================================================================

export const ansibleInventorySyncsApi = {
  // page[size], not limit: the handler used to read limit/offset while reporting a correct
  // total, and this was the only caller keeping that mismatch harmless by never paging (#761).
  list: (inventoryId: string, params?: PageParams) =>
    apiClient.get<JsonApiListResponse<JsonApiResource>>(
      `/ansible/inventories/${inventoryId}/syncs${pageQuery(params ?? { pageSize: 50 })}`
    ),

  get: (id: string) =>
    apiClient.get<JsonApiResponse<JsonApiResource>>(
      `/ansible/inventory-syncs/${id}`
    ),
};

// scheduleTarget is the one target attribute a schedule of data.type takes, so a create never
// carries another type's key (#1112).
function scheduleTarget(data: CreateScheduleInput): Record<string, string | null> {
  switch (data.type) {
    case 'job_template':
      return { 'job-template-id': data.job_template_id || null };
    case 'inventory_source':
      return { 'inventory-source-id': data.inventory_source_id || null };
    case 'playbook_sync':
      return { 'playbook-id': data.playbook_id || null };
    case 'workflow':
      return { 'workflow-id': data.workflow_id || null };
    case 'inventory_sync':
      return { 'inventory-id': data.inventory_id || null };
  }
}

// Schedule API
export const ansibleSchedulesApi = {
  /**
   * An organization's schedules, optionally narrowed to one job template's or one inventory
   * source's. An API without a filter ignores it, so a caller that needs only those schedules
   * also checks each row's relationship.
   */
  list: (organizationName: string, params?: PageParams, filter?: { jobTemplateId?: string; inventorySourceId?: string }) =>
    apiClient.get<JsonApiListResponse<JsonApiResource>>(
      `/organizations/${organizationName}/ansible/schedules${pageQuery(params, {
        ...(filter?.jobTemplateId && { 'filter[job-template-id]': filter.jobTemplateId }),
        ...(filter?.inventorySourceId && { 'filter[inventory-source-id]': filter.inventorySourceId }),
      })}`,
      parseExtraVarsDocument
    ),

  get: (id: string) =>
    apiClient.get<JsonApiResponse<JsonApiResource>>(
      `/ansible/schedules/${id}`,
      parseExtraVarsDocument
    ),

  create: (organizationName: string, data: CreateScheduleInput) =>
    apiClient.post<JsonApiResponse<JsonApiResource>>(
      `/organizations/${organizationName}/ansible/schedules`,
      {
        data: {
          type: 'schedules',
          attributes: {
            name: data.name,
            description: data.description || '',
            'schedule-type': data.type,
            ...scheduleTarget(data),
            'cron-expression': data.cron,
            timezone: data.timezone || 'UTC',
            'start-date-time': data.start_date_time || null,
            'end-date-time': data.end_date_time || null,
            config: data.config || {},
            ...(data.status ? { status: data.status } : {}),
            'misfire-grace': data.misfire_grace,
          },
        },
      },
      parseExtraVarsDocument
    ),

  // An attribute left undefined is dropped from the body, so the server leaves it as it is.
  update: (id: string, data: UpdateScheduleInput) =>
    apiClient.patch<JsonApiResponse<JsonApiResource>>(
      `/ansible/schedules/${id}`,
      {
        data: {
          type: 'schedules',
          attributes: {
            name: data.name,
            description: data.description,
            'cron-expression': data.cron,
            timezone: data.timezone,
            config: data.config,
            'start-date-time': data.start_date_time,
            'end-date-time': data.end_date_time,
            'misfire-grace': data.misfire_grace,
          },
        },
      },
      parseExtraVarsDocument
    ),

  delete: (id: string) =>
    apiClient.delete(`/ansible/schedules/${id}`),

  // The three actions take no body and answer the schedule as it is afterwards.
  enable: (id: string) =>
    apiClient.post<JsonApiResponse<JsonApiResource>>(
      `/ansible/schedules/${id}/actions/enable`, undefined,
      parseExtraVarsDocument
    ),

  disable: (id: string) =>
    apiClient.post<JsonApiResponse<JsonApiResource>>(
      `/ansible/schedules/${id}/actions/disable`, undefined,
      parseExtraVarsDocument
    ),

  runNow: (id: string) =>
    apiClient.post<JsonApiResponse<JsonApiResource>>(
      `/ansible/schedules/${id}/actions/run-now`, undefined,
      parseExtraVarsDocument
    ),
};

// ============================================================================
// Galaxy Collections API
// ============================================================================

export interface AnsibleCollection {
  id: string;
  name: string;
  namespace: string;
  version: string;
  description?: string;
  source: 'pre-installed' | 'requirements.yml' | 'manual';
}

export const ansibleCollectionsApi = {
  listPreInstalled: () =>
    apiClient.get<JsonApiListResponse<JsonApiResource>>(
      '/ansible/collections/pre-installed'
    ),

  search: (query: string) =>
    apiClient.get<JsonApiListResponse<JsonApiResource>>(
      `/ansible/collections/search?q=${encodeURIComponent(query)}`
    ),

  getJobCollections: (jobId: string) =>
    apiClient.get<JsonApiListResponse<JsonApiResource>>(
      `/ansible/jobs/${jobId}/collections`
    ),
};

// ============================================================================
// Workflow Templates API
// ============================================================================

export type WorkflowNodeType = 'job_template' | 'workflow' | 'inventory_sync' | 'approval';
export type WorkflowEdgeCondition = 'on_success' | 'on_failure' | 'always';

export interface AnsibleWorkflow {
  id: string;
  organization_id: string;
  project_id?: string;
  inventory_id?: string;
  name: string;
  description?: string;
  allow_simultaneous: boolean;
  ask_variables_on_launch: boolean;
  ask_inventory_on_launch: boolean;
  ask_limit_on_launch: boolean;
  extra_vars?: Record<string, unknown>;
  /** The variables as the API sent them: `extra_vars` rounds a number JavaScript cannot hold. */
  extra_vars_text?: string;
  limit?: string;
  survey_enabled: boolean;
  survey_spec?: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface CreateWorkflowInput {
  name: string;
  description?: string;
  project_id?: string;
  inventory_id?: string;
  allow_simultaneous?: boolean;
  ask_variables_on_launch?: boolean;
  ask_inventory_on_launch?: boolean;
  ask_limit_on_launch?: boolean;
  extra_vars?: string;
  limit?: string;
  survey_enabled?: boolean;
}

export interface CreateWorkflowNodeInput {
  job_template_id?: string;
  inventory_id?: string;
  credential_id?: string;
  /** The source an inventory_sync node syncs; required for that node type, refused for others. */
  inventory_source_id?: string;
  node_type: WorkflowNodeType;
  identifier: string;
  position_x: number;
  position_y: number;
  extra_vars?: string;
  limit?: string;
  tags?: string;
  skip_tags?: string;
  verbosity?: number;
  all_parents_must_converge?: boolean;
  approval_timeout?: number;
  approval_message?: string;
}

export interface CreateWorkflowEdgeInput {
  source_node_id: string;
  target_node_id: string;
  condition: WorkflowEdgeCondition;
}

// NotificationTriggers are the job events a notification attachment fires on.
export interface NotificationTriggers {
  started?: boolean;
  success?: boolean;
  failure?: boolean;
}

export const ansibleNotificationsApi = {
  list: (orgName: string) =>
    apiClient.get<{ data: JsonApiResource[] }>(`/organizations/${orgName}/ansible/notification-templates`),

  create: (orgName: string, data: {
    name: string;
    description?: string;
    notification_type: 'webhook' | 'email' | 'teams';
    config: Record<string, unknown>;
    secret?: string;
  }) =>
    apiClient.post<{ data: JsonApiResource }>(`/organizations/${orgName}/ansible/notification-templates`, {
      data: {
        type: 'ansible-notification-templates',
        attributes: {
          name: data.name,
          description: data.description,
          'notification-type': data.notification_type,
          config: data.config,
          secret: data.secret,
        },
      },
    }),

  delete: (id: string) =>
    apiClient.delete(`/ansible/notification-templates/${id}`),

  test: (id: string) =>
    apiClient.post(`/ansible/notification-templates/${id}/test`, {}),

  // Attaches a channel to exactly one job template or workflow. A trigger left
  // undefined takes the server's default: started off, success and failure on.
  attach: (orgName: string, data: {
    notification_template_id: string;
    job_template_id?: string;
    workflow_id?: string;
    triggers?: NotificationTriggers;
  }) =>
    apiClient.post<{ data: JsonApiResource }>(`/organizations/${orgName}/ansible/notification-attachments`, {
      data: {
        type: 'ansible-notification-attachments',
        attributes: {
          'on-started': data.triggers?.started,
          'on-success': data.triggers?.success,
          'on-failure': data.triggers?.failure,
        },
        relationships: {
          'notification-template': {
            data: { type: 'ansible-notification-templates', id: data.notification_template_id },
          },
          ...(data.job_template_id ? {
            'job-template': { data: { type: 'ansible-job-templates', id: data.job_template_id } },
          } : {}),
          ...(data.workflow_id ? {
            workflow: { data: { type: 'ansible-workflows', id: data.workflow_id } },
          } : {}),
        },
      },
    }),

  detach: (orgName: string, attachmentId: string) =>
    apiClient.delete(`/organizations/${orgName}/ansible/notification-attachments/${attachmentId}`),

  listForJobTemplate: (jobTemplateId: string) =>
    apiClient.get<{ data: JsonApiResource[] }>(`/ansible/job-templates/${jobTemplateId}/notifications`),
};

/** What the caller may do to a workflow run. */
export interface WorkflowRunPermissions {
  'can-cancel': boolean;
  'can-relaunch': boolean;
  /** Undefined from an API that does not say who may decide an approval. */
  'can-approve'?: boolean;
}

/** A run's `permissions`, undefined from an API that cannot queue, cancel or relaunch workflow runs. */
export function workflowRunPermissions(run: JsonApiResource): WorkflowRunPermissions | undefined {
  return run.attributes?.permissions as WorkflowRunPermissions | undefined;
}

/** Whether a launch left the run waiting for the run in progress of its workflow. */
export function isWorkflowRunQueued(run: JsonApiResource): boolean {
  return workflowRunPermissions(run) !== undefined && run.attributes?.status === 'pending';
}

export const ansibleWorkflowsApi = {
  // Execution
  // The body is optional: without variables none is sent (an empty object is
  // refused), with them it is an ansible-workflow-jobs document.
  launch: (id: string, extraVars?: Record<string, unknown>) =>
    apiClient.post<JsonApiResponse<JsonApiResource>>(
      `/ansible/workflows/${id}/launch`,
      extraVars
        ? { data: { type: 'ansible-workflow-jobs', attributes: { 'extra-vars': extraVars } } }
        : undefined,
      parseExtraVarsDocument
    ),

  listJobs: (id: string, page: number) =>
    apiClient.get<JsonApiListResponse>(
      `/ansible/workflows/${id}/jobs?page[number]=${page}`,
      parseExtraVarsDocument
    ),

  getJob: (workflowJobId: string) =>
    apiClient.get<{ data: JsonApiResource; included?: JsonApiResource[] }>(
      `/ansible/workflow-jobs/${workflowJobId}`,
      parseExtraVarsDocument
    ),

  // Cancels what has not started and asks what runs to stop; the run is `canceled` once it has.
  cancelRun: (workflowJobId: string) =>
    apiClient.post<JsonApiResponse<JsonApiResource>>(`/ansible/workflow-jobs/${workflowJobId}/actions/cancel`),

  // Launches the workflow as it is now, with the variables this run's launch submitted.
  relaunchRun: (workflowJobId: string) =>
    apiClient.post<JsonApiResponse<JsonApiResource>>(`/ansible/workflow-jobs/${workflowJobId}/actions/relaunch`),

  approveNode: (nodeJobId: string) =>
    apiClient.post(`/ansible/workflow-node-jobs/${nodeJobId}/approve`, {}),

  denyNode: (nodeJobId: string) =>
    apiClient.post(`/ansible/workflow-node-jobs/${nodeJobId}/deny`, {}),

  list: (orgName: string, params?: { page?: number; pageSize?: number }) => {
    const queryParams = new URLSearchParams();
    queryParams.append('page[number]', (params?.page || 1).toString());
    queryParams.append('page[size]', (params?.pageSize || 20).toString());
    return apiClient.get<JsonApiListResponse<JsonApiResource>>(
      `/organizations/${orgName}/ansible/workflows?${queryParams.toString()}`,
      parseExtraVarsDocument
    );
  },

  get: (id: string) =>
    apiClient.get<JsonApiResponse<JsonApiResource>>(
      `/ansible/workflows/${id}`,
      parseExtraVarsDocument
    ),

  create: (orgName: string, data: CreateWorkflowInput) =>
    apiClient.post<JsonApiResponse<JsonApiResource>>(
      `/organizations/${orgName}/ansible/workflows`,
      {
        data: {
          type: 'ansible-workflows',
          attributes: {
            name: data.name,
            description: data.description,
            'allow-simultaneous': data.allow_simultaneous || false,
            'ask-variables-on-launch': data.ask_variables_on_launch || false,
            'ask-inventory-on-launch': data.ask_inventory_on_launch || false,
            'ask-limit-on-launch': data.ask_limit_on_launch || false,
            'extra-vars': data.extra_vars || '',
            limit: data.limit || '',
            'survey-enabled': data.survey_enabled || false,
          },
          relationships: {
            project: data.project_id ? { data: { id: data.project_id } } : undefined,
            inventory: data.inventory_id ? { data: { id: data.inventory_id } } : undefined,
          },
        },
      },
      parseExtraVarsDocument
    ),

  update: (id: string, data: Partial<CreateWorkflowInput>) =>
    apiClient.patch<JsonApiResponse<JsonApiResource>>(
      `/ansible/workflows/${id}`,
      {
        data: {
          type: 'ansible-workflows',
          attributes: {
            name: data.name,
            description: data.description,
            'allow-simultaneous': data.allow_simultaneous,
            'ask-variables-on-launch': data.ask_variables_on_launch,
            'ask-inventory-on-launch': data.ask_inventory_on_launch,
            'ask-limit-on-launch': data.ask_limit_on_launch,
            'extra-vars': data.extra_vars,
            limit: data.limit,
            'survey-enabled': data.survey_enabled,
          },
        },
      },
      parseExtraVarsDocument
    ),

  delete: (id: string) =>
    apiClient.delete(`/ansible/workflows/${id}`),

  // Node operations
  /** Replaces every step and link in one request. The body is the editor's `saveDocument`. */
  replaceGraph: (id: string, graph: unknown) =>
    apiClient.put<JsonApiResponse<JsonApiResource>>(`/ansible/workflows/${id}/graph`, graph, parseExtraVarsDocument),

  listNodes: (workflowId: string) =>
    apiClient.get<JsonApiListResponse<JsonApiResource>>(
      `/ansible/workflows/${workflowId}/nodes`,
      parseExtraVarsDocument
    ),

  createNode: (workflowId: string, data: CreateWorkflowNodeInput) =>
    apiClient.post<JsonApiResponse<JsonApiResource>>(
      `/ansible/workflows/${workflowId}/nodes`,
      {
        data: {
          type: 'ansible-workflow-nodes',
          attributes: {
            'node-type': data.node_type,
            identifier: data.identifier,
            'position-x': data.position_x,
            'position-y': data.position_y,
            'extra-vars': data.extra_vars || '',
            limit: data.limit || '',
            tags: data.tags || '',
            'skip-tags': data.skip_tags || '',
            verbosity: data.verbosity || 0,
            'all-parents-must-converge': data.all_parents_must_converge || false,
            'approval-timeout': data.approval_timeout || 0,
            'approval-message': data.approval_message || '',
          },
          relationships: {
            'job-template': data.job_template_id ? { data: { id: data.job_template_id } } : undefined,
            inventory: data.inventory_id ? { data: { id: data.inventory_id } } : undefined,
            credential: data.credential_id ? { data: { id: data.credential_id } } : undefined,
            'inventory-source': data.inventory_source_id
              ? { data: { type: 'inventory-sources', id: data.inventory_source_id } }
              : undefined,
          },
        },
      },
      parseExtraVarsDocument
    ),

  updateNode: (nodeId: string, data: Partial<CreateWorkflowNodeInput>) =>
    apiClient.patch<JsonApiResponse<JsonApiResource>>(
      `/ansible/workflow-nodes/${nodeId}`,
      {
        data: {
          type: 'ansible-workflow-nodes',
          attributes: {
            'position-x': data.position_x,
            'position-y': data.position_y,
            'extra-vars': data.extra_vars,
            limit: data.limit,
            tags: data.tags,
            'skip-tags': data.skip_tags,
            verbosity: data.verbosity,
            'all-parents-must-converge': data.all_parents_must_converge,
          },
          relationships: data.inventory_source_id
            ? { 'inventory-source': { data: { type: 'inventory-sources', id: data.inventory_source_id } } }
            : undefined,
        },
      },
      parseExtraVarsDocument
    ),

  deleteNode: (nodeId: string) =>
    apiClient.delete(`/ansible/workflow-nodes/${nodeId}`),

  // Edge operations
  listEdges: (workflowId: string) =>
    apiClient.get<JsonApiListResponse<JsonApiResource>>(
      `/ansible/workflows/${workflowId}/edges`
    ),

  createEdge: (workflowId: string, data: CreateWorkflowEdgeInput) =>
    apiClient.post<JsonApiResponse<JsonApiResource>>(
      `/ansible/workflows/${workflowId}/edges`,
      {
        data: {
          type: 'ansible-workflow-edges',
          attributes: {
            condition: data.condition,
          },
          relationships: {
            'source-node': { data: { id: data.source_node_id } },
            'target-node': { data: { id: data.target_node_id } },
          },
        },
      }
    ),

  deleteEdge: (edgeId: string) =>
    apiClient.delete(`/ansible/workflow-edges/${edgeId}`),
};

// Ansible Config API
export interface AnsibleConfig {
  id: string;
  organization_id?: string;
  project_id?: string;
  workspace_id?: string;
  content: string;
  masked: boolean;
  created_at: string;
  updated_at: string;
}

interface AnsibleConfigResponse {
  data: {
    id: string;
    type: string;
    attributes: {
      scope: string;
      'config-content': string;
      masked?: boolean;
      'created-at': string;
      'updated-at': string;
    };
    relationships?: {
      organization?: { data: { type: string; id: string } };
      project?: { data: { type: string; id: string } };
      workspace?: { data: { type: string; id: string } };
    };
  };
}

export const ansibleConfigApi = {
  // Organization-level
  getByOrganization: (orgName: string) =>
    apiClient.get<AnsibleConfigResponse>(`/organizations/${orgName}/ansible-config`),

  upsertByOrganization: (orgName: string, content: string) =>
    apiClient.put<AnsibleConfigResponse>(`/organizations/${orgName}/ansible-config`, {
      data: {
        type: 'ansible-configs',
        attributes: { 'config-content': content },
      },
    }),

  deleteByOrganization: (orgName: string) =>
    apiClient.delete(`/organizations/${orgName}/ansible-config`),

  // Project-level
  getByProject: (projectId: string) =>
    apiClient.get<AnsibleConfigResponse>(`/projects/${projectId}/ansible-config`),

  upsertByProject: (projectId: string, content: string) =>
    apiClient.put<AnsibleConfigResponse>(`/projects/${projectId}/ansible-config`, {
      data: {
        type: 'ansible-configs',
        attributes: { 'config-content': content },
      },
    }),

  deleteByProject: (projectId: string) =>
    apiClient.delete(`/projects/${projectId}/ansible-config`),

  // Get effective config (with priority: workspace > project > org)
  getEffective: (orgName: string, projectId?: string) =>
    apiClient.get<AnsibleConfigResponse>(
      `/organizations/${orgName}/ansible-config/effective${projectId ? `?project_id=${projectId}` : ''}`
    ),
};
