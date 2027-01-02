// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { ReadError } from '@/components/layout/ReadError';
import { WorkspacePicker } from '@/components/workspaces/WorkspacePicker';
import { useWorkspaceChoices } from '@/components/workspaces/useWorkspaceChoices';
import { useState, useRef } from 'react';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Cpu, Plus, Trash2, Loader2, Settings2, ChevronDown, ChevronUp, Server, Circle, Copy, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { Page, PageDialogContent } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  agentPoolsApi,
  projectsApi,
  runnersApi,
  type AgentPool,
} from '@/api/client';
import { OrgDefaultExecution } from '@/components/settings/OrgDefaultExecution';
import { HostedCapacity } from '@/components/settings/HostedCapacity';
import { networkModeLabel } from '@/lib/placement';
import { toast } from '@/lib/toast';
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge, badgeVariants } from '@/components/ui/badge';
import { AgentPoolTokens } from '@/components/settings/AgentPoolTokens';
import { AgentPoolIdentityBindings } from '@/components/settings/AgentPoolIdentityBindings';
import { AgentPoolPullSecrets } from '@/components/settings/AgentPoolPullSecrets';
import { DeploymentSettingsPanel, LauncherDriver, PoolSettingsSummary } from '@/components/settings/PoolPlacementSettings';
import { formatBytes } from '@/lib/runPlacement';
import { cn } from '@/lib/utils';
import { poolEditChanges, type PoolEditForm } from './poolEditChanges';
import { dangerGhostIcon } from '@/lib/surfaces';
import { Surface } from '@/components/ui/surface';
import { Field } from '@/components/ui/field';
import { countNoun } from '@/pages/Ansible/run-viewer/status';

function focusAfterRemovingChip(button: HTMLButtonElement, picker: HTMLButtonElement | null) {
  const next = button.nextElementSibling;
  (next instanceof HTMLButtonElement ? next : picker)?.focus();
}

