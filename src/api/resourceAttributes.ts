// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type {
  AutoApplyPolicy,
  Organization,
  OrganizationMembership,
  RepositoryIdentityAttributes,
  Runner,
  Team,
  TeamProjectAccess,
  TeamWorkspaceAccess,
  WorkspaceAccessPermissions,
} from './client';

// The response fields each reader uses. Optional fields retain the reader's existing fallbacks.
type TimestampAttributes = {
  'created-at'?: string;
  'updated-at'?: string;
};

export type ProjectAttributes = TimestampAttributes & {
  name?: string;
  description?: string;
  permissions?: unknown;
  'default-execution-mode'?: string | null;
  'setting-overwrites'?: Record<string, unknown> | null;
  'tofu-version'?: string | null;
  'provider-lock-mode'?: unknown;
  'run-timeout'?: number | null;
  'tofu-run-image-id'?: string | null;
  'ansible-run-image-id'?: string | null;
  'identity-binding-id'?: string | null;
  'ansible-image-collections'?: unknown;
};

export type OrganizationAttributes = TimestampAttributes & {
  name?: string;
  description?: string;
  'external-id'?: string | null;
  email?: string | null;
  'collaborator-auth-policy'?: Organization['collaborator_auth_policy'] | null;
  'cost-estimation-enabled'?: boolean | null;
  'user-tokens-enabled'?: boolean | null;
  'allow-force-delete-workspaces'?: boolean | null;
  'assessments-enforced'?: boolean | null;
  'speculative-plan-management-enabled'?: boolean | null;
  'aggregated-commit-status-enabled'?: boolean | null;
  'send-passing-statuses-for-untriggered-speculative-plans'?: boolean | null;
  'default-terraform-version'?: string | null;
  'ansible-job-retention-days'?: number | null;
  'deletion-retention-days'?: unknown;
  'ansible-adhoc-modules'?: string | null;
  'default-execution-mode'?: Organization['default_execution_mode'] | null;
  'provider-lock-mode'?: unknown;
  'run-timeout'?: number | null;
  'tofu-run-image-id'?: string | null;
  'ansible-run-image-id'?: string | null;
  'identity-binding-id'?: string | null;
  'allow-stored-vcs-credentials-on-agent-pools'?: boolean;
  'cache-size-limit'?: number | null;
  'registry-storage-limit'?: unknown;
  permissions?: unknown;
};

export type VCSRepositoryAttributes = {
  'repository-id'?: string;
  name?: string;
  'full-name'?: string;
  description?: string | null;
  private?: boolean;
  'default-branch'?: string;
  url?: string;
  'clone-url'?: string;
  'ssh-url'?: string;
};

export type VCSBranchAttributes = {
  'commit-sha'?: string;
  'commit-url'?: string;
  protected?: boolean;
};

export type VariableAttributes = TimestampAttributes & {
  key?: string;
  value?: string;
  description?: string;
  category?: string;
  hcl?: boolean;
  sensitive?: boolean;
};

export type VariableSetAttributes = {
  name?: string;
  description?: string;
  global?: boolean;
  priority?: boolean;
  // The workspace and organization readers still look up these two keys.
  created_at?: string;
  updated_at?: string;
  'updated-at'?: string;
};

export type UserAttributes = { email?: string; name?: string };

export type OrganizationMembershipAttributes = TimestampAttributes & {
  role?: OrganizationMembership['role'];
  status?: OrganizationMembership['status'];
};

export type TeamAttributes = TimestampAttributes & {
  name?: string;
  description?: string;
  visibility?: Team['visibility'];
  'allow-member-token-management'?: boolean;
  'sso-team-id'?: string | null;
  'sso-provider-id'?: string | null;
  'organization-access'?: Record<string, boolean>;
  'users-count'?: number;
  permissions?: Record<string, boolean>;
};

export type TeamProjectAccessAttributes = TimestampAttributes & {
  access?: TeamProjectAccess['access'];
  'project-access'?: { settings?: string; teams?: string; 'variable-sets'?: string } | null;
  'workspace-access'?: {
    runs?: string;
    'sentinel-mocks'?: string;
    'state-versions'?: string;
    variables?: string;
    create?: boolean;
    locking?: boolean;
    move?: boolean;
    delete?: boolean;
    'run-tasks'?: boolean;
  } | null;
};

export type TeamWorkspaceAccessAttributes = TimestampAttributes & Partial<WorkspaceAccessPermissions> & {
  access?: TeamWorkspaceAccess['access'];
  permissions?: Partial<WorkspaceAccessPermissions> | null;
};

export type TokenAttributes = TimestampAttributes & {
  token?: string;
  'last-used-at'?: string;
  'expired-at'?: string;
  description?: string;
};

