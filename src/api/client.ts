// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { Refusal } from '@/lib/attributeRefusal';
import { type JsonApiResource, type JsonApiResponse, type JsonApiListResponse, type JsonApiResourceIdentifier, type JsonApiRelationship, getRelationship, getRelationships } from '@/utils/jsonapi';
import { fetchAllPages } from '@/lib/pagination';
import type { CaptureContentAttributes } from '@/lib/captureContent';
import { endingApplyFromAttributes, type EndingApply } from '@/lib/endingApply';
import { placementFromAttributes, type Placement } from '@/lib/placement';
import { config } from '@/config';
import { csrfHeaders, isAuthenticationRequired, reportAuthenticationRequired } from '@/lib/zitadel';
import type {
  AWSOIDCAttributes,
  AzureOIDCAttributes,
  ChangeRequestAttributes,
  GCPOIDCAttributes,
  HostedCapacityAttributes,
  NotificationAttributes,
  OrganizationAttributes,
  OrganizationInvitationAttributes,
  OrganizationMembershipAttributes,
  PreparationAttributes,
  PreparationSettingsAttributes,
  PreparationToolAttributes,
  ProjectAttributes,
  ProviderVersionAttributes,
  RunnerAttributes,
  TagAttributes,
  TeamAttributes,
  TeamProjectAccessAttributes,
  TeamWorkspaceAccessAttributes,
  TokenAttributes,
  UserAttributes,
  VariableAttributes,
  VariableSetAttributes,
  VaultOIDCAttributes,
  VCSBranchAttributes,
  VCSRepositoryAttributes,
  WorkspaceAttributes,
  WorkspaceRunAttributes,
} from './resourceAttributes';

const API_BASE_URL = config.apiUrl;

// reportIfSessionEnded reads a failed response's body for the authentication layer's code and
// reports a session that is gone. It is for the fetches outside ApiClient.request.
async function reportIfSessionEnded(response: Response): Promise<void> {
  if (response.status !== 401) return;
  const body: unknown = await response.json().catch(() => null);
  if (isAuthenticationRequired(body)) reportAuthenticationRequired();
}

interface ErrorDocument {
  errors?: { detail?: string; title?: string; code?: string; source?: { pointer?: string }; meta?: unknown }[];
  meta?: { field?: unknown };
}

// errorMessageFrom is the message of a failed request: the first JSON:API error's detail, else its
// title, else the status. An error written without a detail (jsonapi.WriteErrorNoDetail) still
// carries a title such as "Launcher not found", which says more than the status code.
function errorMessageFrom(errorData: ErrorDocument, status: number): string {
  return errorData.errors?.[0]?.detail || errorData.errors?.[0]?.title || `HTTP error! status: ${status}`;
}

// refusalsFrom is every error of a failed request with the request member it is about.
function refusalsFrom(
  errorData: ErrorDocument,
  fallback: string,
): Refusal[] {
  if (!Array.isArray(errorData.errors)) return [];
  return errorData.errors.map((entry) => ({ detail: entry.detail || entry.title || fallback, pointer: entry.source?.pointer }));
}

// Retry configuration
const MAX_RETRIES = 3;
const INITIAL_RETRY_DELAY = 1000; // 1 second
const REQUEST_TIMEOUT = 30000; // 30 seconds

// API Client using native fetch with retry logic
class ApiClient {
  private baseURL: string;

  constructor(baseURL: string) {
    this.baseURL = baseURL;
  }

  private async delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  private isNetworkError(error: unknown): boolean {
    if (error instanceof TypeError) {
      const message = error.message.toLowerCase();
      return message.includes('network') || 
             message.includes('fetch') || 
             message.includes('failed to fetch') ||
             message.includes('networkerror');
    }
    return false;
  }

  private async request<T>(
    endpoint: string,
    options: RequestInit = {},
    // 'text' reads a plain-text success body (the endpoints that are text by design, such as
    // the Ansible job output); errors are still the JSON:API error document either way.
    // 'blob' reads a file, whose bytes the browser may keep on disk; a file that breaks off is an error.
    responseType: 'json' | 'text' | 'blob' = 'json',
    parse: (text: string) => unknown = JSON.parse
  ): Promise<T> {
    const url = `${this.baseURL}${endpoint}`;
    
    // The browser's credential is its httpOnly session cookie, sent with credentials: 'include';
    // the CSRF header proves the SPA made the request.
    const headers: HeadersInit = {
      'Content-Type': 'application/json',
      ...csrfHeaders,
      ...options.headers,
    };

    const config: RequestInit = {
      ...options,
      headers,
      credentials: 'include',
    };

    let lastError: Error | null = null;
    
    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      options.signal?.throwIfAborted();
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
      try {
        const response = await fetch(url, {
          ...config,
          signal: config.signal ? AbortSignal.any([controller.signal, config.signal]) : controller.signal,
        });
        if (responseType !== 'json') clearTimeout(timeoutId);

        // A 401 from the authentication layer means the session is gone, and AuthContext signs
        // the browser out; any other 401 (passed through from a registry or a VCS provider) is
        // only this request's failure.
        if (response.status === 401) {
          const errorData = (await response.json().catch(() => ({}))) as ErrorDocument;
          if (isAuthenticationRequired(errorData)) reportAuthenticationRequired();
          // Errors arrive as the JSON:API error document, and that is the only shape read here.
          const error = new Error(errorData.errors?.[0]?.detail || 'Unauthorized');
          (error as Error & { status?: number }).status = 401;
          throw error;
        }

        if (!response.ok) {
          const errorData = (await response.json().catch(() => ({}))) as ErrorDocument;
          // Handle v2 error format: { errors: [{ detail: "...", title: "...", ... }] }
          const errorMessage = errorMessageFrom(errorData, response.status);
          const error = new Error(errorMessage);
          (error as Error & { status?: number }).status = response.status;
          (error as Error & { meta?: unknown }).meta = errorData.meta;
          (error as Error & { errorMeta?: unknown }).errorMeta = errorData.errors?.[0]?.meta;
          // False when the server answered without a JSON:API error document, as an API that
          // predates a route does: callers detecting an optional route read it.
          (error as Error & { errorDocument?: boolean }).errorDocument = Array.isArray(
            errorData.errors,
          );
          // The request member the error is about (source.pointer), read by refusedAttribute.
          (error as Error & { pointer?: string }).pointer = errorData.errors?.[0]?.source?.pointer;
          // Tells answers of one status apart, where the API names a code.
          (error as Error & { code?: string }).code = errorData.errors?.[0]?.code;
          // The seconds to wait before another attempt, where the API names them.
          const retryAfter = response.headers.get('Retry-After')?.trim() ?? '';
          if (/^\d+$/.test(retryAfter)) (error as Error & { retryAfter?: number }).retryAfter = Number(retryAfter);
          // Every error of the document, read by refusalsAt: a request can be refused for several values.
          (error as Error & { refusals?: Refusal[] }).refusals = refusalsFrom(errorData, errorMessage);
          throw error;
        }

        // 204 No Content: no body to parse (e.g. DELETE module, DELETE version)
        if (response.status === 204) {
          return {} as T;
        }

        if (responseType === 'text') {
          return (await response.text()) as T;
        }

        if (responseType === 'blob') {
          // Not a network error to the retry below: a large file is not fetched again on its own.
          return (await response.blob().catch(() => {
            throw new Error('The download broke off before it was complete');
          })) as T;
        }

        // Handle empty responses
        const contentType = response.headers.get('content-type');
        if (contentType && contentType.includes('application/json')) {
          const text = await response.text();
          if (!text.trim()) {
            return {} as T;
          }
          return parse(text) as T;
        }

        return {} as T;
      } catch (error) {
        options.signal?.throwIfAborted();
        lastError = error instanceof Error ? error : new Error('Unknown error');
        
        // Don't retry on 401 errors (authentication issues)
        if ((lastError as Error & { status?: number }).status === 401) {
          throw lastError;
        }
        
        // AUD-029: only retry idempotent methods. A network error or timeout does not tell us
        // whether the server already processed the request, so retrying a POST/PATCH/PUT/DELETE can
        // duplicate a non-idempotent side effect (e.g. create/apply/cancel a run twice on a flaky
        // network). Restrict retries to GET/HEAD, where a repeat is always safe.
        const method = (options.method ?? 'GET').toUpperCase();
        const isIdempotent = method === 'GET' || method === 'HEAD';
        const isRetryable = isIdempotent &&
                           (this.isNetworkError(error) ||
                           (error instanceof DOMException && error.name === 'AbortError'));

        if (isRetryable && attempt < MAX_RETRIES - 1) {
          const retryDelay = INITIAL_RETRY_DELAY * Math.pow(2, attempt);
          console.warn(`Network error on ${endpoint}, retrying in ${retryDelay}ms (attempt ${attempt + 1}/${MAX_RETRIES})...`);
          await this.delay(retryDelay);
          continue;
        }
        
        throw lastError;
      } finally {
        clearTimeout(timeoutId);
      }
    }
    
    throw lastError || new Error('Request failed after retries');
  }

  /** GET a JSON document. parse reads its text, for a resource with a member that JSON.parse would change. */
  async get<T>(endpoint: string, parse?: (text: string) => unknown, signal?: AbortSignal): Promise<T> {
    return this.request<T>(endpoint, { method: 'GET', signal }, 'json', parse);
  }

  /** GET an endpoint whose success body is plain text rather than a JSON:API document. */
  async getText(endpoint: string): Promise<string> {
    return this.request<string>(endpoint, { method: 'GET', headers: { Accept: 'text/plain' } }, 'text');
  }

  /** GET a file. The session needs its CSRF header, which a plain link cannot send. */
  async getBlob(endpoint: string): Promise<Blob> {
    return this.request<Blob>(endpoint, { method: 'GET', headers: { Accept: '*/*' } }, 'blob');
  }

  async post<T>(endpoint: string, data?: unknown, parse?: (text: string) => unknown): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'POST',
      body: data ? JSON.stringify(data) : undefined,
    }, 'json', parse);
  }

  async put<T>(endpoint: string, data?: unknown, parse?: (text: string) => unknown): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'PUT',
      body: data ? JSON.stringify(data) : undefined,
    }, 'json', parse);
  }

  async patch<T>(endpoint: string, data?: unknown, parse?: (text: string) => unknown): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'PATCH',
      body: data ? JSON.stringify(data) : undefined,
    }, 'json', parse);
  }

  async delete<T>(endpoint: string, data?: unknown): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'DELETE',
      body: data ? JSON.stringify(data) : undefined,
    });
  }
}

export const apiClient = new ApiClient(API_BASE_URL);

// Types
export type ProviderLockMode = 'inherit' | 'readonly' | 'update';

function providerLockMode(value: unknown): ProviderLockMode | undefined {
  return value === 'inherit' || value === 'readonly' || value === 'update' ? value : undefined;
}

export interface Organization {
  /** TFE semantics: the org's id IS its name. The internal UUID is external_id. */
  id: string;
  /** Internal UUID (JSON:API `external-id` attribute) - use for matching UUID foreign keys. */
  external_id?: string;
  name: string;
  description?: string;
  email?: string;
  collaborator_auth_policy?: 'password' | 'two_factor_mandatory';
  cost_estimation_enabled?: boolean;
  /** tfe_organization policy flags (see the Settings → Organization page). */
  user_tokens_enabled?: boolean;
  allow_force_delete_workspaces?: boolean;
  assessments_enforced?: boolean;
  speculative_plan_management_enabled?: boolean;
  aggregated_commit_status_enabled?: boolean;
  send_passing_statuses_for_untriggered_speculative_plans?: boolean;
  default_terraform_version?: string;
  ansible_job_retention_days?: number;
  deletion_retention_days?: number;
  ansible_adhoc_modules?: string;
  /** tfe_organization_default_settings: org-wide workspace execution defaults. */
  default_execution_mode?: 'remote' | 'agent' | 'local';
  /** The project identified by the default-project relationship. */
  default_project_id?: string;
  /** Only set when default_execution_mode is 'agent'. Carried as a JSON:API relationship, not an attribute. */
  default_agent_pool_id?: string | null;
  /** The organization's level of the level rule (#933, D0): 0 or null inherits the deployment. */
  provider_lock_mode?: ProviderLockMode;
  run_timeout?: number;
  tofu_run_image_id?: string | null;
  ansible_run_image_id?: string | null;
  identity_binding_id?: string | null;
  /** Whether file syncs of inventories whose connection holds a stored credential may run on agent pools (#1113, D2). */
  allow_stored_vcs_credentials_on_agent_pools?: boolean;
  /** Bytes; 0 uses the deployment's cache size limit (D7). */
  cache_size_limit?: number;
  /** Bytes; 0 uses the deployment default. Absent when the API does not expose registry storage limits. */
  registry_storage_limit?: number;
  /**
   * The caller's permissions block of a single-organization read, as the API sends it. A key an
   * older API does not send is absent, which a feature gated on it reads as unavailable.
   */
  permissions?: Record<string, boolean>;
  created_at: string;
  updated_at: string;
}

// Admin: Terraform Versions
export interface TerraformVersionAttributes {
  version: string;
  url: string;
  sha: string;
  deprecated: boolean;
  'deprecated-reason': string | null;
  official: boolean;
  enabled: boolean;
  beta: boolean;
  usage: number;
  'created-at': string;
}

export interface TerraformVersionResource {
  id: string;
  type: string;
  attributes: TerraformVersionAttributes;
}

/** Meta of both catalogue listings: the installation default OpenTofu version (TOFU_DEFAULT_VERSION),
 * which a workspace runs when its workspace, project and organization set none. */
export interface TerraformVersionsMeta {
  'installation-default-version'?: string;
  'workspace-version-constraints'?: boolean;
}

// Public: list enabled terraform versions (any authenticated user)
export const terraformVersionsApi = {
  listEnabled: () =>
    apiClient.get<{ data: TerraformVersionResource[]; meta?: TerraformVersionsMeta }>('/terraform-versions'),
};

// Admin: manage terraform versions (owners team only)
export const adminTerraformVersionsApi = {
  list: (params?: { page?: number; pageSize?: number; search?: string }) => {
    const query = new URLSearchParams();
    if (params?.page) query.set('page[number]', String(params.page));
    if (params?.pageSize) query.set('page[size]', String(params.pageSize));
    if (params?.search) query.set('search[version]', params.search);
    const qs = query.toString();
    return apiClient.get<{ data: TerraformVersionResource[]; meta: TerraformVersionsMeta & { pagination: { 'current-page': number; 'page-size': number; 'total-pages': number; 'total-count': number } } }>(`/admin/terraform-versions${qs ? '?' + qs : ''}`);
  },
  get: (id: string) =>
    apiClient.get<{ data: TerraformVersionResource }>(`/admin/terraform-versions/${id}`).then(res => res.data),
  create: (data: { version: string; url?: string; sha?: string; enabled?: boolean; beta?: boolean }) =>
    apiClient.post<{ data: TerraformVersionResource }>('/admin/terraform-versions', {
      data: { type: 'terraform-versions', attributes: data },
    }).then(res => res.data),
  update: (id: string, data: Partial<{ version: string; enabled: boolean; deprecated: boolean; 'deprecated-reason': string; beta: boolean }>) =>
    apiClient.patch<{ data: TerraformVersionResource }>(`/admin/terraform-versions/${id}`, {
      data: { type: 'terraform-versions', attributes: data },
    }).then(res => res.data),
  delete: (id: string) =>
    apiClient.delete(`/admin/terraform-versions/${id}`),
};

export interface Project {
  id: string;
  organization_id: string;
  name: string;
  permissions?: Record<string, boolean>;
  description?: string;
  /** The project's default execution settings (tfe_project_settings) and its level of the level
   * rule (#933, D0); present on get and update. */
  default_execution_mode?: string;
  default_agent_pool_id?: string | null;
  settings_overwritten?: boolean;
  tofu_version?: string;
  provider_lock_mode?: ProviderLockMode;
  run_timeout?: number;
  tofu_run_image_id?: string | null;
  ansible_run_image_id?: string | null;
  identity_binding_id?: string | null;
  /** Collections the project's Ansible jobs take from the job image; undefined when the API does not
   * know the setting (#1600). */
  ansible_image_collections?: string[];
  created_at: string;
  updated_at: string;
}

/** The writable project settings. Empty strings clear a run image, binding or version; 0 clears the
 * timeout. */
export interface ProjectSettingsInput {
  name?: string;
  description?: string;
  default_execution_mode?: string;
  default_agent_pool_id?: string;
  settings_overwritten?: boolean;
  tofu_version?: string;
  provider_lock_mode?: ProviderLockMode;
  run_timeout?: number;
  tofu_run_image_id?: string;
  ansible_run_image_id?: string;
  identity_binding_id?: string;
  ansible_image_collections?: string[];
}

function projectFromJsonApi(item: JsonApiResource<ProjectAttributes>): Project {
  const a = item.attributes ?? {};
  const overwrites = a['setting-overwrites'] ?? {};
  return {
    id: item.id,
    organization_id: getRelationship(item, 'organization')?.id || '',
    name: a.name || '',
    description: a.description,
    permissions: booleanPermissions(a.permissions),
    default_execution_mode: typeof a['default-execution-mode'] === 'string' ? a['default-execution-mode'] : undefined,
    default_agent_pool_id: getRelationship(item, 'default-agent-pool')?.id ?? null,
    settings_overwritten: overwrites['default-execution-mode'] === true || overwrites['default-agent-pool'] === true,
    tofu_version: typeof a['tofu-version'] === 'string' ? a['tofu-version'] : '',
    provider_lock_mode: providerLockMode(a['provider-lock-mode']),
    run_timeout: Number(a['run-timeout']) || 0,
    tofu_run_image_id: a['tofu-run-image-id'] ?? null,
    ansible_run_image_id: a['ansible-run-image-id'] ?? null,
    identity_binding_id: a['identity-binding-id'] ?? null,
    ansible_image_collections: Array.isArray(a['ansible-image-collections'])
      ? a['ansible-image-collections'].filter((name): name is string => typeof name === 'string')
      : undefined,
    created_at: a['created-at'] || '',
    updated_at: a['updated-at'] || '',
  };
}

export type AutoApplyPolicy = 'all-changes' | 'creates-and-updates' | 'creates-only';

export interface RepositoryIdentity {
  vcs_repository_id?: string;
  vcs_repository_current?: string;
  vcs_status?: 'connected' | 'detached' | 'repository-not-found' | 'confirm-repository';
}

export interface RepositoryIdentityAttributes {
  'vcs-repository-id'?: string;
  'vcs-repository-current'?: string;
  'vcs-status'?: RepositoryIdentity['vcs_status'];
}

function repositoryIdentity(attrs: RepositoryIdentityAttributes): RepositoryIdentity {
  return {
    vcs_repository_id: attrs['vcs-repository-id'],
    vcs_repository_current: attrs['vcs-repository-current'],
    vcs_status: attrs['vcs-status'],
  };
}

export interface Workspace extends RepositoryIdentity {
  id: string;
  /** The ended run whose apply may still be at work and keeps the workspace busy. */
  ending_apply?: EndingApply;
  permissions?: Record<string, boolean>;
  project_id: string;
  name: string;
  organization_name?: string;
  description?: string;
  vcs_connection_id?: string;
  vcs_provider?: string;
  vcs_repository?: string;
  vcs_branch?: string;
  vcs_account_name?: string;
  /** Whether a configuration capture clones the repository's submodules (TFE vcs-repo.ingress-submodules). */
  ingress_submodules?: boolean;
  terraform_version?: string;
  working_directory?: string;
  auto_queue_runs?: boolean;
  auto_apply?: boolean;
  auto_apply_policy?: AutoApplyPolicy;
  /** Whether runs queued by a run trigger apply without a confirmation (TFE auto-apply-run-trigger). */
  auto_apply_run_trigger?: boolean;
  plan_expiry_hours?: number;
  // Whether destroy plans can be queued on the workspace (on unless turned off). The API refuses
  // a destroy run when it is false, and the new-run dialog disables its Destroy choice.
  allow_destroy_plan?: boolean;
  execution_mode?: string;
  // TFE setting-overwrites: true when the workspace's own execution mode and agent pool apply,
  // false when it inherits them from its project and organization. Undefined when the API predates
  // the stored flag (no `execution-overwritten` attribute): it derives setting-overwrites from the
  // mode and treats remote as inheriting, so the dialogs keep their earlier behaviour.
  execution_overwritten?: boolean;
  agent_pool_id?: string;
  agent_pool_name?: string;
  locked?: boolean;
  locked_by?: string;
  locked_at?: string;
  locked_reason?: string;
  force_delete?: boolean; // TFE: allows deletion even with active infrastructure
  provider_lock_mode?: ProviderLockMode;
  run_timeout?: number; // Custom extension: timeout in seconds; 0 inherits (project, organization, deployment)
  /** The workspace's run image and identity binding (#933, D6, D8); null inherits. */
  run_image_id?: string | null;
  identity_binding_id?: string | null;
  /** The SSH key assigned to the workspace (TFE `ssh-key` relationship), null when none is. */
  ssh_key_id?: string | null;
  created_at: string;
  updated_at: string;
  latest_change_at?: string;
  // Effective tags (own + inherited from project), populated when the list is fetched with
  // ?include=effective_tag_bindings. Used for the workspace-list tag filter.
  tags?: { key: string; value: string }[];
  latest_run?: {
    id: string;
    status: string;
    operation: string;
    is_destroy: boolean;
    plan_only: boolean;
    has_changes: boolean;
    created_at: string;
    completed_at?: string;
  };
}

export interface VCSReattachOutcome {
  at: string;
  counts: Record<string, { attached: number; 'not-attached': number }>;
}

export interface VCSCompletion {
  id: string;
  type: string;
  attributes: {
    provider?: VCSConnection['provider'];
    account_name?: string;
    'last-reattach'?: VCSReattachOutcome;
    'reattach-pending'?: boolean;
  };
}

export interface VCSConnection {
  id: string;
  organization_id: string;
  provider: 'github' | 'gitlab' | 'bitbucket' | 'azure_devops' | 'git';
  account_name: string;
  account_type: 'organization' | 'user' | 'server';
  installation_id?: string;
  token_expires_at?: string;
  created_at: string;
  updated_at: string;
  /** How the connection's provider calls go; absent from an API without connection health. */
  'health-status'?: string;
  'resource-count'?: number;
  'last-reattach'?: VCSReattachOutcome;
  'reattach-pending'?: boolean;
  'organization-scoped'?: boolean;
  allowedProjectIds?: string[];
  allowedProjectCount?: number;
  capabilities?: string[];
  url?: string;
  'auth-method'?: GitAuthMethod;
  username?: string;
  'public-key'?: string;
  'pending-public-key'?: string;
  'known-hosts'?: string;
  'ca-certificate'?: string;
  'verified-at'?: string | null;
}

export type GitAuthMethod = 'token' | 'none' | 'ssh_key';

export interface GitCredentialSettings {
  username?: string;
  token?: string;
  'private-key'?: string;
  passphrase?: string;
  'generate-key'?: boolean;
  'known-hosts'?: string;
  'ca-certificate'?: string | null;
  'test-repository'?: string;
}

export interface GitConnectionTest {
  status: 'ok' | 'failed';
  'error-class': string;
  'default-branch': string;
  'branch-count': number;
}

export interface GitHostKeys {
  'known-hosts': string;
  keys: { type: string; fingerprint: string }[];
}

/** The attributes of a `vcs-connection-health` resource. A member is null while it is not known. */
export interface VCSConnectionHealth {
  /** healthy, degraded, exhausted, failing or unknown. */
  status: string;
  'rate-limit': number | null;
  'rate-remaining': number | null;
  'rate-reset-at': string | null;
  'rate-observed-at': string | null;
  'last-success-at': string | null;
  /** auth, rate_limited, server or network. */
  'last-error-class': string | null;
  'last-error-status': number | null;
  'last-error-at': string | null;
  'last-webhook-at': string | null;
  'last-poll-at': string | null;
  'polling-enabled': boolean;
  'poll-target-count': number;
}

/** A `vcs-poll-states` resource: the last commit handled on a branch, and its repository's polls. */
export interface VCSPollState {
  id: string;
  repository: string;
  branch: string;
  commit: string | null;
  'observed-at': string | null;
  /** webhook or poll. */
  'advanced-by': string | null;
  'next-poll-at': string;
  'last-error-class': string | null;
  'consecutive-failures': number;
  'comparison-status'?: string;
  'comparison-result'?: string;
  'comparison-reason'?: string;
  'comparison-base'?: string;
  'comparison-head'?: string;
  'comparison-finished-at'?: string | null;
  'comparison-owed'?: number;
  'comparison-finish-error'?: string;
}

export interface Run {
  id: string;
  workspace_id: string;
  created_by?: string;
  // TFE run statuses (https://developer.hashicorp.com/terraform/enterprise/api-docs/run#run-states).
  // planned_and_finished ends a plan-only run and a plan with nothing to apply.
  status:
    | 'pending' | 'planning' | 'planned' | 'planned_and_saved' | 'applying' | 'applied' | 'planned_and_finished'
    | 'errored' | 'canceled' | 'force_canceled' | 'discarded'
    // Run-task stage statuses: entered only when the run has task stages at that boundary.
    | 'pre_plan_running' | 'pre_plan_completed' | 'post_plan_running' | 'post_plan_completed'
    | 'pre_apply_running' | 'post_apply_running' | 'post_apply_completed';
  // TFE-compatible operations: plan-only, plan-and-apply, destroy
  // Legacy: plan, apply (for backward compatibility)
  operation: 'plan-only' | 'plan-and-apply' | 'destroy' | 'plan' | 'apply';
  engine_version?: string | null;
  plan_output?: Record<string, unknown>;
  error_message?: string;
  status_detail?: string;
  'position-in-queue'?: number;
  plan_expires_at?: string;
  started_at?: string;
  completed_at?: string;
  created_at: string;
  updated_at: string;
  plan_only?: boolean; // TFE-compatible: Indicates if run is plan-only (cannot be applied)
  source?: string; // TFE-compatible: "tfe-api", "tfe-ui", "tfe-configuration-version" (TFE only has these 3 sources)
  configuration_version_id?: string; // Configuration version ID (for linking plan and apply runs)
  /** The preparation that generated the run's configuration, of a workspace with a tool. */
  preparation_id?: string;
  'configuration-version-source'?: string; // "tfe-vcs", "tfe-cli", "tfe-ui", "tfe-api" - indicates how config version was created
  'commit-hash'?: string; // Git commit hash (for VCS-triggered runs)
  committer?: string; // Committer email/name (for VCS-triggered runs)
  'pr-number'?: number; // Pull request number (for PR-triggered speculative runs)
  'source-branch'?: string; // Source/head branch of the PR (for PR-triggered speculative runs)
  'source-repository'?: string;
  'source-vcs-provider'?: string;
  'source-vcs-account-name'?: string;
  // What the run's status accepts (TFE run actions); the action buttons follow these.
  actions?: {
    'is-cancelable'?: boolean;
    'is-confirmable'?: boolean;
    'is-discardable'?: boolean;
    'is-force-cancelable'?: boolean;
  };
  // What the caller may do to the run, whatever its status.
  permissions?: {
    'can-apply'?: boolean;
    'can-cancel'?: boolean;
    'can-discard'?: boolean;
    'can-force-execute'?: boolean;
    'can-force-cancel'?: boolean;
  };
  'status-timestamps'?: {
    'plan-queueable-at'?: string;
    'planning-at'?: string;
    'planned-at'?: string;
    'planned-and-saved-at'?: string;
    'planned-and-finished-at'?: string;
    'applying-at'?: string;
    'applied-at'?: string;
    'errored-at'?: string;
    'canceled-at'?: string;
    'force-canceled-at'?: string;
    'discarded-at'?: string;
  };
  'target-addrs'?: string[] | null;
  'replace-addrs'?: string[] | null;
  'addresses-redacted'?: boolean;
  refresh?: boolean;
  'refresh-only'?: boolean;
  variables?: { key: string }[];
  message?: string;
  'has-changes'?: boolean; // TFE-compatible: Indicates if plan has changes
  // Self-hosted runner info (Phase 3)
  agent_pool_id?: string;
  agent_pool_name?: string;
  runner_id?: string;
  runner_name?: string;
}

export interface Variable {
  id: string;
  workspace_id: string;
  key: string;
  value: string;
  description?: string; // TFE-compatible: description field
  category?: string; // TFE-compatible: "terraform" or "env"
  hcl?: boolean; // TFE-compatible: whether value is HCL code
  encrypted: boolean; // Legacy field
  sensitive: boolean;
  created_at: string;
  updated_at: string;
}

// API functions (v2 - uses names instead of IDs)
/** The boolean members of a permissions block; anything else is left out. */
function booleanPermissions(raw: unknown): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof v === 'boolean') out[k] = v;
    }
  }
  return out;
}

function organizationFromJsonApi(item: JsonApiResource<OrganizationAttributes>): Organization {
  // TFE uses organization name as id; attributes use kebab-case
  const retention = item.attributes?.['deletion-retention-days'];
  const name = item.attributes?.['name'] ?? item.id;
  return {
    id: (item.id ?? name),
    external_id: item.attributes?.['external-id'] ?? undefined,
    name,
    description: item.attributes?.description,
    email: item.attributes?.['email'] ?? undefined,
    collaborator_auth_policy: item.attributes?.['collaborator-auth-policy'] ?? undefined,
    cost_estimation_enabled: item.attributes?.['cost-estimation-enabled'] ?? undefined,
    user_tokens_enabled: item.attributes?.['user-tokens-enabled'] ?? undefined,
    allow_force_delete_workspaces: item.attributes?.['allow-force-delete-workspaces'] ?? undefined,
    assessments_enforced: item.attributes?.['assessments-enforced'] ?? undefined,
    speculative_plan_management_enabled: item.attributes?.['speculative-plan-management-enabled'] ?? undefined,
    aggregated_commit_status_enabled: item.attributes?.['aggregated-commit-status-enabled'] ?? undefined,
    send_passing_statuses_for_untriggered_speculative_plans: item.attributes?.['send-passing-statuses-for-untriggered-speculative-plans'] ?? undefined,
    default_terraform_version: item.attributes?.['default-terraform-version'] ?? undefined,
    ansible_job_retention_days: item.attributes?.['ansible-job-retention-days'] ?? undefined,
    deletion_retention_days: typeof retention === 'number' ? retention : undefined,
    ansible_adhoc_modules: item.attributes?.['ansible-adhoc-modules'] ?? undefined,
    default_execution_mode: item.attributes?.['default-execution-mode'] ?? 'remote',
    default_project_id: getRelationship(item, 'default-project')?.id,
    // The default agent pool is a relationship (matching go-tfe), absent when unset.
    default_agent_pool_id: (getRelationship(item, 'default-agent-pool')?.id ?? null),
    provider_lock_mode: providerLockMode(item.attributes?.['provider-lock-mode']),
    run_timeout: Number(item.attributes?.['run-timeout']) || 0,
    tofu_run_image_id: item.attributes?.['tofu-run-image-id'] ?? null,
    ansible_run_image_id: item.attributes?.['ansible-run-image-id'] ?? null,
    identity_binding_id: item.attributes?.['identity-binding-id'] ?? null,
    allow_stored_vcs_credentials_on_agent_pools: item.attributes?.['allow-stored-vcs-credentials-on-agent-pools'] === true,
    cache_size_limit: Number(item.attributes?.['cache-size-limit']) || 0,
    ...registryStorageLimitFrom(item.attributes?.['registry-storage-limit']),
    permissions: booleanPermissions(item.attributes?.['permissions']),
    created_at: item.attributes?.['created-at'] ?? '',
    updated_at: item.attributes?.['updated-at'] ?? '',
  };
}

