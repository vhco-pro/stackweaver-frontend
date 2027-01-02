// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// eslint-disable-next-line no-restricted-imports -- the repository-search auto-focus is a legitimate DOM effect
import { useState, useEffect, useRef } from 'react';
import { useHref } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { GradientButton } from '@/components/ui/gradient-button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { apiErrorDetail } from '@/lib/apiError';
import { toast } from '@/lib/toast';
import { Loader2, GitBranch, Plus, AlertTriangle } from 'lucide-react';
import { getVcsManageUrl, matchesRepositoryName, vcsCanBrowse } from '@/lib/vcs';
import { workspacesApi, vcsConnectionsApi, agentPoolsApi, terraformVersionsApi, type AutoApplyPolicy, type Workspace } from '@/api/client';
import { ManualVcsRepository } from '@/components/vcs/ManualVcsRepository';
import { VcsConnectionLoadError } from '@/components/vcs/VcsConnectionLoadError';
import { VCSProviderSelector } from '@/components/vcs/VCSProviderSelector';
import { VCSProjectSelect } from '@/components/vcs/VCSProjectSelect';
import { Badge } from '@/components/ui/badge';
import { effectiveSettingsApi } from '@/api/runPlacement';
import { IdentityBindingSelect, InheritedHint, RunImageSelect } from '@/components/settings/RunPlacementFields';
import { ReadError } from '@/components/layout/ReadError';
import { useDefaultExecutionPool } from '@/hooks/useDefaultExecutionPool';
import { useIdentityBindingOptions, useRunImages } from '@/hooks/useRunPlacement';
import { bindingLabel, runImageLabel } from '@/lib/runPlacement';
import {
  vcsConnectionExists,
  workspaceRepositoryUpdate,
  defaultBranchLabel,
  defaultBranchOption,
  hasStateInvalidatingChanges,
} from './EditWorkspaceDialog.helpers';
import { Field, FieldHint } from '@/components/ui/field';
import { VcsConnectionOption } from '@/components/vcs/VcsConnectionOption';
import { WorkspaceVersionField, type WorkspaceVersionChoice } from './WorkspaceVersionField';

interface EditWorkspaceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgName: string;
  workspace: Workspace | null;
  onUpdated?: (name: string) => void;
  reselectRepository?: boolean;
}

