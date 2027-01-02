// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { Key, Plus, Copy, Trash2, Calendar, Loader2, CheckCircle2, Building2, FolderKanban, Server } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { useRefetchOnWindowFocus } from '@/hooks/useRefetchOnWindowFocus';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { Input } from '@/components/ui/input';
import { ReadError } from '@/components/layout/ReadError';
import { DateInput } from '@/components/ui/date-input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { cn } from '@/lib/utils';
import { Surface } from '@/components/ui/surface';
import { dangerGhostIcon } from '@/lib/surfaces';
import { settingsApi, organizationsApi, projectsApi, type CreateApiKeyResponse } from '@/api/client';
import { hasStatus } from '@/lib/apiError';
import { endOfLocalDay, todayLocalDate } from '@/lib/expiryDate';
import { toast } from '@/lib/toast';
import { FieldHint } from '@/components/ui/field';

// Every API key is bound to exactly one organization (directly, or via a
// project/runner scope that resolves to one). The organization is always the
// one whose settings page this is mounted under - keys cannot be minted for a
// different org from here. There is no all-access key; a personal
// "acts-as-user" token is a separate, user-scoped surface (`terraform login`).
type ScopeType = 'org' | 'project' | 'runner';

const PERMISSIONS = ['read', 'write', 'admin'] as const;
type Permission = (typeof PERMISSIONS)[number];

const PERMISSION_LABELS: Record<Permission, string> = { read: 'Read', write: 'Write', admin: 'Admin' };

// What each permission allows. The same three mean something else for a project key: Admin there
// administers the project's workspaces, not the organization.
const PERMISSION_HINTS: Record<Exclude<ScopeType, 'runner'>, Record<Permission, string>> = {
  org: {
    read: 'View what you can see in the organization.',
    write: 'Also change workspaces, runs, variables, projects, the registry, run tasks and Ansible resources.',
    admin: 'Also manage members, teams, organization and team tokens, organization settings, VCS connections, Git credentials, SSH keys, cloud identities and agent pools.',
  },
  project: {
    read: "View the project's workspaces, runs, variables and Ansible resources.",
    write: "Also start runs and jobs, and change the project's workspaces, variables and Ansible resources.",
    admin: "Also administer the project's workspaces: force-unlock them and manage their run tasks, run triggers and notifications.",
  },
};