function registryStorageLimitFrom(value: unknown): { registry_storage_limit?: number } {
  return typeof value === 'number' ? { registry_storage_limit: value } : {};
}

function registryStorageLimitDocument(bytes: number) {
  return { data: { type: 'organizations', attributes: { 'registry-storage-limit': bytes } } };
}

export const organizationsApi = {
  // Every organization the caller belongs to. The endpoint is TFE-compatible JSON:API (go-tfe
  // Organizations.List decodes resource objects) and pages at 20 by default, so this walks every
  // page: callers treat the result as the complete membership (the organization guard, the
  // selector, the Organizations page), and a first page alone hid every organization past it.
  list: async () => {
    const { items, total } = await fetchAllPages((page, pageSize) =>
      apiClient.get<JsonApiListResponse<JsonApiResource<OrganizationAttributes>>>(`/organizations?page%5Bnumber%5D=${page}&page%5Bsize%5D=${pageSize}`),
    );
    return { data: items.map(organizationFromJsonApi), total };
  },
  get: (name: string) =>
    apiClient
      .get<{ data: JsonApiResource<OrganizationAttributes> }>(`/organizations/${encodeURIComponent(name)}`)
      .then(res => organizationFromJsonApi(res.data)),
  // The endpoint accepts a JSON:API document only; a body without `data` is a 400. `description`
  // is a Stackweaver attribute beside the ones Terraform Enterprise defines. The create form has
  // no cost-estimation control, so the value is sent explicitly rather than left to the server's
  // default for an absent attribute: a new organization starts with cost estimation off, and the
  // organization settings page turns it on.
  create: (org: { name: string; description?: string }) =>
    apiClient
      .post<{ data: JsonApiResource<OrganizationAttributes> }>('/organizations', {
        data: {
          type: 'organizations',
          attributes: {
            name: org.name,
            ...(org.description ? { description: org.description } : {}),
            'cost-estimation-enabled': false,
          },
        },
      })
      .then(res => organizationFromJsonApi(res.data)),
  update: (name: string, data: Record<string, unknown>) =>
    apiClient
      .patch<{ data: JsonApiResource<OrganizationAttributes> }>(`/organizations/${encodeURIComponent(name)}`, data)
      .then(res => organizationFromJsonApi(res.data)),
  updateRegistryStorageLimit: (name: string, bytes: number) =>
    apiClient
      .patch<{ data: JsonApiResource<OrganizationAttributes> }>(`/organizations/${encodeURIComponent(name)}`, registryStorageLimitDocument(bytes))
      .then(res => organizationFromJsonApi(res.data)),
  delete: (name: string) => apiClient.delete(`/organizations/${encodeURIComponent(name)}`),

  /**
   * tfe_organization_default_settings: the org-wide workspace execution defaults.
   *
   * default-execution-mode is an attribute but the agent pool is a RELATIONSHIP, matching go-tfe's
   * OrganizationUpdateOptions. Pass poolId null to clear it; switching away from 'agent' clears it
   * server-side anyway.
   */
  updateDefaultSettings: (name: string, mode: 'remote' | 'agent' | 'local', poolId?: string | null) =>
    apiClient
      .patch<{ data: JsonApiResource<OrganizationAttributes> }>(`/organizations/${encodeURIComponent(name)}`, {
        data: {
          type: 'organizations',
          attributes: { 'default-execution-mode': mode },
          relationships: {
            'default-agent-pool': { data: poolId ? { id: poolId, type: 'agent-pools' } : null },
          },
        },
      })
      .then(res => organizationFromJsonApi(res.data)),

  // Organization authentication token (tfe_organization_token): one per org. getToken resolves to
  // null when the org has none (404); createToken returns the plaintext once. Pass tokenType
  // 'audit-trails' to address the distinct audit-trail-token singleton (tfe_audit_trail_token), which
  // shares this endpoint via a ?token= query param.
  getToken: (name: string, tokenType?: string): Promise<OrgToken | null> =>
    apiClient.get<{ data: JsonApiResource }>(`/organizations/${encodeURIComponent(name)}/authentication-token${orgTokenQuery(tokenType)}`)
      .then(res => orgTokenFromJsonApi(res.data))
      .catch((err: unknown) => {
        if ((err as { status?: number }).status === 404) return null;
        throw err;
      }),
  createToken: (name: string, tokenType?: string) =>
    apiClient.post<{ data: JsonApiResource }>(`/organizations/${encodeURIComponent(name)}/authentication-token${orgTokenQuery(tokenType)}`, {})
      .then(res => orgTokenFromJsonApi(res.data)),
  deleteToken: (name: string, tokenType?: string) =>
    apiClient.delete(`/organizations/${encodeURIComponent(name)}/authentication-token${orgTokenQuery(tokenType)}`),
};

export type DeletedResourceType = 'deleted-workspaces' | 'deleted-projects' | 'deleted-organizations';

export interface DeletedResource {
  id: string;
  type: DeletedResourceType;
  attributes: {
    name: string;
    project: string | null;
    'project-id'?: string;
    'deleted-at': string;
    'deleted-by': string | null;
    'purge-after': string;
    'state-version-count': number;
    'current-state-serial': number | null;
    'state-bytes': number;
    'run-count': number;
    'configuration-version-count': number;
    'workspace-count'?: number;
  };
}

export const deletedResourcesApi = {
  list: async (kind: DeletedResourceType, orgName?: string): Promise<DeletedResource[]> => {
    const prefix = orgName === undefined ? '' : `/organizations/${encodeURIComponent(orgName)}`;
    const result = await apiClient.get<{ data: DeletedResource[] }>(`${prefix}/${kind}`);
    return result.data;
  },
  restore: (kind: DeletedResourceType, id: string, attributes?: { name?: string; 'workspace-names'?: Record<string, string> }) =>
    apiClient.post<unknown>(`/${kind}/${encodeURIComponent(id)}/actions/restore`,
      attributes ? { data: { type: kind, attributes } } : undefined),
  purge: async (kind: DeletedResourceType, id: string): Promise<void> => {
    await apiClient.post<unknown>(`/${kind}/${encodeURIComponent(id)}/actions/purge`);
  },
};

function orgTokenQuery(tokenType?: string): string {
  return tokenType ? `?token=${encodeURIComponent(tokenType)}` : '';
}

export interface OrgToken {
  id: string;
  token?: string; // only present right after creation
  created_at?: string;
  last_used_at?: string;
  expired_at?: string;
}

function orgTokenFromJsonApi(item: JsonApiResource): OrgToken {
  const a: TokenAttributes = item.attributes || {};
  return {
    id: item.id,
    token: a['token'] ? String(a['token']) : undefined,
    created_at: a['created-at'] ? String(a['created-at']) : undefined,
    last_used_at: a['last-used-at'] ? String(a['last-used-at']) : undefined,
    expired_at: a['expired-at'] ? String(a['expired-at']) : undefined,
  };
}

/** Read a collection and retain the resources included on each page. */
async function readCollection<T extends JsonApiResource = JsonApiResource>(path: string, params = new URLSearchParams()) {
  const included = new Map<string, JsonApiResource>();
  let meta: JsonApiListResponse<T>['meta'];
  const { items } = await fetchAllPages(async (page, size) => {
    params.set('page[number]', String(page));
    params.set('page[size]', String(size));
    const result = await apiClient.get<JsonApiListResponse<T>>(`${path}?${params}`);
    if (page === 1) meta = result.meta;
    for (const resource of result.included ?? []) included.set(`${resource.type}:${resource.id}`, resource);
    return result;
  });
  return { data: items, included: [...included.values()], meta };
}

export const projectsApi = {
  list: (organizationName: string) =>
    readCollection<JsonApiResource<ProjectAttributes>>(`/organizations/${encodeURIComponent(organizationName)}/projects`).then(({ data, meta }) => ({
      data: data.map(projectFromJsonApi),
      meta,
    })),
  /** Every project the caller may read, across all pages. */
  listAll: async (organizationName: string): Promise<Project[]> =>
    (await projectsApi.list(organizationName)).data,
  listAdministered: async (organizationName: string): Promise<Project[]> => {
    const { items } = await fetchAllPages((page, pageSize) =>
      apiClient.get<JsonApiListResponse<JsonApiResource<ProjectAttributes>>>(
        `/organizations/${encodeURIComponent(organizationName)}/projects?filter[permissions][update]=true&page[number]=${page}&page[size]=${pageSize}`));
    return items.map(projectFromJsonApi);
  },
  listVariableSetOwners: async (organizationName: string): Promise<Pick<Project, 'id' | 'name'>[]> => {
    const { items } = await fetchAllPages((page, pageSize) =>
      apiClient.get<JsonApiListResponse<JsonApiResource<ProjectAttributes>>>(
        `/organizations/${encodeURIComponent(organizationName)}/projects?filter[permissions][create-variable-sets]=true&page[number]=${page}&page[size]=${pageSize}`));
    return items.map(item => ({ id: item.id, name: item.attributes?.name ?? '' }));
  },
  get: (organizationName: string, projectName: string) =>
    apiClient.get<{ data: JsonApiResource<ProjectAttributes> }>(`/organizations/${encodeURIComponent(organizationName)}/projects/${encodeURIComponent(projectName)}`).then(res => projectFromJsonApi(res.data)),
  getById: (projectId: string) =>
    apiClient.get<{ data: JsonApiResource<ProjectAttributes> }>(`/projects/${encodeURIComponent(projectId)}`).then(res => projectFromJsonApi(res.data)),
  create: (organizationName: string, data: { name: string; description?: string }) =>
    apiClient.post<{ data: JsonApiResource<ProjectAttributes> }>(`/organizations/${encodeURIComponent(organizationName)}/projects`, {
      data: {
        type: 'projects',
        attributes: {
          name: data.name,
          description: data.description,
        },
      },
    }).then(res => {
      // Parse JSON:API format to flat Project object
      const item = res.data;
      const orgRel = getRelationship(item, 'organization');
      const project: Project = {
        id: item.id,
        organization_id: orgRel?.id || '',
        name: item.attributes?.name || '',
        description: item.attributes?.description,
        created_at: item.attributes?.['created-at'] || '',
        updated_at: item.attributes?.['updated-at'] || '',
      };
      return project;
    }),
  update: (projectId: string, data: ProjectSettingsInput) =>
    apiClient.patch<{ data: JsonApiResource<ProjectAttributes> }>(`/projects/${encodeURIComponent(projectId)}`, {
      data: {
        type: 'projects',
        id: projectId,
        attributes: {
          ...(data.name !== undefined && { name: data.name }),
          ...(data.description !== undefined && { description: data.description }),
          ...(data.default_execution_mode !== undefined && { 'default-execution-mode': data.default_execution_mode }),
          ...(data.default_agent_pool_id !== undefined && { 'default-agent-pool-id': data.default_agent_pool_id }),
          ...(data.settings_overwritten !== undefined && {
            'setting-overwrites': { 'default-execution-mode': data.settings_overwritten, 'default-agent-pool': data.settings_overwritten },
          }),
          ...(data.tofu_version !== undefined && { 'tofu-version': data.tofu_version }),
          ...(data.provider_lock_mode !== undefined && { 'provider-lock-mode': data.provider_lock_mode }),
          ...(data.run_timeout !== undefined && { 'run-timeout': data.run_timeout }),
          ...(data.tofu_run_image_id !== undefined && { 'tofu-run-image-id': data.tofu_run_image_id }),
          ...(data.ansible_run_image_id !== undefined && { 'ansible-run-image-id': data.ansible_run_image_id }),
          ...(data.identity_binding_id !== undefined && { 'identity-binding-id': data.identity_binding_id }),
          ...(data.ansible_image_collections !== undefined && { 'ansible-image-collections': data.ansible_image_collections }),
        },
      },
    }).then(res => projectFromJsonApi(res.data)),
  delete: (projectId: string) =>
    apiClient.delete(`/projects/${encodeURIComponent(projectId)}`),
  // TFE tag bindings: a project's key/value tags (workspaces inherit these).
  getTags: (projectId: string) =>
    apiClient.get<{ data: JsonApiResource<TagAttributes>[] }>(`/projects/${encodeURIComponent(projectId)}/tag-bindings`).then(res =>
      (res.data || []).map(t => ({
        key: String(t.attributes?.['key'] || ''),
        value: String(t.attributes?.['value'] || ''),
      }))),
  setTags: (projectId: string, tags: { key: string; value: string }[]) =>
    apiClient.patch(`/projects/${encodeURIComponent(projectId)}`, {
      data: {
        type: 'projects',
        id: projectId,
        relationships: {
          'tag-bindings': { data: tags.map(t => ({ type: 'tag-bindings', attributes: { key: t.key, value: t.value } })) },
        },
      },
    }),
};

// Parse a workspace JSON:API resource into the flat Workspace interface.
// Maps kebab-case JSON:API attributes to snake_case TypeScript fields.
 
/** The setting-overwrites object a create or update sends, or nothing when the caller left it out. */
function settingOverwritesAttr(overwritten: boolean | undefined) {
  return overwritten === undefined ? {} : { 'setting-overwrites': { 'execution-mode': overwritten, 'agent-pool': overwritten } };
}

function workspaceFromJsonApi(item: JsonApiResource, included?: JsonApiResource[]): Workspace {
  const attrs: WorkspaceAttributes = item.attributes || {};
  const vcsRepo = attrs['vcs-repo'];
  const projectRel = getRelationship(item, 'project');
  const agentPoolRel = getRelationship(item, 'agent-pool');
  const lockedByRel = getRelationship(item, 'locked-by');
  const currentRunRel = getRelationship(item, 'current-run');

  // Map TFE service-provider to our vcs_provider field
  let vcsProvider: string | undefined;
  if (vcsRepo) {
    const sp = vcsRepo['service-provider'] || '';
    switch (sp) {
      case 'github': vcsProvider = 'github'; break;
      case 'ado_services': vcsProvider = 'azure_devops'; break;
      case 'gitlab_hosted': vcsProvider = 'gitlab'; break;
      case 'bitbucket_hosted': vcsProvider = 'bitbucket'; break;
      default: if (sp) vcsProvider = sp;
    }
  }

  const workspace: Workspace = {
    id: item.id,
    project_id: projectRel?.id || '',
    name: String(attrs['name'] || ''),
    organization_name: getRelationship(item, 'organization')?.id,
    description: attrs['description'] ? String(attrs['description']) : undefined,
    vcs_connection_id: attrs['vcs-connection-id'] ? String(attrs['vcs-connection-id']) : undefined,
    vcs_provider: vcsProvider,
    vcs_repository: vcsRepo?.identifier,
    ...repositoryIdentity(attrs),
    vcs_repository_current: attrs['vcs-repository-current'] ?? vcsRepo?.['display-identifier'],
    vcs_branch: vcsRepo ? vcsRepo['branch'] || '' : undefined,
    ingress_submodules: vcsRepo?.['ingress-submodules'],
    vcs_account_name: attrs['vcs-account-name'] ? String(attrs['vcs-account-name']) : undefined,
    terraform_version: attrs['terraform-version'] ? String(attrs['terraform-version']) : undefined,
    working_directory: attrs['working-directory'] ? String(attrs['working-directory']) : undefined,
    auto_queue_runs: attrs['auto-queue-runs'],
    auto_apply: attrs['auto-apply'],
    auto_apply_policy: attrs['auto-apply-policy'],
    auto_apply_run_trigger: attrs['auto-apply-run-trigger'],
    plan_expiry_hours: attrs['plan-expiry-hours'],
    allow_destroy_plan: attrs['allow-destroy-plan'],
    execution_mode: attrs['execution-mode'] ? String(attrs['execution-mode']) : undefined,
    execution_overwritten: typeof attrs['execution-overwritten'] === 'boolean' ? attrs['execution-overwritten'] : undefined,
    agent_pool_id: agentPoolRel?.id || undefined,
    agent_pool_name: attrs['agent-pool-name'] ? String(attrs['agent-pool-name']) : undefined,
    locked: attrs['locked'] ?? false,
    locked_by: lockedByRel?.id || undefined,
    locked_at: attrs['locked-at'] ? String(attrs['locked-at']) : undefined,
    locked_reason: attrs['locked-reason'] ? String(attrs['locked-reason']) : undefined,
    ending_apply: endingApplyFromAttributes(attrs['ending-apply']),
    permissions: booleanPermissions(attrs.permissions),
    force_delete: attrs['force-delete'],
    provider_lock_mode: providerLockMode(attrs['provider-lock-mode']),
    run_timeout: attrs['run-timeout'],
    run_image_id: attrs['run-image-id'] ?? null,
    identity_binding_id: attrs['identity-binding-id'] ?? null,
    ssh_key_id: getRelationship(item, 'ssh-key')?.id ?? null,
    created_at: String(attrs['created-at'] || ''),
    updated_at: String(attrs['updated-at'] || ''),
    latest_change_at: typeof attrs['latest-change-at'] === 'string' ? attrs['latest-change-at'] : undefined,
  };

  // Resolve latest_run from included resources if current-run relationship exists
  if (currentRunRel && included) {
    const runResource = included.find(r => r.id === currentRunRel.id && r.type === 'runs');
    if (runResource) {
      const runAttrs: WorkspaceRunAttributes = runResource.attributes || {};
      workspace.latest_run = {
        id: runResource.id,
        status: String(runAttrs['status'] || ''),
        operation: String(runAttrs['operation'] || ''),
        is_destroy: (runAttrs['is-destroy'] as boolean) ?? false,
        plan_only: (runAttrs['plan-only'] as boolean) ?? false,
        has_changes: (runAttrs['has-changes'] as boolean) ?? false,
        created_at: String(runAttrs['created-at'] || ''),
        completed_at: runAttrs['completed-at'] ? String(runAttrs['completed-at']) : undefined,
      };
    }
  }

  // Resolve effective tags from included effective-tag-bindings (when ?include=effective_tag_bindings)
  const effRel = getRelationships(item, 'effective-tag-bindings');
  if (effRel.length > 0 && included) {
    const tags: { key: string; value: string }[] = [];
    for (const link of effRel) {
      const res = included.find((r): r is JsonApiResource<TagAttributes> => r.id === link.id && r.type === 'effective-tag-bindings');
      if (res?.attributes) {
        tags.push({ key: String(res.attributes['key'] || ''), value: String(res.attributes['value'] || '') });
      }
    }
    workspace.tags = tags;
  }

  return workspace;
}

export interface MovePair<T> {
  before: T;
  after: T;
}

interface MoveNames {
  lost: string[];
  gained: string[];
}

interface MoveSettingValue {
  value: string | number | null | { mode: string; 'pool-id'?: string };
  level: string;
  name?: string;
}

export interface WorkspaceProjectMovePreview {
  'source-project-id': string;
  'destination-project-id': string;
  'workspace-version': string;
  teams: ({ name: string } & MovePair<Record<string, string>>)[];
  'project-keys': MovePair<Record<string, number>>;
  'variable-sets': MoveNames;
  'detached-variable-sets': string[];
  variables: { key: string; category: string; sensitive: boolean }[];
  'git-credentials': MoveNames;
  'git-credential-routes': ({ protocol: string; host: string; path: string } & MovePair<string>)[];
  settings: ({ name: string } & MovePair<MoveSettingValue>)[];
  identity: {
    'subject-prefix': MovePair<string>;
    'project-claims': Record<string, MovePair<string>>;
    'platform-variables': Record<string, MovePair<string>>;
  };
  'inbound-triggers': string[];
  'outbound-triggers': string[];
  tags: MoveNames;
  notifications: MoveNames;
  'change-request-recipients': MoveNames;
  blockers: { code: string; detail: string }[];
}

// Other safe-delete conflicts, such as a lock, should show the server's reason.
export function isWorkspaceUnsafeDeleteConflict(error: unknown): boolean {
  return error instanceof Error && 'status' in error && error.status === 409 &&
    (error.message.startsWith('Cannot delete workspace with active infrastructure.') ||
      error.message.startsWith('Workspace is not safe to delete because '));
}

export type WorkspaceStatusGroup = 'needs_attention' | 'errored' | 'running' | 'on_hold' | 'success';
type WorkspaceSearchCounts = Record<'all' | WorkspaceStatusGroup, number>;

interface WorkspacePageOptions {
  q?: string;
  page?: number;
  pageSize?: number;
}

interface WorkspaceSearchOptions extends WorkspacePageOptions {
  statusGroup?: WorkspaceStatusGroup;
  projectId?: string;
  tag?: { key: string; value: string };
  counts?: boolean;
  include?: ('effective_tag_bindings' | 'project')[];
}

interface WorkspaceListDocument<Attributes extends Record<string, unknown> = Record<string, unknown>> {
  data: JsonApiResource<Attributes>[];
  included?: JsonApiResource[];
  meta: {
    pagination: {
      'current-page': number;
      'page-size': number;
      'prev-page': number | null;
      'next-page': number | null;
      'total-pages': number;
      'total-count': number;
    };
  };
}

interface WorkspaceSearchDocument extends WorkspaceListDocument {
  meta: WorkspaceListDocument['meta'] & {
    'fleet-search'?: true;
    'status-group-counts'?: WorkspaceSearchCounts;
  };
}

function workspacePageParams({ q = '', page = 1, pageSize = 20 }: WorkspacePageOptions) {
  return new URLSearchParams({ q, 'page[number]': String(page), 'page[size]': String(pageSize) });
}

function workspaceTagBindings({ data }: { data: JsonApiResource<TagAttributes>[] }) {
  return (data || []).map(tag => ({
    key: String(tag.attributes?.['key'] || ''),
    value: String(tag.attributes?.['value'] || ''),
  }));
}

export const workspacesApi = {
  /** The names of the workspaces whose applies a run trigger passes on to this one. */
  runTriggerSources: (id: string): Promise<string[]> => {
    const params = new URLSearchParams({ 'filter[run-trigger][type]': 'inbound' });
    return apiClient
      .get<{ data: { attributes: { 'sourceable-name': string } }[] }>(`/workspaces/${encodeURIComponent(id)}/run-triggers?${params}`)
      .then(res => res.data.map(trigger => trigger.attributes['sourceable-name']));
  },
  // TFE-compatible endpoints - always JSON:API format. Request effective tags so the list can offer a
  // tag filter (own + project-inherited tags per workspace).
  list: (organizationName: string, page?: number) : Promise<{ data: Workspace[]; meta: WorkspaceListDocument['meta'] }> => {
    const path = `/organizations/${encodeURIComponent(organizationName)}/workspaces`;
    const params = new URLSearchParams({ include: 'effective_tag_bindings', 'page[size]': '100' });
    if (page !== undefined) params.set('page[number]', String(page));
    const list = page === undefined
      ? readCollection(path, params)
      : apiClient.get<WorkspaceListDocument>(`${path}?${params}`);
    return list.then(res => {
      const pagination = res.meta?.pagination;
      const data = (res.data ?? []).map(item => workspaceFromJsonApi(item, res.included));
      return {
        data,
        meta: { pagination: {
          'current-page': pagination?.['current-page'] ?? page ?? 1,
          'page-size': pagination?.['page-size'] ?? 100,
          'prev-page': pagination?.['prev-page'] ?? null,
          'next-page': pagination?.['next-page'] ?? null,
          'total-pages': pagination?.['total-pages'] ?? 1,
          'total-count': pagination?.['total-count'] ?? data.length,
        } },
      };
    });
  },
  search: async (organizationName: string, options: WorkspaceSearchOptions = {}) => {
    const params = workspacePageParams(options);
    if (options.statusGroup) params.set('filter[status-group]', options.statusGroup);
    if (options.projectId) params.set('filter[project][id]', options.projectId);
    if (options.tag) {
      params.set('filter[tagged][0][key]', options.tag.key);
      params.set('filter[tagged][0][value]', options.tag.value);
      if (options.tag.value === '') params.set('filter[tagged][0][match-empty]', 'true');
    }
    if (options.counts) params.set('status-group-counts', 'true');
    if (options.include?.length) params.set('include', options.include.join(','));
    const res = await apiClient.get<WorkspaceSearchDocument>(`/organizations/${encodeURIComponent(organizationName)}/workspaces?${params}`);
    const projects = (res.included ?? [])
      .filter((item): item is JsonApiResource<ProjectAttributes> => item.type === 'projects')
      .map(item => ({ id: item.id, name: String(item.attributes.name ?? '') }));
    return {
      data: (res.data ?? []).map(item => workspaceFromJsonApi(item, res.included)),
      projects,
      meta: res.meta,
    };
  },
  tagValues: async (organizationName: string, options: WorkspacePageOptions = {}) => {
    const params = workspacePageParams(options);
    const res = await apiClient.get<WorkspaceListDocument<TagAttributes>>(`/organizations/${encodeURIComponent(organizationName)}/workspace-tag-values?${params}`);
    return {
      data: (res.data ?? []).map(item => ({
        id: item.id,
        key: String(item.attributes.key ?? ''),
        value: String(item.attributes.value ?? ''),
        workspaceCount: Number(item.attributes['workspace-count'] ?? 0),
      })),
      meta: res.meta,
    };
  },
  get: (organizationName: string, workspaceName: string) =>
    apiClient.get<{ data: JsonApiResource }>(`/organizations/${encodeURIComponent(organizationName)}/workspaces/${encodeURIComponent(workspaceName)}`).then(res => workspaceFromJsonApi(res.data)),
  previewProjectMove: (workspaceId: string, projectId: string) =>
    apiClient.get<{ data: { attributes: WorkspaceProjectMovePreview } }>(
      `/workspaces/${encodeURIComponent(workspaceId)}/project-move?filter[project]=${encodeURIComponent(projectId)}`,
    ).then(res => res.data.attributes),
  moveToProject: (workspaceId: string, preview: WorkspaceProjectMovePreview) =>
    apiClient.patch<{ data: JsonApiResource }>(
      `/workspaces/${encodeURIComponent(workspaceId)}?expected-workspace-version=${encodeURIComponent(preview['workspace-version'])}`,
      { data: { type: 'workspaces', id: workspaceId, relationships: {
        project: { data: { type: 'projects', id: preview['destination-project-id'] } },
      } } },
    ).then(res => workspaceFromJsonApi(res.data)),
  create: (organizationName: string, data: {
    name: string;
    description?: string;
    project_id?: string;
    vcs_connection_id?: string;
    vcs_repository?: string;
    vcs_repository_id?: string;
    vcs_branch?: string;
    ingress_submodules?: boolean;
    working_directory?: string;
    terraform_version?: string;
    auto_queue_runs?: boolean;
    auto_apply?: boolean;
    allow_destroy_plan?: boolean;
    execution_mode?: string;
    agent_pool_id?: string;
    /** False inherits the execution mode and agent pool from the project and organization. */
    execution_overwritten?: boolean;
    'run-timeout'?: number; // Custom extension: timeout in seconds
    run_image_id?: string;
    identity_binding_id?: string;
  }) =>
    apiClient.post<{ data: JsonApiResource }>(`/organizations/${encodeURIComponent(organizationName)}/workspaces`, {
      data: {
        type: 'workspaces',
        attributes: {
          name: data.name,
          description: data.description,
          'project-id': data.project_id,
          'vcs-connection-id': data.vcs_connection_id,
          'vcs-repository': data.vcs_repository,
          'vcs-repository-id': data.vcs_repository_id,
          'vcs-branch': data.vcs_branch,
          ...(data.ingress_submodules !== undefined && { 'vcs-repo': { 'ingress-submodules': data.ingress_submodules } }),
          'working-directory': data.working_directory,
          'terraform-version': data.terraform_version,
          'auto-queue-runs': data.auto_queue_runs,
          'auto-apply': data.auto_apply,
          'allow-destroy-plan': data.allow_destroy_plan,
          'execution-mode': data.execution_mode,
          'agent-pool-id': data.agent_pool_id || undefined,
          ...settingOverwritesAttr(data.execution_overwritten),
          'run-timeout': data['run-timeout'],
          ...(data.run_image_id && { 'run-image-id': data.run_image_id }),
          ...(data.identity_binding_id && { 'identity-binding-id': data.identity_binding_id }),
        },
      },
    }).then(res => workspaceFromJsonApi(res.data)),
  update: (organizationName: string, workspaceName: string, data: {
    name?: string;
    description?: string;
    vcs_connection_id?: string | null;
    vcs_repository?: string;
    vcs_repository_id?: string;
    vcs_branch?: string;
    vcs_repo?: { identifier: string; 'ingress-submodules': boolean };
    working_directory?: string;
    /** A version pins it; null clears the workspace's own version so it inherits again (#1069).
     * Undefined leaves it as it is. */
    terraform_version?: string | null;
    auto_queue_runs?: boolean;
    auto_apply?: boolean;
    auto_apply_run_trigger?: boolean;
    auto_apply_policy?: AutoApplyPolicy;
    plan_expiry_hours?: number;
    allow_destroy_plan?: boolean;
    execution_mode?: string;
    agent_pool_id?: string | null;
    /** False inherits the execution mode and agent pool from the project and organization. */
    execution_overwritten?: boolean;
    force_delete?: boolean;
    'provider-lock-mode'?: ProviderLockMode;
    'run-timeout'?: number;
    /** An empty string clears the run image or binding back to the inherited one. */
    run_image_id?: string;
    identity_binding_id?: string;
  }) =>
    apiClient.patch<{ data: JsonApiResource }>(`/organizations/${encodeURIComponent(organizationName)}/workspaces/${encodeURIComponent(workspaceName)}`, {
      data: {
        type: 'workspaces',
        attributes: {
          ...(data.name !== undefined && { name: data.name }),
          ...(data.description !== undefined && { description: data.description }),
          ...(data.vcs_connection_id !== undefined && { 'vcs-connection-id': data.vcs_connection_id }),
          'vcs-repository-id': data.vcs_repository_id,
          ...(data.vcs_repository !== undefined && { 'vcs-repository': data.vcs_repository }),
          ...(data.vcs_branch !== undefined && { 'vcs-branch': data.vcs_branch }),
          ...(data.vcs_repo !== undefined && { 'vcs-repo': data.vcs_repo }),
          ...(data.terraform_version !== undefined && { 'terraform-version': data.terraform_version }),
          ...(data.working_directory !== undefined && { 'working-directory': data.working_directory }),
          ...(data.auto_queue_runs !== undefined && { 'auto-queue-runs': data.auto_queue_runs }),
          ...(data.auto_apply !== undefined && { 'auto-apply': data.auto_apply }),
          ...(data.auto_apply_run_trigger !== undefined && { 'auto-apply-run-trigger': data.auto_apply_run_trigger }),
          ...(data.auto_apply_policy !== undefined && { 'auto-apply-policy': data.auto_apply_policy }),
          ...(data.plan_expiry_hours !== undefined && { 'plan-expiry-hours': data.plan_expiry_hours }),
          ...(data.allow_destroy_plan !== undefined && { 'allow-destroy-plan': data.allow_destroy_plan }),
          ...(data.execution_mode !== undefined && { 'execution-mode': data.execution_mode }),
          ...(data.agent_pool_id !== undefined && { 'agent-pool-id': data.agent_pool_id }),
          ...settingOverwritesAttr(data.execution_overwritten),
          ...(data.force_delete !== undefined && { 'force-delete': data.force_delete }),
          ...(data['provider-lock-mode'] !== undefined && { 'provider-lock-mode': data['provider-lock-mode'] }),
          ...(data['run-timeout'] !== undefined && { 'run-timeout': data['run-timeout'] }),
          ...(data.run_image_id !== undefined && { 'run-image-id': data.run_image_id }),
          ...(data.identity_binding_id !== undefined && { 'identity-binding-id': data.identity_binding_id }),
        },
      },
    }).then(res => workspaceFromJsonApi(res.data)),
  safeDeleteById: (workspaceId: string) =>
    apiClient.post<void>(`/workspaces/${encodeURIComponent(workspaceId)}/actions/safe-delete`),
  forceDeleteById: (workspaceId: string) =>
    apiClient.delete<void>(`/workspaces/${encodeURIComponent(workspaceId)}`),
  // Internal API (using UUIDs)
  getById: (id: string) =>
    apiClient.get<{ data: JsonApiResource }>(`/workspaces/${encodeURIComponent(id)}`).then(res => workspaceFromJsonApi(res.data)),
  // Workspace actions (TFE-compatible)
  lock: (workspaceId: string, reason?: string) =>
    apiClient.post<{ data: JsonApiResource }>(`/workspaces/${workspaceId}/actions/lock`, reason ? { reason } : {}).then(res => workspaceFromJsonApi(res.data)),
  unlock: (workspaceId: string) =>
    apiClient.post<{ data: JsonApiResource }>(`/workspaces/${workspaceId}/actions/unlock`).then(res => workspaceFromJsonApi(res.data)),
  forceUnlock: (workspaceId: string) =>
    apiClient.post<{ data: JsonApiResource }>(`/workspaces/${workspaceId}/actions/force-unlock`).then(res => workspaceFromJsonApi(res.data)),
  // TFE tag bindings: a workspace's own key/value tags.
  getTags: (workspaceId: string) =>
    apiClient.get<{ data: JsonApiResource<TagAttributes>[] }>(`/workspaces/${encodeURIComponent(workspaceId)}/tag-bindings`).then(workspaceTagBindings),
  // The workspace update replaces the full relationship and returns the workspace resource.
  setTags: (workspaceId: string, tags: { key: string; value: string }[]) =>
    apiClient.patch(`/workspaces/${encodeURIComponent(workspaceId)}`, {
      data: {
        type: 'workspaces',
        id: workspaceId,
        relationships: {
          'tag-bindings': { data: tags.map(t => ({ type: 'tag-bindings', attributes: { key: t.key, value: t.value } })) },
        },
      },
    }).then(() => tags),
  // Effective tags: own bindings merged with the project's (workspace wins on key conflict).
  getEffectiveTags: (workspaceId: string) =>
    apiClient.get<{ data: JsonApiResource<TagAttributes>[] }>(`/workspaces/${encodeURIComponent(workspaceId)}/effective-tag-bindings`).then(workspaceTagBindings),
};

