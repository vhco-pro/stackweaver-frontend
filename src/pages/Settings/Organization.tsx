// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { Building2, GitPullRequest, KeyRound, Loader2, Save, ShieldCheck, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { usePermissions } from '@/hooks/usePermissions';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Field, FieldHint } from '@/components/ui/field';
import { Switch } from '@/components/ui/switch';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { organizationsApi, terraformVersionsApi, type Organization } from '@/api/client';
import { compareVersionsDesc } from '@/lib/semver';
import { RecentlyDeleted } from '@/components/settings/RecentlyDeleted';
import { OrgRegistryStorage } from '@/components/settings/OrgRegistryStorage';
import { storageQuery } from '@/lib/storageQueries';
import { OrgRunDefaults } from '@/components/settings/OrgRunDefaults';
import { toast } from '@/lib/toast';

// Settings → Organization: the org-level TFE-compatible settings (tfe_organization). Every toggle
// maps 1:1 onto a kebab-case attribute of PATCH /api/v2/organizations/:name.

/** One boolean policy row: label + description + immediate-PATCH switch. */
function PolicyRow({
  id,
  label,
  description,
  checked,
  disabled,
  onToggle,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onToggle: (value: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-6 py-3">
      <div className="space-y-1">
        <Label htmlFor={id}>{label}</Label>
        <FieldHint>{description}</FieldHint>
      </div>
      <Switch
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(value) => { onToggle(value); }}
        aria-label={label}
      />
    </div>
  );
}

// The Select's value for "no default"; Radix Select does not allow an empty-string item value.
const NO_DEFAULT_VERSION = 'none';

