// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { Cloud, Shield, Plus, Trash2, Loader2, Settings2, Copy, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Surface } from '@/components/ui/surface';
import { GradientButton } from '@/components/ui/gradient-button';
import { Page, PageDialogContent } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Field } from '@/components/ui/field';
import {
  azureOIDCConfigApi,
  awsOIDCConfigApi,
  gcpOIDCConfigApi,
  vaultOIDCConfigApi,
  oidcConfigApi,
  type OIDCConfiguration,
  type OIDCProvider,
} from '@/api/client';
import { toast } from '@/lib/toast';
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { usePermissions } from '@/hooks/usePermissions';
import { cn } from '@/lib/utils';
import { dangerGhostIcon } from '@/lib/surfaces';

// Per-provider presentation + form metadata.
type OIDCFieldKey =
  | 'client_id' | 'subscription_id' | 'tenant_id'
  | 'role_arn'
  | 'service_account_email' | 'project_number' | 'workload_provider_name'
  | 'address' | 'role' | 'namespace' | 'auth_path' | 'encoded_cacert';
const PROVIDERS: Record<OIDCProvider, {
  label: string;
  gradient: string;
  fields: { key: OIDCFieldKey; label: string; placeholder: string; hint: string; optional?: boolean }[];
}> = {
  azure: {
    label: 'Azure OIDC',
    gradient: 'from-sky-500 to-blue-500',
    fields: [
      { key: 'client_id', label: 'Client ID', placeholder: '00000000-0000-0000-0000-000000000000', hint: 'The Application (client) ID of the Azure Entra ID app registration' },
      { key: 'subscription_id', label: 'Subscription ID', placeholder: '00000000-0000-0000-0000-000000000000', hint: 'The Azure subscription ID for resource access' },
      { key: 'tenant_id', label: 'Tenant ID', placeholder: '00000000-0000-0000-0000-000000000000', hint: 'The Directory (tenant) ID of the Azure Entra ID tenant' },
    ],
  },
  aws: {
    label: 'AWS OIDC',
    gradient: 'from-amber-500 to-orange-500',
    fields: [
      { key: 'role_arn', label: 'Role ARN', placeholder: 'arn:aws:iam::123456789012:role/my-role', hint: 'The IAM role OpenTofu runs assume via OIDC web identity' },
    ],
  },
  gcp: {
    label: 'GCP OIDC',
    gradient: 'from-[#4285F4] via-[#34A853] to-[#FBBC05]',
    fields: [
      { key: 'service_account_email', label: 'Service Account Email', placeholder: 'sa@my-project.iam.gserviceaccount.com', hint: 'The GCP service account OpenTofu runs impersonate via Workload Identity Federation' },
      { key: 'project_number', label: 'Project Number', placeholder: '123456789012', hint: 'The numeric GCP project number that owns the workload identity pool' },
      { key: 'workload_provider_name', label: 'Workload Provider Name', placeholder: 'projects/123456789012/locations/global/workloadIdentityPools/pool/providers/provider', hint: 'The full resource name of the workload identity pool provider' },
    ],
  },
  vault: {
    label: 'Vault OIDC',
    gradient: 'from-[#FFD814] via-[#FFEC6E] to-[#231F20]',
    fields: [
      { key: 'address', label: 'Address', placeholder: 'https://vault.example.com:8200', hint: 'The Vault server address runs authenticate against' },
      { key: 'role', label: 'Role', placeholder: 'stackweaver', hint: 'The Vault JWT auth role runs log in as' },
      { key: 'namespace', label: 'Namespace', placeholder: 'admin/team-a', hint: 'Vault Enterprise namespace (optional)', optional: true },
      { key: 'auth_path', label: 'Auth Path', placeholder: 'jwt', hint: 'Mount path of the JWT auth method (optional, defaults to "jwt")', optional: true },
      { key: 'encoded_cacert', label: 'Encoded CA Certificate', placeholder: 'base64-encoded PEM', hint: 'CA certificate for Vault’s TLS, PEM or base64-encoded PEM (optional)', optional: true },
    ],
  },
};