export interface NotificationConfig {
  id: string;
  name: string;
  destination_type: string;
  url: string;
  email_addresses: string[];
  enabled: boolean;
  triggers: string[];
}

function notificationFromJsonApi(item: JsonApiResource): NotificationConfig {
  const a: NotificationAttributes = item.attributes || {};
  return {
    id: item.id,
    name: String(a['name'] || ''),
    destination_type: String(a['destination-type'] || ''),
    url: String(a['url'] || ''),
    email_addresses: Array.isArray(a['email-addresses'])
      ? a['email-addresses'].filter((value): value is string => typeof value === 'string')
      : [],
    enabled: (a['enabled'] as boolean) ?? true,
    triggers: (a['triggers'] as string[]) || [],
  };
}

// Notification configurations. Token is write-only (sent on create/update, never returned).
// Scopes: workspaces (tfe_notification_configuration), projects
// (tfe_project_notification_configuration), teams (tfe_team_notification_configuration). The scope is
// interpolated into the collection path; the by-id routes are scope-free.
export type NotificationScope = 'workspaces' | 'projects' | 'teams';

export const notificationsApi = {
  list: (scope: NotificationScope, id: string) =>
    apiClient.get<{ data: JsonApiResource[] }>(`/${scope}/${encodeURIComponent(id)}/notification-configurations`)
      .then(res => (res.data || []).map(notificationFromJsonApi)),
  create: (scope: NotificationScope, id: string, attrs: { name: string; destination_type: string; url?: string; enabled: boolean; triggers: string[]; token?: string; email_addresses?: string[] }) =>
    apiClient.post<{ data: JsonApiResource }>(`/${scope}/${encodeURIComponent(id)}/notification-configurations`, {
      data: { type: 'notification-configurations', attributes: {
        name: attrs.name, 'destination-type': attrs.destination_type,
        ...(attrs.url !== undefined ? { url: attrs.url } : {}),
        ...(attrs.email_addresses !== undefined ? { 'email-addresses': attrs.email_addresses } : {}),
        enabled: attrs.enabled, triggers: attrs.triggers, ...(attrs.token ? { token: attrs.token } : {}),
      } },
    }).then(res => notificationFromJsonApi(res.data)),
  update: (id: string, attrs: Partial<{ name: string; url: string; enabled: boolean; triggers: string[]; token: string; email_addresses: string[] }>) =>
    apiClient.patch<{ data: JsonApiResource }>(`/notification-configurations/${encodeURIComponent(id)}`, {
      data: { type: 'notification-configurations', attributes: {
        ...(attrs.name !== undefined ? { name: attrs.name } : {}),
        ...(attrs.url !== undefined ? { url: attrs.url } : {}),
        ...(attrs.email_addresses !== undefined ? { 'email-addresses': attrs.email_addresses } : {}),
        ...(attrs.enabled !== undefined ? { enabled: attrs.enabled } : {}),
        ...(attrs.triggers !== undefined ? { triggers: attrs.triggers } : {}),
        ...(attrs.token ? { token: attrs.token } : {}),
      } },
    }).then(res => notificationFromJsonApi(res.data)),
  delete: (id: string) => apiClient.delete(`/notification-configurations/${encodeURIComponent(id)}`),
  verify: (id: string) => apiClient.post(`/notification-configurations/${encodeURIComponent(id)}/actions/verify`, {}),
};

// Change requests (HCP Terraform's workspace_change_requests): action items an admin files against a
// workspace and the owning team archives. A request is open while archived_at is null.
export interface ChangeRequest {
  id: string;
  subject: string;
  message: string;
  created_by: string;
  created_at: string;
  archived_by: string | null;
  archived_at: string | null;
  workspace_id: string;
  /** Only populated by the org-wide list, which preloads the workspace. */
  workspace_name?: string;
  /** Archive permission for an open request in the workspace list. */
  can_archive?: boolean;
}

function changeRequestFromJsonApi(item: JsonApiResource): ChangeRequest {
  const a: ChangeRequestAttributes = item.attributes || {};
  const ws = getRelationship(item, 'workspace');
  return {
    id: item.id,
    subject: String(a['subject'] || ''),
    message: String(a['message'] || ''),
    created_by: String(a['created-by'] || ''),
    created_at: String(a['created-at'] || ''),
    archived_by: (a['archived-by'] as string | null) ?? null,
    archived_at: (a['archived-at'] as string | null) ?? null,
    workspace_id: ws?.id ?? '',
    ...(a['workspace-name'] ? { workspace_name: String(a['workspace-name']) } : {}),
    ...(typeof a['can-archive'] === 'boolean' ? { can_archive: a['can-archive'] } : {}),
  };
}

export const changeRequestsApi = {
  /** A workspace's change requests. Open only unless includeArchived. */
  list: (workspaceId: string, includeArchived = false) =>
    readCollection(
      `/workspaces/${encodeURIComponent(workspaceId)}/change-requests`,
      new URLSearchParams(includeArchived ? { 'filter[archived]': 'true' } : {}),
    ).then(({ data }) => data.map(changeRequestFromJsonApi)),

  /** Every open change request in the org, for the triage view. */
  listByOrg: (orgName: string) =>
    readCollection(`/organizations/${encodeURIComponent(orgName)}/change-requests`)
      .then(({ data }) => data.map(changeRequestFromJsonApi)),

  /**
   * Files one request against N workspaces. This is TFE's only documented create path: an Explorer
   * bulk action. Attribute keys here are snake_case (not our usual kebab-case) because that is how
   * HashiCorp documents this endpoint.
   */
  file: (orgName: string, workspaceIds: string[], subject: string, message: string) =>
    apiClient.post(`/organizations/${encodeURIComponent(orgName)}/explorer/bulk-actions`, {
      data: {
        type: 'bulk_actions',
        attributes: {
          action_type: 'change_requests',
          action_inputs: { subject, message },
          target_ids: workspaceIds,
        },
      },
    }),

  archive: (id: string) =>
    apiClient.patch<{ data: JsonApiResource }>(`/workspaces/change-requests/${encodeURIComponent(id)}`, {})
      .then(res => changeRequestFromJsonApi(res.data)),

  delete: (id: string) => apiClient.delete(`/workspaces/change-requests/${encodeURIComponent(id)}`),
};

// Agent Pools (TFE-compatible). See SELF_HOSTED_RUNNERS_DESIGN.md and AGENT_POOLS_IMPLEMENTATION_PLAN.md.
export interface AgentPool {
  id: string;
  name: string;
  organization_scoped: boolean;
  agent_count: number;
  created_at: string;
  allowed_workspace_ids: string[];
  allowed_project_ids: string[];
  excluded_workspace_ids: string[];
  /** customer or hosted. */
  kind: string;
  /** The native pool settings (#933, D4, D7): seconds a failed job's container or pod is kept, each
   * job's limits, whether they are required, and the launchers' local read-through cache. */
  keep_failed_jobs_for: number;
  cpu_limit: string;
  memory_limit: string;
  limits_required: boolean;
  local_readthrough: boolean;
}

/** The writable native settings of a pool. */
export interface AgentPoolSettingsInput {
  keep_failed_jobs_for?: number;
  cpu_limit?: string;
  memory_limit?: string;
  limits_required?: boolean;
  local_readthrough?: boolean;
}

function agentPoolFromJsonApi(item: JsonApiResource): AgentPool {
  const allowedWorkspaces = getRelationships(item, 'allowed-workspaces');
  const allowedProjects = getRelationships(item, 'allowed-projects');
  const excludedWorkspaces = getRelationships(item, 'excluded-workspaces');
  return {
    id: item.id,
    name: (item.attributes?.['name'] as string) ?? '',
    organization_scoped: (item.attributes?.['organization-scoped'] as boolean) ?? true,
    agent_count: (item.attributes?.['agent-count'] as number) ?? 0,
    created_at: (item.attributes?.['created-at'] as string) ?? '',
    allowed_workspace_ids: allowedWorkspaces.map(r => r.id),
    allowed_project_ids: allowedProjects.map(r => r.id),
    excluded_workspace_ids: excludedWorkspaces.map(r => r.id),
    kind: (item.attributes?.['kind'] as string) || 'customer',
    keep_failed_jobs_for: Number(item.attributes?.['keep-failed-jobs-for']) || 0,
    cpu_limit: (item.attributes?.['cpu-limit'] as string) ?? '',
    memory_limit: (item.attributes?.['memory-limit'] as string) ?? '',
    limits_required: item.attributes?.['limits-required'] === true,
    local_readthrough: item.attributes?.['local-readthrough'] !== false,
  };
}

/**
 * An organization's hosted pool as its members see it (#933, D9, AC51): read-only counts, since
 * the hosted launchers are not the organization's and only a platform administrator sets the cap.
 */
export interface HostedCapacity {
  pool_id: string;
  /** 0 means unlimited. */
  max_concurrent_jobs: number;
  placement_group: string;
  in_flight: number;
  queued: number;
  launchers_online: number;
  queue_reason: string;
}

async function readHostedCapacity(path: string): Promise<HostedCapacity> {
  const res = await apiClient.get<{ data: JsonApiResource<HostedCapacityAttributes> }>(path);
  const a = res.data?.attributes || {};
  return {
    pool_id: String(a['pool-id'] || ''),
    max_concurrent_jobs: Number(a['max-concurrent-jobs']) || 0,
    placement_group: String(a['placement-group'] || ''),
    in_flight: Number(a['in-flight']) || 0,
    queued: Number(a['queued']) || 0,
    launchers_online: Number(a['launchers-online']) || 0,
    queue_reason: String(a['queue-reason'] || ''),
  };
}

export const hostedCapacityApi = {
  get: (organizationName: string) => readHostedCapacity(`/organizations/${encodeURIComponent(organizationName)}/hosted-capacity`),
};

export const agentPoolsApi = {
  list: (organizationName: string, opts?: { page?: number; pageSize?: number; q?: string; sort?: string }) => {
    const params = new URLSearchParams();
    if (opts?.page != null) params.append('page[number]', String(opts.page));
    if (opts?.pageSize != null) params.append('page[size]', String(opts.pageSize));
    if (opts?.q) params.append('q', opts.q);
    if (opts?.sort) params.append('sort', opts.sort);
    const path = `/organizations/${encodeURIComponent(organizationName)}/agent-pools`;
    const list = opts?.page != null || opts?.pageSize != null
      ? apiClient.get<JsonApiListResponse>(`${path}?${params}`)
      : readCollection(path, params);
    return list.then(res => ({
      data: (res.data ?? []).map(agentPoolFromJsonApi),
      meta: res.meta,
    }));
  },
  create: (
    organizationName: string,
    data: {
      name: string;
      organization_scoped?: boolean;
      allowed_workspace_ids?: string[];
      allowed_project_ids?: string[];
      excluded_workspace_ids?: string[];
    }
  ) => {
    const body: {
      data: {
        type: string;
        attributes: { name: string; 'organization-scoped'?: boolean };
        relationships?: Record<string, { data: Array<{ id: string; type: string }> }>;
      };
    } = {
      data: {
        type: 'agent-pools',
        attributes: {
          name: data.name,
          ...(data.organization_scoped !== undefined && { 'organization-scoped': data.organization_scoped }),
        },
      },
    };
    const rels: Record<string, { data: Array<{ id: string; type: string }> }> = {};
    if (data.allowed_workspace_ids?.length) rels['allowed-workspaces'] = { data: data.allowed_workspace_ids.map(id => ({ id, type: 'workspaces' })) };
    if (data.allowed_project_ids?.length) rels['allowed-projects'] = { data: data.allowed_project_ids.map(id => ({ id, type: 'projects' })) };
    if (data.excluded_workspace_ids?.length) rels['excluded-workspaces'] = { data: data.excluded_workspace_ids.map(id => ({ id, type: 'workspaces' })) };
    if (Object.keys(rels).length > 0) body.data.relationships = rels;
    return apiClient.post<{ data: JsonApiResource }>(`/organizations/${encodeURIComponent(organizationName)}/agent-pools`, body).then(res => agentPoolFromJsonApi(res.data));
  },
  get: (id: string) =>
    apiClient.get<{ data: JsonApiResource }>(`/agent-pools/${id}`).then(res => agentPoolFromJsonApi(res.data)),
  update: (
    id: string,
    data: {
      name?: string;
      organization_scoped?: boolean;
      allowed_workspace_ids?: string[];
      allowed_project_ids?: string[];
      excluded_workspace_ids?: string[];
    } & AgentPoolSettingsInput
  ) => {
    const body: { data: { type: string; id: string; attributes?: Record<string, unknown>; relationships?: Record<string, { data: Array<{ id: string; type: string }> }> } } = {
      data: { type: 'agent-pools', id },
    };
    const attrs: Record<string, unknown> = {};
    if (data.name !== undefined) attrs.name = data.name;
    if (data.organization_scoped !== undefined) attrs['organization-scoped'] = data.organization_scoped;
    if (data.keep_failed_jobs_for !== undefined) attrs['keep-failed-jobs-for'] = data.keep_failed_jobs_for;
    if (data.cpu_limit !== undefined) attrs['cpu-limit'] = data.cpu_limit;
    if (data.memory_limit !== undefined) attrs['memory-limit'] = data.memory_limit;
    if (data.limits_required !== undefined) attrs['limits-required'] = data.limits_required;
    if (data.local_readthrough !== undefined) attrs['local-readthrough'] = data.local_readthrough;
    if (Object.keys(attrs).length > 0) body.data.attributes = attrs;
    if (
      data.allowed_workspace_ids !== undefined ||
      data.allowed_project_ids !== undefined ||
      data.excluded_workspace_ids !== undefined
    ) {
      body.data.relationships = {};
      if (data.allowed_workspace_ids !== undefined) {
        body.data.relationships['allowed-workspaces'] = { data: data.allowed_workspace_ids.map(i => ({ id: i, type: 'workspaces' })) };
      }
      if (data.allowed_project_ids !== undefined) {
        body.data.relationships['allowed-projects'] = { data: data.allowed_project_ids.map(i => ({ id: i, type: 'projects' })) };
      }
      if (data.excluded_workspace_ids !== undefined) {
        body.data.relationships['excluded-workspaces'] = { data: data.excluded_workspace_ids.map(i => ({ id: i, type: 'workspaces' })) };
      }
    }
    return apiClient.patch<{ data: JsonApiResource }>(`/agent-pools/${id}`, body).then(res => agentPoolFromJsonApi(res.data));
  },
  delete: (id: string) => apiClient.delete(`/agent-pools/${id}`),
  listAgents: (id: string) =>
    apiClient.get<{ data: unknown[]; meta: { pagination: { 'current-page': number; 'page-size': number; 'total-count': number } } }>(`/agent-pools/${id}/agents`),
};

// Agent (pool) tokens (tfe_agent_token): pool-scoped registration credentials. A pool may have many;
// createToken returns the plaintext once. Read/delete are by token id at /authentication-tokens/:id.
export interface AgentToken {
  id: string;
  token?: string; // only present right after creation
  description?: string;
  created_at?: string;
  last_used_at?: string;
  expired_at?: string; // set only on a token retired by rotation
}

// AgentTokenRotation is the result of rotating an agent token: the replacement (with its plaintext)
// and when the retired token stops working.
export interface AgentTokenRotation {
  token: AgentToken;
  rotatedFrom: string;
  previousExpiresAt?: string;
}

function agentTokenFromJsonApi(item: JsonApiResource): AgentToken {
  const a: TokenAttributes = item.attributes || {};
  return {
    id: item.id,
    token: a['token'] ? String(a['token']) : undefined,
    description: a['description'] ? String(a['description']) : '',
    created_at: a['created-at'] ? String(a['created-at']) : undefined,
    last_used_at: a['last-used-at'] ? String(a['last-used-at']) : undefined,
    expired_at: a['expired-at'] ? String(a['expired-at']) : undefined,
  };
}

export const agentTokensApi = {
  list: (poolId: string): Promise<AgentToken[]> =>
    apiClient.get<{ data: JsonApiResource[] }>(`/agent-pools/${poolId}/authentication-tokens`)
      .then(res => (res.data || []).map(agentTokenFromJsonApi)),
  create: (poolId: string, description: string) =>
    apiClient.post<{ data: JsonApiResource }>(`/agent-pools/${poolId}/authentication-tokens`, {
      data: { type: 'authentication-tokens', attributes: { description } },
    }).then(res => agentTokenFromJsonApi(res.data)),
  delete: (tokenId: string) =>
    apiClient.delete(`/authentication-tokens/${tokenId}`),
  // Stackweaver extension: mint a replacement and keep the old token working for graceHours.
  rotate: (tokenId: string, graceHours: number): Promise<AgentTokenRotation> =>
    apiClient.post<{ data: JsonApiResource; meta?: { 'rotated-from'?: string; 'rotated-from-expired-at'?: string | null } }>(
      `/authentication-tokens/${tokenId}/actions/rotate`,
      { data: { type: 'authentication-tokens', attributes: { 'grace-period-hours': graceHours } } },
    ).then(res => ({
      token: agentTokenFromJsonApi(res.data),
      rotatedFrom: res.meta?.['rotated-from'] ?? tokenId,
      previousExpiresAt: res.meta?.['rotated-from-expired-at'] ?? undefined,
    })),
};

// ============ Run Tasks (tfe_organization_run_task family) ============

export type TaskStageName = 'pre_plan' | 'post_plan' | 'pre_apply' | 'post_apply';
export type TaskEnforcementLevel = 'advisory' | 'mandatory';
export type RunTaskPlanData = 'structure' | 'full';

export interface RunTask {
  id: string;
  name: string;
  url: string;
  description: string;
  category: string;
  enabled: boolean;
  global_enabled: boolean;
  global_stages: TaskStageName[];
  global_enforcement_level: TaskEnforcementLevel | '';
  workspace_task_count: number;
  created_at: string;
}

export interface WorkspaceRunTask {
  id: string;
  workspace_id: string;
  task_id: string;
  task_name: string;
  enforcement_level: TaskEnforcementLevel;
  stages: TaskStageName[];
  created_at: string;
}

export interface TaskResultOutcomeTag {
  label: string;
  level?: 'none' | 'info' | 'warning' | 'error';
}

export interface TaskResultOutcome {
  id: string;
  outcome_id: string;
  description: string;
  body: string;
  url: string;
  tags: Record<string, TaskResultOutcomeTag[]>;
}

export interface TaskResult {
  id: string;
  status: 'pending' | 'running' | 'passed' | 'failed' | 'errored' | 'canceled' | 'unreachable';
  updated_at: string;
  message: string;
  url: string;
  task_name: string;
  enforcement_level: TaskEnforcementLevel;
}

export interface TaskStage {
  id: string;
  stage: TaskStageName;
  status: 'pending' | 'running' | 'passed' | 'failed' | 'awaiting_override' | 'canceled' | 'errored' | 'unreachable';
  is_overridable: boolean;
  can_override: boolean;
  created_at: string;
  results: TaskResult[];
}

function runTaskFromJsonApi(item: JsonApiResource): RunTask {
  const global = (item.attributes?.['global-configuration'] as Record<string, unknown> | undefined) ?? {};
  const wsTasks = item.relationships?.['workspace-tasks']?.data;
  return {
    id: item.id,
    name: (item.attributes?.name as string) ?? '',
    url: (item.attributes?.url as string) ?? '',
    description: (item.attributes?.description as string) ?? '',
    category: (item.attributes?.category as string) ?? 'task',
    enabled: (item.attributes?.enabled as boolean) ?? true,
    global_enabled: (global.enabled as boolean) ?? false,
    global_stages: (global.stages as TaskStageName[]) ?? [],
    global_enforcement_level: (global['enforcement-level'] as TaskEnforcementLevel) ?? '',
    workspace_task_count: Array.isArray(wsTasks) ? wsTasks.length : 0,
    created_at: (item.attributes?.['created-at'] as string) ?? '',
  };
}

function workspaceRunTaskFromJsonApi(item: JsonApiResource, taskNames?: Map<string, string>): WorkspaceRunTask {
  const taskRel = item.relationships?.task?.data as { id: string } | undefined;
  const wsRel = item.relationships?.workspace?.data as { id: string } | undefined;
  const taskId = taskRel?.id ?? '';
  return {
    id: item.id,
    workspace_id: wsRel?.id ?? '',
    task_id: taskId,
    task_name: taskNames?.get(taskId) ?? '',
    enforcement_level: (item.attributes?.['enforcement-level'] as TaskEnforcementLevel) ?? 'advisory',
    stages: (item.attributes?.stages as TaskStageName[]) ?? [],
    created_at: (item.attributes?.['created-at'] as string) ?? '',
  };
}

function taskResultFromJsonApi(item: JsonApiResource): TaskResult {
  return {
    id: item.id,
    status: (item.attributes?.status as TaskResult['status']) ?? 'pending',
    updated_at: (item.attributes?.['updated-at'] as string) ?? '',
    message: (item.attributes?.message as string) ?? '',
    url: (item.attributes?.url as string) ?? '',
    task_name: (item.attributes?.['task-name'] as string) ?? '',
    enforcement_level: (item.attributes?.['workspace-task-enforcement-level'] as TaskEnforcementLevel) ?? 'advisory',
  };
}

function taskStageFromJsonApi(item: JsonApiResource, included?: JsonApiResource[]): TaskStage {
  const actions = (item.attributes?.actions as Record<string, unknown> | undefined) ?? {};
  const permissions = (item.attributes?.permissions as Record<string, unknown> | undefined) ?? {};
  const resultRefs = (item.relationships?.['task-results']?.data as Array<{ id: string }> | undefined) ?? [];
  const byId = new Map((included ?? []).filter(i => i.type === 'task-results').map(i => [i.id, i]));
  return {
    id: item.id,
    stage: (item.attributes?.stage as TaskStageName) ?? 'post_plan',
    status: (item.attributes?.status as TaskStage['status']) ?? 'pending',
    is_overridable: (actions['is-overridable'] as boolean) ?? false,
    can_override: (permissions['can-override'] as boolean) ?? false,
    created_at: (item.attributes?.['created-at'] as string) ?? '',
    results: resultRefs
      .map(r => byId.get(r.id))
      .filter((r): r is JsonApiResource => r !== undefined)
      .map(taskResultFromJsonApi),
  };
}

type RunTaskGlobalInput = { enabled: boolean; stages?: TaskStageName[]; enforcement_level?: TaskEnforcementLevel };

function runTaskGlobalAttributes(global: RunTaskGlobalInput) {
  return {
    enabled: global.enabled,
    ...(global.stages ? { stages: global.stages } : {}),
    ...(global.enforcement_level ? { 'enforcement-level': global.enforcement_level } : {}),
  };
}