export default function ApiKeysSettings() {
  const { orgName } = useParams<{ orgName: string }>();
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newKeyName, setNewKeyName] = useState('');
  const [newKeyExpiry, setNewKeyExpiry] = useState('');
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  // The key waiting on the delete confirmation dialog.
  const [pendingDeleteKeyId, setPendingDeleteKeyId] = useState<string | null>(null);
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<CreateApiKeyResponse | null>(null);
  
  // Scope selection state
  const [scopeType, setScopeType] = useState<ScopeType>('org');
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [permissions, setPermissions] = useState<Record<Permission, boolean>>({
    read: false,
    write: false,
    admin: false,
  });

  const { data: allKeys = [], isLoading: loading, isLoadingError, isRefetchError, error, isFetching, refetch: refetchApiKeys } = useQuery({
    queryKey: ['apiKeys'],
    queryFn: () => settingsApi.listApiKeys(),
    refetchOnWindowFocus: 'always',
  });

  useRefetchOnWindowFocus(refetchApiKeys);

  const { data: organizations = [], isPending: organizationsPending, error: organizationsError, refetch: refetchOrganizations } = useQuery({
    queryKey: ['organizations'],
    queryFn: async () => {
      const response = await organizationsApi.list();
      return response.data || [];
    },
  });

  // The org this page is scoped to (always mounted under /app/:orgName). Keys
  // are bound to this org and this org only - there is no org picker, so a
  // key for a different org must be created from that org's own settings.
  // external_id (the org UUID), NOT id: for organizations id IS the name (TFE JSON:API), but the
  // backend parses scope strings (org:<id>:read, org:<id>:runner:register) with uuid.Parse, so the
  // scope segment must be the UUID.
  const effectiveOrgId = organizations.find((o) => o.name === orgName)?.external_id ?? '';

  const apiKeys = allKeys.filter((key) => !key.organization_id || key.organization_id === effectiveOrgId);
  const scopeUnavailable = !organizationsPending && !effectiveOrgId;
  const accessDenied = [401, 403].some(status => hasStatus(error, status) || hasStatus(organizationsError, status));
  const loadFailed = isLoadingError || scopeUnavailable || accessDenied;

  const { data: projects = [] } = useQuery({
    queryKey: ['projects', scopeType, effectiveOrgId],
    queryFn: async () => {
      const org = organizations.find(o => o.external_id === effectiveOrgId);
      if (!org) return [];
      const response = await projectsApi.list(org.name);
      return response.data || [];
    },
    enabled: scopeType === 'project' && !!effectiveOrgId && organizations.length > 0,
  });

  const copyToClipboard = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success('API key copied to clipboard');
    } catch (err) {
      console.error('Failed to copy to clipboard:', err);
      toast.error('Failed to copy to clipboard');
    }
  };

  const buildScopes = (): string[] => {
    const scopes: string[] = [];
    const selectedPermissions: string[] = [];

    if (permissions.read) selectedPermissions.push('read');
    if (permissions.write) selectedPermissions.push('write');
    if (permissions.admin) selectedPermissions.push('admin');

    if (scopeType === 'org' && effectiveOrgId) {
      selectedPermissions.forEach((perm) => {
        scopes.push(`org:${effectiveOrgId}:${perm}`);
      });
    } else if (scopeType === 'project' && selectedProjectId) {
      selectedPermissions.forEach((perm) => {
        scopes.push(`project:${selectedProjectId}:${perm}`);
      });
    } else if (scopeType === 'runner' && effectiveOrgId) {
      // Launcher registration scope - lets launchers register with an organization's agent pools
      scopes.push(`org:${effectiveOrgId}:runner:register`);
    }

    return scopes;
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!newKeyName.trim()) {
      toast.error('Key name is required');
      return;
    }

    if (scopeType === 'org' && !effectiveOrgId) {
      toast.error('Please select an organization');
      return;
    }

    if (scopeType === 'project' && (!effectiveOrgId || !selectedProjectId)) {
      toast.error('Please select an organization and project');
      return;
    }

    if (scopeType === 'runner' && !effectiveOrgId) {
      toast.error('Please select an organization for launcher registration');
      return;
    }

    // Org and project scopes must carry at least one permission - an empty
    // scope is rejected by the backend (no all-access keys).
    if (scopeType !== 'runner' && !permissions.read && !permissions.write && !permissions.admin) {
      toast.error('Please select at least one permission (read, write, or admin)');
      return;
    }

    try {
      setCreating(true);
      
      const scopes = buildScopes();
      const data: { name: string; scopes: string[]; expires_at?: string } = {
        name: newKeyName.trim(),
        scopes,
      };
      
      if (newKeyExpiry) data.expires_at = endOfLocalDay(newKeyExpiry);

      const response = await settingsApi.createApiKey(data);
      setNewlyCreatedKey(response);
      // Success message is shown in the detailed banner below, no need for duplicate
      
      // Reload keys
      await refetchApiKeys();
      
      // Reset form
      setNewKeyName('');
      setNewKeyExpiry('');
      setScopeType('org');
      setSelectedProjectId('');
      setPermissions({ read: false, write: false, admin: false });
      setShowCreateForm(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create API key');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteKey = async (keyId: string) => {
    try {
      setDeleting(keyId);
      await settingsApi.deleteApiKey(keyId);
      setNewlyCreatedKey((key) => key?.id === keyId ? null : key);
      toast.success('API key deleted successfully');
      await refetchApiKeys();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete API key');
    } finally {
      setDeleting(null);
    }
  };

  // Runs only from the confirmation dialog. The dialog closes first, so the row's own spinner
  // shows the delete in progress.
  const confirmDeleteKey = async () => {
    const keyId = pendingDeleteKeyId;
    if (!keyId) return;
    setPendingDeleteKeyId(null);
    await handleDeleteKey(keyId);
  };

  const formatDate = (dateString: string) => {
    if (!dateString) return 'Never';
    const date = new Date(dateString);
    return date.toLocaleDateString();
  };

  const formatTimeAgo = (dateString?: string) => {
    if (!dateString) return 'Never';
    const date = new Date(dateString);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return 'just now';
    if (diffMins < 60) return `${diffMins} minute${diffMins !== 1 ? 's' : ''} ago`;
    if (diffHours < 24) return `${diffHours} hour${diffHours !== 1 ? 's' : ''} ago`;
    if (diffDays < 7) return `${diffDays} day${diffDays !== 1 ? 's' : ''} ago`;
    return formatDate(dateString);
  };

  const getMaskedKey = (keyPrefix: string) => {
    // Show prefix + masked suffix
    // Prefix is typically "sk_live_XXXX" (12 chars), so we add dots for the rest
    return keyPrefix + '••••••••••••••••••••';
  };

  // Defined once and handed to both the header and the empty-state card: the header does not
  // render it while there is nothing to list, so the action never appears twice.
  const createKeyAction = (
    <GradientButton ramp="app" onClick={() => setShowCreateForm(!showCreateForm)} className="w-auto px-4 py-2">
      <Plus className="h-4 w-4 mr-2" />
      Create API Key
    </GradientButton>
  );
  // The empty-state card is hidden while the create form is open, so the header keeps the
  // action then: it is the only control that toggles the form.
  const listState = loading || organizationsPending
    ? 'loading'
    : loadFailed
      ? 'error'
      : apiKeys.length === 0 && !showCreateForm
        ? 'empty'
        : 'ready';

  return (
    <Page ramp="apiKeys" className="space-y-8">
      {/* Header */}
      <PageHeader
        icon={Key}
        title="API Keys"
        subtitle="Create and manage API keys for programmatic access"
        backTo={{ to: orgName ? `/app/${orgName}/settings` : '/settings', label: 'Back to Settings' }}
        action={loadFailed ? undefined : createKeyAction}
        listState={listState}
      />

      {/* Show newly created key (only shown once) */}
      {newlyCreatedKey && (
        <div className={cn(
          'rounded-2xl',
          'bg-gradient-to-br from-green-500/20 via-green-500/10 to-transparent',
          'dark:from-green-500/10 dark:via-green-500/5',
          'backdrop-blur-md border border-green-500/30 dark:border-green-500/20',
          'p-6 shadow-lg shadow-green-500/20'
        )}>
          <div className="flex items-center gap-2 mb-4">
            <CheckCircle2 className="h-5 w-5 text-green-500" />
            <h3 className="text-lg font-semibold text-green-400">API Key Created Successfully!</h3>
          </div>
          <p className="text-sm text-muted-foreground mb-4">
            Make sure to copy your API key now. You won't be able to see it again after closing this message.
          </p>
          <div className="flex items-center gap-2 mb-4">
            <code className="flex-1 px-3 py-2 rounded-lg bg-white/5 dark:bg-black/10 border border-white/10 dark:border-white/5 text-sm font-mono break-all">
              {newlyCreatedKey.key}
            </code>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void copyToClipboard(newlyCreatedKey.key);
              }}
              className="gap-2"
            >
              <Copy className="h-4 w-4" />
              Copy
            </Button>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setNewlyCreatedKey(null);
            }}
            className="w-full"
          >
            I've copied the key
          </Button>
        </div>
      )}

      {/* Create Form */}
      {showCreateForm && !loadFailed && (
        <Surface variant="panel" glow="purple" className="p-6">
          <h3 className="text-lg font-semibold mb-4">Create New API Key</h3>
          <form onSubmit={(e) => { void handleCreateKey(e); }} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="key-name">Key Name</Label>
              <Input
                id="key-name"
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
                placeholder="e.g., Production API Key"
                required
                disabled={creating}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="key-expiry">Expiry Date (Optional)</Label>
              <DateInput
                id="key-expiry"
                value={newKeyExpiry}
                min={todayLocalDate()}
                disabled={creating}
                onValueChange={setNewKeyExpiry}
              />
            </div>

            {/* Scope Selection */}
            <div className="space-y-4 border-t pt-4">
              <div className="space-y-2">
                <Label htmlFor="scope-type">Scope Type</Label>
                <Select value={scopeType} onValueChange={(value) => {
                  setScopeType(value as ScopeType);
                  setSelectedProjectId('');
                  setPermissions({ read: false, write: false, admin: false });
                }} disabled={creating}>
                  <SelectTrigger id="scope-type">
                    <SelectValue placeholder="Select scope type" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="org">
                      <div className="flex items-center gap-2">
                        <Building2 className="h-4 w-4" />
                        <span>Organization</span>
                      </div>
                    </SelectItem>
                    <SelectItem value="project">
                      <div className="flex items-center gap-2">
                        <FolderKanban className="h-4 w-4" />
                        <span>Project</span>
                      </div>
                    </SelectItem>
                    <SelectItem value="runner">
                      <div className="flex items-center gap-2">
                        <Server className="h-4 w-4" />
                        <span>Launcher registration</span>
                      </div>
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* The organization is fixed to the one this settings page belongs
                  to. It is shown read-only so it's clear which org the key binds
                  to; there is deliberately no picker to mint keys for other orgs. */}
              <div role="group" aria-labelledby="api-key-org-label" className="space-y-2">
                <Label id="api-key-org-label">Organization</Label>
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-white/5 dark:bg-black/10 border border-white/10 dark:border-white/5 text-sm">
                  <Building2 className="h-4 w-4 text-muted-foreground" />
                  <span>{orgName}</span>
                </div>
              </div>

              {scopeType === 'project' && effectiveOrgId && (
                <div className="space-y-2">
                  <Label htmlFor="project-select">Project</Label>
                  <Select value={selectedProjectId} onValueChange={setSelectedProjectId} disabled={creating}>
                    <SelectTrigger id="project-select">
                      <SelectValue placeholder="Select project" />
                    </SelectTrigger>
                    <SelectContent>
                      {projects.map((project) => (
                        <SelectItem key={project.id} value={project.id}>
                          {project.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {scopeType === 'runner' && (
                <FieldHint>
                  This key lets launchers register with this organization's agent pools.
                  Use this key when starting a launcher with <code className="px-1 py-0.5 rounded-sm bg-muted">STACKWEAVER_TOKEN</code>.
                </FieldHint>
              )}

              {scopeType !== 'runner' && (
                <div className="space-y-2">
                  <Label id="api-key-permissions-label">Permissions</Label>
                  <div role="group" aria-labelledby="api-key-permissions-label" className="space-y-2">
                    {PERMISSIONS.map((permission) => (
                      <div key={permission}>
                        <div className="flex items-center space-x-2 max-sm:min-h-11">
                          <Checkbox
                            id={`perm-${permission}`}
                            aria-describedby={`perm-${permission}-hint`}
                            checked={permissions[permission]}
                            onCheckedChange={(checked) =>
                              setPermissions({ ...permissions, [permission]: checked === true })
                            }
                            disabled={creating}
                          />
                          <Label variant="choice" htmlFor={`perm-${permission}`}>
                            {PERMISSION_LABELS[permission]}
                          </Label>
                        </div>
                        <FieldHint id={`perm-${permission}-hint`} className="ml-6">
                          {PERMISSION_HINTS[scopeType][permission]}
                        </FieldHint>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-3">
              <Button 
                type="button" 
                variant="outline" 
                onClick={() => {
                  setShowCreateForm(false);
                  setNewKeyName('');
                  setNewKeyExpiry('');
                  setScopeType('org');
                  setSelectedProjectId('');
                  setPermissions({ read: false, write: false, admin: false });
                }}
                disabled={creating}
              >
                Cancel
              </Button>
              <GradientButton
                ramp="app"
                emphasis="secondary"
                type="submit"
                disabled={creating}
                className="w-auto px-4 py-2"
              >
                {creating ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Creating...
                  </>
                ) : (
                  'Create Key'
                )}
              </GradientButton>
            </div>
          </form>
        </Surface>
      )}

      {/* API Keys List */}
      {loading || organizationsPending ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : loadFailed ? (
        <ReadError message="Could not load API keys" retry={() => {
          void refetchOrganizations();
          void refetchApiKeys();
        }} />
      ) : (
        <div className="space-y-4">
          {isRefetchError && (
            <ReadError message="Could not refresh API keys" fetching={isFetching} retry={() => { void refetchApiKeys(); }} />
          )}
          {apiKeys.map((apiKey) => {
            const maskedKey = getMaskedKey(apiKey.key_prefix);
            const isExpired = apiKey.expires_at && new Date(apiKey.expires_at) < new Date();
            
            return (
              <Surface key={apiKey.id} variant="panel" glow="purple" dimmed={Boolean(isExpired)} className="p-6">
                <div className="flex items-start justify-between mb-4">
                  <div className="flex-1">
                    <div className="flex items-center gap-3 mb-2">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500 to-blue-500">
                        <Key className="h-5 w-5 text-white" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="font-semibold">{apiKey.name}</h3>
                          {isExpired && (
                            <span className="text-xs px-2 py-0.5 rounded-full bg-red-500/20 text-red-400 border border-red-500/30">
                              Expired
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-4 mt-1 text-sm text-muted-foreground">
                          <span className="flex items-center gap-1">
                            <Calendar className="h-3 w-3" />
                            Created {formatDate(apiKey.created_at)}
                          </span>
                          {apiKey.expires_at && (
                            <span className={isExpired ? "text-red-500" : "text-orange-500"}>
                              Expires {formatDate(apiKey.expires_at)}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    
                    <div className="flex items-center gap-2 mt-4">
                      <code className="flex-1 px-3 py-2 rounded-lg bg-white/5 dark:bg-black/10 border border-white/10 dark:border-white/5 text-sm font-mono">
                        {maskedKey}
                      </code>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Delete API key ${apiKey.name}`}
                        onClick={() => { setPendingDeleteKeyId(apiKey.id); }}
                        disabled={deleting === apiKey.id}
                        className={cn(dangerGhostIcon, 'h-9 w-9')}
                      >
                        {deleting === apiKey.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Trash2 className="h-4 w-4" />
                        )}
                      </Button>
                    </div>
                    
                    {apiKey.scopes && apiKey.scopes.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {apiKey.scopes.map((scope, idx) => (
                          <span
                            key={idx}
                            className="text-xs px-2 py-1 rounded-full bg-blue-500/20 text-blue-400 border border-blue-500/30"
                          >
                            {scope}
                          </span>
                        ))}
                      </div>
                    )}
                    {(apiKey.organization_id || apiKey.project_id) && (
                      <div className="mt-2 text-xs text-muted-foreground flex flex-wrap gap-2">
                        {apiKey.organization_id && (
                          <span className="flex items-center gap-1">
                            <Building2 className="h-3 w-3" />
                            Org: {organizations.find(o => o.external_id === apiKey.organization_id)?.name || apiKey.organization_id.substring(0, 8) + '...'}
                          </span>
                        )}
                        {apiKey.project_id && (
                          <span className="flex items-center gap-1">
                            <FolderKanban className="h-3 w-3" />
                            Project: {apiKey.project_id.substring(0, 8) + '...'}
                          </span>
                        )}
                      </div>
                    )}
                    <div className="mt-3 text-xs text-muted-foreground">
                      Last used: {formatTimeAgo(apiKey.last_used_at)}
                    </div>
                  </div>
                </div>
              </Surface>
            );
          })}
        </div>
      )}

      {/* Empty State */}
      {!loading && !organizationsPending && !loadFailed && apiKeys.length === 0 && !showCreateForm && (
        <PageEmptyState
          icon={Key}
          title="No API Keys"
          description="Create your first API key to get started with programmatic access"
          action={createKeyAction}
        />
      )}

      <ConfirmDialog
        open={pendingDeleteKeyId !== null}
        onOpenChange={(open) => { if (!open) setPendingDeleteKeyId(null); }}
        title="Delete API key?"
        description="Are you sure you want to delete this API key? This action cannot be undone."
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={confirmDeleteKey}
      />
    </Page>
  );
}