export function EditWorkspaceDialog({
  open,
  onOpenChange,
  orgName,
  workspace,
  onUpdated,
  reselectRepository,
}: EditWorkspaceDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto pb-6">
        <DialogHeader>
          <DialogTitle>Edit Workspace</DialogTitle>
          <DialogDescription>
            Update workspace settings. Some changes may affect existing state and runs.
          </DialogDescription>
        </DialogHeader>

        {/* The body mounts fresh each time the dialog opens (Radix unmounts closed
            content), so all form fields initialize straight from the workspace via
            useState initializers - no form-sync effect needed. Keyed by workspace id
            so switching the target workspace re-initializes cleanly. */}
        {workspace && (
          <EditWorkspaceFormBody
            key={workspace.id}
            orgName={orgName}
            workspace={workspace}
            onOpenChange={onOpenChange}
            onUpdated={onUpdated}
            reselectRepository={reselectRepository}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

interface EditWorkspaceFormBodyProps {
  orgName: string;
  workspace: Workspace;
  onOpenChange: (open: boolean) => void;
  onUpdated?: (name: string) => void;
  reselectRepository?: boolean;
}

function EditWorkspaceFormBody({
  orgName,
  workspace,
  onOpenChange,
  onUpdated,
  reselectRepository,
}: EditWorkspaceFormBodyProps) {
  const vcsConnectionsHref = useHref(`/app/${orgName}/settings/vcs-connections`);
  const queryClient = useQueryClient();
  const [updating, setUpdating] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [disconnectError, setDisconnectError] = useState('');
  const disconnectButtonRef = useRef<HTMLButtonElement>(null);

  // Form state - initialized directly from the workspace (mount == dialog open).
  const [originalVcs] = useState(() => ({
    vcsConnectionId: workspace.vcs_connection_id ? String(workspace.vcs_connection_id) : '',
    selectedRepository: workspace.vcs_repository ?? '',
    repositoryId: workspace.vcs_repository_id,
    branch: workspace.vcs_branch ?? '',
    ingressSubmodules: workspace.ingress_submodules ?? false,
  }));
  const [originalSettings] = useState(() => ({
    name: workspace.name || '',
    description: workspace.description ?? '',
    workingDirectory: workspace.working_directory ?? '',
    executionMode: workspace.execution_overwritten === false ? 'inherit' : workspace.execution_mode || 'remote',
    agentPoolId: workspace.agent_pool_id ?? '',
    runImageId: workspace.run_image_id ?? '',
    identityBindingId: workspace.identity_binding_id ?? '',
  }));
  const [name, setName] = useState(originalSettings.name);
  const [description, setDescription] = useState(originalSettings.description);
  const [vcsConnectionId, setVcsConnectionId] = useState(originalVcs.vcsConnectionId);
  const [selectedVcsProject, setSelectedVcsProject] = useState<string>('');
  const [selectedRepository, setSelectedRepository] = useState(reselectRepository ? '' : originalVcs.selectedRepository);
  const [pickedRepositoryId, setPickedRepositoryId] = useState<string>();
  const [selectedBranch, setSelectedBranch] = useState(originalVcs.branch);
  const [workingDirectory, setWorkingDirectory] = useState(originalSettings.workingDirectory);
  const workingDirectoryError = [...workingDirectory].length > 500 ? 'Working Directory must be at most 500 characters.' : undefined;
  // Null until the user edits the version. An unrelated save leaves the stored setting alone.
  const [versionChoice, setVersionChoice] = useState<WorkspaceVersionChoice | null>(null);
  const [autoQueueChoice, setAutoQueueChoice] = useState<boolean>();
  const storedAutoQueueRuns = workspace.auto_queue_runs ?? false;
  const autoQueueRuns = autoQueueChoice ?? storedAutoQueueRuns;
  const [ingressSubmodules, setIngressSubmodules] = useState(originalVcs.ingressSubmodules);
  const [autoApplyChoice, setAutoApplyChoice] = useState<boolean>();
  const storedAutoApply = workspace.auto_apply ?? false;
  const [runTriggerChoice, setRunTriggerChoice] = useState<boolean>();
  const storedRunTrigger = workspace.auto_apply_run_trigger ?? false;
  const autoApplyRunTrigger = runTriggerChoice ?? storedRunTrigger;
  const [policyChoice, setPolicyChoice] = useState<AutoApplyPolicy>();
  const [expiryChoice, setExpiryChoice] = useState<string>();
  const policySupported = workspace.auto_apply_policy !== undefined;
  const expirySupported = policySupported && workspace.plan_expiry_hours !== undefined;
  const autoApply = autoApplyChoice ?? storedAutoApply;
  // On unless the workspace says otherwise, the same reading the new-run dialog uses.
  const [allowDestroyPlanChoice, setAllowDestroyPlanChoice] = useState<boolean>();
  const storedAllowDestroyPlan = workspace.allow_destroy_plan !== false;
  const allowDestroyPlan = allowDestroyPlanChoice ?? storedAllowDestroyPlan;
  // 'inherit' takes the project's and organization's execution settings (TFE setting-overwrites false).
  // An API that predates the stored flag sends no execution_overwritten; the dialog then offers no
  // Inherit choice.
  const inheritSupported = workspace.execution_overwritten !== undefined;
  const [executionMode, setExecutionMode] = useState(originalSettings.executionMode);
  const [agentPoolId, setAgentPoolId] = useState(originalSettings.agentPoolId);
  const [forceDeleteChoice, setForceDeleteChoice] = useState<boolean>();
  const storedForceDelete = workspace.force_delete ?? false;
  const forceDelete = forceDeleteChoice ?? storedForceDelete;
  // '' inherits from the project, the organization or the platform (#933, D0).
  const [runImageId, setRunImageId] = useState(originalSettings.runImageId);
  const [identityBindingId, setIdentityBindingId] = useState(originalSettings.identityBindingId);
  const effectiveSettingsKey = ['effectiveSettings', 'workspace', workspace.id];
  const effectiveQuery = useQuery({
    queryKey: effectiveSettingsKey,
    queryFn: () => effectiveSettingsApi.get('workspace', workspace.id),
  });
  const effective = effectiveQuery.data;
  const savedPool = effective?.agent_pool_id;
  const inheritedPoolFromWorkspace = savedPool && savedPool.level !== 'workspace' ? savedPool : undefined;
  const inheritedPool = useDefaultExecutionPool(orgName, workspace.project_id,
    executionMode === 'inherit' && !inheritedPoolFromWorkspace && !effectiveQuery.isPending);
  const bindingPoolId = executionMode === 'inherit'
    ? inheritedPoolFromWorkspace ? inheritedPoolFromWorkspace.value : inheritedPool.data
    : executionMode === 'agent' ? agentPoolId || undefined : null;
  const effectiveVersion = effective?.tofu_version;
  const storedVersion = effectiveVersion?.level === 'workspace'
    ? effectiveVersion.setting ?? (workspace.terraform_version || effectiveVersion.value || '')
    : '';
  const terraformVersion: WorkspaceVersionChoice = versionChoice ?? {
    kind: effectiveVersion?.setting && storedVersion !== 'latest' ? 'constraint' : 'version',
    value: storedVersion,
  };
  const { data: runImages } = useRunImages(orgName);
  const { data: bindingOptions } = useIdentityBindingOptions(orgName);
  const [repositorySearch, setRepositorySearch] = useState<string>('');
  const [repositorySelectOpen, setRepositorySelectOpen] = useState(false);
  const repositorySearchInputRef = useRef<HTMLInputElement>(null);

  const { vcsConnectionId: originalVcsConnectionId, selectedRepository: originalRepository, branch: originalBranch } = originalVcs;

  // Org-level reference data: OpenTofu versions and agent pools.
  const { data: orgData } = useQuery({
    queryKey: ['edit-workspace-data', orgName],
    queryFn: async () => {
      const [tfRes, poolsRes] = await Promise.all([
        terraformVersionsApi.listEnabled().catch(() => undefined),
        agentPoolsApi.list(orgName).catch(() => ({ data: [] })),
      ]);
      return {
        tfVersions: Array.isArray(tfRes?.data) ? tfRes.data : [],
        versionConstraints: tfRes?.meta?.['workspace-version-constraints'] === true,
        agentPools: Array.isArray(poolsRes?.data) ? poolsRes.data : [],
      };
    },
    enabled: !!orgName,
  });
  const availableTfVersions = orgData?.tfVersions ?? [];
  const agentPools = orgData?.agentPools ?? [];
  const projectFilter = workspace.project_id || 'none';
  const { data: vcsConnections = [], isLoading: loadingVCS, isSuccess: loadedVCS, isError: vcsError, refetch: refetchVCS } = useQuery({
    queryKey: ['vcsConnections', orgName, projectFilter],
    queryFn: () => vcsConnectionsApi.list(orgName, projectFilter),
    enabled: !!orgName,
  });
  const selectedConnection = vcsConnections.find(conn => conn.id === vcsConnectionId);
  const manualRepository = selectedConnection && !vcsCanBrowse(selectedConnection, 'repository-listing') ? selectedConnection : undefined;
  const genericGit = selectedConnection?.provider === 'git';
  const currentVcs = { vcsConnectionId, selectedRepository, repositoryId: pickedRepositoryId, branch: selectedBranch, ingressSubmodules: !genericGit && ingressSubmodules };

  const connectionReady = !loadingVCS && vcsConnections.length > 0;
  const repoConnectionValid = connectionReady && vcsConnectionExists(vcsConnections, vcsConnectionId);

  // Repositories for the selected connection (+ optional Azure DevOps project).
  const repositoriesEnabled = repoConnectionValid && !manualRepository;
  const { data: repositories = [], isLoading: loadingRepos, isFetching: fetchingRepos, isSuccess: loadedRepos, error: reposError, refetch: refetchRepos } = useQuery({
    queryKey: ['edit-workspace-repos', vcsConnectionId, selectedVcsProject, orgName],
    queryFn: async () => {
      const repos = await vcsConnectionsApi.listAllRepositories(vcsConnectionId, selectedVcsProject || undefined);
      return Array.isArray(repos) ? repos : [];
    },
    enabled: repositoriesEnabled,
  });

  // Branches for the selected repository.
  const savedSelection = !pickedRepositoryId && vcsConnectionId === originalVcsConnectionId && selectedRepository === originalRepository;
  const branchRepository = (savedSelection && workspace.vcs_repository_current) || selectedRepository;
  const branchRepositoryId = pickedRepositoryId ?? (savedSelection ? workspace.vcs_repository_id : undefined);
  const [repoOwner, repoName] = branchRepository.split('/');
  const { data: branches = [], isLoading: loadingBranches, error: branchesError } = useQuery({
    queryKey: ['edit-workspace-branches', vcsConnectionId, branchRepository, orgName, branchRepositoryId],
    queryFn: async () => {
      const list = await vcsConnectionsApi.listBranches(vcsConnectionId, repoOwner, repoName, branchRepositoryId);
      return Array.isArray(list) ? list : [];
    },
    enabled: repoConnectionValid && !manualRepository && !!repoOwner && !!repoName,
  });

  const repositoryDefaultBranch = repositories.find(repo =>
    branchRepositoryId ? repo.id === branchRepositoryId : repo.full_name === branchRepository,
  )?.default_branch;

  // Auto-focus the repository search input when the select opens.
  useEffect(() => {
    if (repositorySelectOpen && repositorySearchInputRef.current) {
      const id = setTimeout(() => {
        repositorySearchInputRef.current?.focus();
      }, 100);
      return () => clearTimeout(id);
    }
  }, [repositorySelectOpen]);

  // Choosing the saved connection again restores its repository and branch.
  const handleVcsConnectionChange = (newId: string) => {
    if (newId === vcsConnectionId || (!newId && originalVcsConnectionId)) return;
    const back = !reselectRepository && !!newId && newId === originalVcsConnectionId;
    setVcsConnectionId(newId);
    setSelectedVcsProject('');
    setSelectedRepository(back ? originalRepository : '');
    setPickedRepositoryId(undefined);
    setSelectedBranch(back ? originalBranch : '');
  };

  const disconnectRepository = async () => {
    setUpdating(true);
    setDisconnectError('');
    try {
      await workspacesApi.update(orgName, workspace.name, { vcs_connection_id: null });
      toast.success('Repository disconnected');
      setConfirmDisconnect(false);
      onOpenChange(false);
      onUpdated?.(workspace.name);
    } catch (error: unknown) {
      setDisconnectError(error instanceof Error ? error.message : 'Could not disconnect the repository');
    } finally {
      setUpdating(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (workingDirectoryError) return;

    if (!name.trim()) {
      toast.error('Workspace name is required');
      return;
    }
    if (versionChoice?.kind === 'constraint' && !versionChoice.value.trim()) {
      toast.error('Version constraint is required');
      return;
    }

    const expiry = expirySupported && expiryChoice !== undefined ? Number(expiryChoice) : undefined;
    if (expiry !== undefined && (!expiryChoice?.trim() || !Number.isInteger(expiry) || expiry < 0 || expiry > 8760)) {
      toast.error('Enter a whole number from 0 to 8760 for the plan confirmation window.');
      return;
    }

    if ((reselectRepository || vcsConnectionId) && !selectedRepository) {
      toast.error('Choose a repository for this connection');
      return;
    }

    setUpdating(true);

    try {
      // On the first link, send the checkbox value to override the API's default of true.
      const linksFirstRepository = !originalRepository && !!selectedRepository;
      const executionChanged = executionMode !== originalSettings.executionMode ||
        (executionMode === 'agent' && agentPoolId !== originalSettings.agentPoolId);
      const updatedName = name !== originalSettings.name ? name.trim() : undefined;
      const saved = await workspacesApi.update(orgName, workspace.name, {
        name: updatedName,
        // Clearing a field sends an empty string.
        description: description !== originalSettings.description ? description.trim() : undefined,
        ...workspaceRepositoryUpdate(currentVcs, originalVcs),
        working_directory: workingDirectory !== originalSettings.workingDirectory ? workingDirectory.trim() : undefined,
        // Untouched, the version is not sent, so an unrelated save never stamps a pin; Inherit sends
        // null, which clears the workspace's own version (#1069, Q4).
        terraform_version: versionChoice === null ? undefined : versionChoice.value || null,
        auto_queue_runs: linksFirstRepository || autoQueueRuns !== storedAutoQueueRuns ? autoQueueRuns : undefined,
        auto_apply: autoApply !== storedAutoApply ? autoApply : undefined,
        auto_apply_run_trigger: autoApplyRunTrigger !== storedRunTrigger ? autoApplyRunTrigger : undefined,
        auto_apply_policy: policySupported && policyChoice !== workspace.auto_apply_policy ? policyChoice : undefined,
        plan_expiry_hours: expiry !== workspace.plan_expiry_hours ? expiry : undefined,
        allow_destroy_plan: allowDestroyPlan !== storedAllowDestroyPlan ? allowDestroyPlan : undefined,
        // Null clears the pool, which also takes the workspace out of agent mode, so Agent without a
        // chosen pool leaves it out.
        ...(executionChanged && {
          execution_mode: executionMode === 'inherit' ? undefined : executionMode,
          agent_pool_id: executionMode === 'inherit' ? undefined : executionMode === 'agent' ? agentPoolId || undefined : null,
          execution_overwritten: inheritSupported ? executionMode !== 'inherit' : undefined,
        }),
        force_delete: forceDelete !== storedForceDelete ? forceDelete : undefined,
        run_image_id: runImageId !== originalSettings.runImageId ? runImageId : undefined,
        identity_binding_id: identityBindingId !== originalSettings.identityBindingId ? identityBindingId : undefined,
      });

      await queryClient.invalidateQueries({ queryKey: effectiveSettingsKey });
      toast.success('Workspace updated successfully');
      onOpenChange(false);
      void queryClient.invalidateQueries({ queryKey: ['workspaces', orgName] });
      onUpdated?.(saved?.name || updatedName || workspace.name);
    } catch (error: unknown) {
      console.error('Failed to update workspace:', error);
      toast.error(apiErrorDetail(error, 'Failed to update workspace'));
    } finally {
      setUpdating(false);
    }
  };

  const filteredRepositories = repositories.filter(repo =>
    repo.name.toLowerCase().includes(repositorySearch.toLowerCase()) ||
    repo.full_name.toLowerCase().includes(repositorySearch.toLowerCase())
  );

  const showStateWarning = hasStateInvalidatingChanges(currentVcs, originalVcs);

  return (
    <>
      {showStateWarning && (
        <div className="mb-4 p-4 border border-yellow-500/50 bg-yellow-50 dark:bg-yellow-900/10 rounded-lg">
          <div className="flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 text-yellow-600 dark:text-yellow-500 mt-0.5" />
            <div className="text-sm">
              <strong className="text-yellow-800 dark:text-yellow-400">Warning:</strong>
              <p className="text-yellow-700 dark:text-yellow-300 mt-1">
                Changing the VCS connection, repository, or branch may invalidate existing state and affect future runs.
                The workspace will pull from a different source, which could cause issues if the new source has different Terraform code.
              </p>
            </div>
          </div>
        </div>
      )}

      <form onSubmit={(e) => { void handleSubmit(e); }} className="space-y-4 pb-4">
        {/* Name */}
        <Field label="Name" required hint="Alphanumeric characters, hyphens, and underscores only" hintSize="sm">
          <Input
            id="edit-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="my-workspace"
            required
          />
        </Field>

        {/* Description */}
        <div className="space-y-2">
          <Label htmlFor="edit-description">Description</Label>
          <Input
            id="edit-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Workspace description"
          />
        </div>

        {/* VCS Connection */}
        <div role="group" aria-labelledby="edit-vcs-connection-label" className="space-y-2">
          <Label id="edit-vcs-connection-label">VCS Connection (Optional)</Label>
          {loadedVCS && vcsConnectionId && !repoConnectionValid && <FieldHint>VCS connection not available</FieldHint>}
          {loadingVCS ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading VCS connections...
            </div>
          ) : vcsError ? (
            <VcsConnectionLoadError retry={() => { void refetchVCS(); }} />
          ) : vcsConnections.length === 0 ? (
            <VCSProviderSelector
              orgName={orgName}
              projectFilter={projectFilter}
              selectedConnectionId={undefined}
              onConnectionSelect={(id) => { handleVcsConnectionChange(id || ''); }}
              showConfigureOption={false}
            />
          ) : (
            <div className="space-y-2">
              {vcsConnections.map((conn) => {
                const connIdStr = String(conn.id);
                const stateVcsId = String(vcsConnectionId || '');
                // vcsConnectionId is initialized from the workspace at mount, so the
                // state value is the single source of truth for selection.
                const isSelected = stateVcsId === connIdStr && stateVcsId !== '';
                return (
                  <VcsConnectionOption
                    key={conn.id}
                    connection={conn}
                    // A workspace's own connection cannot be cleared here, only replaced.
                    className={isSelected && originalVcsConnectionId ? 'cursor-default' : undefined}
                    selected={isSelected}
                    onToggle={() => {
                      handleVcsConnectionChange(isSelected ? '' : connIdStr);
                    }}
                  />
                );
              })}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => { window.open(vcsConnectionsHref, '_blank'); }}
                className="w-full text-xs"
              >
                <Plus className="h-3 w-3 mr-2" />
                Connect to a different VCS
              </Button>
            </div>
          )}
          {(originalRepository || originalVcsConnectionId) && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              ref={disconnectButtonRef}
              disabled={updating}
              onClick={() => {
                setDisconnectError('');
                setConfirmDisconnect(true);
              }}
            >
              Disconnect repository
            </Button>
          )}
        </div>

        {/* Project scoping (Azure DevOps only) */}
        {repoConnectionValid && (
          <VCSProjectSelect
            connectionId={vcsConnectionId}
            provider={vcsConnections.find(c => c.id === vcsConnectionId)?.provider}
            value={selectedVcsProject}
            onChange={(project) => {
              setSelectedVcsProject(project);
              setSelectedRepository(''); setPickedRepositoryId(undefined);
              setSelectedBranch('');
            }}
          />
        )}

        {/* Repository (conditional on VCS connection) */}
        {manualRepository && (
          <ManualVcsRepository connection={manualRepository} repository={selectedRepository} branch={selectedBranch}
            onRepositoryChange={value => { setSelectedRepository(value); setPickedRepositoryId(undefined); setSelectedBranch(''); }} onBranchChange={setSelectedBranch} />
        )}
        {repositoriesEnabled && (loadingRepos || reposError || loadedRepos) && (
          <div className="space-y-2">
            <Label htmlFor="edit-repository">Repository *</Label>
            {loadingRepos ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading repositories...
              </div>
            ) : reposError ? (
              <VcsConnectionLoadError message={reposError.message} isFetching={fetchingRepos} retry={() => { void refetchRepos(); }} />
            ) : repositories.length === 0 ? (
              <div className="text-sm text-muted-foreground space-y-2">
                <p>No repositories found for this connection.</p>
                {(() => {
                  const conn = vcsConnections.find(c => c.id === vcsConnectionId);
                  const manageUrl = conn
                    ? getVcsManageUrl(conn.provider, conn.installation_id ?? '', conn.account_name ?? '', conn.account_type ?? '')
                    : null;
                  return manageUrl ? (
                    <a
                      href={manageUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="underline"
                    >
                      Configure installation repository access on {conn?.provider === 'github' ? 'GitHub' : 'VCS provider'}
                    </a>
                  ) : null;
                })()}
              </div>
            ) : (
              <Select
                value={branchRepository}
                onValueChange={(value) => {
                  setSelectedRepository(value);
                  setPickedRepositoryId(repositories.find(repo => repo.full_name === value)?.id || undefined);
                  const sameRepository = vcsConnectionId === originalVcsConnectionId
                    && (matchesRepositoryName(selectedConnection?.provider, value, originalRepository)
                      || matchesRepositoryName(selectedConnection?.provider, value, workspace.vcs_repository_current));
                  setSelectedBranch(sameRepository ? originalBranch : '');
                }}
                open={repositorySelectOpen}
                onOpenChange={setRepositorySelectOpen}
                required
              >
                <SelectTrigger id="edit-repository">
                  <SelectValue placeholder="Select a repository" />
                </SelectTrigger>
                <SelectContent className="max-h-[min(300px,var(--radix-select-content-available-height,300px))]">
                  <div className="p-2 border-b sticky top-0 bg-background z-10">
                    <Input
                      ref={repositorySearchInputRef}
                      placeholder="Search repositories..."
                      aria-label="Search repositories"
                      value={repositorySearch}
                      onChange={(e) => {
                        setRepositorySearch(e.target.value);
                        e.stopPropagation();
                      }}
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => e.stopPropagation()}
                      size="sm"
                      autoFocus
                    />
                  </div>
                  <div className="max-h-[250px] overflow-y-auto">
                    {filteredRepositories.map((repo) => (
                      <SelectItem key={repo.id} value={repo.full_name}>
                        <div className="flex items-center gap-2">
                          <GitBranch className="h-4 w-4" />
                          <span>{repo.full_name}</span>
                          {repo.private && (
                            <Badge variant="outline" className="ml-2 text-xs">
                              Private
                            </Badge>
                          )}
                        </div>
                      </SelectItem>
                    ))}
                    {filteredRepositories.length === 0 && (
                      <div className="px-2 py-6 text-center text-sm text-muted-foreground">
                        No repositories found
                      </div>
                    )}
                  </div>
                </SelectContent>
              </Select>
            )}
          </div>
        )}

        {/* Branch (conditional on repository) */}
        {selectedRepository && !manualRepository && (
          <div className="space-y-2">
            <Label htmlFor="edit-branch">Branch *</Label>
            {loadingBranches ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading branches...
              </div>
            ) : branchesError ? (
              <p role="alert" className="text-sm text-destructive">{branchesError.message}</p>
            ) : (
              <Select
                value={selectedBranch || defaultBranchOption}
                onValueChange={(value) => setSelectedBranch(value === defaultBranchOption ? '' : value)}
                required
              >
                <SelectTrigger id="edit-branch">
                  <SelectValue placeholder="Select a branch" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={defaultBranchOption}>{defaultBranchLabel(repositoryDefaultBranch)}</SelectItem>
                  {selectedBranch && !branches.some(b => b.name === selectedBranch) && (
                    <SelectItem value={selectedBranch}>{selectedBranch}</SelectItem>
                  )}
                  {branches.map((branch) => (
                    <SelectItem key={branch.name} value={branch.name}>
                      <div className="flex items-center gap-2">
                        <GitBranch className="h-4 w-4" />
                        <span>{branch.name}</span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        )}

        {/* Working Directory */}
        <Field label="Working Directory" error={workingDirectoryError} hint="Path within the repository where Terraform files are located" hintSize="sm">
          <Input
            id="edit-working-directory"
            value={workingDirectory}
            onChange={(e) => setWorkingDirectory(e.target.value)}
            placeholder="/terraform or /infra/prod (leave empty for root)"
          />
        </Field>

        <div className="space-y-2">
          <WorkspaceVersionField
            id="edit-terraform-version"
            choice={terraformVersion}
            onChange={setVersionChoice}
            versions={availableTfVersions}
            supportsConstraints={effectiveVersion?.setting !== undefined || orgData?.versionConstraints === true}
            unmatched={versionChoice === null && !!effectiveVersion?.setting && effectiveVersion.value === null}
          />
          {terraformVersion.kind === 'version' && !terraformVersion.value && (
            <InheritedHint
              setting={effective?.tofu_version}
              ownLevel="workspace"
              describe={v => v ?? ''}
              testId="edit-tofu-version-inherited"
            />
          )}
        </div>

        {/* Execution Mode */}
        <div className="space-y-2">
          <Label htmlFor="edit-execution-mode">Execution Mode</Label>
          <Select value={executionMode} onValueChange={(val) => { setExecutionMode(val); if (val !== 'agent') { setAgentPoolId(''); } }}>
            <SelectTrigger id="edit-execution-mode">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {inheritSupported && <SelectItem value="inherit">Inherit defaults (project, then organization)</SelectItem>}
              <SelectItem value="remote">Remote</SelectItem>
              <SelectItem value="local">Local</SelectItem>
              <SelectItem value="agent">Agent</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Agent Pool (shown when execution mode is 'agent') */}
        {executionMode === 'agent' && (
          <div className="space-y-2">
            <Label htmlFor="edit-agent-pool">Agent Pool</Label>
            <Select value={agentPoolId} onValueChange={setAgentPoolId}>
              <SelectTrigger id="edit-agent-pool">
                <SelectValue placeholder="Select an agent pool..." />
              </SelectTrigger>
              <SelectContent>
                {agentPools.map((pool) => (
                  <SelectItem key={pool.id} value={pool.id}>
                    {pool.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {agentPools.length === 0 && (
              <FieldHint size="sm">
                No agent pools found. Create one in Settings &gt; Agent Pools first.
              </FieldHint>
            )}
          </div>
        )}

        {/* Run image and identity binding (#933, D6, D8): empty inherits. */}
        <RunImageSelect
          id="edit-run-image"
          orgName={orgName}
          kind="tofu"
          value={runImageId}
          onChange={setRunImageId}
          hint={!runImageId && (
            <InheritedHint
              setting={effective?.run_image_id}
              ownLevel="workspace"
              describe={v => runImageLabel(runImages, v)}
              testId="edit-run-image-inherited"
            />
          )}
        />
        <IdentityBindingSelect
          id="edit-identity-binding"
          orgName={orgName}
          pool={{ id: bindingPoolId }}
          value={identityBindingId}
          onChange={setIdentityBindingId}
          hint={!identityBindingId && (
            <InheritedHint
              setting={effective?.identity_binding_id}
              ownLevel="workspace"
              describe={v => bindingLabel(bindingOptions, v)}
              testId="edit-identity-binding-inherited"
            />
          )}
        />
        {executionMode === 'inherit' && !inheritedPoolFromWorkspace && inheritedPool.isError && (
          <ReadError message="Could not load the inherited execution pool" retry={() => { void inheritedPool.refetch(); }} fetching={inheritedPool.isFetching} />
        )}

        {/* Auto Queue Runs */}
        {vcsConnectionId && (
          <div className="flex items-center space-x-2">
            <Checkbox
              id="edit-auto-queue-runs"
              checked={autoQueueRuns}
              onCheckedChange={(checked) => setAutoQueueChoice(checked === true)}
            />
            <Label variant="choice" htmlFor="edit-auto-queue-runs">
              Automatically queue runs on VCS push
            </Label>
          </div>
        )}

        {/* Include Submodules */}
        {vcsConnectionId && !genericGit && (
          <div className="flex items-start space-x-2">
            <Checkbox
              id="edit-ingress-submodules"
              checked={ingressSubmodules}
              onCheckedChange={(checked) => setIngressSubmodules(checked === true)}
              aria-describedby="edit-ingress-submodules-help"
            />
            <div className="space-y-1">
              <Label variant="choice" htmlFor="edit-ingress-submodules">Include submodules</Label>
              <p id="edit-ingress-submodules-help" className="text-xs text-muted-foreground">
                Clones the repository&apos;s Git submodules with each configuration. They must be on the same Git host,
                readable through this connection.
              </p>
            </div>
          </div>
        )}

        {/* Auto Apply */}
        <div className="flex items-center space-x-2">
          <Checkbox
            id="edit-auto-apply"
            checked={autoApply}
            onCheckedChange={(checked) => setAutoApplyChoice(checked === true)}
          />
          <Label variant="choice" htmlFor="edit-auto-apply">
            Auto-apply runs
          </Label>
        </div>

        <div className="flex items-start space-x-2">
          <Checkbox
            id="edit-auto-apply-run-trigger"
            checked={autoApplyRunTrigger}
            onCheckedChange={(checked) => setRunTriggerChoice(checked === true)}
            aria-describedby="edit-auto-apply-run-trigger-help"
          />
          <div className="space-y-1">
            <Label variant="choice" htmlFor="edit-auto-apply-run-trigger">Auto-apply run triggers</Label>
            <p id="edit-auto-apply-run-trigger-help" className="text-xs text-muted-foreground">
              Applies to triggered runs on configurations from version control. Triggered runs on uploaded
              configurations wait for confirmation.
            </p>
          </div>
        </div>

        {policySupported && (
          <div className="space-y-2">
            <Label htmlFor="edit-auto-apply-policy">Auto-apply policy</Label>
            <Select value={policyChoice ?? workspace.auto_apply_policy} onValueChange={(value) => {
              if (value === 'all-changes' || value === 'creates-and-updates' || value === 'creates-only') setPolicyChoice(value);
            }}>
              <SelectTrigger id="edit-auto-apply-policy"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all-changes">All changes apply automatically</SelectItem>
                <SelectItem value="creates-and-updates">Creates and updates only. Other changes wait.</SelectItem>
                <SelectItem value="creates-only">Creates only. Other changes wait.</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">Applies when the workspace supplies the auto-apply decision.</p>
          </div>
        )}
        {expirySupported && (
          <div className="space-y-2">
            <Label htmlFor="edit-plan-expiry-hours">Plan confirmation window (hours)</Label>
            <Input
              id="edit-plan-expiry-hours"
              type="number"
              min={0}
              max={8760}
              step={1}
              value={expiryChoice ?? workspace.plan_expiry_hours}
              onChange={(e) => { setExpiryChoice(e.target.value); }}
              aria-describedby="edit-plan-expiry-hours-help"
            />
            <p id="edit-plan-expiry-hours-help" className="text-xs text-muted-foreground">Enter 0 to keep plans from expiring while they wait.</p>
          </div>
        )}

        {/* Destruction and Deletion */}
        <div className="space-y-2 rounded-md border border-destructive/20 bg-destructive/5 p-3">
          <h4 className="text-sm font-medium text-destructive">Destruction and Deletion</h4>
          {/* The label is the control's name on its own; the rest of the sentence is its
              description, so the row reads like force delete below it while assistive technology
              and tests reach it as "Allow destroy plans". */}
          <div className="flex items-center space-x-2">
            <Checkbox
              id="edit-allow-destroy-plan"
              checked={allowDestroyPlan}
              onCheckedChange={(checked) => setAllowDestroyPlanChoice(checked === true)}
              aria-describedby="edit-allow-destroy-plan-help"
            />
            <p className="text-sm">
              <Label variant="choice" htmlFor="edit-allow-destroy-plan">Allow destroy plans</Label>
              <span id="edit-allow-destroy-plan-help"> - permits destroy runs to be queued on this workspace</span>
            </p>
          </div>
          <div className="flex items-center space-x-2">
            <Checkbox
              id="edit-force-delete"
              checked={forceDelete}
              onCheckedChange={(checked) => setForceDeleteChoice(checked === true)}
            />
            <Label variant="choice" htmlFor="edit-force-delete">
              Allow force delete - use force deletion when an API request deletes by workspace name
            </Label>
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={updating}
          >
            Cancel
          </Button>
          <GradientButton ramp="app" type="submit" disabled={updating || !!workingDirectoryError} className="w-auto px-4 py-2">
            {updating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Update Workspace
          </GradientButton>
        </DialogFooter>
      </form>
      <ConfirmDialog
        open={confirmDisconnect}
        onOpenChange={(open) => {
          if (!updating) setConfirmDisconnect(open);
        }}
        title="Disconnect repository?"
        description={`Disconnect ${originalRepository || 'the saved VCS connection'} from this workspace. Pushes and pull requests will stop starting runs, and runs waiting for their configuration will end. Unsaved changes will be discarded.`}
        confirmLabel="Disconnect repository"
        variant="destructive"
        onConfirm={disconnectRepository}
        loading={updating}
        error={disconnectError}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          disconnectButtonRef.current?.focus();
        }}
      />
    </>
  );
}