export const runTasksApi = {
  // Organization run tasks (task definitions).
  listAll: async (organizationName: string): Promise<RunTask[]> => {
    const path = `/organizations/${encodeURIComponent(organizationName)}/tasks`;
    const { items } = await fetchAllPages((page, pageSize) => {
      const params = new URLSearchParams({ 'page[number]': String(page), 'page[size]': String(pageSize) });
      return apiClient.get<JsonApiListResponse>(`${path}?${params}`);
    });
    return items.map(runTaskFromJsonApi);
  },
  create: (
    organizationName: string,
    data: { name: string; url: string; description?: string; hmac_key?: string; enabled?: boolean; global?: RunTaskGlobalInput }
  ) =>
    apiClient
      .post<{ data: JsonApiResource }>(`/organizations/${encodeURIComponent(organizationName)}/tasks`, {
        data: {
          type: 'tasks',
          attributes: {
            name: data.name,
            url: data.url,
            description: data.description ?? '',
            category: 'task',
            ...(data.hmac_key ? { 'hmac-key': data.hmac_key } : {}),
            ...(data.enabled !== undefined ? { enabled: data.enabled } : {}),
            ...(data.global ? { 'global-configuration': runTaskGlobalAttributes(data.global) } : {}),
          },
        },
      })
      .then(res => runTaskFromJsonApi(res.data)),
  update: (
    id: string,
    data: {
      name?: string;
      url?: string;
      description?: string;
      hmac_key?: string;
      enabled?: boolean;
      global?: { enabled: boolean; stages?: TaskStageName[]; enforcement_level?: TaskEnforcementLevel };
    }
  ) => {
    const attributes: Record<string, unknown> = {};
    if (data.name !== undefined) attributes.name = data.name;
    if (data.url !== undefined) attributes.url = data.url;
    if (data.description !== undefined) attributes.description = data.description;
    if (data.hmac_key !== undefined) attributes['hmac-key'] = data.hmac_key;
    if (data.enabled !== undefined) attributes.enabled = data.enabled;
    if (data.global !== undefined) {
      attributes['global-configuration'] = {
        enabled: data.global.enabled,
        ...(data.global.stages ? { stages: data.global.stages } : {}),
        ...(data.global.enforcement_level ? { 'enforcement-level': data.global.enforcement_level } : {}),
      };
    }
    return apiClient
      .patch<{ data: JsonApiResource }>(`/tasks/${encodeURIComponent(id)}`, { data: { type: 'tasks', id, attributes } })
      .then(res => runTaskFromJsonApi(res.data));
  },
  delete: (id: string) => apiClient.delete(`/tasks/${encodeURIComponent(id)}`),
  getPlanData: (taskId: string) =>
    apiClient.get<{ data: JsonApiResource }>(`/tasks/${encodeURIComponent(taskId)}/plan-data`)
      .then(res => res.data.attributes['plan-data'] as RunTaskPlanData | ''),
  setPlanData: (taskId: string, value: RunTaskPlanData) =>
    apiClient.patch(`/tasks/${encodeURIComponent(taskId)}/plan-data`, {
      data: { type: 'task-plan-data', attributes: { 'plan-data': value } },
    }),

  // Workspace attachments.
  listForWorkspace: async (workspaceId: string): Promise<WorkspaceRunTask[]> => {
    const path = `/workspaces/${encodeURIComponent(workspaceId)}/tasks`;
    const { items } = await fetchAllPages((page, pageSize) => {
      const params = new URLSearchParams({ 'page[number]': String(page), 'page[size]': String(pageSize) });
      return apiClient.get<JsonApiListResponse>(`${path}?${params}`);
    });
    return items.map(item => workspaceRunTaskFromJsonApi(item));
  },
  getPlanAccess: (workspaceId: string, taskId: string) =>
    apiClient.get<{ data: JsonApiResource }>(`/workspaces/${encodeURIComponent(workspaceId)}/run-tasks/${encodeURIComponent(taskId)}/plan-access`)
      .then(res => ({
        full: res.data.attributes['full-plan-access'] === true,
        inherited: res.data.attributes['inherit-organization-task'] === true,
      })),
  allowPlanAccess: (workspaceId: string, taskId: string, inherited: boolean) =>
    apiClient.put(`/workspaces/${encodeURIComponent(workspaceId)}/run-tasks/${encodeURIComponent(taskId)}/plan-access?inherit_organization_task=${inherited}`, {
      data: { type: 'workspace-task-plan-access', attributes: { 'full-plan-access': true } },
    }),
  revokePlanAccess: (workspaceId: string, taskId: string, inherited: boolean) =>
    apiClient.delete(`/workspaces/${encodeURIComponent(workspaceId)}/run-tasks/${encodeURIComponent(taskId)}/plan-access?inherit_organization_task=${inherited}`),
  attach: (
    workspaceId: string,
    data: { task_id: string; enforcement_level: TaskEnforcementLevel; stages: TaskStageName[] }
  ) =>
    apiClient
      .post<{ data: JsonApiResource }>(`/workspaces/${encodeURIComponent(workspaceId)}/tasks`, {
        data: {
          type: 'workspace-tasks',
          attributes: { 'enforcement-level': data.enforcement_level, stages: data.stages },
          relationships: { task: { data: { id: data.task_id, type: 'tasks' } } },
        },
      })
      .then(res => workspaceRunTaskFromJsonApi(res.data)),
  updateAttachment: (
    workspaceId: string,
    attachmentId: string,
    data: { enforcement_level?: TaskEnforcementLevel; stages?: TaskStageName[] }
  ) =>
    apiClient
      .patch<{ data: JsonApiResource }>(
        `/workspaces/${encodeURIComponent(workspaceId)}/tasks/${encodeURIComponent(attachmentId)}`,
        {
          data: {
            type: 'workspace-tasks',
            id: attachmentId,
            attributes: {
              ...(data.enforcement_level ? { 'enforcement-level': data.enforcement_level } : {}),
              ...(data.stages ? { stages: data.stages } : {}),
            },
          },
        }
      )
      .then(res => workspaceRunTaskFromJsonApi(res.data)),
  detach: (workspaceId: string, attachmentId: string) =>
    apiClient.delete(`/workspaces/${encodeURIComponent(workspaceId)}/tasks/${encodeURIComponent(attachmentId)}`),

  // Run timeline: a run's task stages with their results, and the override action.
  listStagesForRun: (runId: string) =>
    apiClient
      .get<{ data: JsonApiResource[] }>(`/runs/${encodeURIComponent(runId)}/task-stages`)
      .then(async res => {
        const stages = res.data || [];
        // Stage results come from the by-id read (?include=task_results); fetch each stage that
        // has results so the timeline can render them.
        const detailed = await Promise.all(
          stages.map(s =>
            apiClient
              .get<{ data: JsonApiResource; included?: JsonApiResource[] }>(
                `/task-stages/${encodeURIComponent(s.id)}?include=task_results`
              )
              .then(d => taskStageFromJsonApi(d.data, d.included))
          )
        );
        return detailed;
      }),
  listOutcomes: async (taskResultId: string): Promise<TaskResultOutcome[]> => {
    const path = `/task-results/${encodeURIComponent(taskResultId)}/outcomes`;
    const { items } = await fetchAllPages((page, size) =>
      apiClient.get<JsonApiListResponse>(`${path}?page[number]=${page}&page[size]=${size}`)
    );
    return items.map(item => ({
      id: item.id,
      outcome_id: (item.attributes?.['outcome-id'] as string) ?? '',
      description: (item.attributes?.description as string) ?? '',
      body: (item.attributes?.body as string) ?? '',
      url: (item.attributes?.url as string) ?? '',
      tags: (item.attributes?.tags as Record<string, TaskResultOutcomeTag[]>) ?? {},
    }));
  },
  overrideStage: (stageId: string, comment?: string) =>
    apiClient.post<{ data: JsonApiResource }>(
      `/task-stages/${encodeURIComponent(stageId)}/actions/override`,
      comment ? { comment } : {}
    ),
};

// ======================
// Runners (Self-Hosted)
// ======================

export interface RunnerJobHistory {
  id: string;
  job_type: string;
  job_id: string;
  workspace_id: string;
  workspace_name: string;
  status: string;
  started_at: string | null;
  finished_at: string | null;
  duration_ms: number;
}

export interface Runner {
  id: string;
  name: string;
  description: string;
  agent_pool_id: string;
  agent_pool_name?: string;
  runner_type: 'tofu' | 'ansible' | 'combined';
  status: 'online' | 'offline' | 'busy' | 'error';
  hostname: string;
  ip_address: string;
  os_type: string;
  os_version: string;
  agent_version: string;
  labels: string[];
  tofu_version: string;
  ansible_version: string;
  available_collections: string[];
  max_concurrent_jobs: number;
  current_jobs: number;
  last_heartbeat_at: string | null;
  registered_at: string;
  created_at: string;
  recent_jobs?: RunnerJobHistory[];
  /** What the runner's launcher reported at registration, read-only (#933, D4, D5). */
  driver: string;
  network_mode: string;
  /** The launcher's hosted.strict, cache verification mode and node cache (#933, D0, D15). */
  hosted_strict: boolean;
  cache_verification: string;
  local_cache: boolean;
  local_cache_size_limit: number;
  /** When the runner was asked to drain; null while it is not (#933, D11). */
  drain_requested_at: string | null;
}

function runnerFromJsonApi(item: JsonApiResource): Runner {
  const attrs: RunnerAttributes = item.attributes || {};
  return {
    id: item.id,
    name: String(attrs['name'] || ''),
    description: String(attrs['description'] || ''),
    agent_pool_id: String(attrs['agent-pool-id'] || ''),
    agent_pool_name: attrs['agent-pool-name'] ? String(attrs['agent-pool-name']) : undefined,
    runner_type: (attrs['runner-type'] as Runner['runner_type']) || 'combined',
    status: (attrs['status'] as Runner['status']) || 'offline',
    hostname: String(attrs['hostname'] || ''),
    ip_address: String(attrs['ip-address'] || ''),
    os_type: String(attrs['os-type'] || ''),
    os_version: String(attrs['os-version'] || ''),
    agent_version: String(attrs['agent-version'] || ''),
    labels: Array.isArray(attrs['labels']) ? (attrs['labels'] as string[]) : [],
    tofu_version: String(attrs['tofu-version'] || ''),
    ansible_version: String(attrs['ansible-version'] || ''),
    available_collections: Array.isArray(attrs['available-collections']) ? (attrs['available-collections'] as string[]) : [],
    max_concurrent_jobs: Number(attrs['max-concurrent-jobs']) || 1,
    current_jobs: Number(attrs['current-jobs']) || 0,
    last_heartbeat_at: attrs['last-heartbeat-at'] ? String(attrs['last-heartbeat-at']) : null,
    registered_at: String(attrs['registered-at'] || ''),
    created_at: String(attrs['created-at'] || attrs['registered-at'] || ''),
    recent_jobs: Array.isArray(attrs['recent_jobs']) ? (attrs['recent_jobs'] as RunnerJobHistory[]) : undefined,
    driver: String(attrs['driver'] || ''),
    network_mode: String(attrs['network-mode'] || ''),
    hosted_strict: attrs['hosted-strict'] === true,
    cache_verification: String(attrs['cache-verification'] || ''),
    local_cache: attrs['local-cache'] === true,
    local_cache_size_limit: Number(attrs['local-cache-size-limit']) || 0,
    drain_requested_at: attrs['drain-requested-at'] ? String(attrs['drain-requested-at']) : null,
  };
}

export const runnersApi = {
  list: (organizationName: string, opts?: { page?: number; pageSize?: number; q?: string; sort?: string; agentPoolId?: string; status?: string }) => {
    const params = new URLSearchParams();
    if (opts?.page != null) params.append('page[number]', String(opts.page));
    if (opts?.pageSize != null) params.append('page[size]', String(opts.pageSize));
    if (opts?.q) params.append('q', opts.q);
    if (opts?.sort) params.append('sort', opts.sort);
    if (opts?.agentPoolId) params.append('filter[agent_pool_id]', opts.agentPoolId);
    if (opts?.status) params.append('filter[status]', opts.status);
    const path = `/organizations/${encodeURIComponent(organizationName)}/runners`;
    const list = opts?.page != null || opts?.pageSize != null
      ? apiClient.get<JsonApiListResponse>(`${path}?${params}`)
      : readCollection(path, params);
    return list.then(res => ({
      data: (res.data ?? []).map(runnerFromJsonApi),
      meta: res.meta,
    }));
  },
  get: (id: string) =>
    apiClient.get<{ data: JsonApiResource }>(`/runners/${id}`).then(res => runnerFromJsonApi(res.data)),
  update: (id: string, data: { description?: string; labels?: string[] }) => {
    const body = {
      data: {
        type: 'runners',
        id,
        attributes: {} as Record<string, unknown>,
      },
    };
    if (data.description !== undefined) body.data.attributes.description = data.description;
    if (data.labels !== undefined) body.data.attributes.labels = data.labels;
    return apiClient.patch<{ data: JsonApiResource }>(`/runners/${id}`, body).then(res => runnerFromJsonApi(res.data));
  },
  delete: (id: string) => apiClient.delete(`/runners/${id}`),
  /** Asks the launcher to stop claiming jobs and drain within its grace period. */
  drain: (id: string) =>
    apiClient.post<{ data: JsonApiResource }>(`/runners/${id}/actions/drain`, {}).then(res => runnerFromJsonApi(res.data)),
  getStats: (organizationName: string) =>
    apiClient.get<{ data: { type: string; attributes: { total: number; online: number; offline: number } } }>(`/organizations/${encodeURIComponent(organizationName)}/runners/stats`)
      .then(res => res.data.attributes),
};

export interface Repository {
  id: string;
  name: string;
  full_name: string;
  description: string;
  private: boolean;
  default_branch: string;
  url: string;
  clone_url: string;
  ssh_url: string;
}

export interface Branch {
  name: string;
  commit: {
    sha: string;
    url: string;
  };
  protected: boolean;
}

export interface VCSProject {
  id: string;
  name: string;
}

// The VCS listings answer resources (#858): `vcs-repositories` keyed by the provider's repository
// id, `vcs-branches` keyed by the branch name, `vcs-projects` and `vcs-files` keyed by the path.
// These map them back onto the shapes the pickers already use.
function repositoryFromResource(r: JsonApiResource<VCSRepositoryAttributes>): Repository {
  const a = r.attributes;
  return {
    id: a['repository-id'] ?? (r.id === '0' ? '' : r.id),
    name: a['name'] ?? '',
    full_name: a['full-name'] ?? '',
    description: a['description'] ?? '',
    private: Boolean(a['private']),
    default_branch: a['default-branch'] ?? '',
    url: a['url'] ?? '',
    clone_url: a['clone-url'] ?? '',
    ssh_url: a['ssh-url'] ?? '',
  };
}

function branchFromResource(r: JsonApiResource<VCSBranchAttributes>): Branch {
  const a = r.attributes;
  return {
    name: r.id,
    commit: { sha: a['commit-sha'] ?? '', url: a['commit-url'] ?? '' },
    protected: Boolean(a['protected']),
  };
}

function projectFromResource(r: JsonApiResource<{ name?: string }>): VCSProject {
  return { id: r.id, name: r.attributes['name'] ?? '' };
}

// Azure OIDC Configurations (TFE-compatible)
// Manages keyless authentication from Terraform runs to Azure via OIDC workload identity.
export interface AzureOIDCConfiguration {
  id: string;
  client_id: string;
  subscription_id: string;
  tenant_id: string;
  organization_name: string;
}

function azureOIDCConfigFromJsonApi(item: JsonApiResource): AzureOIDCConfiguration {
  const attrs: AzureOIDCAttributes = item.attributes || {};
  const orgRel = item.relationships?.['organization'] as { data?: { id?: string } } | undefined;
  return {
    id: item.id,
    client_id: String(attrs['client-id'] || ''),
    subscription_id: String(attrs['subscription-id'] || ''),
    tenant_id: String(attrs['tenant-id'] || ''),
    organization_name: orgRel?.data?.id ?? '',
  };
}

export const azureOIDCConfigApi = {
  list: (organizationName: string) =>
    apiClient
      .get<{ data: JsonApiResource[] }>(`/organizations/${encodeURIComponent(organizationName)}/oidc-configurations`)
      .then(res => ({
        data: (res.data || []).map((item: JsonApiResource) => azureOIDCConfigFromJsonApi(item)),
      })),

  create: (organizationName: string, data: { client_id: string; subscription_id: string; tenant_id: string }) => {
    const body = {
      data: {
        type: 'azure-oidc-configurations',
        attributes: {
          'client-id': data.client_id,
          'subscription-id': data.subscription_id,
          'tenant-id': data.tenant_id,
        },
      },
    };
    return apiClient
      .post<{ data: JsonApiResource }>(`/organizations/${encodeURIComponent(organizationName)}/oidc-configurations`, body)
      .then(res => azureOIDCConfigFromJsonApi(res.data));
  },

  get: (id: string) =>
    apiClient
      .get<{ data: JsonApiResource }>(`/oidc-configurations/${id}`)
      .then(res => azureOIDCConfigFromJsonApi(res.data)),

  update: (id: string, data: { client_id?: string; subscription_id?: string; tenant_id?: string }) => {
    const attrs: Record<string, string> = {};
    if (data.client_id !== undefined) attrs['client-id'] = data.client_id;
    if (data.subscription_id !== undefined) attrs['subscription-id'] = data.subscription_id;
    if (data.tenant_id !== undefined) attrs['tenant-id'] = data.tenant_id;
    const body = {
      data: {
        type: 'azure-oidc-configurations',
        attributes: attrs,
      },
    };
    return apiClient
      .patch<{ data: JsonApiResource }>(`/oidc-configurations/${id}`, body)
      .then(res => azureOIDCConfigFromJsonApi(res.data));
  },

  delete: (id: string) =>
    apiClient.delete(`/oidc-configurations/${id}`),
};

// AWS OIDC Configurations (TFE-compatible)
// Manages keyless authentication from Terraform runs to AWS via OIDC web identity (assume-role).
export interface AWSOIDCConfiguration {
  id: string;
  role_arn: string;
  organization_name: string;
}

function awsOIDCConfigFromJsonApi(item: JsonApiResource): AWSOIDCConfiguration {
  const attrs: AWSOIDCAttributes = item.attributes || {};
  const orgRel = item.relationships?.['organization'] as { data?: { id?: string } } | undefined;
  return {
    id: item.id,
    role_arn: String(attrs['role-arn'] || ''),
    organization_name: orgRel?.data?.id ?? '',
  };
}

export const awsOIDCConfigApi = {
  create: (organizationName: string, data: { role_arn: string }) => {
    const body = { data: { type: 'aws-oidc-configurations', attributes: { 'role-arn': data.role_arn } } };
    return apiClient
      .post<{ data: JsonApiResource }>(`/organizations/${encodeURIComponent(organizationName)}/oidc-configurations`, body)
      .then(res => awsOIDCConfigFromJsonApi(res.data));
  },

  update: (id: string, data: { role_arn?: string }) => {
    const attrs: Record<string, string> = {};
    if (data.role_arn !== undefined) attrs['role-arn'] = data.role_arn;
    const body = { data: { type: 'aws-oidc-configurations', attributes: attrs } };
    return apiClient
      .patch<{ data: JsonApiResource }>(`/oidc-configurations/${id}`, body)
      .then(res => awsOIDCConfigFromJsonApi(res.data));
  },

  delete: (id: string) =>
    apiClient.delete(`/oidc-configurations/${id}`),
};

// GCP OIDC Configurations (TFE-compatible)
// Manages keyless authentication from Terraform runs to GCP via Workload Identity Federation.
export interface GCPOIDCConfiguration {
  id: string;
  service_account_email: string;
  project_number: string;
  workload_provider_name: string;
  organization_name: string;
}

function gcpOIDCConfigFromJsonApi(item: JsonApiResource): GCPOIDCConfiguration {
  const attrs: GCPOIDCAttributes = item.attributes || {};
  const orgRel = item.relationships?.['organization'] as { data?: { id?: string } } | undefined;
  return {
    id: item.id,
    service_account_email: String(attrs['service-account-email'] || ''),
    project_number: String(attrs['project-number'] || ''),
    workload_provider_name: String(attrs['workload-provider-name'] || ''),
    organization_name: orgRel?.data?.id ?? '',
  };
}

export const gcpOIDCConfigApi = {
  create: (organizationName: string, data: { service_account_email: string; project_number: string; workload_provider_name: string }) => {
    const body = {
      data: {
        type: 'gcp-oidc-configurations',
        attributes: {
          'service-account-email': data.service_account_email,
          'project-number': data.project_number,
          'workload-provider-name': data.workload_provider_name,
        },
      },
    };
    return apiClient
      .post<{ data: JsonApiResource }>(`/organizations/${encodeURIComponent(organizationName)}/oidc-configurations`, body)
      .then(res => gcpOIDCConfigFromJsonApi(res.data));
  },

  update: (id: string, data: { service_account_email?: string; project_number?: string; workload_provider_name?: string }) => {
    const attrs: Record<string, string> = {};
    if (data.service_account_email !== undefined) attrs['service-account-email'] = data.service_account_email;
    if (data.project_number !== undefined) attrs['project-number'] = data.project_number;
    if (data.workload_provider_name !== undefined) attrs['workload-provider-name'] = data.workload_provider_name;
    const body = { data: { type: 'gcp-oidc-configurations', attributes: attrs } };
    return apiClient
      .patch<{ data: JsonApiResource }>(`/oidc-configurations/${id}`, body)
      .then(res => gcpOIDCConfigFromJsonApi(res.data));
  },

  delete: (id: string) =>
    apiClient.delete(`/oidc-configurations/${id}`),
};

// Vault OIDC Configurations (TFE-compatible)
// Manages keyless authentication from Terraform runs to HashiCorp Vault via the JWT auth method.
export interface VaultOIDCConfiguration {
  id: string;
  address: string;
  role: string;
  namespace: string;
  auth_path: string;
  encoded_cacert: string;
  organization_name: string;
}

function vaultOIDCConfigFromJsonApi(item: JsonApiResource): VaultOIDCConfiguration {
  const attrs: VaultOIDCAttributes = item.attributes || {};
  const orgRel = item.relationships?.['organization'] as { data?: { id?: string } } | undefined;
  return {
    id: item.id,
    address: String(attrs['address'] || ''),
    role: String(attrs['role'] || ''),
    namespace: String(attrs['namespace'] || ''),
    auth_path: String(attrs['auth-path'] || ''),
    encoded_cacert: String(attrs['encoded-cacert'] || ''),
    organization_name: orgRel?.data?.id ?? '',
  };
}

export const vaultOIDCConfigApi = {
  create: (organizationName: string, data: { address: string; role: string; namespace?: string; auth_path?: string; encoded_cacert?: string }) => {
    const body = {
      data: {
        type: 'vault-oidc-configurations',
        attributes: {
          address: data.address,
          role: data.role,
          namespace: data.namespace ?? '',
          'auth-path': data.auth_path ?? '',
          'encoded-cacert': data.encoded_cacert ?? '',
        },
      },
    };
    return apiClient
      .post<{ data: JsonApiResource }>(`/organizations/${encodeURIComponent(organizationName)}/oidc-configurations`, body)
      .then(res => vaultOIDCConfigFromJsonApi(res.data));
  },

  update: (id: string, data: { address?: string; role?: string; namespace?: string; auth_path?: string; encoded_cacert?: string }) => {
    const attrs: Record<string, string> = {};
    if (data.address !== undefined) attrs['address'] = data.address;
    if (data.role !== undefined) attrs['role'] = data.role;
    if (data.namespace !== undefined) attrs['namespace'] = data.namespace;
    if (data.auth_path !== undefined) attrs['auth-path'] = data.auth_path;
    if (data.encoded_cacert !== undefined) attrs['encoded-cacert'] = data.encoded_cacert;
    const body = { data: { type: 'vault-oidc-configurations', attributes: attrs } };
    return apiClient
      .patch<{ data: JsonApiResource }>(`/oidc-configurations/${id}`, body)
      .then(res => vaultOIDCConfigFromJsonApi(res.data));
  },

  delete: (id: string) =>
    apiClient.delete(`/oidc-configurations/${id}`),
};

// Unified OIDC configuration listing. The org-scoped list returns every provider's configs (the
// backend distinguishes them by JSON:API type); this tags each item with its provider so the UI can
// render provider-specific detail.
export type OIDCProvider = 'azure' | 'aws' | 'gcp' | 'vault';
export type OIDCConfiguration =
  | ({ provider: 'azure' } & AzureOIDCConfiguration)
  | ({ provider: 'aws' } & AWSOIDCConfiguration)
  | ({ provider: 'gcp' } & GCPOIDCConfiguration)
  | ({ provider: 'vault' } & VaultOIDCConfiguration);

function oidcConfigFromJsonApi(item: JsonApiResource): OIDCConfiguration {
  if (item.type === 'aws-oidc-configurations') {
    return { provider: 'aws', ...awsOIDCConfigFromJsonApi(item) };
  }
  if (item.type === 'gcp-oidc-configurations') {
    return { provider: 'gcp', ...gcpOIDCConfigFromJsonApi(item) };
  }
  if (item.type === 'vault-oidc-configurations') {
    return { provider: 'vault', ...vaultOIDCConfigFromJsonApi(item) };
  }
  return { provider: 'azure', ...azureOIDCConfigFromJsonApi(item) };
}

export const oidcConfigApi = {
  list: (organizationName: string) =>
    apiClient
      .get<{ data: JsonApiResource[] }>(`/organizations/${encodeURIComponent(organizationName)}/oidc-configurations`)
      .then(res => (res.data || []).map(oidcConfigFromJsonApi)),
};

interface VCSConnectionResource {
  id: string;
  type: string;
  attributes: Omit<VCSConnection, 'id' | 'allowedProjectIds' | 'allowedProjectCount'>;
  relationships?: Record<string, JsonApiRelationship & { meta?: { total?: number } }>;
}

function vcsConnectionFromResource(item: VCSConnectionResource): VCSConnection {
  return {
    id: item.id,
    ...item.attributes,
    organization_id: getRelationship(item, 'organization')?.id ?? '',
    allowedProjectIds: getRelationships(item, 'allowed-projects').map(project => project.id),
    allowedProjectCount: item.relationships?.['allowed-projects']?.meta?.total,
  };
}

function gitConnectionTest(id: string, action: 'test' | 'activate-key', repository: string) {
  return apiClient.post<{ data: { attributes: GitConnectionTest } }>(
    `/vcs-connections/${encodeURIComponent(id)}/actions/${action}`,
    { data: { type: 'vcs-connection-tests', attributes: { repository } } },
  ).then(res => res.data.attributes);
}

function vcsListQuery(projectFilter?: string, includeResourceCount = false): string {
  const params = new URLSearchParams();
  if (projectFilter) params.set('filter[project]', projectFilter);
  if (includeResourceCount) params.set('include-resource-count', 'true');
  return params.size ? `?${params}` : '';
}

export const vcsConnectionsApi = {
  list: (organizationName: string, projectFilter?: string) =>
    vcsConnectionsApi.listWithSupport(organizationName, projectFilter).then(res => res.connections),
  listWithSupport: (organizationName: string, projectFilter?: string, includeResourceCount = false) =>
    apiClient.get<{ data: VCSConnectionResource[]; meta?: { 'supported-providers'?: string[] } }>(
      `/organizations/${encodeURIComponent(organizationName)}/vcs-connections${vcsListQuery(projectFilter, includeResourceCount)}`,
    ).then(res => ({
      connections: (res.data ?? []).map(vcsConnectionFromResource),
      supportedProviders: res.meta?.['supported-providers'] ?? [],
    })),
  createGit: (organizationName: string, attributes: GitCredentialSettings & { account_name: string; url: string; 'auth-method': GitAuthMethod }) =>
    apiClient.post<{ data: VCSConnectionResource }>(
      `/organizations/${encodeURIComponent(organizationName)}/vcs-connections`,
      { data: { type: 'vcs-connections', attributes: { ...attributes, provider: 'git' } } },
    ).then(res => vcsConnectionFromResource(res.data)),
  updateGit: (id: string, attributes: GitCredentialSettings) =>
    apiClient.patch<{ data: VCSConnectionResource }>(
      `/vcs-connections/${encodeURIComponent(id)}`,
      { data: { type: 'vcs-connections', id, attributes } },
    ).then(res => vcsConnectionFromResource(res.data)),
  scanGitHostKeys: (organizationName: string, url: string) =>
    apiClient.post<{ data: { attributes: GitHostKeys } }>(
      `/organizations/${encodeURIComponent(organizationName)}/vcs-connections/actions/scan-host-keys`,
      { data: { type: 'vcs-host-keys', attributes: { url } } },
    ).then(res => res.data.attributes),
  testGit: (id: string, repository: string) => gitConnectionTest(id, 'test', repository),
  activateGitKey: (id: string, repository: string) => gitConnectionTest(id, 'activate-key', repository),
  listGitBranches: (id: string, repository: string) =>
    readCollection(`/vcs-connections/${encodeURIComponent(id)}/branches`, new URLSearchParams({ repository }))
      .then(res => res.data.map(branchFromResource)),
  updateScope: (id: string, organizationScoped: boolean, projectIds: string[]) =>
    apiClient.patch<{ data: VCSConnectionResource }>(`/vcs-connections/${encodeURIComponent(id)}`, {
      data: {
        type: 'vcs-connections',
        id,
        attributes: { 'organization-scoped': organizationScoped },
        relationships: { 'allowed-projects': { data: projectIds.map(projectId => ({ type: 'projects', id: projectId })) } },
      },
    }).then(res => vcsConnectionFromResource(res.data)),
  // The install and authorize steps answer a meta-only document: the URL is computed per request
  // and has no identity of its own. Each call resolves to the URL the browser should go to.
  initiateInstallation: (organizationName: string) =>
    apiClient.get<{ meta: { 'install-url': string } }>(`/organizations/${encodeURIComponent(organizationName)}/vcs-connections/github/install`).then(res => res.meta['install-url']),
  initiateInstallationWithRedirect: (organizationName: string, redirectUrl: string, returnPath: string) =>
    apiClient.get<{ meta: { 'install-url': string } }>(
      `/organizations/${encodeURIComponent(organizationName)}/vcs-connections/github/install?redirect=${encodeURIComponent(redirectUrl)}&return=${encodeURIComponent(returnPath)}`
    ).then(res => res.meta['install-url']),
  // Connecting an installation that exists already: `code` and `state` are the ones GitHub
  // returned after the start's authorization. Answers the accounts the person administers.
  listAvailableGitHubInstallations: (organizationName: string, code: string, state: string) =>
    apiClient.post<{
      data: { id: string; attributes: { name: string; 'installation-type': string } }[];
      meta: { state: string; 'install-url': string; 'unchecked-count': number };
    }>(
      `/organizations/${encodeURIComponent(organizationName)}/vcs-connections/github/available-installations?state=${encodeURIComponent(state)}`,
      { data: { type: 'vcs-connections', attributes: { code } } }
    ).then(res => ({
      installations: res.data.map(item => ({ id: item.id, name: item.attributes.name, type: item.attributes['installation-type'] })),
      state: res.meta.state,
      installUrl: res.meta['install-url'],
      unchecked: res.meta['unchecked-count'],
    })),
  // The second step of connecting a GitHub App installation: `state` is the one GitHub's Setup
  // URL returned with the installation, passed through unchanged. Resolves to GitHub's page for
  // authorizing the App.
  authorizeGitHubInstallation: (organizationName: string, installationId: string, state: string) =>
    apiClient.get<{ meta: { 'auth-url': string } }>(
      `/organizations/${encodeURIComponent(organizationName)}/vcs-connections/github/installations/${encodeURIComponent(installationId)}/authorize?state=${encodeURIComponent(state)}`
    ).then(res => res.meta['auth-url']),
  // The last step: `code` and `state` are the ones GitHub returned to the App's callback page,
  // passed through unchanged; the code goes in a `vcs-connections` document, out of access logs.
  // The server connects the installation only when the person who authorized the App can access
  // it at GitHub.
  createConnectionFromInstallation: (organizationName: string, installationId: string, code: string, state: string) =>
    apiClient.post<{ data: VCSCompletion }>(
      `/organizations/${encodeURIComponent(organizationName)}/vcs-connections/github/installations/${encodeURIComponent(installationId)}?state=${encodeURIComponent(state)}`,
      { data: { type: 'vcs-connections', attributes: { code } } }
    ).then(res => res.data),
  get: (id: string) =>
    apiClient.get<{ data: VCSConnection }>(`/vcs-connections/${id}`).then(res => res.data),
  create: (organizationName: string, data: {
    provider: 'github' | 'azure_devops';
    access_token: string;
    refresh_token?: string;
    token_expires_at?: string;
    account_name: string;
    account_type: 'organization' | 'user';
  }) =>
    apiClient.post<{ data: VCSConnection }>(
      `/organizations/${encodeURIComponent(organizationName)}/vcs-connections`,
      { data: { type: 'vcs-connections', attributes: data } }
    ).then(res => res.data),
  delete: (id: string) =>
    apiClient.delete(`/vcs-connections/${id}`),
  getHealth: (id: string): Promise<VCSConnectionHealth> =>
    apiClient.get<{ data: { attributes: VCSConnectionHealth } }>(`/vcs-connections/${id}/health`).then(res => res.data.attributes),
  listPollStates: (id: string, page: number): Promise<{ states: VCSPollState[]; totalPages: number }> =>
    apiClient.get<{ data: Array<{ id: string; attributes: Omit<VCSPollState, 'id'> }>; meta: { pagination: { 'total-pages': number } } }>(
      `/vcs-connections/${id}/poll-states?page%5Bnumber%5D=${page}&page%5Bsize%5D=10`
    ).then(res => ({
      states: res.data.map(({ id: stateId, attributes }) => ({ ...attributes, id: stateId })),
      totalPages: res.meta.pagination['total-pages'],
    })),
  listRepositories: (id: string, page?: number, perPage?: number, project?: string) =>
    vcsConnectionsApi.listRepositoryPage(id, page, perPage, project).then(res => (res.data ?? []).map(repositoryFromResource)),
  // One page of `vcs-repositories` as the server answers it. The provider reports no total, so
  // the block states `next-page` (set when the page came back full) and null totals.
  listRepositoryPage: (id: string, page?: number, perPage?: number, project?: string) => {
    const params = new URLSearchParams();
    if (page) params.append('page[number]', page.toString());
    if (perPage) params.append('page[size]', perPage.toString());
    if (project) params.append('project', project);
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiClient.get<JsonApiListResponse<JsonApiResource<VCSRepositoryAttributes>>>(`/vcs-connections/${id}/repositories${query}`);
  },
  listAllRepositories: async (id: string, project?: string): Promise<Repository[]> => {
    const { items } = await fetchAllPages((page, pageSize) => vcsConnectionsApi.listRepositoryPage(id, page, pageSize, project));
    return items.map(repositoryFromResource);
  },
  // Lists projects for a VCS connection. Only Azure DevOps has a project layer;
  // other providers return 501, so callers should guard by provider.
  listProjects: async (id: string) => {
    const { items } = await fetchAllPages((page, pageSize) => {
      const params = new URLSearchParams({ 'page[number]': String(page), 'page[size]': String(pageSize) });
      return apiClient.get<JsonApiListResponse<JsonApiResource<{ name?: string }>>>(`/vcs-connections/${id}/projects?${params.toString()}`);
    });
    return items.map(projectFromResource);
  },
  // Every branch: a form that offers only the first page cannot select the repository's default branch.
  listBranches: async (id: string, owner: string, repo: string, repositoryId?: string) => {
    const { items } = await fetchAllPages((page, pageSize) => {
      const params = new URLSearchParams({ 'page[number]': String(page), 'page[size]': String(pageSize) });
      if (repositoryId) params.set('repository-id', repositoryId);
      return apiClient.get<JsonApiListResponse<JsonApiResource<VCSBranchAttributes>>>(`/vcs-connections/${id}/repositories/${owner}/${repo}/branches?${params.toString()}`);
    });
    return items.map(branchFromResource);
  },
  getFileContent: (id: string, owner: string, repo: string, path: string, ref?: string, repositoryId?: string) => {
    const params = new URLSearchParams();
    if (repositoryId) params.set('repository-id', repositoryId);
    if (ref) params.append('ref', ref);
    const query = params.toString() ? `?${params.toString()}` : '';
    // One `vcs-files` resource, keyed by the path, carrying the content and the ref it was read at.
    return apiClient.get<JsonApiResponse>(`/vcs-connections/${id}/repositories/${owner}/${repo}/contents/${path}${query}`).then(res => ({
      path: res.data.id,
      content: (res.data.attributes['content'] as string | undefined) ?? '',
      ref: (res.data.attributes['ref'] as string | undefined) ?? '',
    }));
  },
  // Lists inventory candidate files (the server drops playbooks, roles, vars and
  // tooling files); `path` optionally scopes the listing to a repo directory.
  listInventoryFiles: (id: string, owner: string, repo: string, ref?: string, path?: string, repositoryId?: string) => {
    const params = new URLSearchParams();
    if (repositoryId) params.set('repository-id', repositoryId);
    if (ref) params.append('ref', ref);
    if (path) params.append('path', path);
    const query = params.toString() ? `?${params.toString()}` : '';
    // `vcs-files` resources keyed by the path; the listing does not page.
    return apiClient.get<JsonApiListResponse>(`/vcs-connections/${id}/repositories/${owner}/${repo}/inventory-files${query}`).then(res => (res.data ?? []).map(f => f.id));
  },
  // Azure DevOps OAuth2 flow
  initiateAzureDevOpsInstallation: (organizationName: string, adoOrg: string, returnPath: string) =>
    apiClient.get<{ meta: { 'auth-url': string } }>(
      `/organizations/${encodeURIComponent(organizationName)}/vcs-connections/azure-devops/install?ado_org=${encodeURIComponent(adoOrg)}&return=${encodeURIComponent(returnPath)}`
    ).then(res => res.meta['auth-url']),
  completeAzureDevOpsInstallation: (code: string, state: string) =>
    apiClient.post<{ data: VCSCompletion }>(
      `/vcs-connections/azure-devops/callback?state=${encodeURIComponent(state)}`,
      { data: { type: 'vcs-connections', attributes: { code } } }
    ).then(res => res.data),
};

