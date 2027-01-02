// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// eslint-disable-next-line no-restricted-imports -- legitimate dependency-based effect
import { useState, useEffect, useRef } from 'react';
import { useHref } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { toast } from '@/lib/toast';
import { Loader2, GitBranch, Plus } from 'lucide-react';
import { registryApi, vcsConnectionsApi } from '@/api/client';
import { ManualVcsRepository } from '@/components/vcs/ManualVcsRepository';
import { vcsCanBrowse } from '@/lib/vcs';
import { VCSProviderSelector } from '@/components/vcs/VCSProviderSelector';
import { VcsConnectionLoadError } from '@/components/vcs/VcsConnectionLoadError';
import { VCSProjectSelect } from '@/components/vcs/VCSProjectSelect';
import { Badge } from '@/components/ui/badge';
import { VcsConnectionOption } from '@/components/vcs/VcsConnectionOption';

interface CreateModuleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgName: string;
}

export function CreateModuleDialog({
  open,
  onOpenChange,
  orgName,
}: CreateModuleDialogProps) {
  const vcsConnectionsHref = useHref(`/app/${orgName}/settings/vcs-connections`);
  const [creating, setCreating] = useState(false);

  // Form state
  const [name, setName] = useState('');
  const [provider, setProvider] = useState('');
  const [description, setDescription] = useState('');
  const [vcsConnectionId, setVcsConnectionId] = useState<string>('');
  const [selectedVcsProject, setSelectedVcsProject] = useState<string>('');
  const [selectedRepository, setSelectedRepository] = useState<string>('');
  const [pickedRepositoryId, setPickedRepositoryId] = useState<string>();
  const [repositorySearch, setRepositorySearch] = useState<string>('');
  const [autoPublishTags, setAutoPublishTags] = useState(true);
  const [publishMethod, setPublishMethod] = useState<'vcs' | 'manual'>('vcs');

  // Data state
  const [repositorySelectOpen, setRepositorySelectOpen] = useState(false);
  const repositorySearchInputRef = useRef<HTMLInputElement>(null);

  // Load VCS connections when dialog opens
  const { data: vcsConnections = [], isLoading: loadingVCS, isError: vcsError, refetch: refetchVCS } = useQuery({
    queryKey: ['vcsConnections', orgName, 'none'],
    queryFn: async () => {
      const vcsRes = await vcsConnectionsApi.list(orgName, 'none');
      // Every connection by id: an App connection and a token connection may share an account (#938).
      return Array.isArray(vcsRes) ? vcsRes : [];
    },
    enabled: open,
  });

  const selectedConnection = vcsError ? undefined : vcsConnections.find(conn => conn.id === vcsConnectionId);
  const connectionUnavailable = !!vcsConnectionId && !loadingVCS && !vcsError && !selectedConnection;
  const manualRepository = selectedConnection && !vcsCanBrowse(selectedConnection, 'repository-listing') ? selectedConnection : undefined;

  // Load repositories when VCS connection is selected
  const repositoriesEnabled = !!selectedConnection && open && publishMethod === 'vcs' && !manualRepository;
  const { data: repositories = [], isLoading: loadingRepos, isFetching: fetchingRepos, isSuccess: loadedRepos, error: reposError, refetch: refetchRepos } = useQuery({
    queryKey: ['vcs-repositories', vcsConnectionId, selectedVcsProject],
    queryFn: async () => {
      const repos = await vcsConnectionsApi.listAllRepositories(vcsConnectionId, selectedVcsProject || undefined);
      return repos || [];
    },
    enabled: repositoriesEnabled,
  });

  // Parse Terraform module name from repository name
  // Format: terraform-<PROVIDER>-<MODULE-NAME>
  // Example: terraform-azurerm-federated-credentials -> provider: azurerm, name: federated-credentials
  // The provider is the segment immediately after "terraform-" (stops at first dash)
  // The module name is everything after the provider
  const parseModuleName = (repoName: string): { provider: string; name: string } | null => {
    // Remove owner prefix if present (e.g., "owner/terraform-azurerm-federated-credentials" -> "terraform-azurerm-federated-credentials")
    const nameOnly = repoName.split('/').pop() || repoName;
    
    // Match pattern: terraform-<provider>-<module-name>
    // Provider is a single word (no dashes), module name can contain dashes
    const match = nameOnly.match(/^terraform-([a-z0-9]+)-(.+)$/i);
    if (match) {
      return {
        provider: match[1], // Provider (e.g., azurerm)
        name: match[2], // Module name (e.g., federated-credentials)
      };
    }
    return null;
  };

  // Auto-detect module name and provider from the repo the user selects (only
  // filling empty fields, so manual input is preserved). Handled at the selection
  // event rather than in an effect, per "you don't need an effect for user events".
  const handleRepositorySelect = (value: string) => {
    setSelectedRepository(value);
    setPickedRepositoryId(repositories.find(repo => repo.full_name === value)?.id || undefined);
    if (publishMethod !== 'vcs') return;
    const parsed = parseModuleName(value);
    if (parsed) {
      if (!name.trim()) setName(parsed.name);
      if (!provider.trim()) setProvider(parsed.provider);
    }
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

  // Reset the form when the dialog closes. Done as a during-render reset keyed on
  // the previous open state (React's blessed pattern) rather than in an effect.
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (!open) {
      setName('');
      setProvider('');
      setDescription('');
      setVcsConnectionId('');
      setSelectedVcsProject('');
      setSelectedRepository(''); setPickedRepositoryId(undefined);
      setRepositorySearch('');
      setAutoPublishTags(true);
      setPublishMethod('vcs');
    }
  }

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!name.trim() || !provider.trim()) {
      toast.error('Module name and provider are required');
      return;
    }

    if (publishMethod === 'vcs' && !selectedConnection) {
      toast.error(vcsConnectionId ? 'The selected VCS connection is unavailable.' : 'Please select a VCS connection');
      return;
    }

    if (publishMethod === 'vcs' && !selectedRepository) {
      toast.error('Please select a repository');
      return;
    }

    setCreating(true);
    try {
      await registryApi.modules.create(orgName, {
        name: name.trim(),
        provider: provider.trim(),
        description: description.trim() || undefined,
        vcs_connection_id: publishMethod === 'vcs' && vcsConnectionId ? vcsConnectionId : undefined,
        vcs_repository_id: publishMethod === 'vcs' ? pickedRepositoryId : undefined,
        vcs_repository: publishMethod === 'vcs' && selectedRepository ? selectedRepository : undefined,
        auto_publish_tags: publishMethod === 'vcs' ? autoPublishTags : false,
      });

      toast.success('Module created successfully');
      onOpenChange(false);
    } catch (err: unknown) {
      console.error('Failed to create module:', err);
      const message = err instanceof Error ? err.message : 'Failed to create module';
      toast.error(message);
    } finally {
      setCreating(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add New Module</DialogTitle>
          <DialogDescription>
            Create a new module in the registry. You can connect it to a VCS repository for automatic publishing or upload versions manually.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => { void handleCreate(e); }} className="space-y-6">
          {/* Basic Information */}
          <div className="space-y-4">
            <div>
              <Label htmlFor="name">Module Name *</Label>
              <Input
                id="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., vpc, ec2-cluster"
                required
              />
            </div>

            <div>
              <Label htmlFor="provider">Provider *</Label>
              <Input
                id="provider"
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                placeholder="e.g., aws, azurerm, gcp"
                required
              />
            </div>

            <div>
              <Label htmlFor="description">Description</Label>
              <Input
                id="description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Brief description of what this module does"
              />
            </div>
          </div>

          {/* Publishing Method */}
          <div className="space-y-4">
            <Label htmlFor="createmoduledialog-publishing-method">Publishing Method</Label>
            <Select value={publishMethod} onValueChange={(value: 'vcs' | 'manual') => setPublishMethod(value)}>
              <SelectTrigger id="createmoduledialog-publishing-method">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="vcs">VCS Repository (Auto-publish from Git tags)</SelectItem>
                <SelectItem value="manual">Manual Upload</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* VCS Configuration */}
          {publishMethod === 'vcs' && (
            <div className="space-y-4 border-t pt-4">
              <Label id="createmoduledialog-vcs-connection">VCS Connection</Label>
              {loadingVCS ? (
                <div className="flex items-center gap-2 text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading VCS connections...
                </div>
              ) : vcsError ? (
                <VcsConnectionLoadError retry={() => { void refetchVCS(); }} />
              ) : vcsConnections.length === 0 ? (
                <VCSProviderSelector
                  orgName={orgName}
                  projectFilter="none"
                  selectedConnectionId={undefined}
                  onConnectionSelect={(id) => { setVcsConnectionId(id || ''); setSelectedVcsProject(''); setSelectedRepository(''); setPickedRepositoryId(undefined); }}
                  showConfigureOption={false}
                />
              ) : (
                <div role="group" aria-labelledby="createmoduledialog-vcs-connection" className="space-y-2">
                  {vcsConnections.map((conn) => (
                    <VcsConnectionOption
                      key={conn.id}
                      connection={conn}
                      selected={vcsConnectionId === conn.id}
                      onToggle={() => { const newValue = vcsConnectionId === conn.id ? '' : conn.id; setVcsConnectionId(newValue); setSelectedVcsProject(''); setSelectedRepository(''); setPickedRepositoryId(undefined); }}
                      showAccountType={false}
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
                <p role="alert" className="text-sm text-destructive">The selected VCS connection is unavailable.</p>
              )}
              {selectedConnection && (
                <VCSProjectSelect
                  connectionId={vcsConnectionId}
                  provider={selectedConnection.provider}
                  value={selectedVcsProject}
                  onChange={(project) => { setSelectedVcsProject(project); setSelectedRepository(''); setPickedRepositoryId(undefined); }}
                />
              )}

              {manualRepository && <ManualVcsRepository connection={manualRepository} repository={selectedRepository} onRepositoryChange={value => { setSelectedRepository(value); setPickedRepositoryId(undefined); }} />}
              {repositoriesEnabled && (loadingRepos || reposError || loadedRepos) && (
                <div>
                  <Label htmlFor="createmoduledialog-repository">Repository</Label>
                  {loadingRepos ? (
                    <div className="flex items-center gap-2 text-muted-foreground mt-2">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Loading repositories...
                    </div>
                  ) : reposError ? (
                    <VcsConnectionLoadError message={reposError.message} isFetching={fetchingRepos} retry={() => { void refetchRepos(); }} />
                  ) : repositories.length === 0 ? (
                    <div className="text-sm text-muted-foreground p-4 border rounded-lg mt-2">
                      No repositories found. Please ensure the VCS connection has access to repositories.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <Select 
                        value={selectedRepository} 
                        onValueChange={handleRepositorySelect}
                        open={repositorySelectOpen}
                        onOpenChange={setRepositorySelectOpen}
                      >
                        <SelectTrigger id="createmoduledialog-repository">
                          <SelectValue placeholder="Select repository" />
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
                    </div>
                  )}
                </div>
              )}

              {selectedConnection && selectedRepository && (
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="autoPublish"
                    checked={autoPublishTags}
                    onCheckedChange={(checked) => setAutoPublishTags(checked === true)}
                  />
                  <Label variant="choice" htmlFor="autoPublish">
                    Automatically publish versions when Git tags are pushed
                  </Label>
                </div>
              )}
            </div>
          )}

          {/* Manual Upload Note */}
          {publishMethod === 'manual' && (
            <div className="text-sm text-muted-foreground p-4 border rounded-lg bg-blue-50 dark:bg-blue-950/20">
              You can upload module versions manually after creating the module. Go to the module detail page to upload tarballs.
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <GradientButton
              ramp="app"
              className="w-auto px-4 py-2"
              type="submit"
              disabled={creating || (publishMethod === 'vcs' && (!selectedConnection || !selectedRepository))}
            >
              {creating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Create Module
            </GradientButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