type OIDCForm = Record<OIDCFieldKey, string>;
const EMPTY_FORM: OIDCForm = {
  client_id: '', subscription_id: '', tenant_id: '',
  role_arn: '',
  service_account_email: '', project_number: '', workload_provider_name: '',
  address: '', role: '', namespace: '', auth_path: '', encoded_cacert: '',
};

export default function OIDCConfigurations() {
  const { orgName } = useParams<{ orgName: string }>();
  const { data: configs = [], isLoading: loading, isError: loadFailed, isSuccess: loaded, refetch: refetchConfigs } = useQuery({
    queryKey: ['oidc-configs', orgName],
    queryFn: () => oidcConfigApi.list(orgName!),
    enabled: !!orgName,
  });

  // Only owners change these; whoever manages VCS settings can read them. An API that does not state
  // the permission decides on the request itself.
  const { permissions, error: permissionsError, refresh: retryPermissions } = usePermissions(orgName);
  const canManage = !permissionsError && (permissions?.['org:manage-workload-identity'] ?? permissions?.['org:manage-vcs-settings'] ?? false);

  const [createOpen, setCreateOpen] = useState(false);
  const [createSelection, setCreateSelection] = useState<{ provider: OIDCProvider; unavailable?: boolean }>();
  const [editConfig, setEditConfig] = useState<OIDCConfiguration | null>(null);
  const [deleteConfig, setDeleteConfig] = useState<OIDCConfiguration | null>(null);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const [createForm, setCreateForm] = useState<OIDCForm>(EMPTY_FORM);
  const [editForm, setEditForm] = useState<OIDCForm>(EMPTY_FORM);

  const availableProviders = (Object.keys(PROVIDERS) as OIDCProvider[]).filter(
    (provider) => !configs.some((config) => config.provider === provider),
  );
  // A later refresh may offer the provider again, but the draft needs a new selection.
  const selectionWasRegistered = createSelection && !availableProviders.includes(createSelection.provider);
  if (createOpen && selectionWasRegistered && !createSelection.unavailable) {
    setCreateSelection({ provider: createSelection.provider, unavailable: true });
  }
  const createProvider = createSelection?.unavailable ? undefined : createSelection?.provider;

  const copyToClipboard = (value: string, key: string) => {
    void navigator.clipboard.writeText(value).then(() => {
      setCopiedField(key);
      setTimeout(() => { setCopiedField(null); }, 2000);
    });
  };

  // Returns the label/value pairs to show for a config, by provider.
  const detailFields = (config: OIDCConfiguration): { label: string; value: string; key: string }[] => {
    if (config.provider === 'aws') {
      return [{ label: 'Role ARN', value: config.role_arn, key: `${config.id}-role` }];
    }
    if (config.provider === 'gcp') {
      return [
        { label: 'Service Account Email', value: config.service_account_email, key: `${config.id}-sa` },
        { label: 'Project Number', value: config.project_number, key: `${config.id}-projnum` },
        { label: 'Workload Provider Name', value: config.workload_provider_name, key: `${config.id}-wpn` },
      ];
    }
    if (config.provider === 'vault') {
      const fields = [
        { label: 'Address', value: config.address, key: `${config.id}-addr` },
        { label: 'Role', value: config.role, key: `${config.id}-role` },
      ];
      if (config.namespace) fields.push({ label: 'Namespace', value: config.namespace, key: `${config.id}-ns` });
      if (config.auth_path) fields.push({ label: 'Auth Path', value: config.auth_path, key: `${config.id}-authpath` });
      return fields;
    }
    return [
      { label: 'Client ID', value: config.client_id, key: `${config.id}-client` },
      { label: 'Subscription ID', value: config.subscription_id, key: `${config.id}-sub` },
      { label: 'Tenant ID', value: config.tenant_id, key: `${config.id}-tenant` },
    ];
  };

  const missingRequired = (provider: OIDCProvider, form: OIDCForm): boolean =>
    PROVIDERS[provider].fields.some((f) => !f.optional && !form[f.key].trim());

  const openCreate = () => {
    const provider = availableProviders[0];
    if (!provider) return;
    setCreateSelection({ provider });
    setCreateForm(EMPTY_FORM);
    setCreateOpen(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgName || !createProvider) return;
    if (missingRequired(createProvider, createForm)) {
      toast.error('All fields are required');
      return;
    }
    setCreating(true);
    try {
      if (createProvider === 'aws') {
        await awsOIDCConfigApi.create(orgName, { role_arn: createForm.role_arn.trim() });
      } else if (createProvider === 'gcp') {
        await gcpOIDCConfigApi.create(orgName, {
          service_account_email: createForm.service_account_email.trim(),
          project_number: createForm.project_number.trim(),
          workload_provider_name: createForm.workload_provider_name.trim(),
        });
      } else if (createProvider === 'vault') {
        await vaultOIDCConfigApi.create(orgName, {
          address: createForm.address.trim(),
          role: createForm.role.trim(),
          namespace: createForm.namespace.trim(),
          auth_path: createForm.auth_path.trim(),
          encoded_cacert: createForm.encoded_cacert.trim(),
        });
      } else {
        await azureOIDCConfigApi.create(orgName, {
          client_id: createForm.client_id.trim(),
          subscription_id: createForm.subscription_id.trim(),
          tenant_id: createForm.tenant_id.trim(),
        });
      }
      toast.success(`${PROVIDERS[createProvider].label} configuration created`);
      setCreateOpen(false);
      setCreateForm(EMPTY_FORM);
      void refetchConfigs();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create OIDC configuration');
    } finally {
      setCreating(false);
    }
  };

  const openEdit = (config: OIDCConfiguration) => {
    setEditConfig(config);
    setEditForm(
      config.provider === 'aws'
        ? { ...EMPTY_FORM, role_arn: config.role_arn }
        : config.provider === 'gcp'
          ? { ...EMPTY_FORM, service_account_email: config.service_account_email, project_number: config.project_number, workload_provider_name: config.workload_provider_name }
          : config.provider === 'vault'
            ? { ...EMPTY_FORM, address: config.address, role: config.role, namespace: config.namespace, auth_path: config.auth_path, encoded_cacert: config.encoded_cacert }
            : { ...EMPTY_FORM, client_id: config.client_id, subscription_id: config.subscription_id, tenant_id: config.tenant_id },
    );
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editConfig) return;
    if (missingRequired(editConfig.provider, editForm)) {
      toast.error('All fields are required');
      return;
    }
    setSaving(true);
    try {
      if (editConfig.provider === 'aws') {
        await awsOIDCConfigApi.update(editConfig.id, { role_arn: editForm.role_arn.trim() });
      } else if (editConfig.provider === 'gcp') {
        await gcpOIDCConfigApi.update(editConfig.id, {
          service_account_email: editForm.service_account_email.trim(),
          project_number: editForm.project_number.trim(),
          workload_provider_name: editForm.workload_provider_name.trim(),
        });
      } else if (editConfig.provider === 'vault') {
        await vaultOIDCConfigApi.update(editConfig.id, {
          address: editForm.address.trim(),
          role: editForm.role.trim(),
          namespace: editForm.namespace.trim(),
          auth_path: editForm.auth_path.trim(),
          encoded_cacert: editForm.encoded_cacert.trim(),
        });
      } else {
        await azureOIDCConfigApi.update(editConfig.id, {
          client_id: editForm.client_id.trim(),
          subscription_id: editForm.subscription_id.trim(),
          tenant_id: editForm.tenant_id.trim(),
        });
      }
      toast.success(`${PROVIDERS[editConfig.provider].label} configuration updated`);
      setEditConfig(null);
      void refetchConfigs();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update OIDC configuration');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteConfig) return;
    setDeleting(true);
    try {
      if (deleteConfig.provider === 'aws') {
        await awsOIDCConfigApi.delete(deleteConfig.id);
      } else if (deleteConfig.provider === 'gcp') {
        await gcpOIDCConfigApi.delete(deleteConfig.id);
      } else if (deleteConfig.provider === 'vault') {
        await vaultOIDCConfigApi.delete(deleteConfig.id);
      } else {
        await azureOIDCConfigApi.delete(deleteConfig.id);
      }
      toast.success(`${PROVIDERS[deleteConfig.provider].label} configuration deleted`);
      setDeleteConfig(null);
      void refetchConfigs();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete OIDC configuration');
    } finally {
      setDeleting(false);
    }
  };

  // Shared form body used by both the create and edit dialogs, rendered for a given provider.
  const renderFields = (provider: OIDCProvider, form: OIDCForm, setForm: React.Dispatch<React.SetStateAction<OIDCForm>>, idPrefix: string) => (
    <div className="space-y-4 py-4">
      {PROVIDERS[provider].fields.map((f) => {
        const Control = f.key === 'encoded_cacert' ? Textarea : Input;
        return (
          <Field key={f.key} label={f.label} hint={f.hint} hintSize="sm">
            <Control
              id={`${idPrefix}-${f.key}`}
              placeholder={f.placeholder}
              value={form[f.key]}
              onChange={(e) => { setForm((prev) => ({ ...prev, [f.key]: e.target.value })); }}
              required={!f.optional}
            />
          </Field>
        );
      })}
    </div>
  );

  // Defined once and handed to both the header and the empty-state card: the header does not
  // render it while there is nothing to list, so the action never appears twice.
  const addOidcAction = canManage && loaded && availableProviders.length > 0 ? (
    <GradientButton ramp="app" onClick={openCreate} className="w-auto px-4 py-2">
      <Plus className="h-4 w-4 mr-2" />
      Add OIDC
    </GradientButton>
  ) : undefined;
  const listState = loading ? 'loading' : loadFailed ? 'error' : configs.length === 0 ? 'empty' : 'ready';

  return (
    <Page ramp="oidc" className="space-y-8">
      <PageHeader
        icon={Cloud}
        title="OIDC Configurations"
        subtitle="Manage keyless authentication from Terraform runs to cloud providers and HashiCorp Vault via OIDC workload identity"
        backTo={{ to: `/app/${orgName}/settings`, label: 'Back to Settings' }}
        action={addOidcAction}
        listState={listState}
      />

      {permissionsError && (
        <Surface variant="panel" className="flex items-center justify-between gap-4 p-4 text-sm" role="alert">
          <span>Could not check your permissions to change OIDC configurations.</span>
          <Button variant="outline" size="sm" onClick={retryPermissions}>Retry</Button>
        </Surface>
      )}

      {/* Config List */}
      {loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : configs.length === 0 ? (
        <PageEmptyState
          icon={Shield}
          title="No OIDC configurations"
          description="Create an OIDC configuration to enable keyless authentication from Terraform runs to a cloud provider. This eliminates the need to store cloud credentials as variables."
          action={loadFailed ? undefined : addOidcAction}
        />
      ) : (
        <div className="space-y-4">
          {configs.map((config) => (
            <Surface key={config.id} variant="panel" glow="faint" interactive="lift" className="p-6">
              <div className="flex items-start justify-between">
                <div className="space-y-3">
                  <div className="flex items-center gap-3">
                    <div className={cn('flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br', PROVIDERS[config.provider].gradient)}>
                      <Shield className="h-4 w-4 text-white" />
                    </div>
                    <div>
                      <h3 className="font-semibold">{PROVIDERS[config.provider].label}</h3>
                      <p className="text-xs text-muted-foreground font-mono">{config.id}</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
                    {detailFields(config).map(({ label, value, key }) => (
                      <div key={key} className="min-w-0">
                        <span className="text-muted-foreground">{label}</span>
                        <div className="flex items-center gap-1.5 mt-1">
                          <p className="font-mono text-xs truncate min-w-0 flex-1">{value}</p>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Copy value"
                            className="h-5 w-5 shrink-0 text-muted-foreground hover:text-foreground"
                            onClick={() => { copyToClipboard(value, key); }}
                            title={`Copy ${label}`}
                          >
                            {copiedField === key
                              ? <Check className="h-3 w-3 text-green-500" />
                              : <Copy className="h-3 w-3" />
                            }
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                {canManage && <div className="flex items-center gap-2">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Edit configuration"
                    onClick={() => { openEdit(config); }}
                    className="h-8 w-8"
                  >
                    <Settings2 className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Delete configuration"
                    onClick={() => { setDeleteConfig(config); }}
                    className={cn(dangerGhostIcon, 'h-8 w-8')}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>}
              </div>
            </Surface>
          ))}
        </div>
      )}

      {/* Create Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <PageDialogContent>
          <DialogHeader>
            <DialogTitle>Add OIDC Configuration</DialogTitle>
            <DialogDescription>
              Configure keyless authentication from Terraform runs to a cloud provider using OIDC workload identity.
              You&apos;ll need a matching trust/federated credential set up on the provider side.
            </DialogDescription>
          </DialogHeader>
          {/* Provider selector */}
          {createSelection?.unavailable && <p role="status" className="text-sm text-muted-foreground">
            {PROVIDERS[createSelection.provider].label} was registered while this form was open.{' '}
            {availableProviders.length > 0 ? 'Select an available provider to continue.' : 'All providers are registered.'}
          </p>}
          {availableProviders.length > 0 && <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-xl bg-muted/40 p-1" role="tablist" aria-label="OIDC provider">
            {availableProviders.map((p) => (
              <Button
                key={p}
                type="button"
                variant="ghost"
                role="tab"
                aria-selected={createProvider === p}
                onClick={() => { setCreateSelection({ provider: p }); setCreateForm(EMPTY_FORM); }}
                className={cn(
                  'rounded-lg text-sm',
                  createProvider === p
                    ? 'bg-background text-foreground shadow-sm hover:bg-background'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {PROVIDERS[p].label}
              </Button>
            ))}
          </div>}
          <form onSubmit={(e) => { void handleCreate(e); }}>
            {createProvider && renderFields(createProvider, createForm, setCreateForm, 'create')}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => { setCreateOpen(false); }}>
                Cancel
              </Button>
              <GradientButton ramp="app" type="submit" disabled={creating || !createProvider} className="w-auto px-4 py-2">
                {creating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Create
              </GradientButton>
            </DialogFooter>
          </form>
        </PageDialogContent>
      </Dialog>

      {/* Edit Dialog */}
      <Dialog open={!!editConfig} onOpenChange={(open) => { if (!open) setEditConfig(null); }}>
        <PageDialogContent>
          <DialogHeader>
            <DialogTitle>Edit {editConfig ? PROVIDERS[editConfig.provider].label : 'OIDC'} Configuration</DialogTitle>
            <DialogDescription>
              Update the configuration. Changes will take effect on the next Terraform run.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => { void handleUpdate(e); }}>
            {editConfig && renderFields(editConfig.provider, editForm, setEditForm, 'edit')}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => { setEditConfig(null); }}>
                Cancel
              </Button>
              <GradientButton ramp="app" type="submit" disabled={saving} className="w-auto px-4 py-2">
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Save Changes
              </GradientButton>
            </DialogFooter>
          </form>
        </PageDialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={!!deleteConfig} onOpenChange={(open) => { if (!open) setDeleteConfig(null); }}>
        <PageDialogContent>
          <DialogHeader>
            <DialogTitle>Delete {deleteConfig ? PROVIDERS[deleteConfig.provider].label : 'OIDC'} Configuration</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete this configuration? Terraform runs will no longer be able to
              authenticate to the cloud provider using workload identity. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setDeleteConfig(null); }}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => { void handleDelete(); }} disabled={deleting}>
              {deleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Delete
            </Button>
          </DialogFooter>
        </PageDialogContent>
      </Dialog>
    </Page>
  );
}