export interface StateVersion {
  id: string;
  workspace_id: string;
  run_id?: string; // Link to the run that created this state version
  version: number;
  serial?: number;
  lineage?: string;
  commit_hash?: string; // Git commit hash that triggered this state version
  committer?: string; // Committer email/name
  created_at: string;
}

// Terraform Enterprise frames run logs with STX (0x02) start-of-text and ETX (0x03)
// end-of-text control characters. The terraform CLI consumes them to detect the stream
// boundaries, but they must not be rendered in the web UI, so strip them from log text
// returned to frontend callers.
// eslint-disable-next-line no-control-regex -- STX/ETX are intentional control chars
const stripLogMarkers = (text: string): string => text.replace(/[\x02\x03]/g, '');

const ETX_BYTE = 0x03;

// A windowed chunk of a run log, returned by the log endpoints for incremental polling.
export interface LogChunk {
  // Display text for this chunk, with the STX/ETX framing markers stripped out.
  text: string;
  // Number of **raw** bytes consumed (markers included). Add to the running offset and
  // pass it back as `?offset=` on the next poll. Must be bytes, not `text.length` - the
  // server slices the log by byte position (TFE-compatible), markers are real bytes, and
  // terraform output contains multi-byte UTF-8, so a JS string length would drift.
  bytes: number;
  // True once the ETX end-of-text marker has been seen - the phase stream is complete and
  // polling can stop. Mirrors go-tfe's LogReader, which uses ETX to detect end-of-stream.
  done: boolean;
}

// Turn the raw bytes of a log response into a LogChunk: count raw bytes for offset
// accounting, detect ETX, and strip framing. Leave a split UTF-8 character for
// the next window, which starts at the first unread byte.
export const parseLogChunk = (buf: Uint8Array): LogChunk => {
  const done = buf.length > 0 && buf[buf.length - 1] === ETX_BYTE;
  let bytes = buf.length;
  if (!done) {
    for (let width = 1; width <= Math.min(3, buf.length); width++) {
      const lead = buf[buf.length - width];
      if ((lead & 0xc0) === 0x80) continue;
      const expected = lead >= 0xf0 && lead <= 0xf4 ? 4
        : lead >= 0xe0 && lead <= 0xef ? 3
        : lead >= 0xc2 && lead <= 0xdf ? 2 : 1;
      if (expected > width) bytes -= width;
      break;
    }
  }
  const text = stripLogMarkers(new TextDecoder('utf-8', { ignoreBOM: true }).decode(buf.subarray(0, bytes)));
  return { text, bytes, done };
};

interface RunLogOptions {
  offset?: number;
  limit?: number;
  signal?: AbortSignal;
}

function runLogSignal(signal?: AbortSignal): AbortSignal {
  const deadline = AbortSignal.timeout(20_000);
  return signal ? AbortSignal.any([signal, deadline]) : deadline;
}

// Read a log response as a LogChunk for incremental polling.
const readLogChunk = async (response: Response): Promise<LogChunk> =>
  parseLogChunk(new Uint8Array(await response.arrayBuffer()));

/**
 * What a new run is for. Omit `autoApply` to use the workspace's settings. A true value is
 * explicit approval, while false leaves the run waiting for confirmation.
 * `allowEmptyApply` applies a plan with no changes too, which always happens without a
 * confirmation; it is how an empty apply upgrades a state version.
 */
export type RunIntent =
  | { kind: 'plan-only' }
  | { kind: 'save-plan' }
  | { kind: 'plan-and-apply'; autoApply?: boolean; allowEmptyApply?: boolean }
  | { kind: 'destroy'; autoApply?: boolean; allowEmptyApply?: boolean };

export interface RunCreateOptions {
  'target-addrs'?: string[];
  'replace-addrs'?: string[];
  refresh?: boolean;
  'refresh-only'?: boolean;
  variables?: { key: string; value: string }[];
}

// The run-create attributes for an intent, in Terraform Enterprise's vocabulary. A speculative
// run opts in with `plan-only`; a destroy with `is-destroy`; anything else is an applyable run,
// so plan-and-apply needs no marker of its own, only whether to apply without confirmation.
// `allow-empty-apply` is sent only when it is asked for.
function runIntentAttributes(intent: RunIntent): Record<string, boolean> {
  if (intent.kind === 'plan-only') return { 'plan-only': true };
  if (intent.kind === 'save-plan') return { 'save-plan': true, 'auto-apply': false };
  const attributes: Record<string, boolean> = intent.kind === 'destroy' ? { 'is-destroy': true } : {};
  if (intent.autoApply !== undefined) attributes['auto-apply'] = intent.autoApply;
  if (intent.allowEmptyApply) attributes['allow-empty-apply'] = true;
  return attributes;
}

/**
 * Whether the API honours an optional run-create attribute. The workspace run list names those
 * attributes in `meta['run-create-attributes']`; an API without that list honours none of them,
 * so the new-run dialog hides an option such an API would silently ignore.
 */
export function offersRunCreateAttribute(meta: unknown, attribute: string): boolean {
  if (typeof meta !== 'object' || meta === null) return false;
  const offered = (meta as Record<string, unknown>)['run-create-attributes'];
  return Array.isArray(offered) && offered.includes(attribute);
}

// The workspace run list leaves plan-only runs out unless filter[operation] names them, as
// Terraform Enterprise's does, so the workspace page asks for every operation it shows.
const ALL_RUN_OPERATIONS = 'plan_only,plan_and_apply,destroy,empty_apply,save_plan';

/** A run's configuration version: its status, and what its capture recorded (#1628). */
export type ConfigurationVersionAttributes = CaptureContentAttributes & { status: string };

export const configurationVersionsApi = {
  get: (id: string) =>
    apiClient
      .get<{ data: { id: string; type: string; attributes: ConfigurationVersionAttributes } }>(`/configuration-versions/${id}`)
      .then((res) => res.data),
};

export interface ProviderLockPhase {
  covered: boolean | null;
  providers: {
    'source-address': string;
    version: string;
    hashes: string[] | null;
    installed: boolean;
    'configured-source': string;
    'in-committed-lock': boolean;
  }[];
}

export interface ProviderLockRecord {
  mode: ProviderLockMode;
  level: string;
  plan: ProviderLockPhase | null;
  apply: ProviderLockPhase | null;
}

export const runsApi = {
  getProviderLock: async (id: string): Promise<ProviderLockRecord | null> => {
    try {
      const result = await apiClient.get<{ data: { attributes: ProviderLockRecord } }>(`/runs/${encodeURIComponent(id)}/provider-lock`);
      return result.data.attributes;
    } catch (err) {
      if (err instanceof Error && 'status' in err && err.status === 404) return null;
      throw err;
    }
  },
  // TFE-compatible: List runs by workspace ID
  // Returns JSON:API format directly - pages should use helper functions
  // `statuses` and `search` are TFE's filter[status] and search[basic]: they cover every run of the
  // workspace, and the pagination counts what they match.
  list: (workspaceId: string, page = 1, { statuses, search }: { statuses?: readonly string[]; search?: string } = {}) => {
    const params = new URLSearchParams({ 'filter[operation]': ALL_RUN_OPERATIONS });
    if (statuses) params.set('filter[status]', statuses.join(','));
    if (search) params.set('search[basic]', search);
    params.set('page[number]', String(page));
    params.set('page[size]', '20');
    return apiClient.get<JsonApiListResponse>(`/workspaces/${workspaceId}/runs?${params}`);
  },
  
  // TFE-compatible: Get run by ID (not workspace-scoped)
  // Returns JSON:API format directly - pages should use helper functions
  get: (id: string, signal?: AbortSignal) =>
    apiClient.get<JsonApiResponse<JsonApiResource>>(`/runs/${id}`, undefined, signal),
  // Native: where the run's latest attempt ran, and why it waits on a hosted pool (#933, AC56, AC77).
  // Its own resource, because the run resource is the TFE wire contract.
  getPlacement: (id: string): Promise<Placement | undefined> =>
    apiClient
      .get<{ data: JsonApiResource }>(`/runs/${encodeURIComponent(id)}/placement`)
      .then(res => placementFromAttributes(res.data?.attributes)),
  // TFE-compatible: Create run (not workspace-scoped in URL; the workspace is a relationship).
  //
  // The body is the document go-tfe marshals for RunCreateOptions and nothing else: the endpoint
  // answers 400 to any top-level key beside `data`. The run's intent travels in the three
  // attributes Terraform Enterprise defines (see runIntentAttributes).
  create: (run: { workspaceId: string; configurationVersionId?: string; intent: RunIntent; options?: RunCreateOptions }) =>
    apiClient.post<JsonApiResponse<JsonApiResource>>(`/runs`, {
      data: {
        type: 'runs',
        attributes: { ...runIntentAttributes(run.intent), ...run.options },
        relationships: {
          workspace: { data: { type: 'workspaces', id: run.workspaceId } },
          ...(run.configurationVersionId && {
            'configuration-version': {
              data: { type: 'configuration-versions', id: run.configurationVersionId },
            },
          }),
        },
      },
    }),
  
  // Returns JSON:API format directly - pages should use helper functions
  // TFE-compatible: Cancel run
  // TFE returns 202 Accepted with no body, so we need to fetch the run after cancelling
  // Returns JSON:API format directly - pages should use helper functions
  cancel: (id: string) =>
    apiClient.post(`/runs/${id}/actions/cancel`, {}).then(() => {
      // TFE returns 202 with no body, so fetch the updated run
      return runsApi.get(id);
    }),
  /** Gives up what an ended apply may still deliver and frees its workspace. */
  forceCancel: (id: string) => apiClient.post(`/runs/${encodeURIComponent(id)}/actions/force-cancel`, {}),
  // TFE-compatible: Apply run
  // Returns JSON:API format directly - pages should use helper functions
  apply: (id: string) =>
    apiClient.post<JsonApiResponse<JsonApiResource>>(`/runs/${id}/actions/apply`, {}),
  
  // TFE-compatible: Discard run
  // Returns JSON:API format directly - pages should use helper functions
  discard: (id: string) =>
    apiClient.post<JsonApiResponse<JsonApiResource>>(`/runs/${id}/actions/discard`, {}),
  // Get run outputs from state (TFE-aligned). 404 when run has no state version.
  getOutputs: (id: string) =>
    apiClient.get<{ data: Array<{ id?: string; type?: string; attributes: { name: string; value: unknown; type?: string; sensitive?: boolean } }> }>(`/runs/${id}/outputs`).then(res => {
      const items = res.data || [];
      return items.map((item) => {
        const a = item.attributes || {};
        return { key: a.name, value: a.value, type: a.type, sensitive: a.sensitive };
      });
    }),

  // TFE-compatible: Get plan output for a run
  getPlan: (id: string) =>
    apiClient.get<{ data: JsonApiResource }>(`/runs/${id}/plan`).then(res => {
      // Plan response has attributes with plan data
      // Extract plan-json from attributes (contains the actual Terraform plan JSON)
      const attributes = res.data?.attributes || {};
      return attributes['plan-json'] || attributes;
    }),
  getPlanDocument: (id: string, signal?: AbortSignal) =>
    apiClient.get<{
      data: JsonApiResource;
      meta?: {
        capabilities?: { 'stackweaver-protected-plan-v1'?: boolean };
        permissions?: { 'can-read-full-plan'?: boolean };
      };
    }>(`/runs/${id}/plan`, undefined, signal).then(res => {
      const attributes = res.data?.attributes || {};
      return {
        output: (attributes['plan-json'] || attributes) as Record<string, unknown>,
        protectedPlan: res.meta?.capabilities?.['stackweaver-protected-plan-v1'] === true,
        canReadValues: res.meta?.permissions?.['can-read-full-plan'] === true,
      };
    }),
  getPrivatePlan: (id: string) =>
    apiClient.get<Record<string, unknown>>(`/plans/${id}/json-output`),
  // TFE-compatible: Get apply output for a run
  // GET /api/v2/applies/:id
  getApply: (id: string, signal?: AbortSignal) =>
    apiClient.get<{ data: JsonApiResource }>(`/applies/${id}`, undefined, signal).then(res => {
      // Apply response has attributes with apply data
      return res.data?.attributes || {};
    }),
  // TFE-compatible: Get run logs (returns plain text)
  // Supports offset/limit for incremental streaming
  // Supports phase parameter to explicitly request plan or apply logs
  // NOTE: This is the generic endpoint (backward compatible)
  // For explicit phase logs, use getPlanLogs() or getApplyLogs()
  getLogs: async (id: string, options?: RunLogOptions & { phase?: 'plan' | 'apply' }): Promise<LogChunk> => {
    const url = new URL(`${API_BASE_URL}/runs/${id}/logs`);
    if (options?.offset !== undefined) {
      url.searchParams.append('offset', options.offset.toString());
    }
    if (options?.limit !== undefined) {
      url.searchParams.append('limit', options.limit.toString());
    }
    if (options?.phase !== undefined) {
      url.searchParams.append('phase', options.phase);
    }
    
    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        'Accept': 'text/plain',
        ...csrfHeaders,
      },
      credentials: 'include',
      signal: runLogSignal(options?.signal),
    });
    
    if (!response.ok) {
      await reportIfSessionEnded(response);
      throw new Error(`Failed to fetch logs: ${response.statusText}`);
    }
    
    return readLogChunk(response);
  },
  // Get plan logs explicitly (always returns plan logs or empty)
  // GET /api/v2/runs/:id/logs/plan
  getPlanLogs: async (id: string, options?: RunLogOptions): Promise<LogChunk> => {
    const url = new URL(`${API_BASE_URL}/runs/${id}/logs/plan`);
    if (options?.offset !== undefined) {
      url.searchParams.append('offset', options.offset.toString());
    }
    if (options?.limit !== undefined) {
      url.searchParams.append('limit', options.limit.toString());
    }
    
    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        'Accept': 'text/plain',
        ...csrfHeaders,
      },
      credentials: 'include',
      signal: runLogSignal(options?.signal),
    });
    
    if (!response.ok) {
      await reportIfSessionEnded(response);
      throw new Error(`Failed to fetch plan logs: ${response.statusText}`);
    }
    
    return readLogChunk(response);
  },
  // Get apply logs explicitly (always returns apply logs or empty)
  // GET /api/v2/runs/:id/logs/apply
  getApplyLogs: async (id: string, options?: RunLogOptions): Promise<LogChunk> => {
    const url = new URL(`${API_BASE_URL}/runs/${id}/logs/apply`);
    if (options?.offset !== undefined) {
      url.searchParams.append('offset', options.offset.toString());
    }
    if (options?.limit !== undefined) {
      url.searchParams.append('limit', options.limit.toString());
    }
    
    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        'Accept': 'text/plain',
        ...csrfHeaders,
      },
      credentials: 'include',
      signal: runLogSignal(options?.signal),
    });
    
    if (!response.ok) {
      await reportIfSessionEnded(response);
      throw new Error(`Failed to fetch apply logs: ${response.statusText}`);
    }
    
    return readLogChunk(response);
  },
  // Legacy: Update run status (internal API)
  updateStatus: (workspaceId: string, id: string, data: {
    status: string;
    error_message?: string;
    plan_output?: Record<string, unknown>;
  }) =>
    apiClient.patch<Run>(`/workspaces/${workspaceId}/runs/${id}/status`, data),
};

// Materialized state outputs/resources (State Storage Rework) - served from dedicated
// tables, so the workspace tabs/counts no longer parse the raw state blob.
export interface StateVersionOutput {
  name: string;
  value: unknown;
  type?: string;
  sensitive: boolean;
}

export interface StateVersionResource {
  address: string;
  mode: 'managed' | 'data';
  type: string;
  name: string;
  provider?: string;
  module?: string;
  instanceCount: number;
  stateVersionId?: string;
}

// A state version is the state-versions resource every state-version endpoint answers with: TFE's
// attributes (state-version is the version number, vcs-commit-sha the commit) plus the committer,
// and the workspace and run as relationships. It is mapped onto the StateVersion model the pages read.
interface StateVersionDocument {
  id: string;
  type: string;
  attributes: {
    'state-version': number;
    serial?: number | null;
    lineage?: string;
    'vcs-commit-sha'?: string;
    committer?: string;
    'created-at': string;
  };
  relationships?: {
    workspace?: { data?: { id: string } | null };
    run?: { data?: { id: string } | null };
  };
}

function stateVersionFromResource(res: StateVersionDocument): StateVersion {
  const a = res.attributes;
  return {
    id: res.id,
    workspace_id: res.relationships?.workspace?.data?.id ?? '',
    run_id: res.relationships?.run?.data?.id ?? undefined,
    version: a['state-version'],
    serial: a.serial ?? undefined,
    lineage: a.lineage,
    commit_hash: a['vcs-commit-sha'] || undefined,
    committer: a.committer,
    created_at: a['created-at'],
  };
}

function emptyStateIfMissing(error: unknown): [] {
  if (error instanceof Error && 'status' in error && error.status === 404) return [];
  throw error;
}

export const stateVersionsApi = {
  list: (workspaceId: string, page = 1, pageSize = 20) =>
    apiClient.get<{ data: StateVersionDocument[]; meta?: JsonApiListResponse['meta'] }>(
      `/workspaces/${workspaceId}/state-versions?page[number]=${page}&page[size]=${pageSize}`,
    ).then(res => ({ data: (res.data ?? []).map(stateVersionFromResource), pagination: res.meta?.pagination })),
  get: (id: string) =>
    apiClient.get<{ data: StateVersionDocument }>(`/state-versions/${id}`).then(res => stateVersionFromResource(res.data)),
  // Answers the state version that the removal wrote. versionId is the one that held the resource; the API refuses another.
  removeResource: (workspaceId: string, address: string, versionId: string) =>
    apiClient.post<{ data: StateVersionDocument }>(`/workspaces/${workspaceId}/state-versions/remove-resource`, {
      data: { type: 'state-versions', attributes: { address, 'state-version-id': versionId } },
    }).then(res => stateVersionFromResource(res.data)),
  delete: (id: string) =>
    apiClient.delete<void>(`/state-versions/${id}`),
  // Keep the original file for download alongside the parsed state for the viewer and diff.
  getRawState: async (id: string) => {
    const file = await apiClient.getBlob(`/state-versions/${id}/download`);
    const data: unknown = JSON.parse(await file.text());
    return { file, data };
  },
  // Current (latest) state version outputs, from the materialized table.
  currentOutputs: (workspaceId: string) =>
    apiClient.get<{ data: Array<{ id: string; attributes: { name: string; value: unknown; type?: string; sensitive?: boolean } }> }>(`/workspaces/${workspaceId}/current-state-version-outputs`).then(res =>
      res.data.map<StateVersionOutput>(item => ({
        name: item.attributes.name,
        value: item.attributes.value,
        type: item.attributes.type,
        sensitive: item.attributes.sensitive ?? false,
      }))).catch(emptyStateIfMissing),
  currentResources: (workspaceId: string, mode?: 'managed' | 'data') =>
    apiClient.get<{ data: Array<{ id: string; attributes: { address: string; mode: string; type: string; name: string; provider?: string; module?: string; 'instance-count'?: number; 'state-version-id'?: string } }> }>(
      `/workspaces/${workspaceId}/current-state-version-resources${mode ? `?mode=${mode}` : ''}`,
    ).then(res =>
      res.data.map<StateVersionResource>(item => ({
        address: item.attributes.address,
        mode: item.attributes.mode === 'data' ? 'data' : 'managed',
        type: item.attributes.type,
        name: item.attributes.name,
        provider: item.attributes.provider,
        module: item.attributes.module,
        instanceCount: item.attributes['instance-count'] ?? 1,
        stateVersionId: item.attributes['state-version-id'],
      }))).catch(emptyStateIfMissing),
};

/** A state an apply left that did not become the workspace's current one. */
export interface KeptState {
  id: string;
  /** The code the state upload was refused with. */
  reason: string;
  size: number;
  run_id: string;
  attempt: number;
  /** Orders the kept states of one attempt; null when the apply sent none. */
  sequence: number | null;
  /** Whether the apply sent it after its engine had exited. */
  final: boolean;
  kept_at: string;
}

interface KeptStateDocument {
  id: string;
  attributes: {
    reason: string;
    size: number;
    'run-id': string;
    attempt: number;
    sequence: number | null;
    final: boolean;
    'kept-at': string;
  };
}

export const keptStatesApi = {
  list: (workspaceId: string) =>
    apiClient.get<{ data: KeptStateDocument[] }>(`/workspaces/${workspaceId}/kept-states`)
      .then(res => (res.data || []).map<KeptState>(({ id, attributes: a }) => ({
        id, reason: a.reason, size: a.size, run_id: a['run-id'], attempt: a.attempt, sequence: a.sequence, final: a.final, kept_at: a['kept-at'],
      }))),
  download: (id: string) => apiClient.getBlob(`/kept-states/${id}/download`),
  delete: (id: string) => apiClient.delete<void>(`/kept-states/${id}`),
};

export interface VariableSet {
  id: string;
  organization_id: string;
  name: string;
  description?: string;
  scope: 'organization' | 'workspace';
  priority?: boolean; // TFE priority field - when true, overrides other variables
  project_id?: string;
  variables?: VariableSetVariable[];
  projects?: Project[];
  workspaces?: Workspace[];
  created_at: string;
  updated_at: string;
}

export interface VariableSetVariable {
  id: string;
  variable_set_id: string;
  key: string;
  value: string;
  description?: string; // TFE-compatible: description field
  category?: string; // TFE-compatible: "terraform" or "env"
  hcl?: boolean; // TFE-compatible: whether value is HCL code
  sensitive: boolean;
  encrypted: boolean; // Legacy field
  created_at: string;
  updated_at: string;
}