export default function OrganizationSettings() {
  const { orgName } = useParams<{ orgName: string }>();
  const queryClient = useQueryClient();

  const [email, setEmail] = useState('');
  const [authPolicy, setAuthPolicy] = useState<'password' | 'two_factor_mandatory'>('password');
  const [generalDirty, setGeneralDirty] = useState(false);
  const [savingGeneral, setSavingGeneral] = useState(false);
  const [retentionDraft, setRetentionDraft] = useState<string>();
  const [savingRetention, setSavingRetention] = useState(false);
  const [savingFlag, setSavingFlag] = useState<string | null>(null);
  const [lastSyncedKey, setLastSyncedKey] = useState<string | undefined>(undefined);

  const { data: org = null, isLoading, isError, refetch } = useQuery({
    queryKey: ['orgSettings', orgName],
    queryFn: async (): Promise<Organization> => organizationsApi.get(orgName!),
    enabled: !!orgName,
  });

  const storage = useQuery(storageQuery(orgName ?? ''));
  const showLegacyStorage = !storage.data || storage.isError;

  // The API lets only an owner change these settings.
  const { isOrganizationOwner: isOwner, loading: permissionsLoading, canManageProjects, canManageWorkspaces } = usePermissions(orgName);

  // The versions a workspace may run: the open list (enabled versions), without the deprecated
  // ones, newest first, and the installation default the list's meta names (#1069, D4). Any member
  // may read it, so an owner needs no platform access to choose.
  const { data: catalogue } = useQuery({
    queryKey: ['enabledTofuVersions'],
    queryFn: async () => {
      const res = await terraformVersionsApi.listEnabled();
      return {
        versions: (res.data ?? [])
          .filter((v) => v.attributes.enabled && !v.attributes.deprecated)
          .map((v) => v.attributes.version)
          .sort(compareVersionsDesc),
        installationDefault: res.meta?.['installation-default-version'] ?? '',
      };
    },
  });
  const tofuVersions = catalogue?.versions ?? [];
  const installationDefault = catalogue?.installationDefault ?? '';

  // Sync the editable general fields from server data when it changes (adjust-state-during-render).
  const dataKey = org ? `${org.name}:${org.email ?? ''}:${org.collaborator_auth_policy ?? ''}` : 'none';
  if (dataKey !== lastSyncedKey) {
    setLastSyncedKey(dataKey);
    setRetentionDraft(undefined);
    if (org) {
      setEmail(org.email ?? '');
      setAuthPolicy(org.collaborator_auth_policy ?? 'password');
      setGeneralDirty(false);
    }
  }

  const patchOrg = async (attributes: Record<string, unknown>) => {
    await organizationsApi.update(orgName!, {
      data: { type: 'organizations', attributes },
    });
    await refetch();
    // The org list carries the same attributes - keep pickers fresh.
    void queryClient.invalidateQueries({ queryKey: ['organizations'] });
  };

  const handleSaveGeneral = async () => {
    if (!orgName) return;
    setSavingGeneral(true);
    try {
      // Only what this form changed: another owner may have saved the other field since it loaded.
      await patchOrg({
        ...(email !== (org?.email ?? '') && { email }),
        ...(authPolicy !== (org?.collaborator_auth_policy ?? 'password') && { 'collaborator-auth-policy': authPolicy }),
      });
      toast.success('Organization settings saved');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to save organization settings');
    } finally {
      setSavingGeneral(false);
    }
  };

  const saveRetention = async (days: number) => {
    setSavingRetention(true);
    try {
      await patchOrg({ 'deletion-retention-days': days });
      setRetentionDraft(undefined);
      toast.success('Deletion retention saved');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Could not save deletion retention.');
    } finally {
      setSavingRetention(false);
    }
  };

  // Toggle a single boolean attribute; `extra` lets mutually-exclusive pairs flip together.
  const toggleFlag = (attribute: string, value: boolean, extra: Record<string, unknown> = {}) => {
    if (!orgName) return;
    setSavingFlag(attribute);
    void (async () => {
      try {
        await patchOrg({ [attribute]: value, ...extra });
        toast.success('Setting updated');
      } catch (err: unknown) {
        toast.error(err instanceof Error ? err.message : 'Failed to update setting');
      } finally {
        setSavingFlag(null);
      }
    })();
  };

  // Set the version a workspace runs when it names none, or clear it back to the installation
  // default: the API clears on a JSON null and keeps the stored value on "" (#1069, Q4).
  const setDefaultVersion = (version: string) => {
    if (!orgName) return;
    setSavingFlag('default-terraform-version');
    void (async () => {
      try {
        await patchOrg({ 'default-terraform-version': version || null });
        toast.success(version ? `Default OpenTofu version set to ${version}` : 'Default OpenTofu version cleared');
      } catch (err: unknown) {
        toast.error(err instanceof Error ? err.message : 'Failed to update the default OpenTofu version');
      } finally {
        setSavingFlag(null);
      }
    })();
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (isError || !org) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-4">
        <p className="text-muted-foreground">Failed to load organization settings.</p>
        <Button variant="outline" onClick={() => { void refetch(); }}>Retry</Button>
      </div>
    );
  }

  const retention = org.deletion_retention_days;
  const retentionValue = retentionDraft ?? String(retention ?? '');
  const retentionDays = Number(retentionValue);
  const busy = savingFlag !== null;
  const defaultVersion = org.default_terraform_version ?? '';
  // A default that has since been disabled or deprecated stays selectable, so the control shows
  // what is stored rather than a blank.
  const versionOptions =
    defaultVersion && !tofuVersions.includes(defaultVersion) ? [defaultVersion, ...tofuVersions] : tofuVersions;

  return (
    <Page ramp="app">
      <PageHeader
        icon={Building2}
        title="Organization Settings"
        subtitle={<>General settings and policies for {org.name} (TFE-compatible: tfe_organization)</>}
        backTo={{ to: `/app/${orgName}/settings`, label: 'Back to Settings' }}
      />

      {!permissionsLoading && !isOwner && (
        <p className="text-sm text-amber-700 dark:text-amber-300">
          Only organization owners can change these settings.
        </p>
      )}

      <fieldset disabled={!isOwner} className="min-w-0 space-y-6">
      {/* General */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Building2 className="h-5 w-5" />
            General
          </CardTitle>
          <CardDescription>
            The organization's admin contact and authentication policy.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="org-email">Admin email</Label>
              <Input
                id="org-email"
                type="email"
                placeholder="admin@example.com"
                value={email}
                onChange={(e) => { setEmail(e.target.value); setGeneralDirty(true); }}
              />
            </div>
            <Field
              label="Collaborator authentication policy"
              htmlFor="org-auth-policy"
              hint="Stored for TFE compatibility; enforcement arrives with the identity-provider MFA integration."
              hintSize="sm"
            >
              <Select
                value={authPolicy}
                onValueChange={(value) => { setAuthPolicy(value as typeof authPolicy); setGeneralDirty(true); }}
              >
                <SelectTrigger id="org-auth-policy" aria-describedby="org-auth-policy-hint">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="password">Password</SelectItem>
                  <SelectItem value="two_factor_mandatory">Two-factor mandatory</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          </div>
          <div className="flex justify-end">
            <GradientButton
              ramp="app"
              className="w-auto"
              onClick={() => { void handleSaveGeneral(); }}
              disabled={savingGeneral || !generalDirty}
            >
              {savingGeneral ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <Save className="h-4 w-4 mr-2" />
              )}
              Save
            </GradientButton>
          </div>
        </CardContent>
      </Card>

      {/* Workspace policies */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Trash2 className="h-5 w-5" />
            Workspace Policies
          </CardTitle>
          <CardDescription>
            Organization-wide rules every workspace inherits.
          </CardDescription>
        </CardHeader>
        <CardContent className="divide-y">
          <div className="flex flex-wrap items-start justify-between gap-6 py-3">
            <div className="space-y-1">
              <Label htmlFor="default-terraform-version">Default OpenTofu version</Label>
              <FieldHint>
                Used when a workspace and its project set no OpenTofu version. With Installation default, such a
                workspace runs the installation's engine; any other version is downloaded once per organization and
                then served from the organization's cache.
              </FieldHint>
            </div>
            <div className="flex items-center gap-2">
              {savingFlag === 'default-terraform-version' && (
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
              )}
              <Select
                value={defaultVersion || NO_DEFAULT_VERSION}
                onValueChange={(value) => { setDefaultVersion(value === NO_DEFAULT_VERSION ? '' : value); }}
                disabled={busy}
              >
                <SelectTrigger id="default-terraform-version" className="w-48" aria-label="Default OpenTofu version">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_DEFAULT_VERSION}>
                    {installationDefault ? `Installation default (${installationDefault})` : 'Installation default'}
                  </SelectItem>
                  {versionOptions.map((version) => (
                    <SelectItem key={version} value={version}>{version}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <PolicyRow
            id="allow-force-delete"
            label="Allow force-deleting workspaces"
            description="Let workspace admins delete workspaces with resources under management. When off, only organization owners may."
            checked={org.allow_force_delete_workspaces ?? false}
            disabled={busy}
            onToggle={(value) => { toggleFlag('allow-force-delete-workspaces', value); }}
          />
          <PolicyRow
            id="assessments-enforced"
            label="Enforce health assessments"
            description="Run drift detection on every eligible workspace, regardless of each workspace's own assessment setting."
            checked={org.assessments_enforced ?? false}
            disabled={busy}
            onToggle={(value) => { toggleFlag('assessments-enforced', value); }}
          />
          <PolicyRow
            id="cost-estimation"
            label="Cost estimation"
            description="Estimate the cost of planned changes. The estimation engine is under development - this setting is stored for TFE compatibility."
            checked={org.cost_estimation_enabled ?? false}
            disabled={busy}
            onToggle={(value) => { toggleFlag('cost-estimation-enabled', value); }}
          />
        </CardContent>
      </Card>

      {/* The organization's level of the level rule (#933, D0, D15). */}
      {orgName && <OrgRunDefaults key={`run-defaults-${orgName}`} orgName={orgName} org={org} showCacheLimit={showLegacyStorage} />}
      {orgName && org.registry_storage_limit !== undefined && (
        <OrgRegistryStorage key={`registry-storage-${orgName}`} orgName={orgName} limit={org.registry_storage_limit}
          canEdit={isOwner && !permissionsLoading} visible={showLegacyStorage} />
      )}

      {/* Pull request statuses */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <GitPullRequest className="h-5 w-5" />
            Pull Request Behavior
          </CardTitle>
          <CardDescription>
            How speculative (PR) plans and their commit statuses behave across the organization.
          </CardDescription>
        </CardHeader>
        <CardContent className="divide-y">
          <PolicyRow
            id="speculative-plan-management"
            label="Speculative plan management"
            description="Cancel pending speculative plans from outdated commits when a newer commit is pushed to the same branch."
            checked={org.speculative_plan_management_enabled ?? true}
            disabled={busy}
            onToggle={(value) => { toggleFlag('speculative-plan-management-enabled', value); }}
          />
          <PolicyRow
            id="aggregated-commit-status"
            label="Aggregated status checks"
            description="Post one rolled-up commit status per PR instead of one per workspace - useful for monorepos. Mutually exclusive with passing statuses for untriggered plans."
            checked={org.aggregated_commit_status_enabled ?? false}
            disabled={busy}
            onToggle={(value) => {
              // Mutually exclusive with send-passing (TFE rule) - flip the other off in the same PATCH.
              toggleFlag('aggregated-commit-status-enabled', value,
                value ? { 'send-passing-statuses-for-untriggered-speculative-plans': false } : {});
            }}
          />
          <PolicyRow
            id="send-passing-statuses"
            label="Passing statuses for untriggered plans"
            description="Post a passing status for connected workspaces a PR does not trigger (path filtering), so required checks never block."
            checked={org.send_passing_statuses_for_untriggered_speculative_plans ?? false}
            disabled={busy}
            onToggle={(value) => {
              toggleFlag('send-passing-statuses-for-untriggered-speculative-plans', value,
                value ? { 'aggregated-commit-status-enabled': false } : {});
            }}
          />
        </CardContent>
      </Card>

      {/* Access */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="h-5 w-5" />
            Token Access
          </CardTitle>
          <CardDescription>
            Which token kinds may access this organization's API.
          </CardDescription>
        </CardHeader>
        <CardContent className="divide-y">
          <PolicyRow
            id="user-tokens-enabled"
            label="Allow user tokens"
            description="Let personal (user-bound) API tokens access this organization. When off, team tokens, organization API keys and the organization token still work - organization owners stay exempt so you cannot lock yourself out."
            checked={org.user_tokens_enabled ?? true}
            disabled={busy}
            onToggle={(value) => { toggleFlag('user-tokens-enabled', value); }}
          />
          <div className="flex items-start gap-2 pt-3 text-xs text-muted-foreground">
            <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5" />
            <p>
              Disabling user tokens blocks non-owner members' personal tokens and <code>terraform login</code> sessions
              against this organization. For automation, use a team token or an organization API key for runs, and the{' '}
              <Link to={`/app/${orgName}/settings/authentication-token`} className="underline underline-offset-2">
                organization token
              </Link>{' '}
              for managing the organization.
            </p>
          </div>
        </CardContent>
      </Card>
      {retention !== undefined && (
        <Card>
          <CardHeader><CardTitle>Deletion retention</CardTitle></CardHeader>
          <CardContent className="flex flex-wrap items-end gap-3">
            <Field label="Deletion retention (days)" htmlFor="deletion-retention-days"
              hint="How long future deletions can be recovered. Enter 1 to 365 days.">
              <Input id="deletion-retention-days" type="number" min={1} max={365} value={retentionValue}
                disabled={savingRetention} onChange={(event) => { setRetentionDraft(event.target.value); }} />
            </Field>
            <GradientButton ramp="app" emphasis="secondary" className="w-auto"
              disabled={savingRetention || !Number.isInteger(retentionDays) || retentionDays < 1 ||
              retentionDays > 365 || retentionDays === retention}
              onClick={() => { void saveRetention(retentionDays); }}>Save retention</GradientButton>
          </CardContent>
        </Card>
      )}
      </fieldset>
      {orgName && retention !== undefined && (isOwner || canManageProjects || canManageWorkspaces) && (
        <RecentlyDeleted key={orgName} orgName={orgName} canManageProjects={isOwner || canManageProjects}
          canManageWorkspaces={isOwner || canManageWorkspaces} canPurge={isOwner} />
      )}
    </Page>
  );
}
