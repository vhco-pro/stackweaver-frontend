// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// eslint-disable-next-line no-restricted-imports -- legitimate dependency-based effect
import { useState, useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useHref, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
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
import { Field, FieldHint } from '@/components/ui/field';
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
import { Loader2, GitBranch, Plus } from 'lucide-react';
import { getVcsManageUrl } from '@/lib/vcs';
import { workspacesApi, vcsConnectionsApi, projectsApi, organizationsApi, agentPoolsApi, terraformVersionsApi } from '@/api/client';
import { ManualVcsRepository } from '@/components/vcs/ManualVcsRepository';
import { vcsCanBrowse } from '@/lib/vcs';
import { VCSProviderSelector } from '@/components/vcs/VCSProviderSelector';
import { VcsConnectionLoadError } from '@/components/vcs/VcsConnectionLoadError';
import { VCSProjectSelect } from '@/components/vcs/VCSProjectSelect';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { IdentityBindingSelect, RunImageSelect } from '@/components/settings/RunPlacementFields';
import { autoFillWorkspaceName, resolveProjectId } from './CreateWorkspaceDialog.helpers';
import { defaultBranchLabel, defaultBranchOption } from './EditWorkspaceDialog.helpers';
import { VcsConnectionOption } from '@/components/vcs/VcsConnectionOption';
import { WorkspaceVersionField, type WorkspaceVersionChoice } from './WorkspaceVersionField';
import { ReadError } from '@/components/layout/ReadError';
import { useDefaultExecutionPool } from '@/hooks/useDefaultExecutionPool';

interface CreateWorkspaceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgName: string;
  projectId?: string;
}