export type TagAttributes = {
  key?: string;
  value?: string;
  'workspace-count'?: number;
};

export type WorkspaceAttributes = TimestampAttributes & RepositoryIdentityAttributes & {
  name?: string;
  description?: string;
  'vcs-connection-id'?: string;
  'vcs-account-name'?: string;
  'terraform-version'?: string;
  'working-directory'?: string;
  'execution-mode'?: string;
  'agent-pool-name'?: string;
  'locked-at'?: string;
  'locked-reason'?: string;
  'ending-apply'?: unknown;
  'vcs-repo'?: { 'service-provider'?: string; identifier?: string; 'display-identifier'?: string; branch?: string; 'ingress-submodules'?: boolean } | null;
  'auto-queue-runs'?: boolean;
  'auto-apply'?: boolean;
  'auto-apply-policy'?: AutoApplyPolicy;
  'auto-apply-run-trigger'?: boolean;
  'plan-expiry-hours'?: number;
  'allow-destroy-plan'?: boolean;
  'execution-overwritten'?: unknown;
  locked?: boolean;
  permissions?: unknown;
  'force-delete'?: boolean;
  'provider-lock-mode'?: unknown;
  'run-timeout'?: number;
  'run-image-id'?: string | null;
  'identity-binding-id'?: string | null;
  'latest-change-at'?: unknown;
};

export type WorkspaceRunAttributes = TimestampAttributes & {
  status?: string;
  operation?: string;
  'completed-at'?: string;
  'is-destroy'?: boolean;
  'plan-only'?: boolean;
  'has-changes'?: boolean;
};

export type NotificationAttributes = {
  name?: string;
  'destination-type'?: string;
  url?: string;
  'email-addresses'?: unknown;
  enabled?: boolean;
  triggers?: string[];
};

export type ChangeRequestAttributes = TimestampAttributes & {
  subject?: string;
  message?: string;
  'created-by'?: string;
  'workspace-name'?: string;
  'archived-by'?: string | null;
  'archived-at'?: string | null;
  'can-archive'?: boolean;
};

export type HostedCapacityAttributes = {
  'pool-id'?: string;
  'placement-group'?: string;
  'queue-reason'?: string;
  'max-concurrent-jobs'?: number;
  'in-flight'?: number;
  queued?: number;
  'launchers-online'?: number;
};

export type RunnerAttributes = TimestampAttributes & {
  name?: string;
  description?: string;
  'agent-pool-id'?: string;
  'agent-pool-name'?: string;
  hostname?: string;
  'ip-address'?: string;
  'os-type'?: string;
  'os-version'?: string;
  'agent-version'?: string;
  'tofu-version'?: string;
  'ansible-version'?: string;
  'last-heartbeat-at'?: string;
  'registered-at'?: string;
  driver?: string;
  'network-mode'?: string;
  'cache-verification'?: string;
  'drain-requested-at'?: string;
  'runner-type'?: Runner['runner_type'];
  status?: Runner['status'];
  labels?: unknown;
  'available-collections'?: unknown;
  recent_jobs?: unknown;
  'max-concurrent-jobs'?: number;
  'current-jobs'?: number;
  'hosted-strict'?: boolean;
  'local-cache'?: boolean;
  'local-cache-size-limit'?: number;
};

export type AzureOIDCAttributes = {
  'client-id'?: string;
  'subscription-id'?: string;
  'tenant-id'?: string;
};

export type AWSOIDCAttributes = {
  'role-arn'?: string;
};

export type GCPOIDCAttributes = {
  'service-account-email'?: string;
  'project-number'?: string;
  'workload-provider-name'?: string;
};

export type VaultOIDCAttributes = {
  address?: string;
  role?: string;
  namespace?: string;
  'auth-path'?: string;
  'encoded-cacert'?: string;
};

export type ProviderVersionAttributes = TimestampAttributes & {
  version?: string;
  protocols?: unknown;
  'size-bytes'?: number;
  permissions?: unknown;
};

export type OrganizationInvitationAttributes = TimestampAttributes & {
  'organization-name'?: string;
};

export type PreparationSettingsAttributes = {
  tool?: string;
  directory?: string;
  command?: string;
  'run-image-id'?: string;
  'resolved-command'?: string;
  'resolved-image'?: string;
  language?: string;
};

export type PreparationAttributes = {
  tool?: string;
  command?: string;
  image?: string;
  status?: string;
  'error-message'?: string;
  'started-at'?: string;
  'finished-at'?: string;
  'output-withheld'?: boolean;
};

export type PreparationToolAttributes = {
  name?: string;
  'needs-own-settings'?: boolean;
};