export default function AgentPools() {
  const { orgName } = useParams<{ orgName: string }>();
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const editOpener = useRef<HTMLButtonElement>(null);
  const allowedWorkspacePicker = useRef<HTMLButtonElement>(null);
  const allowedProjectPicker = useRef<HTMLButtonElement>(null);
  const excludedWorkspacePicker = useRef<HTMLButtonElement>(null);
  const [editPool, setEditPool] = useState<AgentPool | null>(null);
  const [deletePool, setDeletePool] = useState<AgentPool | null>(null);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // ?pool=<id> opens that pool on arrival (the Add a launcher dialog links its Agent tokens section).
  const [searchParams] = useSearchParams();
  const focusPool = searchParams.get('pool');
  const [expandedPools, setExpandedPools] = useState<Set<string>>(() => new Set(focusPool ? [focusPool] : []));
  const focusedOnce = useRef(false);
  const [copiedPoolId, setCopiedPoolId] = useState<string | null>(null);

  const [createForm, setCreateForm] = useState({ name: '', organization_scoped: true });
  // The edit form holds the native pool settings too (#933, D4, D7): minutes a failed job is kept,
  // limits, read-through. editOpened keeps the values the dialog opened with, so a save sends only what
  // changed (#1261, D3).
  const [editOpened, setEditOpened] = useState<PoolEditForm | null>(null);
  const [editForm, setEditForm] = useState<PoolEditForm>({
    name: '', organization_scoped: true, allowed_workspace_ids: [], allowed_project_ids: [], excluded_workspace_ids: [],
    keep_failed_minutes: '', cpu_limit: '', memory_limit: '', limits_required: false, local_readthrough: true,
  });

  const { data: pools = [], isLoading: loading, isError: loadFailed, isFetching: fetchingPools, refetch: refetchPools } = useQuery({
    queryKey: ['agentPools', orgName],
    queryFn: async () => {
      const res = await agentPoolsApi.list(orgName!);
      return res.data || [];
    },
    enabled: !!orgName,
    refetchOnWindowFocus: true,
    refetchInterval: 30_000,
  });

  const scopeQuery = useQuery({
    queryKey: ['agentPoolsScope', orgName],
    queryFn: async () => (await projectsApi.list(orgName!)).data ?? [],
    enabled: !!orgName,
  });
  const projects = scopeQuery.data ?? [];
  const workspaceChoices = useWorkspaceChoices(orgName ?? '');
  const workspaces = workspaceChoices.data?.pages.flatMap(page => page.data) ?? [];

  const poolRunners = useQueries({
    queries: pools.map((pool) => ({
      queryKey: ['pool-launchers', orgName, pool.id],
      queryFn: async () => (await runnersApi.list(orgName!, { agentPoolId: pool.id })).data,
      enabled: !!orgName && expandedPools.has(pool.id),
      refetchInterval: 30_000,
    })),
  });

  const copyPoolId = async (poolId: string) => {
    setCopiedPoolId(null);
    try {
      await navigator.clipboard.writeText(poolId);
      setCopiedPoolId(poolId);
      toast.success('Pool ID copied to clipboard');
      setTimeout(() => setCopiedPoolId(null), 2000);
    } catch {
      toast.error('Copying pool ID failed');
    }
  };

  const togglePoolExpansion = (poolId: string) => {
    setExpandedPools(prev => {
      const next = new Set(prev);
      if (next.has(poolId)) next.delete(poolId);
      else next.add(poolId);
      return next;
    });
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgName || !createForm.name.trim()) {
      toast.error('Pool name is required');
      return;
    }
    setCreating(true);
    try {
      await agentPoolsApi.create(orgName, {
        name: createForm.name.trim(),
        organization_scoped: createForm.organization_scoped,
      });
      toast.success('Agent pool created');
      setCreateOpen(false);
      setCreateForm({ name: '', organization_scoped: true });
      void refetchPools();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create pool');
    } finally {
      setCreating(false);
    }
  };

  const openEdit = (pool: AgentPool, opener: HTMLButtonElement) => {
    editOpener.current = opener;
    setEditPool(pool);
    const opened: PoolEditForm = {
      name: pool.name,
      organization_scoped: pool.organization_scoped,
      allowed_workspace_ids: pool.allowed_workspace_ids || [],
      allowed_project_ids: pool.allowed_project_ids || [],
      excluded_workspace_ids: pool.excluded_workspace_ids || [],
      keep_failed_minutes: pool.keep_failed_jobs_for ? String(Math.round(pool.keep_failed_jobs_for / 60)) : '',
      cpu_limit: pool.cpu_limit,
      memory_limit: pool.memory_limit,
      limits_required: pool.limits_required,
      local_readthrough: pool.local_readthrough,
    };
    setEditOpened(opened);
    setEditForm(opened);
  };

  // A pool edit or delete can change which bindings an inventory may select (#1261), so the cached
  // binding options are refetched, as a binding edit does.
  const refetchPoolsAndOptions = () => {
    void refetchPools();
    void queryClient.invalidateQueries({ queryKey: ['identityBindingOptions'] });
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editPool) return;
    if (!editForm.name.trim()) {
      toast.error('Pool name is required');
      return;
    }
    // Only what the administrator changed is sent: an untouched policy set is left out, so a change
    // another administrator committed while this dialog was open survives the save (#1261, D3).
    const changes = editOpened ? poolEditChanges(editOpened, editForm) : {};
    if (Object.keys(changes).length === 0) {
      setEditPool(null);
      return;
    }
    setSaving(true);
    try {
      await agentPoolsApi.update(editPool.id, changes);
      toast.success('Agent pool updated');
      setEditPool(null);
      refetchPoolsAndOptions();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update pool');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deletePool) return;
    setDeleting(true);
    try {
      await agentPoolsApi.delete(deletePool.id);
      toast.success('Agent pool deleted');
      setDeletePool(null);
      refetchPoolsAndOptions();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete pool');
    } finally {
      setDeleting(false);
    }
  };

  const toggleAllowedWorkspace = (id: string) => {
    setEditForm((prev) => {
      const isRemoving = prev.allowed_workspace_ids.includes(id);
      const newAllowed = isRemoving
        ? prev.allowed_workspace_ids.filter((x) => x !== id)
        : [...prev.allowed_workspace_ids, id];
      // Auto-disable org-scoped when adding allowed workspaces (user is restricting access)
      const shouldDisableOrgScoped = !isRemoving && prev.organization_scoped;
      return {
        ...prev,
        allowed_workspace_ids: newAllowed,
        // Also remove from excluded if adding to allowed (can't be in both)
        excluded_workspace_ids: isRemoving ? prev.excluded_workspace_ids : prev.excluded_workspace_ids.filter((x) => x !== id),
        organization_scoped: shouldDisableOrgScoped ? false : prev.organization_scoped,
      };
    });
  };
  const toggleAllowedProject = (id: string) => {
    setEditForm((prev) => {
      const isRemoving = prev.allowed_project_ids.includes(id);
      const newAllowed = isRemoving
        ? prev.allowed_project_ids.filter((x) => x !== id)
        : [...prev.allowed_project_ids, id];
      // Auto-disable org-scoped when adding allowed projects (user is restricting access)
      const shouldDisableOrgScoped = !isRemoving && prev.organization_scoped;
      return {
        ...prev,
        allowed_project_ids: newAllowed,
        organization_scoped: shouldDisableOrgScoped ? false : prev.organization_scoped,
      };
    });
  };
  const toggleExcludedWorkspace = (id: string) => {
    setEditForm((prev) => {
      const isRemoving = prev.excluded_workspace_ids.includes(id);
      return {
        ...prev,
        excluded_workspace_ids: isRemoving
          ? prev.excluded_workspace_ids.filter((x) => x !== id)
          : [...prev.excluded_workspace_ids, id],
        // Also remove from allowed if adding to excluded (can't be in both)
        allowed_workspace_ids: isRemoving ? prev.allowed_workspace_ids : prev.allowed_workspace_ids.filter((x) => x !== id),
      };
    });
  };

  // Filter workspaces for allowed selector: hide those already in allowed or excluded lists
  const availableForAllowed = workspaces.filter(
    (w) => !editForm.allowed_workspace_ids.includes(w.id) && !editForm.excluded_workspace_ids.includes(w.id)
  );
  // Filter workspaces for excluded selector: hide those already in excluded or allowed lists
  const availableForExcluded = workspaces.filter(
    (w) => !editForm.excluded_workspace_ids.includes(w.id) && !editForm.allowed_workspace_ids.includes(w.id)
  );
  // Filter projects for allowed selector: hide those already selected
  const availableProjects = projects.filter((p) => !editForm.allowed_project_ids.includes(p.id));

  const formatDate = (s: string) => (s ? new Date(s).toLocaleDateString() : '-');

  const formatTimeAgo = (dateString: string) => {
    const date = new Date(dateString);
    const now = new Date();
    const seconds = Math.floor((now.getTime() - date.getTime()) / 1000);

    if (seconds < 60) return 'a few seconds ago';
    if (seconds < 3600) return `${Math.floor(seconds / 60)} minute${Math.floor(seconds / 60) !== 1 ? 's' : ''} ago`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)} hour${Math.floor(seconds / 3600) !== 1 ? 's' : ''} ago`;
    return `${Math.floor(seconds / 86400)} day${Math.floor(seconds / 86400) !== 1 ? 's' : ''} ago`;
  };

  // Defined once and handed to both the header and the empty-state card: the header does not
  // render it while there is nothing to list, so the action never appears twice.
  const addPoolAction = (
    <GradientButton ramp="app" onClick={() => setCreateOpen(true)} className="w-auto px-4 py-2">
      <Plus className="h-4 w-4 mr-2" />
      Add pool
    </GradientButton>
  );
  const listState = loading ? 'loading' : loadFailed ? 'error' : pools.length === 0 ? 'empty' : 'ready';

  return (
    <Page ramp="agentPools" className="space-y-8">
      <PageHeader
        icon={Cpu}
        title="Agent Pools"
        subtitle="Manage the agent pools your own launchers register with (TFE-compatible)"
        backTo={{ to: orgName ? `/app/${orgName}/settings` : '/settings', label: 'Back to Settings' }}
        action={addPoolAction}
        listState={listState}
      />

      {/* The organization's hosted capacity, read-only (#933, AC51). */}
      {orgName && <HostedCapacity orgName={orgName} />}

      {/* tfe_organization_default_settings: which pool workspaces default to, beside the pools. */}
      {orgName && <OrgDefaultExecution key={orgName} orgName={orgName} pools={pools} />}

      {loadFailed && (
        <ReadError message="Could not load agent pools" retry={() => { void refetchPools(); }} fetching={fetchingPools} />
      )}
      {loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="space-y-4">
          {!loadFailed && pools.length === 0 ? (
            <PageEmptyState
              icon={Cpu}
              title="No agent pools yet"
              description="Create one to register your own launchers."
              action={addPoolAction}
            />
          ) : (
            pools.map((pool, index) => {
              const isExpanded = expandedPools.has(pool.id);
              const launcherQuery = poolRunners[index];
              const runners = launcherQuery.data ?? [];

              return (
                <Surface
                  variant="glass"
                  key={pool.id}
                  className="overflow-hidden"
                >
                  {/* Pool Header */}
                  <div className="p-6">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex-1">
                        <button
                          onClick={() => togglePoolExpansion(pool.id)}
                          aria-label={isExpanded ? `Collapse ${pool.name}` : `Expand ${pool.name}`}
                          aria-expanded={isExpanded}
                          className="flex min-h-11 items-center gap-2 hover:text-primary transition-colors text-left sm:min-h-0"
                        >
                          {isExpanded ? (
                            <ChevronUp className="h-5 w-5 text-muted-foreground" />
                          ) : (
                            <ChevronDown className="h-5 w-5 text-muted-foreground" />
                          )}
                          <h3 className="text-lg font-semibold underline underline-offset-2">{pool.name}</h3>
                        </button>
                        <div className="flex items-center gap-1.5 mt-1 ml-7">
                          <span className="text-xs text-muted-foreground font-mono select-all cursor-text" title="Agent Pool ID">
                            ID: {pool.id}
                          </span>
                          <button
                            type="button"
                            onClick={() => { void copyPoolId(pool.id); }}
                            className="touch-target text-muted-foreground hover:text-foreground transition-colors"
                            title="Copy Pool ID"
                            aria-label="Copy agent pool ID"
                          >
                            {copiedPoolId === pool.id ? (
                              <Check className="h-3.5 w-3.5 text-green-500" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-2 mt-2 ml-7">
                          <Badge
                            variant="outline"
                            className={pool.organization_scoped
                              ? 'bg-teal-500/10 text-teal-600 dark:text-teal-400 border-teal-500/20'
                              : 'bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/20'
                            }
                          >
                            {pool.organization_scoped ? 'Organization-scoped' : 'Restricted'}
                          </Badge>
                          <Badge variant="outline" className="bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20">
                            {pool.agent_count} launcher{pool.agent_count !== 1 ? 's' : ''}
                          </Badge>
                          {!pool.organization_scoped && pool.allowed_workspace_ids.length > 0 && (
                            <Badge variant="outline" className="bg-green-500/10 text-green-600 dark:text-green-400 border-green-500/20">
                              {pool.allowed_workspace_ids.length} allowed {countNoun(pool.allowed_workspace_ids.length, 'workspace')}
                            </Badge>
                          )}
                          {!pool.organization_scoped && pool.allowed_project_ids.length > 0 && (
                            <Badge variant="outline" className="bg-green-500/10 text-green-600 dark:text-green-400 border-green-500/20">
                              {pool.allowed_project_ids.length} allowed {countNoun(pool.allowed_project_ids.length, 'project')}
                            </Badge>
                          )}
                          {pool.organization_scoped && pool.excluded_workspace_ids.length > 0 && (
                            <Badge variant="outline" className="bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20">
                              {pool.excluded_workspace_ids.length} excluded {countNoun(pool.excluded_workspace_ids.length, 'workspace')}
                            </Badge>
                          )}
                        </div>
                        <p className="text-sm text-muted-foreground mt-1 ml-7">Created {formatDate(pool.created_at)}</p>
                      </div>
                      <div className="flex gap-2">
                        <Button variant="outline" size="sm" onClick={(event) => openEdit(pool, event.currentTarget)}>
                          <Settings2 className="h-4 w-4 mr-1" />
                          Edit
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className={cn(dangerGhostIcon, 'h-9 w-9')}
                          onClick={() => setDeletePool(pool)}
                          aria-label={`Delete agent pool ${pool.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  </div>

                  {/* Runners Table (expandable) */}
                  {isExpanded && (
                    <div className="border-t border-gray-300/70 dark:border-white/5">
                      {/* The pool's settings and the deployment's, read-only here (#933, D15). */}
                      <PoolSettingsSummary pool={pool} />
                      {launcherQuery.isError && (
                        <ReadError message="Could not load launchers in this pool" retry={() => { void launcherQuery.refetch(); }} fetching={launcherQuery.isFetching} />
                      )}
                      {launcherQuery.isLoading ? (
                        <div className="flex items-center justify-center py-8">
                          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                        </div>
                      ) : !launcherQuery.isError && runners.length === 0 ? (
                        <div className="flex flex-col items-center justify-center py-8 text-center">
                          <Server className="h-8 w-8 text-muted-foreground/50 mb-2" />
                          <p className="text-sm text-muted-foreground">No launchers in this pool</p>
                        </div>
                      ) : runners.length > 0 && (
                        <div className="overflow-x-auto">
                          <table className="w-full text-sm">
                            <thead>
                              <tr className="border-b border-gray-300/70 dark:border-white/5 bg-muted/30">
                                <th scope="col" className="text-left py-3 px-4 font-medium text-muted-foreground">Launcher</th>
                                <th scope="col" className="text-left py-3 px-4 font-medium text-muted-foreground">Version</th>
                                <th scope="col" className="text-left py-3 px-4 font-medium text-muted-foreground">ID</th>
                                <th scope="col" className="text-left py-3 px-4 font-medium text-muted-foreground">IP Address</th>
                                <th scope="col" className="text-left py-3 px-4 font-medium text-muted-foreground" title="Set by the launcher's installer; not changeable here">Driver</th>
                                <th scope="col" className="text-left py-3 px-4 font-medium text-muted-foreground" title="Set by the launcher's installer; not changeable here">Network</th>
                                <th scope="col" className="text-left py-3 px-4 font-medium text-muted-foreground" title="Set by the launcher's installer; not changeable here">Node cache</th>
                                <th scope="col" className="text-left py-3 px-4 font-medium text-muted-foreground">Last Seen</th>
                              </tr>
                            </thead>
                            <tbody>
                              {runners.map((runner) => (
                                <tr key={runner.id} className="border-b border-gray-200/70 dark:border-white/5 last:border-0 hover:bg-muted/20">
                                  <td className="py-3 px-4">
                                    <div className="flex items-center gap-2">
                                      <Circle
                                        className={cn(
                                          'h-2.5 w-2.5 fill-current',
                                          runner.status === 'online' && 'text-green-500',
                                          runner.status === 'busy' && 'text-yellow-500',
                                          runner.status === 'offline' && 'text-gray-400',
                                          runner.status === 'error' && 'text-red-500'
                                        )}
                                      />
                                      <div>
                                        <Link
                                          to={`/app/${orgName}/settings/runners/${runner.id}`}
                                          className="font-medium hover:underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center"
                                        >
                                          {runner.name}
                                        </Link>
                                        <p className="text-xs text-muted-foreground capitalize">{runner.status}</p>
                                      </div>
                                    </div>
                                  </td>
                                  <td className="py-3 px-4 text-muted-foreground">
                                    {runner.tofu_version || runner.ansible_version || runner.agent_version || '-'}
                                  </td>
                                  <td className="py-3 px-4 font-mono text-xs text-muted-foreground">
                                    {runner.id.slice(0, 8)}...
                                  </td>
                                  <td className="py-3 px-4 text-muted-foreground">
                                    {runner.ip_address || '-'}
                                  </td>
                                  <td className="py-3 px-4 text-muted-foreground" data-testid="runner-driver">
                                    <LauncherDriver driver={runner.driver} hostedStrict={runner.hosted_strict} />
                                  </td>
                                  <td className="py-3 px-4 text-muted-foreground" data-testid="runner-network-mode">
                                    {networkModeLabel(runner.network_mode)}
                                  </td>
                                  <td className="py-3 px-4 text-muted-foreground" data-testid="runner-node-cache">
                                    {runner.local_cache
                                      ? (runner.local_cache_size_limit ? formatBytes(runner.local_cache_size_limit) : 'On')
                                      : 'Off'}
                                    {runner.cache_verification === 'offline' && <span className="ml-1 text-xs">(offline verification)</span>}
                                  </td>
                                  <td className="py-3 px-4 text-muted-foreground">
                                    {runner.last_heartbeat_at
                                      ? formatTimeAgo(runner.last_heartbeat_at)
                                      : 'Never'}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                      {/* Agent tokens (tfe_agent_token): credentials launchers present to register into this pool */}
                      <div
                        className="border-t border-gray-300/70 dark:border-white/5 scroll-mt-24"
                        id={pool.id === focusPool ? 'agent-tokens' : undefined}
                        ref={pool.id === focusPool ? (el) => {
                          // The linked pool arrives open. Bring its tokens into view once.
                          if (!el || focusedOnce.current) return;
                          focusedOnce.current = true;
                          el.scrollIntoView({ block: 'start' });
                        } : undefined}
                      >
                        <AgentPoolTokens poolId={pool.id} />
                      </div>
                      {/* Identity bindings (#933, D8): the cloud identities this pool's jobs may run as. */}
                      <div className="border-t border-gray-300/70 dark:border-white/5">
                        <AgentPoolIdentityBindings poolId={pool.id} />
                      </div>
                      {/* Registry pull Secrets (#933, D8): what this pool's job pods pull private run images with. */}
                      <div className="border-t border-gray-300/70 dark:border-white/5">
                        <AgentPoolPullSecrets poolId={pool.id} orgName={orgName ?? ''} />
                      </div>
                      <div className="border-t border-gray-300/70 dark:border-white/5">
                        <DeploymentSettingsPanel />
                      </div>
                    </div>
                  )}
                </Surface>
              );
            })
          )}
        </div>
      )}

      {/* Create dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <PageDialogContent>
          <DialogHeader>
            <DialogTitle>Create agent pool</DialogTitle>
            <DialogDescription>Pools group launchers and scope which workspaces can use them.</DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => { void handleCreate(e); }} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="create-name">Name</Label>
              <Input
                id="create-name"
                value={createForm.name}
                onChange={(e) => setCreateForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="e.g. prod-pool"
                disabled={creating}
              />
            </div>
            <div className="flex items-center gap-2">
              <Switch
                id="create-org-scoped"
                checked={createForm.organization_scoped}
                onCheckedChange={(v) => setCreateForm((p) => ({ ...p, organization_scoped: v }))}
              />
              <Label htmlFor="create-org-scoped">Organization-scoped (available to all workspaces unless excluded)</Label>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <GradientButton ramp="app" className="w-auto px-4 py-2" type="submit" disabled={creating || !createForm.name.trim()}>
                {creating ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
                Create
              </GradientButton>
            </DialogFooter>
          </form>
        </PageDialogContent>
      </Dialog>

      {/* Edit dialog */}
      <Dialog open={!!editPool} onOpenChange={(open) => { if (!open) setEditPool(null); }}>
        <PageDialogContent
          className="max-w-lg max-h-[90vh] overflow-y-auto"
          onCloseAutoFocus={(event) => {
            if (!editOpener.current?.isConnected) return;
            event.preventDefault();
            editOpener.current.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>Edit agent pool</DialogTitle>
            <DialogDescription>Update name, scoping, and allowed/excluded workspaces and projects.</DialogDescription>
          </DialogHeader>
          {(scopeQuery.isError || workspaceChoices.isError) && (
            <ReadError message="Could not load assignment projects and workspaces" retry={() => { void scopeQuery.refetch(); void workspaceChoices.refetch(); }} fetching={scopeQuery.isFetching || workspaceChoices.isFetching} />
          )}
          {editPool && (
            <form onSubmit={(e) => { void handleUpdate(e); }} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="edit-name">Name</Label>
                <Input
                  id="edit-name"
                  value={editForm.name}
                  onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))}
                  disabled={saving}
                />
              </div>
              <div className="flex items-center gap-2">
                <Switch
                  id="edit-org-scoped"
                  checked={editForm.organization_scoped}
                  onCheckedChange={(v) => setEditForm((p) => ({ ...p, organization_scoped: v }))}
                />
                <Label htmlFor="edit-org-scoped">Organization-scoped</Label>
              </div>
              <div className="space-y-2">
                <Label htmlFor="agentpools-allowed-workspaces">Allowed workspaces {editForm.organization_scoped && <span className="text-xs text-muted-foreground">(selecting disables org-scoped)</span>}</Label>
                <WorkspacePicker
                  org={orgName ?? ''}
                  id="agentpools-allowed-workspaces"
                  removalLabel="allowed workspace"
                  selectedIds={editForm.allowed_workspace_ids}
                  excludedIds={editForm.excluded_workspace_ids}
                  onToggle={toggleAllowedWorkspace}
                  legacy={
                    <>
                      <Select value="" onValueChange={(v) => v && toggleAllowedWorkspace(v)}>
                        <SelectTrigger ref={allowedWorkspacePicker} id="agentpools-allowed-workspaces"><SelectValue placeholder="Add workspace…" /></SelectTrigger>
                        <SelectContent emptyMessage="No workspaces available">
                          {availableForAllowed.map((w) => (
                            <SelectItem key={w.id} value={w.id}>
                              {w.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {editForm.allowed_workspace_ids.map((id) => {
                          const w = workspaces.find((x) => x.id === id);
                          return (
                            <button
                              type="button"
                              key={id}
                              aria-label={`Remove allowed workspace ${w?.name ?? id}`}
                              className={cn(badgeVariants({ variant: 'outline' }), 'max-sm:min-h-11 max-sm:min-w-11 justify-center cursor-pointer bg-green-500/10 text-foreground border-green-500/20 hover:bg-red-500/20 hover:border-red-500/30 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background')}
                              onClick={(event) => {
                                focusAfterRemovingChip(event.currentTarget, allowedWorkspacePicker.current);
                                toggleAllowedWorkspace(id);
                              }}
                            >
                              {w?.name ?? id} <span aria-hidden="true">×</span>
                            </button>
                          );
                        })}
                      </div>
                    </>
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="agentpools-allowed-projects">Allowed projects {editForm.organization_scoped && <span className="text-xs text-muted-foreground">(selecting disables org-scoped)</span>}</Label>
                <Select value="" onValueChange={(v) => v && toggleAllowedProject(v)}>
                  <SelectTrigger ref={allowedProjectPicker} id="agentpools-allowed-projects"><SelectValue placeholder="Add project…" /></SelectTrigger>
                  <SelectContent emptyMessage="No projects available">
                    {availableProjects.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <div className="flex flex-wrap gap-1 mt-1">
                  {editForm.allowed_project_ids.map((id) => {
                    const p = projects.find((x) => x.id === id);
                    return (
                      <button
                        type="button"
                        key={id}
                        aria-label={`Remove allowed project ${p?.name ?? id}`}
                        className={cn(badgeVariants({ variant: 'outline' }), 'max-sm:min-h-11 max-sm:min-w-11 justify-center cursor-pointer bg-green-500/10 text-foreground border-green-500/20 hover:bg-red-500/20 hover:border-red-500/30 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background')}
                        onClick={(event) => {
                          focusAfterRemovingChip(event.currentTarget, allowedProjectPicker.current);
                          toggleAllowedProject(id);
                        }}
                      >
                        {p?.name ?? id} <span aria-hidden="true">×</span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="agentpools-excluded-workspaces-only-applies-when-org-scoped">Excluded workspaces <span className="text-xs text-muted-foreground">(only applies when org-scoped)</span></Label>
                <WorkspacePicker
                  org={orgName ?? ''}
                  id="agentpools-excluded-workspaces-only-applies-when-org-scoped"
                  removalLabel="excluded workspace"
                  selectedIds={editForm.excluded_workspace_ids}
                  excludedIds={editForm.allowed_workspace_ids}
                  onToggle={toggleExcludedWorkspace}
                  legacy={
                    <>
                      <Select value="" onValueChange={(v) => v && toggleExcludedWorkspace(v)}>
                        <SelectTrigger ref={excludedWorkspacePicker} id="agentpools-excluded-workspaces-only-applies-when-org-scoped"><SelectValue placeholder="Add workspace…" /></SelectTrigger>
                        <SelectContent emptyMessage="No workspaces available">
                          {availableForExcluded.map((w) => (
                            <SelectItem key={w.id} value={w.id}>
                              {w.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {editForm.excluded_workspace_ids.map((id) => {
                          const w = workspaces.find((x) => x.id === id);
                          return (
                            <button
                              type="button"
                              key={id}
                              aria-label={`Remove excluded workspace ${w?.name ?? id}`}
                              className={cn(badgeVariants({ variant: 'outline' }), 'max-sm:min-h-11 max-sm:min-w-11 justify-center cursor-pointer bg-red-500/10 text-foreground border-red-500/20 hover:bg-red-500/30 hover:border-red-500/40 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background')}
                              onClick={(event) => {
                                focusAfterRemovingChip(event.currentTarget, excludedWorkspacePicker.current);
                                toggleExcludedWorkspace(id);
                              }}
                            >
                              {w?.name ?? id} <span aria-hidden="true">×</span>
                            </button>
                          );
                        })}
                      </div>
                    </>
                  }
                />
              </div>
              {/* The native pool settings (#933, D4, D7). */}
              <div className="space-y-4 rounded-xl border border-gray-200 dark:border-white/10 p-4">
                <div>
                  <h4 className="text-sm font-semibold">Job placement</h4>
                  <p className="text-xs text-muted-foreground">How this pool's launchers place each job.</p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="CPU limit" hint="Cores (0.5, 2) or millicores (500m), at least 10m." hintSize="sm">
                    <Input id="edit-cpu-limit" value={editForm.cpu_limit} placeholder="e.g. 1500m"
                      onChange={(e) => setEditForm((p) => ({ ...p, cpu_limit: e.target.value }))} />
                  </Field>
                  <Field label="Memory limit" hint="Bytes, or a number with Mi or Gi (512Mi, 2Gi), at least 6Mi." hintSize="sm">
                    <Input id="edit-memory-limit" value={editForm.memory_limit} placeholder="e.g. 2Gi"
                      onChange={(e) => setEditForm((p) => ({ ...p, memory_limit: e.target.value }))} />
                  </Field>
                </div>
                <div className="flex items-center gap-2">
                  <Switch id="edit-limits-required" checked={editForm.limits_required}
                    onCheckedChange={(v) => setEditForm((p) => ({ ...p, limits_required: v }))} />
                  <Label htmlFor="edit-limits-required">Refuse a job whose limits the launcher cannot enforce</Label>
                </div>
                <Field label="Keep a failed job for (minutes)" hint="Leaves a failed job's container or pod in place this long, to inspect it." hintSize="sm">
                  <Input id="edit-keep-failed" type="number" min={0} inputMode="numeric" value={editForm.keep_failed_minutes} placeholder="0 removes it at once"
                    onChange={(e) => setEditForm((p) => ({ ...p, keep_failed_minutes: e.target.value }))} />
                </Field>
                <div className="flex items-center gap-2">
                  <Switch id="edit-local-readthrough" checked={editForm.local_readthrough}
                    onCheckedChange={(v) => setEditForm((p) => ({ ...p, local_readthrough: v }))} />
                  <Label htmlFor="edit-local-readthrough">Keep a node-local copy of the organization's cache</Label>
                </div>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setEditPool(null)}>
                  Cancel
                </Button>
                <GradientButton ramp="app" className="w-auto px-4 py-2" type="submit" disabled={saving || !editForm.name.trim()}>
                  {saving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
                  Save
                </GradientButton>
              </DialogFooter>
            </form>
          )}
        </PageDialogContent>
      </Dialog>

      {/* Delete confirmation */}
      <Dialog open={!!deletePool} onOpenChange={(open) => { if (!open) setDeletePool(null); }}>
        <PageDialogContent>
          <DialogHeader>
            <DialogTitle>Delete agent pool</DialogTitle>
            <DialogDescription>
              {deletePool && (
                <>Delete &quot;{deletePool.name}&quot;? This cannot be undone. Remove all launchers from this pool before deleting it.</>
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeletePool(null)}>Cancel</Button>
            <Button variant="destructive" onClick={() => { void handleDelete(); }} disabled={deleting}>
              {deleting ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              Delete
            </Button>
          </DialogFooter>
        </PageDialogContent>
      </Dialog>
    </Page>
  );
}