export function CreateWorkspaceDialog({
  open,
  onOpenChange,
  orgName,
  projectId,
}: CreateWorkspaceDialogProps) {
  const navigate = useNavigate();
  const vcsConnectionsHref = useHref(`/app/${orgName}/settings/vcs-connections`);
  const [creating, setCreating] = useState(false);
  
  // Form state
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [vcsConnectionId, setVcsConnectionId] = useState<string>('');
  const [selectedVcsProject, setSelectedVcsProject] = useState<string>('');
  const [selectedRepository, setSelectedRepository] = useState<string>('');
  const [pickedRepositoryId, setPickedRepositoryId] = useState<string>();
  const [selectedBranch, setSelectedBranch] = useState<string>('');
  const [workingDirectory, setWorkingDirectory] = useState('');
  const workingDirectoryError = [...workingDirectory.trim()].length > 500 ? 'Working Directory must be at most 500 characters.' : undefined;
  const [versionChoice, setVersionChoice] = useState<WorkspaceVersionChoice>({ kind: 'version', value: '' });
  const [autoQueueRuns, setAutoQueueRuns] = useState(false);
  const [ingressSubmodules, setIngressSubmodules] = useState(false);
  const [autoApply, setAutoApply] = useState(false);
  // On by default, as in Terraform Enterprise: a new workspace allows destroy plans unless told otherwise.
  const [allowDestroyPlan, setAllowDestroyPlan] = useState(true);
  // 'inherit' takes the project's and organization's execution settings (TFE setting-overwrites false).
  // Every choice is safe against an API that predates the stored flag: it ignores setting-overwrites,
  // so Inherit and Remote both create a remote workspace that inherits, as this dialog always did.
  const [executionMode, setExecutionMode] = useState('inherit');
  const [agentPoolId, setAgentPoolId] = useState('');
  // '' inherits from the project, the organization or the platform (#933, D0).
  const [runImageId, setRunImageId] = useState('');
  const [identityBindingId, setIdentityBindingId] = useState('');

  const [repositorySearch, setRepositorySearch] = useState<string>('');
  const [repositorySelectOpen, setRepositorySelectOpen] = useState(false);
  const repositorySearchInputRef = useRef<HTMLInputElement>(null);

  // Projects, VCS connections, agent pools and OpenTofu versions, loaded when the dialog opens.
  // Read the lists from the query result so cache hits populate them too.
  const { data: dialogData, isLoading: loadingDialog } = useQuery({
    queryKey: ['workspace-dialog-data', orgName],
    queryFn: async () => {
      if (!orgName || orgName.trim() === '') {
        console.error('CreateWorkspaceDialog: orgName is missing or empty', { orgName });
        toast.error('Organization name is required. Please ensure you are on an organization page.');
        onOpenChange(false);
        return null;
      }

      const [tfRes, projectsRes, poolsRes] = await Promise.all([
        terraformVersionsApi.listEnabled().catch(() => undefined),
        projectsApi.list(orgName),
        agentPoolsApi.list(orgName),
      ]);

      const projects = projectsRes?.data ?? [];
      const organization = projects.length > 1
        ? await organizationsApi.get(orgName).catch(() => undefined)
        : undefined;
      return {
        defaultProjectId: organization?.default_project_id,
        tfVersions: Array.isArray(tfRes?.data) ? tfRes.data : [],
        versionConstraints: tfRes?.meta?.['workspace-version-constraints'] === true,
        projects,
        agentPools: Array.isArray(poolsRes?.data) ? poolsRes.data : [],
      };
    },
    enabled: open && !!orgName,
  });
  const availableTfVersions = dialogData?.tfVersions ?? [];
  const projects = dialogData?.projects ?? [];
  const agentPools = dialogData?.agentPools ?? [];
  const effectiveProjectId = resolveProjectId(selectedProjectId, projectId, projects, dialogData?.defaultProjectId);
  const projectFilter = effectiveProjectId || 'none';
  const { data: vcsConnections = [], isLoading: loadingConnections, isError: vcsError, refetch: refetchVCS } = useQuery({
    queryKey: ['vcsConnections', orgName, projectFilter],
    queryFn: () => vcsConnectionsApi.list(orgName, projectFilter),
    enabled: open && !!orgName && !loadingDialog,
  });
  const selectedConnection = vcsError ? undefined : vcsConnections.find(conn => conn.id === vcsConnectionId);
  const manualRepository = selectedConnection && !vcsCanBrowse(selectedConnection, 'repository-listing') ? selectedConnection : undefined;
  const genericGit = selectedConnection?.provider === 'git';
  const inheritedPool = useDefaultExecutionPool(orgName, effectiveProjectId, open && executionMode === 'inherit');
  const bindingPoolId = executionMode === 'inherit' ? inheritedPool.data : executionMode === 'agent' ? agentPoolId || undefined : null;
  const loadingVCS = loadingDialog || loadingConnections;
  const connectionUnavailable = !!vcsConnectionId && !loadingVCS && !vcsError && !selectedConnection;

  // Load repositories when VCS connection is selected
  const repositoriesEnabled = !!selectedConnection && open && !manualRepository;
  const { data: repositories = [], isLoading: loadingRepos, isFetching: fetchingRepos, isSuccess: loadedRepos, error: reposError, refetch: refetchRepos } = useQuery({
    queryKey: ['vcs-repositories', vcsConnectionId, selectedVcsProject],
    queryFn: async () => {
      const repos = await vcsConnectionsApi.listAllRepositories(vcsConnectionId, selectedVcsProject || undefined);
      return repos || [];
    },
    enabled: repositoriesEnabled,
  });

  // Load branches when repository is selected
  const { data: branches = [], isLoading: loadingBranches, error: branchesError } = useQuery({
    queryKey: ['vcs-branches', vcsConnectionId, selectedRepository, pickedRepositoryId],
    queryFn: async () => {
      const [owner, repo] = selectedRepository.split('/');
      if (!owner || repo === undefined) return [];

      const brs = await vcsConnectionsApi.listBranches(vcsConnectionId, owner, repo, pickedRepositoryId);
      return brs || [];
    },
    enabled: !!selectedRepository && repositoriesEnabled,
  });
  const repositoryDefaultBranch = repositories.find(r => r.full_name === selectedRepository)?.default_branch;

  const selectConnection = (id: string) => {
    setVcsConnectionId(id);
    setSelectedVcsProject('');
    setSelectedRepository('');
    setPickedRepositoryId(undefined);
    setSelectedBranch('');
  };

  // Auto-fill the workspace name from a repository the user picks, only when the
  // name field is still empty (don't overwrite typed input). Handled at the
  // selection event (see the repository Select's onValueChange) rather than in an
  // effect, per the React "you don't need an effect for user events" guidance.
  const handleRepositorySelect = (value: string) => {
    setSelectedRepository(value);
    setPickedRepositoryId(repositories.find(repo => repo.full_name === value)?.id || undefined);
    setSelectedBranch('');
    const autoName = autoFillWorkspaceName(name, value);
    if (autoName) setName(autoName);
  };

  // Auto-focus search input when repository select opens
  useEffect(() => {
    if (repositorySelectOpen && repositorySearchInputRef.current) {
      // Small delay to ensure the dropdown is fully rendered
      setTimeout(() => {
        repositorySearchInputRef.current?.focus();
      }, 100);
    }
  }, [repositorySelectOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (workingDirectoryError) return;
    
    if (!name.trim()) {
      toast.error('Workspace name is required');
      return;
    }

    if (!effectiveProjectId) {
      toast.error('Project is required');
      return;
    }
    if (versionChoice.kind === 'constraint' && !versionChoice.value.trim()) {
      toast.error('Version constraint is required');
      return;
    }

    if (vcsConnectionId && !selectedConnection) {
      toast.error('The selected VCS connection is unavailable.');
      return;
    }

    if (selectedConnection && !selectedRepository) {
      toast.error('Choose a repository for this connection');
      return;
    }

    setCreating(true);

    try {
      const workspace = await workspacesApi.create(orgName, {
        name: name.trim(),
        description: description.trim() || undefined,
        project_id: effectiveProjectId,
        vcs_connection_id: vcsConnectionId || undefined,
        vcs_repository_id: pickedRepositoryId,
        vcs_repository: selectedRepository || undefined,
        vcs_branch: selectedRepository ? selectedBranch : undefined,
        ingress_submodules: vcsConnectionId ? !genericGit && ingressSubmodules : undefined,
        working_directory: workingDirectory.trim() || undefined,
        terraform_version: versionChoice.value || undefined,
        auto_queue_runs: vcsConnectionId ? autoQueueRuns : undefined,
        auto_apply: autoApply,
        allow_destroy_plan: allowDestroyPlan,
        execution_mode: executionMode === 'inherit' ? undefined : executionMode,
        agent_pool_id: executionMode === 'agent' && agentPoolId ? agentPoolId : undefined,
        execution_overwritten: executionMode !== 'inherit',
        run_image_id: runImageId || undefined,
        identity_binding_id: identityBindingId || undefined,
      });

      toast.success('Workspace created successfully');
      onOpenChange(false);
      
      // Reset form
      setName('');
      setDescription('');
      selectConnection('');
      setWorkingDirectory('');
      setVersionChoice({ kind: 'version', value: '' });
      setAutoQueueRuns(false);
      setIngressSubmodules(false);
      setAutoApply(false);
      setAllowDestroyPlan(true);
      setExecutionMode('remote');
      setRunImageId('');
      setIdentityBindingId('');

      // Navigate to workspace detail page
      void navigate(`/app/${orgName}/workspaces/${workspace.name}`);
    } catch (error: unknown) {
      console.error('Failed to create workspace:', error);
      toast.error(apiErrorDetail(error, 'Failed to create workspace'));
    } finally {
      setCreating(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto pb-6">
        <DialogHeader>
          <DialogTitle>Create Workspace</DialogTitle>
          <DialogDescription>
            Create a new OpenTofu workspace. Connect a VCS repository to enable automatic runs.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => { void handleSubmit(e); }} className="space-y-4 pb-4">
          {/* Name */}
          <Field label="Name *" hint="Alphanumeric characters, hyphens, and underscores only" hintSize="sm">
            <Input
              id="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="my-workspace"
              required
            />
          </Field>

          {/* Description */}
          <div className="space-y-2">
            <Label htmlFor="description">Description</Label>
            <Input
              id="description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Workspace description"
            />
          </div>

          {/* Project */}
          <div className="space-y-2">
            <Label htmlFor="project">Project *</Label>
            <Select
              value={effectiveProjectId}
              onValueChange={id => {
                if (id !== effectiveProjectId) {
                  selectConnection('');
                }
                setSelectedProjectId(id);
              }}
              required
            >
              <SelectTrigger id="project">
                <SelectValue placeholder="Select a project" />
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

          {/* VCS Connection */}
          <div role="group" aria-labelledby="vcs-connection-label" className="space-y-2">
            <Label id="vcs-connection-label">VCS Connection (Optional)</Label>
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
                onConnectionSelect={(id) => selectConnection(id || '')}
                showConfigureOption={false}
              />
            ) : (
              <div className="space-y-2">
                {vcsConnections.map((conn) => (
                  <VcsConnectionOption
                    key={conn.id}
                    connection={conn}
                    selected={vcsConnectionId === conn.id}
                    onToggle={() => selectConnection(vcsConnectionId === conn.id ? '' : conn.id)}
                  />
                ))}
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
            {connectionUnavailable && (
              <>
                <p role="alert" className="text-sm text-destructive">The selected VCS connection is unavailable.</p>
                <Button type="button" variant="link" className="px-0" onClick={() => selectConnection('')}>
                  Clear VCS connection
                </Button>
              </>
            )}
          </div>

          {/* Project scoping (Azure DevOps only) */}
          {selectedConnection && (
            <VCSProjectSelect
              connectionId={vcsConnectionId}
              provider={selectedConnection.provider}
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
              <Label htmlFor="repository">Repository *</Label>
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
                  value={selectedRepository}
                  onValueChange={handleRepositorySelect}
                  open={repositorySelectOpen}
                  onOpenChange={setRepositorySelectOpen}
                  required
                >
                  <SelectTrigger id="repository">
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
                      {repositories
                        .filter((repo) =>
                          repo.full_name.toLowerCase().includes(repositorySearch.toLowerCase())
                        )
                        .map((repo) => (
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
                      {repositories.filter((repo) =>
                        repo.full_name.toLowerCase().includes(repositorySearch.toLowerCase())
                      ).length === 0 && (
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
          {selectedRepository && repositoriesEnabled && (
            <div className="space-y-2">
              <Label htmlFor="branch">Branch *</Label>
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
                  <SelectTrigger id="branch">
                    <SelectValue placeholder="Select a branch" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={defaultBranchOption}>{defaultBranchLabel(repositoryDefaultBranch)}</SelectItem>
                    {branches.map((branch) => (
                      <SelectItem key={branch.name} value={branch.name}>
                        {branch.name} {branch.protected ? '(Protected)' : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          )}

          {/* Working Directory */}
          {(selectedConnection || workingDirectoryError) && (
            <Field label="Working Directory" error={workingDirectoryError} hint="Leave empty for repository root, or specify path like /terraform" hintSize="sm">
              <Input
                id="working-directory"
                value={workingDirectory}
                onChange={(e) => setWorkingDirectory(e.target.value)}
                placeholder="/terraform or /infra/prod"
              />
            </Field>
          )}

          <WorkspaceVersionField
            id="terraform-version"
            choice={versionChoice}
            onChange={setVersionChoice}
            versions={availableTfVersions}
            supportsConstraints={dialogData?.versionConstraints === true}
          />

          {/* Auto Queue Runs */}
          {selectedConnection && (
            <div className="flex items-center space-x-2">
              <Checkbox
                id="auto-queue-runs"
                checked={autoQueueRuns}
                onCheckedChange={(checked) => setAutoQueueRuns(checked === true)}
              />
              <Label variant="choice" htmlFor="auto-queue-runs">
                Automatically queue runs on VCS push
              </Label>
            </div>
          )}

          {/* Include Submodules */}
          {selectedConnection && !genericGit && (
            <div className="flex items-start space-x-2">
              <Checkbox
                id="ingress-submodules"
                checked={ingressSubmodules}
                onCheckedChange={(checked) => setIngressSubmodules(checked === true)}
                aria-describedby="ingress-submodules-help"
              />
              <div className="space-y-1">
                <Label variant="choice" htmlFor="ingress-submodules">Include submodules</Label>
                <p id="ingress-submodules-help" className="text-xs text-muted-foreground">
                  Clones the repository&apos;s Git submodules with each configuration. They must be on the same Git host,
                  readable through this connection.
                </p>
              </div>
            </div>
          )}

          {/* Auto Apply */}
          <div className="flex items-center space-x-2">
            <Checkbox
              id="auto-apply"
              checked={autoApply}
              onCheckedChange={(checked) => setAutoApply(checked === true)}
            />
            <Label variant="choice" htmlFor="auto-apply">
              Automatically apply successful plans
            </Label>
          </div>

          {/* Allow Destroy Plans. The label is the control's name on its own; the rest of the
              sentence is its description, so the row reads like the edit dialog's force-delete
              row while assistive technology and tests reach it as "Allow destroy plans". */}
          <div className="flex items-center space-x-2">
            <Checkbox
              id="allow-destroy-plan"
              checked={allowDestroyPlan}
              onCheckedChange={(checked) => setAllowDestroyPlan(checked === true)}
              aria-describedby="allow-destroy-plan-help"
            />
            <p className="text-sm">
              <Label variant="choice" htmlFor="allow-destroy-plan">Allow destroy plans</Label>
              <span id="allow-destroy-plan-help"> - permits destroy runs to be queued on this workspace</span>
            </p>
          </div>

          {/* Execution Mode */}
          <div className="space-y-2">
            <Label htmlFor="execution-mode">Execution Mode</Label>
            <Select value={executionMode} onValueChange={(val) => { setExecutionMode(val); if (val !== 'agent') { setAgentPoolId(''); } }}>
              <SelectTrigger id="execution-mode">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="inherit">Inherit defaults (project, then organization)</SelectItem>
                <SelectItem value="remote">Remote (Hosted capacity)</SelectItem>
                <SelectItem value="local">Local (Self-Managed)</SelectItem>
                <SelectItem value="agent">Agent (Agent pool)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Agent Pool (shown when execution mode is 'agent') */}
          {executionMode === 'agent' && (
            <div className="space-y-2">
              <Label htmlFor="agent-pool">Agent Pool</Label>
              <Select value={agentPoolId} onValueChange={setAgentPoolId}>
                <SelectTrigger id="agent-pool">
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

          {/* Run image and identity binding (#933, D6, D8): empty inherits from the project. */}
          <RunImageSelect id="run-image" orgName={orgName} kind="tofu" value={runImageId} onChange={setRunImageId} inheritLabel="Inherit from the project" />
          <IdentityBindingSelect id="identity-binding" orgName={orgName} pool={{ id: bindingPoolId }} value={identityBindingId} onChange={setIdentityBindingId} inheritLabel="Inherit from the project" />
          {executionMode === 'inherit' && inheritedPool.isError && (
            <ReadError message="Could not load the inherited execution pool" retry={() => { void inheritedPool.refetch(); }} fetching={inheritedPool.isFetching} />
          )}

          <DialogFooter className={cn("pt-6 pb-2", repositorySelectOpen && "pb-6")}>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={creating}
            >
              Cancel
            </Button>
            <GradientButton ramp="app" type="submit" disabled={creating || !!workingDirectoryError || (!!vcsConnectionId && !selectedConnection)} className="w-auto px-4 py-2">
              {creating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Create Workspace
            </GradientButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