export const variablesApi = {
  // TFE-compatible: List variables returns JSON:API format
  // Reference: https://developer.hashicorp.com/terraform/enterprise/api-docs/workspace-variables#list-variables
  // TFE spec: GET /api/v2/workspaces/:workspace_id/vars
  list: (workspaceId: string) =>
    apiClient.get<{ data: JsonApiResource<VariableAttributes>[] }>(`/workspaces/${workspaceId}/vars`).then(res => {
      // Convert JSON:API format to simple Variable objects for frontend compatibility
      if (!res.data) return [];
      return res.data.map(item => ({
        id: item.id,
        workspace_id: workspaceId,
        key: item.attributes?.key || '',
        value: item.attributes?.value || '',
        description: item.attributes?.description || '',
        category: item.attributes?.category || 'terraform',
        hcl: item.attributes?.hcl || false,
        encrypted: false, // Legacy field
        sensitive: item.attributes?.sensitive || false,
        created_at: '',
        updated_at: '',
      }));
    }),
  // TFE-compatible: Create variable using JSON:API format
  // Reference: https://developer.hashicorp.com/terraform/enterprise/api-docs/workspace-variables#create-a-variable
  // TFE spec: POST /api/v2/workspaces/:workspace_id/vars
  create: (workspaceId: string, data: {
    key: string;
    value: string;
    description?: string;
    category?: string;
    hcl?: boolean;
    sensitive?: boolean;
  }) =>
    apiClient.post<{ data: { id: string; type: string; attributes: Variable } }>(`/workspaces/${workspaceId}/vars`, {
      data: {
        type: 'vars',
        attributes: {
          key: data.key,
          value: data.value,
          description: data.description || '',
          category: data.category || 'terraform',
          hcl: data.hcl || false,
          sensitive: data.sensitive || false,
        },
      },
    }).then(res => {
      // Convert JSON:API response to simple Variable object
      const attrs = res.data.attributes;
      return {
        id: res.data.id,
        workspace_id: workspaceId,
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
  // TFE-compatible: Update variable using JSON:API format
  // Reference: https://developer.hashicorp.com/terraform/enterprise/api-docs/workspace-variables#update-variables
  // TFE spec: PATCH /api/v2/workspaces/:workspace_id/vars/:variable_id
  update: (workspaceId: string, variableId: string, data: {
    key?: string;
    value?: string;
    description?: string;
    category?: string;
    hcl?: boolean;
    sensitive?: boolean;
  }) =>
    apiClient.patch<{ data: { id: string; type: string; attributes: Variable } }>(`/workspaces/${workspaceId}/vars/${variableId}`, {
      data: {
        id: variableId,
        type: 'vars',
        attributes: {
          ...(data.key && { key: data.key }),
          // An empty string is sent, not dropped: it clears the value (#815). Omit the field
          // (undefined) to leave the stored value alone.
          ...(data.value !== undefined && { value: data.value }),
          ...(data.description !== undefined && { description: data.description }),
          ...(data.category && { category: data.category }),
          ...(data.hcl !== undefined && { hcl: data.hcl }),
          ...(data.sensitive !== undefined && { sensitive: data.sensitive }),
        },
      },
    }).then(res => {
      // Convert JSON:API response to simple Variable object
      const attrs = res.data.attributes;
      return {
        id: res.data.id,
        workspace_id: workspaceId,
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
  // TFE spec: DELETE /api/v2/workspaces/:workspace_id/vars/:variable_id
  delete: (workspaceId: string, variableId: string) =>
    apiClient.delete(`/workspaces/${workspaceId}/vars/${variableId}`),
  // Get platform variable keys (StackWeaver-specific endpoint for frontend warnings)
  // GET /api/v2/workspaces/:id/platform-variables
  // Answers a meta-only document: the fixed names are not addressable resources.
  getPlatformVariableKeys: (workspaceId: string) =>
    apiClient.get<{ meta?: { 'platform-variable-keys'?: string[] } }>(`/workspaces/${workspaceId}/platform-variables`).then(res => res.meta?.['platform-variable-keys'] ?? []),
};

function variableSetFromResource(item: JsonApiResource<VariableSetAttributes>): VariableSet {
  const parent = getRelationship(item, 'parent');
  const variableSet: VariableSet = {
    id: item.id,
    organization_id: '', // Will be set from organization context
    name: item.attributes?.name || '',
    description: item.attributes?.description || '',
    // TFE uses "global" instead of "scope"
    scope: (item.attributes?.global ? 'organization' : 'workspace'),
    priority: item.attributes?.priority || false, // TFE priority field
    project_id: parent?.type === 'projects' ? parent.id : undefined,
    created_at: item.attributes?.created_at || '',
    updated_at: item.attributes?.updated_at || '',
  };

  // The API embeds variables, while attachment relationships can contain only identifiers.
  const variables = getRelationships(item, 'vars') as JsonApiResource<VariableAttributes>[];
  type Attachment = JsonApiResourceIdentifier & { attributes?: { name?: string; description?: string } };
  const projects = getRelationships(item, 'projects') as Attachment[];
  const workspaces = getRelationships(item, 'workspaces') as Attachment[];

  variableSet.variables = variables.map(v => ({
    id: v.id,
    variable_set_id: item.id,
    key: v.attributes?.key || '',
    value: v.attributes?.value || '',
    description: v.attributes?.description || '',
    category: v.attributes?.category || 'terraform',
    hcl: v.attributes?.hcl || false,
    sensitive: v.attributes?.sensitive || false,
    encrypted: false, // Legacy field
    created_at: '',
    updated_at: '',
  }));
  variableSet.projects = projects.map(p => ({
    id: p.id,
    organization_id: '',
    name: p.attributes?.name || '',
    description: p.attributes?.description || '',
    created_at: '',
    updated_at: '',
  }));
  variableSet.workspaces = workspaces.map(w => ({
    id: w.id,
    name: w.attributes?.name || '',
    description: w.attributes?.description || '',
    project_id: '',
    vcs_repository: '',
    vcs_branch: '',
    execution_mode: '',
    auto_apply: false,
    created_at: '',
    updated_at: '',
  }));
  return variableSet;
}

export const variableSetsApi = {
  list: (organizationName: string) =>
    apiClient.get<JsonApiListResponse<JsonApiResource<VariableSetAttributes>>>(`/organizations/${encodeURIComponent(organizationName)}/varsets`)
      .then(res => (res.data ?? []).map(variableSetFromResource)),
  listForWorkspace: async (workspaceId: string) => {
    const { items } = await fetchAllPages((page, size) =>
      apiClient.get<JsonApiListResponse<JsonApiResource<VariableSetAttributes>>>(
        `/workspaces/${encodeURIComponent(workspaceId)}/varsets?page[number]=${page}&page[size]=${size}`,
      ),
    );
    return items.map(variableSetFromResource);
  },
  get: (_organizationName: string, id: string) =>
    apiClient.get<JsonApiResponse<JsonApiResource<VariableSetAttributes>>>(`/varsets/${id}`).then(res => variableSetFromResource(res.data)),
  create: (organizationName: string, data: {
    name: string;
    description?: string;
    scope: 'organization' | 'workspace';
    priority?: boolean;
    parentType?: 'organizations' | 'projects';
    parentId?: string;
    projectIds?: string[];
    workspaceIds?: string[];
    variables?: Pick<VariableSetVariable, 'key' | 'value' | 'sensitive' | 'category' | 'description' | 'hcl'>[];
  }) => {
    // TFE spec: POST /api/v2/organizations/:organization_name/varsets
    const parentType = data.parentType || 'organizations';
    const parentId = data.parentId || organizationName;
    
    return apiClient.post<{ data: VariableSet }>(`/organizations/${encodeURIComponent(organizationName)}/varsets`, {
      data: {
        type: 'varsets', // TFE uses "varsets" not "variable-sets"
        attributes: {
          name: data.name,
          description: data.description || '',
          global: data.scope === 'organization', // TFE uses "global" instead of "scope"
          priority: data.priority || false, // TFE priority field
        },
        relationships: {
          parent: {
            data: {
              type: parentType,
              id: parentId,
            },
          },
          ...(data.projectIds?.length && {
            projects: { data: data.projectIds.map(id => ({ id, type: 'projects' })) },
          }),
          ...(data.workspaceIds?.length && {
            workspaces: { data: data.workspaceIds.map(id => ({ id, type: 'workspaces' })) },
          }),
          ...(data.variables?.length && {
            vars: { data: data.variables.map(attributes => ({ type: 'vars', attributes })) },
          }),
        },
      },
    }).then(res => res.data);
  },
  update: (_organizationName: string, id: string, data: {
    name?: string;
    description?: string;
    scope?: 'organization' | 'workspace';
    priority?: boolean;
    parentType?: 'organizations' | 'projects';
    parentId?: string;
    projectIds?: string[];
    workspaceIds?: string[];
    expectedProjectIds?: string[];
    expectedWorkspaceIds?: string[];
  }) => {
    const relationships = {
      ...(data.parentType && data.parentId && {
        parent: { data: { type: data.parentType, id: data.parentId } },
      }),
      ...(data.projectIds !== undefined && {
        projects: { data: data.projectIds.map(id => ({ id, type: 'projects' })) },
      }),
      ...(data.workspaceIds !== undefined && {
        workspaces: { data: data.workspaceIds.map(id => ({ id, type: 'workspaces' })) },
      }),
    };
    const meta = {
      ...(data.expectedProjectIds !== undefined && { 'expected-project-ids': data.expectedProjectIds }),
      ...(data.expectedWorkspaceIds !== undefined && { 'expected-workspace-ids': data.expectedWorkspaceIds }),
    };
    return apiClient.patch<{ data: VariableSet }>(`/varsets/${id}`, {
      data: {
        type: 'varsets', // TFE uses "varsets" not "variable-sets"
        attributes: {
          ...(data.name && { name: data.name }),
          ...(data.description !== undefined && { description: data.description }),
          ...(data.scope && { global: data.scope === 'organization' }), // TFE uses "global" instead of "scope"
          ...(data.priority !== undefined && { priority: data.priority }),
        },
        ...(Object.keys(relationships).length > 0 && { relationships }),
        ...(Object.keys(meta).length > 0 && { meta }),
      },
    }).then(res => res.data);
  },
  delete: (_organizationName: string, id: string) =>
    // TFE spec: DELETE /api/v2/varsets/:varset_id
    apiClient.delete(`/varsets/${id}`),
  assignWorkspace: (_organizationName: string, variableSetId: string, workspaceId: string) =>
    // TFE spec: POST /api/v2/varsets/:varset_id/relationships/workspaces
    apiClient.post(`/varsets/${variableSetId}/relationships/workspaces`, {
      data: [
        {
          type: 'workspaces',
          id: workspaceId,
        },
      ],
    }),
  unassignWorkspace: (_organizationName: string, variableSetId: string, workspaceId: string) =>
    // TFE spec: DELETE /api/v2/varsets/:varset_id/relationships/workspaces
    apiClient.delete(`/varsets/${variableSetId}/relationships/workspaces`, {
      data: [
        {
          type: 'workspaces',
          id: workspaceId,
        },
      ],
    }),
  assignProject: (_organizationName: string, variableSetId: string, projectId: string) =>
    // TFE spec: POST /api/v2/varsets/:varset_id/relationships/projects
    apiClient.post(`/varsets/${variableSetId}/relationships/projects`, {
      data: [
        {
          type: 'projects',
          id: projectId,
        },
      ],
    }),
  unassignProject: (_organizationName: string, variableSetId: string, projectId: string) =>
    // TFE spec: DELETE /api/v2/varsets/:varset_id/relationships/projects
    apiClient.delete(`/varsets/${variableSetId}/relationships/projects`, {
      data: [
        {
          type: 'projects',
          id: projectId,
        },
      ],
    }),
  // List variable sets that apply to a job template (inherited from project)
  listByJobTemplate: (jobTemplateId: string) => {
    return apiClient.get<{ data: JsonApiResource<VariableSetAttributes>[] }>(`/ansible/job-templates/${jobTemplateId}/variable-sets`).then(res => {
      return (res.data || []).map(item => ({
        id: item.id,
        organization_id: '',
        name: item.attributes?.name || '',
        description: item.attributes?.description || '',
        scope: item.attributes?.global ? 'organization' : 'workspace',
        priority: item.attributes?.priority || false,
        variables: [],
        projects: [],
        workspaces: [],
        created_at: '',
        updated_at: item.attributes?.['updated-at'] || '',
      }));
    });
  },
  // Variable Set Variables
  listVariables: (_organizationName: string, variableSetId: string) =>
    // TFE spec: GET /api/v2/varsets/:varset_id/relationships/vars
    apiClient.get<{ data: JsonApiResource<VariableAttributes>[] }>(`/varsets/${variableSetId}/relationships/vars`).then(res => {
      // Convert JSON:API format to simple VariableSetVariable objects
      if (!res.data) return [];
      return res.data.map(item => ({
        id: item.id,
        variable_set_id: variableSetId,
        key: item.attributes?.key || '',
        value: item.attributes?.value || '',
        description: item.attributes?.description || '',
        category: item.attributes?.category || 'terraform',
        hcl: item.attributes?.hcl || false,
        sensitive: item.attributes?.sensitive || false,
        encrypted: false, // Legacy field
        created_at: item.attributes?.['created-at'] || '',
        updated_at: item.attributes?.['updated-at'] || '',
      }));
    }),
  createVariable: (_organizationName: string, variableSetId: string, data: {
    key: string;
    value: string;
    sensitive?: boolean;
    encrypted?: boolean;
    category?: string;
    description?: string;
    hcl?: boolean;
  }) =>
    // TFE spec: POST /api/v2/varsets/:varset_id/relationships/vars
    apiClient.post<{ data: { id: string; type: string; attributes: VariableSetVariable } }>(`/varsets/${variableSetId}/relationships/vars`, {
      data: {
        type: 'vars', // TFE uses "vars" not "variable-set-variables"
        attributes: {
          key: data.key,
          value: data.value,
          description: data.description || '',
          category: data.category || 'terraform',
          hcl: data.hcl || false,
          sensitive: data.sensitive || false,
        },
      },
    }).then(res => {
      // Convert JSON:API response to simple VariableSetVariable object
      const attrs = res.data.attributes;
      return {
        id: res.data.id,
        variable_set_id: variableSetId,
        key: attrs.key,
        value: attrs.value,
        description: attrs.description,
        category: attrs.category,
        hcl: attrs.hcl,
        sensitive: attrs.sensitive,
        encrypted: false,
        created_at: '',
        updated_at: '',
      };
    }),
  updateVariable: (_organizationName: string, variableSetId: string, variableId: string, data: {
    key?: string;
    value?: string;
    sensitive?: boolean;
    encrypted?: boolean;
    category?: string;
    description?: string;
    hcl?: boolean;
  }) =>
    // TFE spec: PATCH /api/v2/varsets/:varset_id/relationships/vars/:var_id
    apiClient.patch<{ data: { id: string; type: string; attributes: VariableSetVariable } }>(`/varsets/${variableSetId}/relationships/vars/${variableId}`, {
      data: {
        type: 'vars', // TFE uses "vars" not "variable-set-variables"
        attributes: {
          ...(data.key && { key: data.key }),
          // An empty string is sent, not dropped: it clears the value. Omit the field
          // (undefined) to leave the stored value alone.
          ...(data.value !== undefined && { value: data.value }),
          ...(data.description !== undefined && { description: data.description }),
          ...(data.category && { category: data.category }),
          ...(data.hcl !== undefined && { hcl: data.hcl }),
          ...(data.sensitive !== undefined && { sensitive: data.sensitive }),
        },
      },
    }).then(res => {
      // Convert JSON:API response to simple VariableSetVariable object
      const attrs = res.data.attributes;
      return {
        id: res.data.id,
        variable_set_id: variableSetId,
        key: attrs.key,
        value: attrs.value,
        description: attrs.description,
        category: attrs.category,
        hcl: attrs.hcl,
        sensitive: attrs.sensitive,
        encrypted: false,
        created_at: '',
        updated_at: '',
      };
    }),
  deleteVariable: (_organizationName: string, variableSetId: string, variableId: string) =>
    // TFE spec: DELETE /api/v2/varsets/:varset_id/relationships/vars/:var_id
    apiClient.delete(`/varsets/${variableSetId}/relationships/vars/${variableId}`),
};

export interface MFADevice {
  type: 'TOTP' | 'U2F' | 'OTP_SMS' | 'OTP_EMAIL' | 'PASSKEY';
  name: string;
  id?: string;
  state: string;
}

export interface TwoFactorStatus {
  enabled: boolean;
}

interface TwoFactorResource {
  id: string;
  type: string;
  attributes: { enabled: boolean };
}

interface MFADeviceResource {
  id: string;
  type: string;
  attributes: { 'device-type': MFADevice['type']; name: string; state: string };
}

// The settings surface answers JSON:API documents: the two-factor status is one `two-factor`
// resource, the enrolment in progress is `meta` alone (it has no identity yet), the devices are
// `mfa-devices` resources, and the disable answers 204.
export const twoFactorApi = {
  getStatus: async (): Promise<TwoFactorStatus> => {
    const response = await apiClient.get<{ data: TwoFactorResource }>('/settings/2fa/status');
    return { enabled: response.data.attributes.enabled };
  },
  start: async (): Promise<{ secret: string; url: string }> => {
    const response = await apiClient.post<{ meta: { secret: string; url: string } }>('/settings/2fa/start');
    return { secret: response.meta.secret, url: response.meta.url };
  },
  verify: async (code: string): Promise<TwoFactorStatus> => {
    const response = await apiClient.post<{ data: TwoFactorResource }>('/settings/2fa/verify', {
      data: { type: 'two-factor', attributes: { code } },
    });
    return { enabled: response.data.attributes.enabled };
  },
  remove: async (): Promise<void> => {
    await apiClient.delete<void>('/settings/2fa');
  },
  listDevices: async (): Promise<MFADevice[]> => {
    const response = await apiClient.get<{ data: MFADeviceResource[] }>('/settings/mfa-devices');
    return (response.data || []).map((d) => ({
      id: d.id || undefined,
      type: d.attributes['device-type'],
      name: d.attributes.name,
      state: d.attributes.state,
    }));
  },
};

export interface OrganizationMembership {
  id: string;
  organization_id: string;
  user_id: string;
  role: 'admin' | 'member' | 'viewer';
  status?: 'active' | 'invited';
  created_at: string;
  updated_at: string;
  user?: {
    id: string;
    email: string;
    name?: string;
  };
  teams?: Array<{
    id: string;
    name: string;
    description?: string;
    visibility?: string;
  }>;
}

export interface Team {
  id: string;
  organization_id: string;
  name: string;
  visibility: 'organization' | 'secret';
  'allow-member-token-management'?: boolean;
  'sso-team-id'?: string | null;
  /**
   * The Zitadel identity provider whose sign-ins manage the team's members. The API returns the key
   * on every team, null when unset; an API from before the attribute returns no key, and the key is
   * then absent here too. Its presence is how the page knows the API has the attribute.
   */
  'sso-provider-id'?: string | null;
  'organization-access'?: Record<string, boolean>;
  'users-count'?: number;
  permissions?: Record<string, boolean>;
  created_at: string;
  updated_at: string;
  'organization-memberships'?: OrganizationMembership[];
}

export interface UserProfile {
  id: string;
  email: string;
  /** An address the identity provider holds but has not verified yet; the account keeps `email`. */
  unconfirmed_email?: string;
  name: string;
  username: string;
  bio: string;
  company: string;
  location: string;
  avatar?: string;
  created_at: string;
  updated_at: string;
  /** TFE's `is-site-admin`: the person is a platform administrator of this installation. */
  is_site_admin: boolean;
  /** The administrator is declared by the deployment (`STACKWEAVER_PLATFORM_ADMINS`) and cannot be removed in the UI. */
  platform_admin_declared: boolean;
  /** TFE's `permissions.can-create-organizations`: whether the Organizations page offers creation. */
  can_create_organizations: boolean;
}

/** The editable profile attributes; an omitted one is left as it is, and "" clears it. */
export type UserProfileUpdate = Partial<Pick<UserProfile, 'username' | 'email' | 'name' | 'bio' | 'company' | 'location'>>;

interface UserResource {
  id: string;
  type: string;
  attributes: {
    username: string;
    email: string;
    'unconfirmed-email'?: string;
    name?: string;
    bio?: string;
    company?: string;
    location?: string;
    'avatar-url'?: string;
    'created-at'?: string;
    'updated-at'?: string;
    'is-site-admin'?: boolean;
    'platform-admin-declared'?: boolean;
    permissions?: { 'can-create-organizations'?: boolean };
  };
}

function userProfileFromResource(user: UserResource): UserProfile {
  const a = user.attributes;
  return {
    id: user.id,
    email: a.email ?? '',
    unconfirmed_email: a['unconfirmed-email'] || undefined,
    name: a.name ?? '',
    username: a.username ?? '',
    bio: a.bio ?? '',
    company: a.company ?? '',
    location: a.location ?? '',
    avatar: a['avatar-url'] || undefined,
    created_at: a['created-at'] ?? '',
    updated_at: a['updated-at'] ?? '',
    is_site_admin: a['is-site-admin'] === true,
    platform_admin_declared: a['platform-admin-declared'] === true,
    // An API that does not send the permission predates the setting, so creation stays open.
    can_create_organizations: a.permissions?.['can-create-organizations'] ?? true,
  };
}

// The signed-in person's profile is the `users` resource of the account surface.
export const accountApi = {
  details: async (): Promise<UserProfile> => {
    const response = await apiClient.get<{ data: UserResource }>('/account/details');
    return userProfileFromResource(response.data);
  },
  update: async (attributes: UserProfileUpdate): Promise<UserProfile> => {
    const response = await apiClient.patch<{ data: UserResource }>('/account/update', {
      data: { type: 'users', attributes },
    });
    return userProfileFromResource(response.data);
  },
};

// ---- Platform administration (install-wide, platform administrators only) ----
//
// Every /admin route answers 404 to a caller who is not a platform administrator, TFE's own
// "not an administrator" answer, so a page reads a 404 as "not for you" rather than as missing.

/** TFE pagination meta, as `/admin/users` and `/admin/organizations` answer it. */
export interface AdminPagination {
  'current-page': number;
  'page-size': number;
  'prev-page'?: number | null;
  'next-page'?: number | null;
  'total-pages': number;
  'total-count': number;
}

/** One user of the admin users lookup (TFE `users` resource of `/admin/users`). */
export interface AdminUser {
  id: string;
  username: string;
  email: string;
  name: string;
  avatar_url?: string;
  is_admin: boolean;
  /** Declared by the deployment (`STACKWEAVER_PLATFORM_ADMINS`); revoking it answers 422. */
  platform_admin_declared: boolean;
}

interface AdminUserResource {
  id: string;
  type: string;
  attributes: {
    username?: string;
    email?: string;
    name?: string;
    'avatar-url'?: string;
    'is-admin'?: boolean;
    'platform-admin-declared'?: boolean;
  };
}

function adminUserFromResource(user: AdminUserResource): AdminUser {
  const a = user.attributes ?? {};
  return {
    id: user.id,
    username: a.username ?? '',
    email: a.email ?? '',
    name: a.name ?? '',
    avatar_url: a['avatar-url'] || undefined,
    is_admin: a['is-admin'] === true,
    platform_admin_declared: a['platform-admin-declared'] === true,
  };
}

/**
 * The admin users route is a lookup, not a directory: it answers only `filter[admin]=true`
 * (every administrator) or `q` set to one full email address (that user or nobody). Any other
 * call is a 400, so the client offers exactly those two reads.
 */
export const adminUsersApi = {
  lookupAdmins: async (params?: { page?: number; pageSize?: number }): Promise<{ data: AdminUser[]; pagination?: AdminPagination }> => {
    const query = new URLSearchParams({ 'filter[admin]': 'true' });
    if (params?.page) query.set('page[number]', String(params.page));
    query.set('page[size]', String(Math.min(params?.pageSize ?? 100, 100)));
    const res = await apiClient.get<{ data: AdminUserResource[]; meta?: { pagination?: AdminPagination } }>(`/admin/users?${query.toString()}`);
    return { data: (res.data ?? []).map(adminUserFromResource), pagination: res.meta?.pagination };
  },
  /** The one account with this email address, matched exactly and case-insensitively, or null. */
  lookupByEmail: async (email: string): Promise<AdminUser | null> => {
    const query = new URLSearchParams({ q: email });
    const res = await apiClient.get<{ data: AdminUserResource[] }>(`/admin/users?${query.toString()}`);
    const first = (res.data ?? [])[0];
    return first ? adminUserFromResource(first) : null;
  },
  grantAdmin: async (id: string): Promise<AdminUser> => {
    const res = await apiClient.post<{ data: AdminUserResource }>(`/admin/users/${encodeURIComponent(id)}/actions/grant_admin`);
    return adminUserFromResource(res.data);
  },
  revokeAdmin: async (id: string): Promise<AdminUser> => {
    const res = await apiClient.post<{ data: AdminUserResource }>(`/admin/users/${encodeURIComponent(id)}/actions/revoke_admin`);
    return adminUserFromResource(res.data);
  },
};

export interface OrganizationStorageUsage {
  'state-bytes': number;
  'configuration-bytes': number;
  'logs-bytes': number;
  'artifacts-bytes': number;
  'cache-bytes': number;
  'registry-bytes': number;
  'total-bytes': number;
  'measured-at': string | null;
  complete: boolean;
  'unsized-count': number;
  'storage-quota': number | null;
  'storage-quota-level': 'organization' | 'deployment' | 'none';
  'over-quota': boolean;
  'cache-size-limit': number | null;
  'registry-storage-limit': number;
}

type StorageUsageDocument = { data: { attributes: OrganizationStorageUsage } };

function organizationStoragePath(name: string) {
  return `/organizations/${encodeURIComponent(name)}/storage`;
}

export const storageApi = {
  get: async (name: string) => (await apiClient.get<StorageUsageDocument>(organizationStoragePath(name))).data.attributes,
  measure: async (name: string) =>
    (await apiClient.post<StorageUsageDocument>(`${organizationStoragePath(name)}/actions/measure`)).data.attributes,
};

/** One organization of the install-wide organizations listing. */
export interface AdminOrganization {
  /** TFE semantics: the id is the name. */
  name: string;
  external_id?: string;
  notification_email?: string;
  created_at: string;
  member_count: number;
  workspace_count: number;
  registry_storage_limit?: number;
  cache_size_limit?: number;
  storage_quota?: number | null;
  effective_storage_quota?: number | null;
  storage_total_bytes?: number | null;
  storage_incomplete?: boolean;
  storage_over_quota?: boolean;
  hosted_max_concurrent_jobs?: number | null;
  hosted_placement_group?: string;
}

function adminOrganizationFromResource(item: JsonApiResource): AdminOrganization {
  const a = item.attributes ?? {};
  return {
    name: (a['name'] ?? item.id) as string,
    external_id: (a['external-id'] ?? undefined) as string | undefined,
    notification_email: (a['notification-email'] || undefined) as string | undefined,
    created_at: (a['created-at'] ?? '') as string,
    member_count: Number(a['member-count'] ?? 0),
    workspace_count: Number(a['workspace-count'] ?? 0),
    cache_size_limit: typeof a['cache-size-limit'] === 'number' ? a['cache-size-limit'] : undefined,
    hosted_max_concurrent_jobs: typeof a['hosted-max-concurrent-jobs'] === 'number' || a['hosted-max-concurrent-jobs'] === null
      ? a['hosted-max-concurrent-jobs'] : undefined,
    hosted_placement_group: typeof a['hosted-placement-group'] === 'string' ? a['hosted-placement-group'] : undefined,
    ...registryStorageLimitFrom(a['registry-storage-limit']),
    storage_quota: typeof a['storage-quota'] === 'number' || a['storage-quota'] === null ? a['storage-quota'] : undefined,
    effective_storage_quota: typeof a['effective-storage-quota'] === 'number' || a['effective-storage-quota'] === null
      ? a['effective-storage-quota'] : undefined,
    storage_total_bytes: typeof a['storage-total-bytes'] === 'number' || a['storage-total-bytes'] === null
      ? a['storage-total-bytes'] : undefined,
    storage_incomplete: typeof a['storage-incomplete'] === 'boolean' ? a['storage-incomplete'] : undefined,
    storage_over_quota: typeof a['storage-over-quota'] === 'boolean' ? a['storage-over-quota'] : undefined,
  };
}

export interface AdminOrganizationLimits {
  registryStorageLimit?: number;
  cacheSizeLimit?: number;
  storageQuota?: number | null;
  hostedMaxConcurrentJobs?: number | null;
  hostedPlacementGroup?: string;
}

export const adminOrganizationsApi = {
  list: async (params?: { search?: string; page?: number; pageSize?: number }): Promise<{ data: AdminOrganization[]; pagination?: AdminPagination }> => {
    const query = new URLSearchParams();
    if (params?.search) query.set('q', params.search);
    if (params?.page) query.set('page[number]', String(params.page));
    if (params?.pageSize) query.set('page[size]', String(params.pageSize));
    const qs = query.toString();
    const res = await apiClient.get<{ data: JsonApiResource[]; meta?: { pagination?: AdminPagination } }>(`/admin/organizations${qs ? '?' + qs : ''}`);
    return { data: (res.data ?? []).map(adminOrganizationFromResource), pagination: res.meta?.pagination };
  },
  get: async (name: string): Promise<AdminOrganization> => {
    const res = await apiClient.get<{ data: JsonApiResource }>(`/admin/organizations/${encodeURIComponent(name)}`);
    return adminOrganizationFromResource(res.data);
  },
  hostedCapacity: (name: string) => readHostedCapacity(`/admin/organizations/${encodeURIComponent(name)}/hosted-capacity`),
  update: async (name: string, limits: AdminOrganizationLimits): Promise<AdminOrganization> => {
    const res = await apiClient.patch<{ data: JsonApiResource }>(
      `/admin/organizations/${encodeURIComponent(name)}`, {
        data: {
          type: 'organizations',
          attributes: {
            'registry-storage-limit': limits.registryStorageLimit,
            'cache-size-limit': limits.cacheSizeLimit,
            'storage-quota': limits.storageQuota,
            'hosted-max-concurrent-jobs': limits.hostedMaxConcurrentJobs,
            'hosted-placement-group': limits.hostedPlacementGroup,
          },
        },
      },
    );
    return adminOrganizationFromResource(res.data);
  },
};

interface UsageCapacity {
  runs: number;
  jobs: number;
  syncs: number;
  seconds: number;
  minutes: number;
}

export interface UsageSummary {
  month: string;
  organizationName: string;
  memberCount: number;
  hosted: UsageCapacity;
  own: UsageCapacity;
}

interface UsageSummaryResource {
  id: string;
  type: 'usage-summaries';
  attributes: {
    month: string;
    'organization-name': string;
    'member-count': number;
    hosted: UsageCapacity;
    own: UsageCapacity;
  };
}

async function getUsageSummary(path: string, month?: string): Promise<UsageSummary> {
  const query = month ? '?' + new URLSearchParams({ month }).toString() : '';
  const { data: { attributes } } = await apiClient.get<JsonApiResponse<UsageSummaryResource>>(`${path}${query}`);
  return {
    month: attributes.month,
    organizationName: attributes['organization-name'],
    memberCount: attributes['member-count'],
    hosted: attributes.hosted,
    own: attributes.own,
  };
}

export const usageApi = {
  get: (name: string, month?: string) => getUsageSummary(`/organizations/${encodeURIComponent(name)}/usage`, month),
};

interface UsageOrganizationResource {
  id: string;
  type: 'usage-organizations';
  attributes: { 'organization-id': string; name: string };
}

export const adminUsageApi = {
  get: (id: string, month?: string) => getUsageSummary(`/admin/organizations/${encodeURIComponent(id)}/usage`, month),
  organizations: async (name: string) => {
    const query = new URLSearchParams({ q: name });
    const { data } = await apiClient.get<JsonApiResponse<UsageOrganizationResource[]>>(`/admin/usage-organizations?${query}`);
    return data.map(({ id, attributes }) => ({ id, organizationId: attributes['organization-id'], name: attributes.name }));
  },
};

/** Who may create organizations on this installation (`STACKWEAVER_ORGANIZATION_CREATION`). */
export type OrganizationCreationPolicy = 'everyone' | 'platform-admins';

/** The deployment's mirror block, without its secrets (#933, D2). */
export interface DeploymentMirror {
  tofu_releases_url: string;
  tofu_version_index_url: string;
  provider_network_mirror: string;
  galaxy_servers: { name: string; url: string; has_token: boolean }[];
  pip_index_url: string;
  pip_trusted_host: string;
  http_proxy: string;
  https_proxy: string;
  no_proxy: string;
  has_ca_certificates: boolean;
}

/** The deployment-wide runner settings, set in the chart or env files and read-only here (D0). */
export interface DeploymentSettings {
  images_allowed_registries: string[];
  hosted_default_max_concurrent_jobs: number;
  provider_lock_mode_default?: ProviderLockMode;
  run_timeout_default: number;
  /** The largest run timeout any level may set; undefined when the API does not report it. */
  run_timeout_max?: number;
  sync_timeout: number;
  job_log_max_bytes: number;
  cache_size_limit: number;
  storage_quota?: number;
  registry_storage_limit?: number;
  registry_max_concurrent_publishes?: number;
  registry_max_concurrent_publishes_per_organization?: number;
  runner_rate_limit: { rps: number; burst: number };
  job_rate_limit: { rps: number; burst: number };
  mirror: DeploymentMirror | null;
}

export interface PlatformSettings {
  organization_creation: OrganizationCreationPolicy;
  /** The welcome page new people get, or `rotate`; undefined when this API has no welcome page. */
  welcome_variant?: string;
  deployment: DeploymentSettings;
}

function record(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
}

function budget(v: unknown): { rps: number; burst: number } {
  const b = record(v);
  return { rps: Number(b['rps']) || 0, burst: Number(b['burst']) || 0 };
}

function deploymentMirrorFrom(v: unknown): DeploymentMirror | null {
  if (!v || typeof v !== 'object') return null;
  const m = record(v);
  const text = (k: string) => (typeof m[k] === 'string' ? m[k] : '');
  return {
    tofu_releases_url: text('tofu-releases-url'),
    tofu_version_index_url: text('tofu-version-index-url'),
    provider_network_mirror: text('provider-network-mirror'),
    galaxy_servers: (Array.isArray(m['galaxy-servers']) ? (m['galaxy-servers'] as unknown[]) : []).map(g => {
      const r = record(g);
      return { name: typeof r['name'] === 'string' ? r['name'] : '', url: typeof r['url'] === 'string' ? r['url'] : '', has_token: r['has-token'] === true };
    }),
    pip_index_url: text('pip-index-url'),
    pip_trusted_host: text('pip-trusted-host'),
    http_proxy: text('http-proxy'),
    https_proxy: text('https-proxy'),
    no_proxy: text('no-proxy'),
    has_ca_certificates: m['has-ca-certificates'] === true,
  };
}

export function deploymentSettingsFrom(v: unknown): DeploymentSettings {
  const d = record(v);
  return {
    images_allowed_registries: Array.isArray(d['images-allowed-registries']) ? (d['images-allowed-registries'] as unknown[]).map(String) : [],
    hosted_default_max_concurrent_jobs: Number(d['hosted-default-max-concurrent-jobs']) || 0,
    ...(d['provider-lock-mode-default'] !== undefined && { provider_lock_mode_default: providerLockMode(d['provider-lock-mode-default']) }),
    run_timeout_default: Number(d['run-timeout-default']) || 0,
    run_timeout_max: Number(d['run-timeout-max']) || undefined,
    sync_timeout: Number(d['sync-timeout']) || 0,
    job_log_max_bytes: Number(d['job-log-max-bytes']) || 0,
    cache_size_limit: Number(d['cache-size-limit']) || 0,
    storage_quota: typeof d['storage-quota'] === 'number' ? d['storage-quota'] : undefined,
    ...registryStorageLimitFrom(d['registry-storage-limit']),
    registry_max_concurrent_publishes: typeof d['registry-max-concurrent-publishes'] === 'number'
      ? d['registry-max-concurrent-publishes'] : undefined,
    registry_max_concurrent_publishes_per_organization: typeof d['registry-max-concurrent-publishes-per-organization'] === 'number'
      ? d['registry-max-concurrent-publishes-per-organization'] : undefined,
    runner_rate_limit: budget(d['runner-rate-limit']),
    job_rate_limit: budget(d['job-rate-limit']),
    mirror: deploymentMirrorFrom(d['mirror']),
  };
}

/** The deployment's install-wide settings: read-only, readable by every signed-in identity. */
export const platformSettingsApi = {
  get: async (): Promise<PlatformSettings> => {
    const res = await apiClient.get<{ data: { attributes?: Record<string, unknown> } }>('/platform/settings');
    const value = res.data?.attributes?.['organization-creation'];
    const welcome = res.data?.attributes?.['welcome-variant'];
    return {
      organization_creation: value === 'platform-admins' ? 'platform-admins' : 'everyone',
      welcome_variant: typeof welcome === 'string' ? welcome : undefined,
      deployment: deploymentSettingsFrom(res.data?.attributes?.['deployment']),
    };
  },
};

export interface Session {
  id: string;
  user_agent: string;
  ip_address?: string;
  creation_date: string;
  expiration_date: string;
  factors: string[];
  is_current?: boolean;
}

export interface ApiKey {
  id: string;
  name: string;
  key_prefix: string;
  scopes?: string[];
  organization_id?: string;
  project_id?: string;
  expires_at?: string;
  last_used_at?: string;
  created_at: string;
}

export interface CreateApiKeyResponse {
  id: string;
  name: string;
  key: string; // Only shown once during creation
  key_prefix: string;
  scopes?: string[];
  organization_id?: string;
  project_id?: string;
  expires_at?: string;
  created_at: string;
}

interface SessionResource {
  id: string;
  type: string;
  attributes: {
    'user-agent': string;
    'ip-address'?: string;
    'creation-date': string;
    'expiration-date': string;
    factors: string[] | null;
    'is-current': boolean;
  };
}

interface ApiKeyResource {
  id: string;
  type: string;
  attributes: {
    name: string;
    key?: string;
    'key-prefix': string;
    scopes: string[] | null;
    'expires-at': string | null;
    'last-used-at': string | null;
    'created-at': string;
  };
  relationships?: {
    organization?: { data: JsonApiResourceIdentifier | null };
    project?: { data: JsonApiResourceIdentifier | null };
  };
}

function apiKeyFromResource(key: ApiKeyResource): ApiKey {
  const a = key.attributes;
  return {
    id: key.id,
    name: a.name,
    key_prefix: a['key-prefix'],
    scopes: a.scopes ?? undefined,
    organization_id: key.relationships?.organization?.data?.id,
    project_id: key.relationships?.project?.data?.id,
    expires_at: a['expires-at'] ?? undefined,
    last_used_at: a['last-used-at'] ?? undefined,
    created_at: a['created-at'],
  };
}

// The account settings answer JSON:API documents, take documents on every write, and answer
// 204 to a delete; the API key create carries the plaintext key as an attribute, once.
export const settingsApi = {
  changePassword: async (currentPassword: string, newPassword: string): Promise<void> => {
    await apiClient.post<void>('/settings/password', {
      data: {
        type: 'users',
        attributes: { 'current-password': currentPassword, 'new-password': newPassword },
      },
    });
  },
  listSessions: async (): Promise<Session[]> => {
    const response = await apiClient.get<{ data: SessionResource[] }>('/settings/sessions');
    return (response.data || []).map((s) => ({
      id: s.id,
      user_agent: s.attributes['user-agent'],
      ip_address: s.attributes['ip-address'] || undefined,
      creation_date: s.attributes['creation-date'],
      expiration_date: s.attributes['expiration-date'],
      factors: s.attributes.factors ?? [],
      is_current: s.attributes['is-current'],
    }));
  },
  revokeSession: async (sessionId: string): Promise<void> => {
    await apiClient.delete<void>(`/settings/sessions/${sessionId}`);
  },
  // API Keys
  listApiKeys: async (): Promise<ApiKey[]> => {
    const response = await apiClient.get<{ data: ApiKeyResource[] }>('/settings/api-keys');
    return (response.data || []).map(apiKeyFromResource);
  },
  createApiKey: async (data: { name: string; scopes?: string[]; expires_at?: string }): Promise<CreateApiKeyResponse> => {
    const attributes: Record<string, unknown> = { name: data.name };
    if (data.scopes) attributes.scopes = data.scopes;
    if (data.expires_at) attributes['expires-at'] = data.expires_at;
    const response = await apiClient.post<{ data: ApiKeyResource }>('/settings/api-keys', {
      data: { type: 'api-keys', attributes },
    });
    return { ...apiKeyFromResource(response.data), key: response.data.attributes.key ?? '' };
  },
  deleteApiKey: async (id: string): Promise<void> => {
    await apiClient.delete<void>(`/settings/api-keys/${id}`);
  },
};

// Personal (user-bound) tokens - the `terraform login` / personal access
// token. These are minted at /api/v2/tokens (kind="user"): they act as the
// user across all of their organization memberships and carry no scopes. This
// is a deliberately separate surface from the scoped, org-bound API keys above.
export interface UserToken {
  id: string;
  description: string;
  last_used_at?: string;
  expires_at?: string;
  created_at: string;
  /** The token carries the `platform:admin` scope and may call the install-wide admin API. */
  platform_admin: boolean;
}

export interface CreateUserTokenResponse {
  id: string;
  token: string; // Only shown once during creation
  description: string;
  expires_at?: string;
  created_at: string;
  platform_admin: boolean;
}

interface UserTokenResource {
  id: string;
  type: string;
  attributes: {
    token?: string;
    description: string;
    last_used_at?: string;
    expires_at?: string;
    created_at: string;
    platform_admin?: boolean;
  };
}

export const tokensApi = {
  list: async (): Promise<UserToken[]> => {
    const response = await apiClient.get<{ data: UserTokenResource[] }>('/tokens');
    return (response.data || []).map((t) => ({
      id: t.id,
      description: t.attributes.description,
      last_used_at: t.attributes.last_used_at,
      expires_at: t.attributes.expires_at,
      created_at: t.attributes.created_at,
      platform_admin: t.attributes.platform_admin === true,
    }));
  },
  // `platform_admin: true` asks for a `platform:admin` token; the API refuses it (403) to anyone
  // who is not a platform administrator.
  create: async (data: { description: string; expires_at?: string; platform_admin?: boolean }): Promise<CreateUserTokenResponse> => {
    // A `tokens` document; the attributes keep the snake_case the resource answers with.
    const response = await apiClient.post<{ data: UserTokenResource }>('/tokens', { data: { type: 'tokens', attributes: data } });
    return {
      id: response.data.id,
      token: response.data.attributes.token ?? '',
      description: response.data.attributes.description,
      expires_at: response.data.attributes.expires_at,
      created_at: response.data.attributes.created_at,
      platform_admin: response.data.attributes.platform_admin === true,
    };
  },
  delete: (id: string) => apiClient.delete<void>(`/tokens/${id}`),
};

// Activity Types
export interface Activity {
  id: string;
  type: string;
  attributes: {
    action: string;
    resource_type: string;
    resource_id?: string;
    details?: Record<string, unknown>;
    user_id?: string;
    actor_type?: string;
    /** Who acted, left out when the caller may not see it. */
    actor_name?: string;
    actor_email?: string;
    actor_former_member?: boolean;
    organization_id?: string;
    project_id?: string;
    workspace_id?: string;
    created_at: string;
  };
}

export const activitiesApi = {
  // Pages by page[number] and page[size] as every collection does, and answers the standard
  // pagination block with a real total-count and next-page.
  list: (params?: {
    page?: number;
    pageSize?: number;
    user_id?: string;
    organization_id?: string;
    workspace_id?: string;
    action?: string;
    resource_type?: string;
  }) => {
    const queryParams = new URLSearchParams();
    if (params?.page) queryParams.append('page[number]', params.page.toString());
    if (params?.pageSize) queryParams.append('page[size]', params.pageSize.toString());
    if (params?.user_id) queryParams.append('user_id', params.user_id);
    if (params?.organization_id) queryParams.append('organization_id', params.organization_id);
    if (params?.workspace_id) queryParams.append('workspace_id', params.workspace_id);
    if (params?.action) queryParams.append('action', params.action);
    if (params?.resource_type) queryParams.append('resource_type', params.resource_type);
    
    const query = queryParams.toString();
    return apiClient.get<{ data: Activity[]; meta?: JsonApiListResponse['meta'] }>(
      `/activities${query ? `?${query}` : ''}`
    );
  },
  getRecent: (params?: { limit?: number; organization_id?: string }) => {
    const queryParams = new URLSearchParams();
    if (params?.limit) queryParams.append('limit', params.limit.toString());
    if (params?.organization_id) queryParams.append('organization_id', params.organization_id);
    
    const query = queryParams.toString();
    return apiClient.get<{ data: Activity[] }>(`/activities/recent${query ? `?${query}` : ''}`);
  },
};

// Dashboard Types
//
// The dashboard is the one cross-organization surface in the API: it answers for every organization
// the caller belongs to at once, because its job is to say *which* organization needs them. Every
// count within an organization is organization-wide - runs and jobs included. They used to be
// filtered to the requesting user while the resource counts were not, which made "active
// operations" and "workspaces" mean different populations on the same card.
export interface DashboardOrgStats {
  id: string;
  name: string;
  description?: string;
  projects: number;
  terraform_workspaces: number;
  ansible_playbooks: number;
  active_terraform_runs: number;
  /** Runs created but not yet picked up by a runner. */
  pending_terraform_runs: number;
  /** Plan-and-apply and destroy runs parked at the confirm step, waiting for a person. */
  awaiting_approval: number;
  /** Ansible's equivalent: workflow approval nodes holding a workflow open until someone decides. */
  pending_workflow_approvals: number;
  /** Workspaces whose most recent run errored and that have not run since, however long ago. */
  errored_workspaces: number;
  /** The Ansible analogue: job templates whose most recent job failed. Ad-hoc jobs excluded. */
  errored_job_templates: number;
  /** Inventories whose most recent sync failed, so a job would target stale hosts. */
  failed_inventory_syncs: number;
  /** Failures inside `recent_failure_window_days`, per platform - the two lead to different pages. */
  recent_run_failures: number;
  recent_job_failures: number;
  active_ansible_jobs: number;
  completed_terraform_runs_this_month: number;
  completed_ansible_jobs_this_month: number;
  /**
   * Admin-only signals, absent rather than zero when the caller may not see them - a hard zero
   * would read as "nothing wrong" to a member who is simply not allowed to know.
   */
  open_change_requests?: number;
  runners_total?: number;
  runners_offline?: number;
}

export interface DashboardStats {
  projects: number;
  terraform_workspaces: number;
  ansible_playbooks: number;
  active_terraform_runs: number;
  pending_terraform_runs: number;
  awaiting_approval: number;
  pending_workflow_approvals: number;
  errored_workspaces: number;
  errored_job_templates: number;
  failed_inventory_syncs: number;
  recent_run_failures: number;
  recent_job_failures: number;
  active_ansible_jobs: number;
  completed_terraform_runs_this_month: number;
  completed_ansible_jobs_this_month: number;
  recent_failure_window_days: number;
  organizations: DashboardOrgStats[];
}

/** One execution running right now, anywhere the caller can see. */
export interface DashboardOperation {
  id: string;
  platform: 'terraform' | 'ansible';
  organization_id: string;
  organization_name: string;
  name: string; // The workspace's for a run, the job's for a job.
  detail: string;
  status: string;
  started_at: string;
  queued?: boolean; // A confirmed apply that no launcher claimed yet.
}

export interface DashboardOperations {
  executions: DashboardOperation[];
  /** True when more is in flight than the list returns, so the UI can say so. */
  truncated: boolean;
}

// Dashboard API
export const dashboardApi = {
  getStats: () =>
    apiClient.get<JsonApiResponse<JsonApiResource<Partial<DashboardStats>>>>('/dashboard/stats').then(res => {
      // Extract attributes from JSON:API format
      const attributes = (res.data)?.attributes || {};
      return {
        data: attributes as DashboardStats,
      };
    }),

  /** In-flight runs and jobs across every organization the caller belongs to. */
  getOperations: () =>
    apiClient
      .get<JsonApiResponse<JsonApiResource>>('/dashboard/operations')
      .then(res => (res.data?.attributes || {}) as unknown as DashboardOperations),
};

// Usage & Analytics Types
//
// One request backs the whole Usage page. `success_rate` is deliberately nullable across every
// shape below: a period in which nothing has finished has no success rate, and the API says so
// with null rather than inventing a 0% that reads as failure.
export interface AnalyticsOutcome {
  total: number;
  succeeded: number;
  failed: number;
  running: number;
  pending: number;
  canceled: number;
  success_rate: number | null;
  avg_duration_seconds: number;
  p95_duration_seconds: number;
  duration_samples: number;
  previous: {
    total: number;
    succeeded: number;
    failed: number;
    success_rate: number | null;
    avg_duration_seconds: number;
  };
}

export interface AnalyticsDailyPoint {
  date: string;
  runs_succeeded: number;
  runs_failed: number;
  runs_other: number;
  jobs_succeeded: number;
  jobs_failed: number;
  jobs_other: number;
  activity: number;
}

export interface AnalyticsTopWorkspace {
  workspace_id: string;
  workspace_name: string;
  project_name: string;
  run_count: number;
  succeeded: number;
  failed: number;
  success_rate: number | null;
  avg_duration_seconds: number;
}

export interface AnalyticsTopTemplate {
  template_id: string;
  template_name: string;
  job_count: number;
  succeeded: number;
  failed: number;
  success_rate: number | null;
  avg_duration_seconds: number;
}

export interface AnalyticsLabeledCount {
  label: string;
  count: number;
}

export interface AnalyticsFailure {
  id: string;
  platform: 'terraform' | 'ansible';
  name: string;
  detail: string;
  /** Present for Terraform runs only - the run detail route is keyed by workspace. */
  workspace_name?: string;
  failed_at: string;
}

export interface Analytics {
  window: { since: string; until: string; days: number };
  runs: AnalyticsOutcome;
  ansible_jobs: AnalyticsOutcome;
  daily: AnalyticsDailyPoint[];
  top_workspaces: AnalyticsTopWorkspace[];
  top_templates: AnalyticsTopTemplate[];
  activity: {
    total: number;
    by_action: AnalyticsLabeledCount[];
    by_resource_type: AnalyticsLabeledCount[];
  };
  resources: {
    projects: number;
    workspaces: number;
    playbooks: number;
    job_templates: number;
    inventories: number;
  };
  recent_failures: AnalyticsFailure[];
  /**
   * Executions running at this instant, across the whole organization and unbounded by the
   * selected window - the one live figure on an otherwise historical page.
   */
  running_now: { runs: number; jobs: number; total: number };
}

/** One run or job in the drill-down behind a chart bar. */
export interface AnalyticsExecution {
  id: string;
  platform: 'terraform' | 'ansible';
  name: string;
  detail: string;
  status: string;
  outcome: 'succeeded' | 'failed' | 'other';
  /** Terraform only - the run detail route is keyed by workspace. */
  workspace_name?: string;
  created_at: string;
  duration_seconds?: number;
}

export interface AnalyticsExecutions {
  executions: AnalyticsExecution[];
  count: number;
  /** True when the day held more executions than the endpoint returns, so the list is a sample. */
  truncated: boolean;
}

export type AnalyticsOutcomeFilter = 'succeeded' | 'failed' | 'other';

export const analyticsApi = {
  getForOrganization: (orgName: string, since: Date, until: Date) => {
    const params = new URLSearchParams({
      since: since.toISOString(),
      until: until.toISOString(),
    });
    return apiClient
      .get<JsonApiResponse<JsonApiResource>>(
        `/organizations/${encodeURIComponent(orgName)}/analytics?${params.toString()}`
      )
      .then(res => (res.data?.attributes || {}) as unknown as Analytics);
  },

  /** Lists the executions behind one bar of the daily chart. */
  getExecutions: (
    orgName: string,
    opts: { since: Date; until: Date; outcome?: AnalyticsOutcomeFilter; platform?: 'terraform' | 'ansible' }
  ) => {
    const params = new URLSearchParams({
      since: opts.since.toISOString(),
      until: opts.until.toISOString(),
    });
    if (opts.outcome) params.set('outcome', opts.outcome);
    if (opts.platform) params.set('platform', opts.platform);
    return apiClient
      .get<JsonApiResponse<JsonApiResource>>(
        `/organizations/${encodeURIComponent(orgName)}/analytics/executions?${params.toString()}`
      )
      .then(res => (res.data?.attributes || {}) as unknown as AnalyticsExecutions);
  },
};

// Registry Types
export interface Module extends RepositoryIdentity {
  id: string;
  organization_id: string;
  name: string;
  provider: string;
  description?: string;
  source?: string;
  verified: boolean;
  vcs_connection_id?: string;
  vcs_provider?: string;
  vcs_account_name?: string;
  vcs_repository?: string;
  auto_publish_tags: boolean;
  latest_version?: string;
  published_at?: string;
  downloads?: number;
  created_at: string;
  updated_at: string;
}

export interface ModuleVersion {
  id: string;
  module_id: string;
  version: string;
  source?: string;
  readme?: string;
  published_at: string;
  downloads: number;
  tarball_path?: string;
  tarball_size?: number;
  inputs?: Record<string, unknown>;
  outputs?: Record<string, unknown>;
  dependencies?: unknown[];
  resources?: unknown[];
  submodules?: unknown[];
  created_at: string;
  updated_at: string;
}

/**
 * A registry provider, in the shape the go-tfe `registry-providers` surface actually returns.
 *
 * This used to carry `description` and `verified`, which the API has never sent since #446
 * reshaped the resource to the TFE contract. A provider is addressed by the composite
 * (registry_name, namespace, name) - the name alone does not identify one, because the same name
 * can exist under `private` and under `public` with different namespaces.
 */
export interface Provider {
  id: string;
  name: string;
  namespace: string;
  registry_name: 'private' | 'public';
  can_delete: boolean;
  created_at: string;
  updated_at: string;
}

/** Map one `registry-providers` resource onto Provider, translating the kebab-case attributes. */
function toProvider(item: JsonApiResource): Provider {
  const permissions = (item.attributes?.['permissions'] ?? {}) as { 'can-delete'?: boolean };
  return {
    id: item.id,
    name: (item.attributes?.['name'] ?? '') as string,
    namespace: (item.attributes?.['namespace'] ?? '') as string,
    registry_name: item.attributes?.['registry-name'] === 'public' ? 'public' : 'private',
    can_delete: permissions['can-delete'] === true,
    created_at: (item.attributes?.['created-at'] ?? '') as string,
    updated_at: (item.attributes?.['updated-at'] ?? '') as string,
  };
}

export const registryStorageApi = {
  get: async (organizationName: string) => {
    const { data: { attributes } } = await apiClient.get<{ data: { attributes: {
      'used-bytes': number;
      'removing-bytes': number;
      'limit-bytes': number;
      'limit-level': 'organization' | 'deployment';
    } } }>(`/organizations/${encodeURIComponent(organizationName)}/registry/storage`);
    return {
      usedBytes: attributes['used-bytes'],
      removingBytes: attributes['removing-bytes'],
      limitBytes: attributes['limit-bytes'],
      limitLevel: attributes['limit-level'],
    };
  },
};

function providerPath(organizationName: string, registryName: string, namespace: string, providerName: string): string {
  return `/organizations/${encodeURIComponent(organizationName)}/registry-providers/` +
    `${encodeURIComponent(registryName)}/${encodeURIComponent(namespace)}/${encodeURIComponent(providerName)}`;
}

export const registryProvidersApi = {
  listVersions: async (organizationName: string, registryName: string, namespace: string, providerName: string) => {
    const path = providerPath(organizationName, registryName, namespace, providerName) + '/versions';
    const { items } = await fetchAllPages((page, pageSize) =>
      apiClient.get<JsonApiListResponse<JsonApiResource<ProviderVersionAttributes>>>(`${path}?page%5Bnumber%5D=${page}&page%5Bsize%5D=${pageSize}`),
    );
    return items.map(({ id, attributes }) => ({
      id,
      version: String(attributes?.['version'] ?? ''),
      protocols: Array.isArray(attributes?.['protocols'])
        ? attributes['protocols'].filter((value: unknown): value is string => typeof value === 'string')
        : [],
      size_bytes: Number(attributes?.['size-bytes'] ?? 0),
      can_delete: booleanPermissions(attributes?.['permissions'])?.['can-delete'] === true,
      created_at: String(attributes?.['created-at'] ?? ''),
    }));
  },
  deleteVersion: (organizationName: string, registryName: string, namespace: string, providerName: string, version: string) =>
    apiClient.delete(`${providerPath(organizationName, registryName, namespace, providerName)}/versions/${encodeURIComponent(version)}`),
};

const registryKeysClient = new ApiClient(API_BASE_URL.replace(/\/api\/v2\/?$/, '/api/registry/private/v2'));

export const registryGPGKeysApi = {
  list: async (organizationName: string) => {
    const filter = new URLSearchParams({ 'filter[namespace]': organizationName });
    const { data } = await registryKeysClient.get<{ data: JsonApiResource[] }>(`/gpg-keys?${filter}`);
    return data.map(({ id }) => id);
  },
  create: async (organizationName: string, publicKey: string) => {
    const { data } = await registryKeysClient.post<{ data: JsonApiResource }>('/gpg-keys', {
      data: { type: 'gpg-keys', attributes: { namespace: organizationName, 'ascii-armor': publicKey } },
    });
    return data.id;
  },
};

// Registry API functions
function moduleFromResource(resource: { id: string; attributes: Omit<Module, 'id'> & RepositoryIdentityAttributes }): Module {
  return { ...resource.attributes, ...repositoryIdentity(resource.attributes), id: resource.id, organization_id: '' };
}

export const registryApi = {
  // Module Management
  modules: {
    list: (organizationName: string) =>
      readCollection<JsonApiResource & { attributes: Omit<Module, 'id'> & RepositoryIdentityAttributes }>(
        `/organizations/${encodeURIComponent(organizationName)}/registry/modules`
      ).then(({ data }) => data.map(moduleFromResource)),
    get: (organizationName: string, moduleName: string, provider: string) =>
      apiClient.get<{ data: { id: string; type: string; attributes: Omit<Module, 'id'> } }>(
        `/organizations/${encodeURIComponent(organizationName)}/registry/modules/${moduleName}/${provider}`
      ).then(res => moduleFromResource(res.data)),
    getVersions: (organizationName: string, moduleName: string, provider: string) =>
      apiClient.get<{ data: Array<{ id: string; type: string; attributes: Omit<ModuleVersion, 'id'> }> }>(
        `/organizations/${encodeURIComponent(organizationName)}/registry/modules/${moduleName}/${provider}/versions`
      ).then(res => {
        return (res.data || []).map((item: JsonApiResource) => ({
          id: item.id,
          module_id: '',
          ...item.attributes,
        })) as ModuleVersion[];
      }),
    create: (organizationName: string, data: {
      name: string;
      provider: string;
      description?: string;
      vcs_connection_id?: string;
      vcs_repository?: string;
      vcs_repository_id?: string;
      auto_publish_tags?: boolean;
    }) => {
      const { vcs_repository_id, ...attributes } = data;
      return apiClient.post<{ data: { id: string; type: string; attributes: Omit<Module, 'id'> } }>(
        `/organizations/${encodeURIComponent(organizationName)}/registry/modules`,
        { data: { type: 'registry-modules', attributes: { ...attributes, 'vcs-repository-id': vcs_repository_id } } }
      ).then(res => moduleFromResource(res.data));
    },
    update: (organizationName: string, moduleName: string, provider: string, data: {
      vcs_connection_id?: string;
      vcs_repository?: string;
      vcs_repository_id?: string;
      description?: string;
      auto_publish_tags?: boolean;
    }) =>
      apiClient.patch<{ data: { id: string; attributes: Omit<Module, 'id'> & RepositoryIdentityAttributes } }>(
        `/organizations/${encodeURIComponent(organizationName)}/registry/modules/${encodeURIComponent(moduleName)}/${encodeURIComponent(provider)}`,
        { data: { type: 'registry-modules', attributes: {
          vcs_connection_id: data.vcs_connection_id,
          vcs_repository: data.vcs_repository,
          'vcs-repository-id': data.vcs_repository_id,
          description: data.description,
          auto_publish_tags: data.auto_publish_tags,
        } } },
      ).then(res => moduleFromResource(res.data)),
    delete: (organizationName: string, moduleName: string, provider: string) =>
      apiClient.delete(`/organizations/${encodeURIComponent(organizationName)}/registry/modules/${moduleName}/${provider}`),
    deleteVersion: (organizationName: string, moduleName: string, provider: string, version: string) =>
      apiClient.delete(`/organizations/${encodeURIComponent(organizationName)}/registry/modules/${moduleName}/${provider}/versions/${version}`),
    // Answers 204 with no body; resolves once every module of the organization is gone.
    deleteAll: (organizationName: string): Promise<void> =>
      apiClient.delete(`/organizations/${encodeURIComponent(organizationName)}/registry/modules`).then(() => undefined),
    publishVersion: async (organizationName: string, moduleName: string, provider: string, version: string, file: File) => {
      const formData = new FormData();
      formData.append('version', version);
      formData.append('file', file);

      const url = `${API_BASE_URL}/organizations/${encodeURIComponent(organizationName)}/registry/modules/${moduleName}/${provider}/versions`;

      const response = await fetch(url, {
        method: 'POST',
        headers: {
          ...csrfHeaders,
        },
        body: formData,
        credentials: 'include',
      });

      if (!response.ok) {
        const errorData = (await response.json().catch(() => ({}))) as ErrorDocument;
        if (response.status === 401 && isAuthenticationRequired(errorData)) reportAuthenticationRequired();
        throw new Error(errorMessageFrom(errorData, response.status));
      }

      return (await response.json()) as unknown;
    },
  },
  // Provider Management
  providers: {
    // The go-tfe surface is /organizations/:name/registry-providers, not .../registry/providers.
    // #446 moved it there and reshaped the resource; the client was never updated, so every one
    // of these calls 404'd and the Providers page rendered empty (#772).
    list: async (organizationName: string) => {
      const path = `/organizations/${encodeURIComponent(organizationName)}/registry-providers`;
      const { items } = await fetchAllPages((page, pageSize) =>
        apiClient.get<JsonApiListResponse>(`${path}?page%5Bnumber%5D=${page}&page%5Bsize%5D=${pageSize}`),
      );
      return items.map(toProvider);
    },

    // A provider is addressed by the composite (registry_name, namespace, name). The name alone
    // is not unique: the same name can exist under `private` and under `public`.
    get: (organizationName: string, registryName: string, namespace: string, providerName: string) =>
      apiClient.get<{ data: JsonApiResource }>(
        providerPath(organizationName, registryName, namespace, providerName)
      ).then(res => toProvider(res.data)),

    // Body is JSON:API. `namespace` is omitted for private providers - the API namespaces those
    // by the organization and rejects a namespace that disagrees with it.
    create: (organizationName: string, data: { name: string; registryName?: 'private' | 'public'; namespace?: string }) =>
      apiClient.post<{ data: JsonApiResource }>(
        `/organizations/${encodeURIComponent(organizationName)}/registry-providers`,
        {
          data: {
            type: 'registry-providers',
            attributes: {
              name: data.name,
              'registry-name': data.registryName ?? 'private',
              ...(data.namespace ? { namespace: data.namespace } : {}),
            },
          },
        }
      ).then(res => toProvider(res.data)),

    delete: (organizationName: string, registryName: string, namespace: string, providerName: string) =>
      apiClient.delete(
        providerPath(organizationName, registryName, namespace, providerName)
      ),

    publishPlatform: async (
      organizationName: string,
      registryName: string,
      namespace: string,
      providerName: string,
      version: string,
      os: string,
      arch: string,
      file: File,
      metadata: { keyId: string; shasums: File; signature: File; protocols: string },
      onWaiting?: (seconds: number | null) => void,
    ) => {
      const formData = new FormData();
      formData.append('os', os);
      formData.append('arch', arch);
      formData.append('file', file);
      formData.append('key_id', metadata.keyId);
      formData.append('protocols', metadata.protocols);
      formData.append('shasums', metadata.shasums);
      formData.append('shasums_sig', metadata.signature);

      const url = `${API_BASE_URL}${providerPath(organizationName, registryName, namespace, providerName)}` +
        `/versions/${encodeURIComponent(version)}/platforms`;

      // The registry's admission limiter answers before it reads the upload.
      // Allow the same ten retries as the documented publish procedure.
      for (let retries = 0; ; retries++) {
        const response = await fetch(url, {
          method: 'POST',
          headers: csrfHeaders,
          body: formData,
          credentials: 'include',
        });
        if (response.ok) return (await response.json()) as unknown;

        const errorData = (await response.json().catch(() => ({}))) as ErrorDocument;
        const retryAfter = response.headers.get('Retry-After')?.trim() ?? '';
        const seconds = /^\d+$/.test(retryAfter) ? Number(retryAfter) : NaN;
        if (response.status === 503 && retries < 10 && seconds * 1000 <= 2_147_483_647) {
          onWaiting?.(seconds);
          await new Promise<void>((resolve) => setTimeout(resolve, seconds * 1000));
          onWaiting?.(null);
          continue;
        }
        if (response.status === 401 && isAuthenticationRequired(errorData)) reportAuthenticationRequired();
        const field: unknown = errorData.meta?.field;
        throw Object.assign(new Error(errorMessageFrom(errorData, response.status)), {
          status: response.status,
          field: typeof field === 'string' ? field : undefined,
        });
      }
    },
  },
};

const organizationInvitationsPath = '/account/organization-invitations';

export const organizationInvitationsApi = {
  async list() {
    try {
      const { items } = await fetchAllPages((page, size) =>
        apiClient.get<JsonApiListResponse<JsonApiResource<OrganizationInvitationAttributes>>>(
          `${organizationInvitationsPath}?page[number]=${page}&page[size]=${size}`,
        ),
      );
      return items.map(({ id, attributes }) => ({
        id,
        organizationName: String(attributes?.['organization-name'] ?? ''),
        createdAt: String(attributes?.['created-at'] ?? ''),
      }));
    } catch (error: unknown) {
      // Older API deployments have no invitation routes.
      if (error instanceof Error && 'status' in error && error.status === 404) return [];
      throw error;
    }
  },
  accept: (id: string) => apiClient.post(`${organizationInvitationsPath}/${encodeURIComponent(id)}/actions/accept`),
  decline: (id: string) => apiClient.post(`${organizationInvitationsPath}/${encodeURIComponent(id)}/actions/decline`),
};

// Organization Memberships API (TFE-compatible)
export const organizationMembershipsApi = {
  list: (organizationName: string) =>
    readCollection<JsonApiResource<OrganizationMembershipAttributes>>(`/organizations/${encodeURIComponent(organizationName)}/organization-memberships`).then(res => {
      // Parse JSON:API format - match user data from included array
      const userMap = new Map<string, JsonApiResource<UserAttributes>>();
      if (res.included) {
        res.included.forEach(item => {
          if (item.type === 'users') {
            userMap.set(item.id, item);
          }
        });
      }

      // Build team map from included array
      const teamMap = new Map<string, JsonApiResource<TeamAttributes>>();
      if (res.included) {
        res.included.forEach(item => {
          if (item.type === 'teams') {
            teamMap.set(item.id, item);
          }
        });
      }

      return {
        data: (res.data || []).map(item => {
          const userRel = getRelationship(item, 'user');
          const user = userRel?.id ? userMap.get(userRel.id) : undefined;
          
          // Parse teams from relationships using getRelationships helper
          const teamsRel = getRelationships(item, 'teams');
          const teams: Array<{ id: string; name: string; description?: string; visibility?: string }> = [];
          teamsRel.forEach((teamRef: JsonApiResourceIdentifier) => {
            const team = teamMap.get(teamRef.id);
            if (team) {
              teams.push({
                id: team.id,
                name: team.attributes?.name || '',
                description: team.attributes?.description,
                visibility: team.attributes?.visibility,
              });
            }
          });
          
          return {
            id: item.id,
            organization_id: getRelationship(item, 'organization')?.id || '',
            user_id: getRelationship(item, 'user')?.id || '',
            role: item.attributes?.role || 'viewer',
            status: (item.attributes?.status as 'active' | 'invited') || 'active',
            created_at: item.attributes?.['created-at'] || '',
            updated_at: item.attributes?.['updated-at'] || '',
            user: user ? {
              id: user.id,
              email: user.attributes?.email || '',
              name: user.attributes?.name || '',
            } : undefined,
            teams: teams.length > 0 ? teams : undefined,
          };
        }),
        meta: res.meta,
      };
    }),
  create: (organizationName: string, data: { email: string; role?: 'admin' | 'member' | 'viewer' }) =>
    apiClient.post<{ data: JsonApiResource<OrganizationMembershipAttributes> }>(`/organizations/${encodeURIComponent(organizationName)}/organization-memberships`, {
      data: {
        type: 'organization-memberships',
        attributes: {
          email: data.email,
          // Role is deprecated - backend ignores it, permissions come from team memberships
          ...(data.role && { role: data.role }),
        },
      },
    }).then(res => {
      const item = res.data;
      return {
        id: item.id,
        organization_id: getRelationship(item, 'organization')?.id || '',
        user_id: getRelationship(item, 'user')?.id || '',
        role: item.attributes?.role || 'viewer',
        created_at: item.attributes?.['created-at'] || '',
        updated_at: item.attributes?.['updated-at'] || '',
      };
    }),
  get: (id: string) =>
    apiClient.get<{ data: JsonApiResource<OrganizationMembershipAttributes>; included?: JsonApiResource[] }>(`/organization-memberships/${id}`).then(res => {
      const item = res.data;
      // Parse user from included array if present
      const userRel = getRelationship(item, 'user');
      let user: { id: string; email: string; name?: string } | undefined;
      if (userRel?.id && res.included) {
        const userResource = res.included.find((inc): inc is JsonApiResource<UserAttributes> => inc.type === 'users' && inc.id === userRel.id);
        if (userResource) {
          user = {
            id: userResource.id,
            email: userResource.attributes?.email || '',
            name: userResource.attributes?.name,
          };
        }
      }
      
      return {
        id: item.id,
        organization_id: getRelationship(item, 'organization')?.id || '',
        user_id: getRelationship(item, 'user')?.id || '',
        role: item.attributes?.role || 'viewer',
        status: (item.attributes?.status as 'active' | 'invited') || 'active',
        created_at: item.attributes?.['created-at'] || '',
        updated_at: item.attributes?.['updated-at'] || '',
        user,
      };
    }),
  update: (id: string, data: { role: 'admin' | 'member' | 'viewer' }) =>
    apiClient.patch<{ data: JsonApiResource<OrganizationMembershipAttributes>; included?: JsonApiResource[] }>(`/organization-memberships/${id}`, {
      data: {
        type: 'organization-memberships',
        id: id,
        attributes: {
          role: data.role,
        },
      },
    }).then(res => {
      const item = res.data;
      const userRel = getRelationship(item, 'user');
      let user: { id: string; email: string; name?: string } | undefined;
      if (userRel?.id && res.included) {
        const userResource = res.included.find((inc): inc is JsonApiResource<UserAttributes> => inc.type === 'users' && inc.id === userRel.id);
        if (userResource) {
          user = {
            id: userResource.id,
            email: userResource.attributes?.email || '',
            name: userResource.attributes?.name,
          };
        }
      }
      return {
        id: item.id,
        organization_id: getRelationship(item, 'organization')?.id || '',
        user_id: getRelationship(item, 'user')?.id || '',
        role: item.attributes?.role || 'viewer',
        status: (item.attributes?.status as 'active' | 'invited') || 'active',
        created_at: item.attributes?.['created-at'] || '',
        updated_at: item.attributes?.['updated-at'] || '',
        user,
      };
    }),
  delete: (id: string) => apiClient.delete(`/organization-memberships/${id}`),
};

// ssoProviderOf copies a team resource's sso-provider-id only when the response carries the key, so
// an absent key stays absent and a present null stays null.
function ssoProviderOf(item: JsonApiResource): { 'sso-provider-id'?: string | null } {
  const attributes: Record<string, unknown> = item.attributes ?? {};
  if (!('sso-provider-id' in attributes)) return {};
  const value = attributes['sso-provider-id'];
  return { 'sso-provider-id': typeof value === 'string' ? value : null };
}

export interface TeamUser {
  id: string;
  email: string;
  name: string;
}

// The flat form of a team's organization memberships, with each user taken from the included resources.
function teamMembershipsFromJsonApi(
  memberships: JsonApiResource<OrganizationMembershipAttributes>[],
  included: JsonApiResource<UserAttributes>[],
): OrganizationMembership[] {
  const users = new Map(included.map(item => [item.id, item]));
  return memberships.map(item => {
    const userId = getRelationship(item, 'user')?.id || '';
    const user = users.get(userId);
    return {
      id: item.id,
      organization_id: getRelationship(item, 'organization')?.id || '',
      user_id: userId,
      role: item.attributes?.role || 'viewer',
      created_at: item.attributes?.['created-at'] || '',
      updated_at: item.attributes?.['updated-at'] || '',
      user: user ? {
        id: user.id,
        email: user.attributes?.email || '',
        name: user.attributes?.name || '',
      } : undefined,
    };
  });
}

// Teams API (TFE-compatible)
export const teamsApi = {
  list: (organizationName: string, options?: { q?: string; page?: number; pageSize?: number }) => {
    const params = new URLSearchParams();
    if (options?.q) params.set('q', options.q);
    if (options?.page !== undefined) params.set('page[number]', String(options.page));
    if (options?.pageSize !== undefined) params.set('page[size]', String(options.pageSize));
    const path = `/organizations/${encodeURIComponent(organizationName)}/teams`;
    const list = options?.page !== undefined || options?.pageSize !== undefined
      ? apiClient.get<JsonApiListResponse<JsonApiResource<TeamAttributes>>>(`${path}?${params}`)
      : readCollection<JsonApiResource<TeamAttributes>>(path, params);
    return list.then(res => {
      // Parse JSON:API format to flat Team objects
      return {
        data: (res.data || []).map((item: JsonApiResource<TeamAttributes>) => {
          const team: Team = {
            id: item.id,
            organization_id: getRelationship(item, 'organization')?.id || '',
            name: item.attributes?.name || '',
            visibility: item.attributes?.visibility || 'secret',
            'allow-member-token-management': item.attributes?.['allow-member-token-management'],
            'sso-team-id': item.attributes?.['sso-team-id'],
            ...ssoProviderOf(item),
            'organization-access': item.attributes?.['organization-access'],
            'users-count': item.attributes?.['users-count'],
            permissions: item.attributes?.permissions,
            created_at: item.attributes?.['created-at'] || '',
            updated_at: item.attributes?.['updated-at'] || '',
          };
          return team;
        }),
        meta: res.meta,
      };
    });
  },
  get: (id: string, includeMembers?: boolean) => {
    const include = includeMembers ? '?include=organization-memberships' : '';
    return apiClient.get<{ data: JsonApiResource<TeamAttributes>; included?: JsonApiResource[] }>(`/teams/${id}${include}`).then(res => {
      const item = res.data;
      const team: Team = {
        id: item.id,
        organization_id: getRelationship(item, 'organization')?.id || '',
        name: item.attributes?.name || '',
        visibility: item.attributes?.visibility || 'secret',
        'allow-member-token-management': item.attributes?.['allow-member-token-management'],
        'sso-team-id': item.attributes?.['sso-team-id'],
        ...ssoProviderOf(item),
        'organization-access': item.attributes?.['organization-access'],
        'users-count': item.attributes?.['users-count'],
        permissions: item.attributes?.permissions,
        created_at: item.attributes?.['created-at'] || '',
        updated_at: item.attributes?.['updated-at'] || '',
      };

      // Parse included organization memberships if present
      if (includeMembers && res.included) {
        // Build user map from included array
        const userMap = new Map<string, JsonApiResource<UserAttributes>>();
        res.included.forEach(inc => {
          if (inc.type === 'users') {
            userMap.set(inc.id, inc);
          }
        });

        team['organization-memberships'] = res.included
          .filter((inc): inc is JsonApiResource<OrganizationMembershipAttributes> => inc.type === 'organization-memberships')
          .map(inc => {
            const userRel = getRelationship(inc, 'user');
            const user = userRel?.id ? userMap.get(userRel.id) : undefined;
            
            return {
              id: inc.id,
              organization_id: getRelationship(inc, 'organization')?.id || '',
              user_id: getRelationship(inc, 'user')?.id || '',
              role: inc.attributes?.role || 'viewer',
              created_at: inc.attributes?.['created-at'] || '',
              updated_at: inc.attributes?.['updated-at'] || '',
              user: user ? {
                id: user.id,
                email: user.attributes?.email || '',
                name: user.attributes?.name || '',
              } : undefined,
            };
          });
      }

      return team;
    });
  },
  create: (organizationName: string, data: {
    name: string;
    visibility?: 'organization' | 'secret';
    'allow-member-token-management'?: boolean;
    'sso-team-id'?: string | null;
    'sso-provider-id'?: string;
    'organization-access'?: Record<string, boolean>;
  }) =>
    apiClient.post<{ data: JsonApiResource<TeamAttributes> }>(`/organizations/${encodeURIComponent(organizationName)}/teams`, {
      data: {
        type: 'teams',
        attributes: {
          name: data.name,
          visibility: data.visibility || 'secret',
          ...(data['allow-member-token-management'] !== undefined && { 'allow-member-token-management': data['allow-member-token-management'] }),
          ...(data['sso-team-id'] !== undefined && { 'sso-team-id': data['sso-team-id'] }),
          ...(data['sso-provider-id'] !== undefined && { 'sso-provider-id': data['sso-provider-id'] }),
          ...(data['organization-access'] !== undefined && { 'organization-access': data['organization-access'] }),
        },
      },
    }).then(res => {
      const item = res.data;
      return {
        id: item.id,
        organization_id: getRelationship(item, 'organization')?.id || '',
        name: item.attributes?.name || '',
        visibility: item.attributes?.visibility || 'secret',
        'allow-member-token-management': item.attributes?.['allow-member-token-management'],
        'sso-team-id': item.attributes?.['sso-team-id'],
        ...ssoProviderOf(item),
        'organization-access': item.attributes?.['organization-access'],
        created_at: item.attributes?.['created-at'] || '',
        updated_at: item.attributes?.['updated-at'] || '',
      };
    }),
  update: (id: string, data: {
    name?: string;
    visibility?: 'organization' | 'secret';
    'allow-member-token-management'?: boolean;
    'sso-team-id'?: string | null;
    'sso-provider-id'?: string;
    'organization-access'?: Record<string, boolean>;
  }) =>
    apiClient.patch<{ data: JsonApiResource<TeamAttributes> }>(`/teams/${id}`, {
      data: {
        type: 'teams',
        id: id,
        attributes: {
          ...(data.name !== undefined && { name: data.name }),
          ...(data.visibility !== undefined && { visibility: data.visibility }),
          ...(data['allow-member-token-management'] !== undefined && { 'allow-member-token-management': data['allow-member-token-management'] }),
          ...(data['sso-team-id'] !== undefined && { 'sso-team-id': data['sso-team-id'] }),
          ...(data['sso-provider-id'] !== undefined && { 'sso-provider-id': data['sso-provider-id'] }),
          ...(data['organization-access'] !== undefined && { 'organization-access': data['organization-access'] }),
        },
      },
    }).then(res => {
      const item = res.data;
      return {
        id: item.id,
        organization_id: getRelationship(item, 'organization')?.id || '',
        name: item.attributes?.name || '',
        visibility: item.attributes?.visibility || 'secret',
        'allow-member-token-management': item.attributes?.['allow-member-token-management'],
        'sso-team-id': item.attributes?.['sso-team-id'],
        ...ssoProviderOf(item),
        'organization-access': item.attributes?.['organization-access'],
        created_at: item.attributes?.['created-at'] || '',
        updated_at: item.attributes?.['updated-at'] || '',
      };
    }),
  delete: (id: string) => apiClient.delete(`/teams/${id}`),
  // Everyone in the team. A member without an organization membership comes separately, because
  // the membership relationship cannot name them.
  listMembers: (teamId: string) =>
    apiClient.get<{ data: JsonApiResource; included?: JsonApiResource[] }>(`/teams/${teamId}?include=users,organization-memberships`).then(res => {
      const included = res.included ?? [];
      const users: JsonApiResource<UserAttributes>[] = included.filter(item => item.type === 'users');
      const memberships: JsonApiResource<OrganizationMembershipAttributes>[] = included.filter(item => item.type === 'organization-memberships');
      const data = teamMembershipsFromJsonApi(memberships, users);
      const listed = new Set(data.map(membership => membership.user_id));
      const withoutMembership: TeamUser[] = users
        .filter(item => !listed.has(item.id))
        .map(item => ({ id: item.id, email: item.attributes?.email || '', name: item.attributes?.name || '' }));
      return { data, withoutMembership };
    }),
  addOrganizationMemberships: (teamId: string, membershipIds: string[]) =>
    apiClient.post(`/teams/${teamId}/relationships/organization-memberships`, {
      data: membershipIds.map(id => ({ type: 'organization-memberships', id })),
    }),
  removeOrganizationMemberships: (teamId: string, membershipIds: string[]) =>
    apiClient.delete(`/teams/${teamId}/relationships/organization-memberships`, {
      data: membershipIds.map(id => ({ type: 'organization-memberships', id })),
    }),
  // The API names a user by their address (TFE: their username). It also reaches a member without an
  // organization membership.
  removeUsers: (teamId: string, emails: string[]) =>
    apiClient.delete(`/teams/${teamId}/relationships/users`, {
      data: emails.map(id => ({ type: 'users', id })),
    }),

  // Team authentication token (tfe_team_token): one per team, the legacy descriptionless path.
  // getToken resolves to null when the team has none (404); createToken returns the plaintext once.
  getToken: (teamId: string): Promise<TeamToken | null> =>
    apiClient.get<{ data: JsonApiResource }>(`/teams/${teamId}/authentication-token`)
      .then(res => teamTokenFromJsonApi(res.data))
      .catch((err: unknown) => {
        if ((err as { status?: number }).status === 404) return null;
        throw err;
      }),
  createToken: (teamId: string) =>
    apiClient.post<{ data: JsonApiResource }>(`/teams/${teamId}/authentication-token`, {})
      .then(res => teamTokenFromJsonApi(res.data)),
  deleteToken: (teamId: string) =>
    apiClient.delete(`/teams/${teamId}/authentication-token`),
};

export interface TeamToken {
  id: string;
  token?: string; // only present right after creation
  created_at?: string;
  last_used_at?: string;
  expired_at?: string;
}

function teamTokenFromJsonApi(item: JsonApiResource): TeamToken {
  const a: TokenAttributes = item.attributes || {};
  return {
    id: item.id,
    token: a['token'] ? String(a['token']) : undefined,
    created_at: a['created-at'] ? String(a['created-at']) : undefined,
    last_used_at: a['last-used-at'] ? String(a['last-used-at']) : undefined,
    expired_at: a['expired-at'] ? String(a['expired-at']) : undefined,
  };
}

export type TeamAccessScope = 'workspaces' | 'projects';
type SharedAccessLevel = 'admin' | 'read' | 'write' | 'custom';
export type WorkspaceAccessLevel = SharedAccessLevel | 'plan';
export type ProjectAccessLevel = SharedAccessLevel | 'maintain';

export interface WorkspaceAccessPermissions {
  runs: string;
  variables: string;
  'state-versions': string;
  'sentinel-mocks': string;
  'workspace-locking': boolean;
  'run-tasks': boolean;
}

export interface ProjectAccessPermissions {
  'project-access': { settings: string; teams: string; 'variable-sets': string };
  'workspace-access': Omit<WorkspaceAccessPermissions, 'workspace-locking'> & {
    create: boolean;
    locking: boolean;
    move: boolean;
    delete: boolean;
  };
}

type ProjectAccessPatch = {
  [Group in keyof ProjectAccessPermissions]?: Partial<ProjectAccessPermissions[Group]>;
};

export const workspaceAccessDefaults: WorkspaceAccessPermissions = {
  runs: 'read',
  variables: 'none',
  'state-versions': 'none',
  'sentinel-mocks': 'none',
  'workspace-locking': false,
  'run-tasks': false,
};

export const projectAccessDefaults: ProjectAccessPermissions = {
  'project-access': { settings: 'read', teams: 'none', 'variable-sets': 'none' },
  'workspace-access': {
    runs: 'read', variables: 'none', 'state-versions': 'none', 'sentinel-mocks': 'none',
    create: false, locking: false, move: false, delete: false, 'run-tasks': false,
  },
};

interface EffectiveTeamAccessAttributes extends Partial<ProjectAccessPermissions> {
  'team-id': string;
  'team-name': string;
  source: 'workspace' | 'project' | 'organization';
  'project-id'?: string;
  'grant-id'?: string;
  access?: WorkspaceAccessLevel | ProjectAccessLevel;
  permissions?: WorkspaceAccessPermissions;
  'organization-access'?: Record<string, boolean>;
}

export interface EffectiveTeamAccess extends EffectiveTeamAccessAttributes {
  id: string;
}

export const teamAccessApi = {
  list: (scope: TeamAccessScope, id: string) =>
    apiClient.get<{ data: { id: string; attributes: EffectiveTeamAccessAttributes }[] }>(
      `/${scope}/${encodeURIComponent(id)}/effective-team-access`,
    ).then(res => res.data.map(item => ({ id: item.id, ...item.attributes }))),
};

// Team Project Access API (TFE-compatible)
export interface TeamProjectAccess {
  id: string;
  team_id: string;
  project_id: string;
  access?: ProjectAccessLevel;
  project_settings?: string;
  project_teams?: string;
  project_variable_sets?: string;
  workspace_runs?: string;
  workspace_sentinel_mocks?: string;
  workspace_state_versions?: string;
  workspace_variables?: string;
  workspace_create?: boolean;
  workspace_locking?: boolean;
  workspace_move?: boolean;
  workspace_delete?: boolean;
  workspace_run_tasks?: boolean;
  created_at: string;
  updated_at: string;
}

export const teamProjectAccessApi = {
  list: (projectId?: string) => {
    const filter = projectId ? `?filter[project][id]=${projectId}` : '';
    return apiClient.get<{ data: JsonApiResource<TeamProjectAccessAttributes>[]; included?: JsonApiResource[] }>(`/team-projects${filter}`).then(res => {
      return {
        data: (res.data || []).map((item: JsonApiResource<TeamProjectAccessAttributes>) => {
          const attrs = item.attributes || {};
          const projectAccess = attrs['project-access'];
          const workspaceAccess = attrs['workspace-access'];
          return {
            id: item.id,
            team_id: getRelationship(item, 'team')?.id || '',
            project_id: getRelationship(item, 'project')?.id || '',
            access: attrs.access,
            project_settings: projectAccess?.settings,
            project_teams: projectAccess?.teams,
            project_variable_sets: projectAccess?.['variable-sets'],
            workspace_runs: workspaceAccess?.runs,
            workspace_sentinel_mocks: workspaceAccess?.['sentinel-mocks'],
            workspace_state_versions: workspaceAccess?.['state-versions'],
            workspace_variables: workspaceAccess?.variables,
            workspace_create: workspaceAccess?.create,
            workspace_locking: workspaceAccess?.locking,
            workspace_move: workspaceAccess?.move,
            workspace_delete: workspaceAccess?.delete,
            workspace_run_tasks: workspaceAccess?.['run-tasks'],
            created_at: attrs['created-at'] || '',
            updated_at: attrs['updated-at'] || '',
          };
        }),
      };
    });
  },
  create: (teamId: string, projectId: string, access: ProjectAccessLevel, customPermissions?: ProjectAccessPatch) =>
    apiClient.post<{ data: JsonApiResource }>(`/team-projects`, {
      data: {
        type: 'team-projects',
        attributes: {
          access,
          ...(access === 'custom' && {
            'project-access': { ...projectAccessDefaults['project-access'], ...customPermissions?.['project-access'] },
            'workspace-access': { ...projectAccessDefaults['workspace-access'], ...customPermissions?.['workspace-access'] },
          }),
        },
        relationships: {
          team: { data: { type: 'teams', id: teamId } },
          project: { data: { type: 'projects', id: projectId } },
        },
      },
    }),
  update: (id: string, access?: ProjectAccessLevel, customPermissions?: ProjectAccessPatch) =>
    apiClient.patch<{ data: JsonApiResource }>(`/team-projects/${encodeURIComponent(id)}`, {
      data: {
        type: 'team-projects',
        id,
        attributes: {
          ...(access !== undefined && { access }),
          ...(customPermissions?.['project-access'] && { 'project-access': customPermissions['project-access'] }),
          ...(customPermissions?.['workspace-access'] && { 'workspace-access': customPermissions['workspace-access'] }),
        },
      },
    }),
  delete: (id: string) => apiClient.delete(`/team-projects/${encodeURIComponent(id)}`),
};

// Team Workspace Access API (TFE-compatible)
export interface TeamWorkspaceAccess {
  id: string;
  team_id: string;
  workspace_id: string;
  access?: WorkspaceAccessLevel;
  runs?: string;
  variables?: string;
  state_versions?: string;
  sentinel_mocks?: string;
  workspace_locking?: boolean;
  run_tasks?: boolean;
  created_at: string;
  updated_at: string;
}

export const teamWorkspaceAccessApi = {
  list: (workspaceId?: string) => {
    const filter = workspaceId ? `?filter[workspace][id]=${workspaceId}` : '';
    return apiClient.get<{ data: JsonApiResource<TeamWorkspaceAccessAttributes>[]; included?: JsonApiResource[] }>(`/team-workspaces${filter}`).then(res => {
      return {
        data: (res.data || []).map((item: JsonApiResource<TeamWorkspaceAccessAttributes>) => {
          const attrs = item.attributes || {};
          const permissions: Partial<WorkspaceAccessPermissions> = attrs.permissions ?? attrs;
          return {
            id: item.id,
            team_id: getRelationship(item, 'team')?.id || '',
            workspace_id: getRelationship(item, 'workspace')?.id || '',
            access: attrs.access,
            runs: permissions.runs,
            variables: permissions.variables,
            state_versions: permissions['state-versions'],
            sentinel_mocks: permissions['sentinel-mocks'],
            workspace_locking: permissions['workspace-locking'],
            run_tasks: permissions['run-tasks'],
            created_at: attrs['created-at'] || '',
            updated_at: attrs['updated-at'] || '',
          };
        }),
      };
    });
  },
  create: (teamId: string, workspaceId: string, access: WorkspaceAccessLevel, permissions?: Partial<WorkspaceAccessPermissions>) =>
    apiClient.post<{ data: JsonApiResource }>(`/team-workspaces`, {
      data: {
        type: 'team-workspaces',
        attributes: {
          access,
          ...(access === 'custom' && { ...workspaceAccessDefaults, ...permissions }),
        },
        relationships: {
          team: { data: { type: 'teams', id: teamId } },
          workspace: { data: { type: 'workspaces', id: workspaceId } },
        },
      },
    }),
  update: (id: string, access?: WorkspaceAccessLevel, permissions?: Partial<WorkspaceAccessPermissions>) =>
    apiClient.patch<{ data: JsonApiResource }>(`/team-workspaces/${encodeURIComponent(id)}`, {
      data: {
        type: 'team-workspaces',
        id,
        attributes: {
          ...(access !== undefined && { access }),
          ...permissions,
        },
      },
    }),
  delete: (id: string) => apiClient.delete(`/team-workspaces/${encodeURIComponent(id)}`),
};

// Effective Permissions API
// Returns the union of all permissions from all teams the authenticated user is a member of
export interface EffectivePermissions {
  // Ansible fine-grained
  'ansible:playbook:read': boolean;
  'ansible:playbook:write': boolean;
  'ansible:inventory:read': boolean;
  'ansible:inventory:write': boolean;
  'ansible:credential:read': boolean;
  'ansible:credential:write': boolean;
  'ansible:job-template:read': boolean;
  'ansible:job-template:write': boolean;
  'ansible:job:read': boolean;
  'ansible:job:execute': boolean;
  'ansible:schedule:read': boolean;
  'ansible:schedule:write': boolean;
  // Org-level
  'org:manage-ansible': boolean;
  'org:read-ansible': boolean;
  'org:manage-projects': boolean;
  'org:read-projects': boolean;
  'org:manage-workspaces': boolean;
  'org:read-workspaces': boolean;
  'org:manage-teams': boolean;
  'org:manage-membership': boolean;
  'org:manage-agent-pools': boolean;
  [key: string]: boolean;
}

export const permissionsApi = {
  getEffective: async (orgName: string): Promise<EffectivePermissions> => {
    const response = await apiClient.get<{ data: { attributes: EffectivePermissions } }>(
      `/organizations/${orgName}/effective-permissions`
    );
    return response.data.attributes;
  },
};

/** The tool settings of a workspace; an empty tool means its files run as they are. */
export interface PreparationSettings {
  tool: string;
  directory: string;
  command: string;
  /** The run image of the preparation, or '' for the default of the language. */
  runImageId: string;
  /** What the last preparation ran; empty until one has. */
  resolvedCommand: string;
  resolvedImage: string;
  language: string;
}

export interface PreparationTool {
  id: string;
  name: string;
  /** The tool has no default, so a workspace names its own command and image. */
  needsOwnSettings: boolean;
}

function preparationSettingsFrom(resource: JsonApiResource<PreparationSettingsAttributes>): PreparationSettings {
  const text = (name: keyof PreparationSettingsAttributes) => String(resource.attributes?.[name] ?? '');
  return {
    tool: text('tool'),
    directory: text('directory'),
    command: text('command'),
    runImageId: text('run-image-id'),
    resolvedCommand: text('resolved-command'),
    resolvedImage: text('resolved-image'),
    language: text('language'),
  };
}

/** One preparation of a run: the command that generated its configuration. */
export interface Preparation {
  id: string;
  tool: string;
  command: string;
  image: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'canceled';
  errorMessage: string;
  outputWithheld?: boolean;
  startedAt?: string;
  finishedAt?: string;
}

export const preparationApi = {
  get: (id: string): Promise<Preparation> =>
    apiClient.get<{ data: JsonApiResource<PreparationAttributes> }>(`/preparations/${encodeURIComponent(id)}`).then(res => {
      const text = (name: keyof PreparationAttributes) => String(res.data.attributes?.[name] ?? '');
      return {
        id: res.data.id,
        tool: text('tool'),
        command: text('command'),
        image: text('image'),
        status: text('status') as Preparation['status'],
        errorMessage: text('error-message'),
        outputWithheld: res.data.attributes?.['output-withheld'] === true,
        startedAt: text('started-at') || undefined,
        finishedAt: text('finished-at') || undefined,
      };
    }),
  output: async (id: string): Promise<string> => {
    const response = await fetch(`${API_BASE_URL}/preparations/${encodeURIComponent(id)}/output`, {
      headers: { 'Accept': 'text/plain', ...csrfHeaders },
      credentials: 'include',
    });
    if (!response.ok) throw new Error(`Could not load the preparation log: HTTP ${response.status}`);
    return response.text();
  },
  tools: (): Promise<PreparationTool[]> =>
    apiClient.get<{ data: JsonApiResource<PreparationToolAttributes>[] }>('/preparation-tools').then(res => (res.data ?? []).map(item => ({
      id: item.id,
      name: String(item.attributes?.name ?? item.id),
      needsOwnSettings: item.attributes?.['needs-own-settings'] === true,
    }))),
  settings: (workspaceId: string): Promise<PreparationSettings> =>
    apiClient.get<{ data: JsonApiResource<PreparationSettingsAttributes> }>(`/workspaces/${encodeURIComponent(workspaceId)}/preparation`).then(res => preparationSettingsFrom(res.data)),
  update: (workspaceId: string, changes: Pick<PreparationSettings, 'tool' | 'directory' | 'command' | 'runImageId'>): Promise<PreparationSettings> =>
    apiClient.patch<{ data: JsonApiResource<PreparationSettingsAttributes> }>(`/workspaces/${encodeURIComponent(workspaceId)}/preparation`, {
      data: { type: 'workspace-preparation', id: workspaceId, attributes: {
        tool: changes.tool, directory: changes.directory, command: changes.command, 'run-image-id': changes.runImageId || null,
      } },
    }).then(res => preparationSettingsFrom(res.data)),
};
