// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// eslint-disable-next-line no-restricted-imports -- legitimate dependency-based effect
import { useEffect, useState, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMountEffect } from '@/hooks/useMountEffect';
import { useHref, Link, useParams } from 'react-router-dom';
import { useOrganization } from '@/contexts/OrganizationContext';
import { usePermissions } from '@/hooks/usePermissions';
import { ansiblePlaybooksApi, type AnsiblePlaybook } from '@/api/ansible';
import { getAnsiblePlaybookFromJsonApi } from '@/utils/ansible-jsonapi';
import { fetchAllPages } from '@/lib/pagination';
import { Pager } from '@/components/ui/pager';
import { defaultProjectId } from '@/components/ansible/playbook-selection';
import { vcsConnectionsApi } from '@/api/client';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { Input } from '@/components/ui/input';
import { SearchField } from '@/components/ui/search-field';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Surface } from '@/components/ui/surface';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  FileText,
  FolderGit2,
  Plus,
  MoreVertical,
  Trash2,
  Loader2,
  GitBranch,
  RefreshCw,
  Eye,
} from 'lucide-react';
import { toast } from '@/lib/toast';
import { getVcsProviderIcon, getVcsProviderLabel, getVcsRepoUrl, getVcsBranchUrl, getVcsFileUrl, getVcsManageUrl } from '@/lib/vcs';
import { VcsConnectionLoadError } from '@/components/vcs/VcsConnectionLoadError';
import { ManualVcsRepository } from '@/components/vcs/ManualVcsRepository';
import { vcsCanBrowse } from '@/lib/vcs';
import { VCSProviderSelector } from '@/components/vcs/VCSProviderSelector';
import { VCSProjectSelect } from '@/components/vcs/VCSProjectSelect';
import { PlaybookImportWizard } from '@/components/ansible/PlaybookImportWizard';
import { ListSortControl, ListFilterSelect, type ListControlOption } from '@/components/ansible/ListControls';
import { SyncStatusIndicator } from '@/components/ansible/SyncStatusIndicator';
import { normalizeSyncState, syncStateRank, type SyncState } from './syncStatus';
import { FieldHint } from '@/components/ui/field';
import { VcsConnectionOption } from '@/components/vcs/VcsConnectionOption';

// Simple relative time formatter
function formatRelativeTime(dateString: string): string {
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffSecs = Math.floor(diffMs / 1000);
  const diffMins = Math.floor(diffSecs / 60);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffSecs < 60) return 'just now';
  if (diffMins < 60) return `${diffMins} minute${diffMins > 1 ? 's' : ''} ago`;
  if (diffHours < 24) return `${diffHours} hour${diffHours > 1 ? 's' : ''} ago`;
  if (diffDays < 30) return `${diffDays} day${diffDays > 1 ? 's' : ''} ago`;
  return date.toLocaleDateString();
}

type PbSortKey = 'name' | 'created_at' | 'last_synced_at' | 'vcs_provider' | 'last_sync_status';
type StatusFilter = 'all' | 'failed' | 'syncing' | 'synced';

const PB_SORT_OPTIONS: ListControlOption[] = [
  { value: 'name', label: 'Name' },
  { value: 'created_at', label: 'Created' },
  { value: 'last_synced_at', label: 'Last synced' },
  { value: 'vcs_provider', label: 'VCS provider' },
  { value: 'last_sync_status', label: 'Sync status' },
];

const STATUS_FILTER_OPTIONS: ListControlOption[] = [
  { value: 'all', label: 'All statuses' },
  { value: 'failed', label: 'Failed' },
  { value: 'syncing', label: 'Syncing' },
  { value: 'synced', label: 'Synced' },
];

const STATUS_FILTER_MATCH: Record<Exclude<StatusFilter, 'all'>, SyncState> = {
  failed: 'failed',
  syncing: 'syncing',
  synced: 'success',
};

export default function Playbooks() {
  const { orgName } = useParams<{ orgName: string }>();
  const { currentOrg } = useOrganization();
  const selectedOrg = orgName || currentOrg?.name || '';
  const vcsConnectionsHref = useHref(`/app/${selectedOrg}/settings/vcs-connections`);
  const queryClient = useQueryClient();
  const { canManagePlaybooks } = usePermissions(selectedOrg);

  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<PbSortKey>('name');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [providerFilter, setProviderFilter] = useState<string>('all');
  const [pbPage, setPbPage] = useState(1);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [playbookToDelete, setPlaybookToDelete] = useState<AnsiblePlaybook | null>(null);
  const [deleting, setDeleting] = useState(false);
  // Set to the server's 409 dependency message when a plain delete is blocked;
  // switches the delete dialog into the force-delete escalation.
  const [forceDeleteDetail, setForceDeleteDetail] = useState<string | null>(null);
  const [syncing, setSyncing] = useState<string | null>(null);

  // Create dialog state
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [nameTouched, setNameTouched] = useState(false); // Track if user has touched the name field

  // VCS Integration state (mirrors CreateWorkspaceDialog pattern)
  const [selectedVcsProject, setSelectedVcsProject] = useState<string>('');
  const [repositorySearch, setRepositorySearch] = useState('');
  const [repositorySelectOpen, setRepositorySelectOpen] = useState(false);
  const repositorySearchInputRef = useRef<HTMLInputElement>(null);
  const [playbookPathSelectOpen, setPlaybookPathSelectOpen] = useState(false);
  const [playbookPathSearch, setPlaybookPathSearch] = useState('');
  const playbookPathSearchInputRef = useRef<HTMLInputElement>(null);

  // Form state
  const [createForm, setCreateForm] = useState({
    name: '',
    description: '',
    vcs_connection_id: '',
    vcs_repository: '',
    vcs_repository_id: '',
    vcs_branch: '',
    playbook_path: 'site.yml',
    source_mode: 'cached',
  });

  // Fetch playbooks
  const playbooksQueryKey = ['playbooks', selectedOrg];
  const { data: playbooks = [], isLoading: loading, isError: loadFailed } = useQuery({
    queryKey: playbooksQueryKey,
    queryFn: async () => {
      const { items } = await fetchAllPages((page, pageSize) =>
        ansiblePlaybooksApi.listByOrganization(selectedOrg, { page, pageSize }));
      return items.map(getAnsiblePlaybookFromJsonApi);
    },
    enabled: !!selectedOrg,
    refetchInterval: (query) => query.state.data?.some((playbook) =>
      normalizeSyncState(playbook.last_sync_status, playbook.last_sync_error) === 'syncing') ? 5000 : false,
  });

  // Reopen the create dialog after a GitHub OAuth redirect (a full page load, so
  // this is genuinely mount-once). localStorage-only signal.
  useMountEffect(() => {
    const pendingDialog = localStorage.getItem('pendingPlaybookDialog');
    if (!pendingDialog) return;
    try {
      const parsed = JSON.parse(pendingDialog) as { orgName: string; timestamp: number };
      if (Date.now() - parsed.timestamp < 5 * 60 * 1000 && parsed.orgName === selectedOrg) {
        setCreateDialogOpen(true);
      }
    } catch (err) {
      console.error('Failed to parse pending dialog state:', err);
    }
    localStorage.removeItem('pendingPlaybookDialog');
  });

  // VCS cascade for the create dialog, loaded via React Query. Each query is scoped
  // to the dialog being open and the relevant selection, so stale data clears
  // automatically - no reset-in-effect needed.
  const [pbOwner, pbRepo] = (createForm.vcs_repository || '').split('/');

  const defaultProject = useQuery({
    queryKey: ['defaultProject', selectedOrg],
    queryFn: () => defaultProjectId(selectedOrg),
    enabled: !!selectedOrg && (createDialogOpen || importDialogOpen),
  });
  const projectFilter = defaultProject.data ?? 'none';
  const { data: vcsConnections = [], isLoading: loadingVCS, isError: vcsError, refetch: refetchVCS } = useQuery({
    queryKey: ['vcsConnections', selectedOrg, projectFilter],
    queryFn: () => vcsConnectionsApi.list(selectedOrg, projectFilter),
    enabled: !!selectedOrg && createDialogOpen && defaultProject.isSuccess,
  });
  const selectedConnection = vcsConnections.find(conn => conn.id === createForm.vcs_connection_id);
  const connectionAvailable = defaultProject.isSuccess && !vcsError && !!selectedConnection;
  const connectionUnavailable = !!createForm.vcs_connection_id && defaultProject.isSuccess && !loadingVCS && !vcsError && !selectedConnection;
  const manualRepository = selectedConnection && !vcsCanBrowse(selectedConnection, 'repository-listing') ? selectedConnection : undefined;


  const repositoriesEnabled = createDialogOpen && connectionAvailable && !manualRepository;
  const { data: repositories = [], isLoading: loadingRepos, isFetching: fetchingRepos, isSuccess: loadedRepos, error: reposError, refetch: refetchRepos } = useQuery({
    queryKey: ['pb-create-repos', createForm.vcs_connection_id, selectedVcsProject],
    queryFn: () => vcsConnectionsApi.listAllRepositories(createForm.vcs_connection_id, selectedVcsProject || undefined),
    enabled: repositoriesEnabled,
  });

  const { data: branches = [], isLoading: loadingBranches, error: branchesError } = useQuery({
    queryKey: ['pb-create-branches', createForm.vcs_connection_id, createForm.vcs_repository, createForm.vcs_repository_id],
    queryFn: () => vcsConnectionsApi.listBranches(createForm.vcs_connection_id, pbOwner, pbRepo, undefined, undefined, createForm.vcs_repository_id || undefined),
    enabled: createDialogOpen && connectionAvailable && !manualRepository && !!pbOwner && !!pbRepo,
  });

  const { data: playbookFiles = [], isLoading: loadingPlaybookFiles, error: filesError } = useQuery({
    queryKey: ['pb-create-playbook-files', selectedOrg, projectFilter, createForm.vcs_connection_id, createForm.vcs_repository, createForm.vcs_repository_id, createForm.vcs_branch],
    queryFn: async () => {
      // Playbook candidates only: the discovery endpoint drops roles, vars,
      // inventories and tooling files (the same filter as the import wizard).
      const res = await ansiblePlaybooksApi.listVcsFiles(selectedOrg, {
        vcs_connection_id: createForm.vcs_connection_id,
        repository: createForm.vcs_repository,
        repository_id: createForm.vcs_repository_id || undefined,
        branch: createForm.vcs_branch,
        project_id: projectFilter === 'none' ? undefined : projectFilter,
      });
      // Each file resource's id is its path.
      return (res.data || []).map((file) => file.id);
    },
    enabled: vcsCanBrowse(selectedConnection, 'file-browsing') && createDialogOpen && connectionAvailable && !!createForm.vcs_repository && !!createForm.vcs_branch && !!selectedOrg && !!pbOwner && !!pbRepo,
  });

  // Auto-select the sole VCS connection once it loads (during render, once per load).
  const connAutoKey = createDialogOpen && vcsConnections.length === 1 ? vcsConnections[0].id : null;
  const [prevConnAutoKey, setPrevConnAutoKey] = useState<string | null>(null);
  if (connAutoKey && connAutoKey !== prevConnAutoKey) {
    setPrevConnAutoKey(connAutoKey);
    if (!createForm.vcs_connection_id) {
      setCreateForm((prev) => ({ ...prev, vcs_connection_id: connAutoKey }));
    }
  }

  // Default the branch once a repo's branches load (during render, once per repo).
  const branchDefaultKey = createForm.vcs_repository && branches.length > 0
    ? `${createForm.vcs_connection_id}|${createForm.vcs_repository}`
    : null;
  const [prevBranchDefaultKey, setPrevBranchDefaultKey] = useState<string | null>(null);
  if (branchDefaultKey && branchDefaultKey !== prevBranchDefaultKey) {
    setPrevBranchDefaultKey(branchDefaultKey);
    const repoObj = repositories.find((r) => r.full_name === createForm.vcs_repository);
    const defaultBranch = repoObj?.default_branch;
    let nextBranch = '';
    if (defaultBranch && branches.some((b) => b.name === defaultBranch)) nextBranch = defaultBranch;
    else if (branches.length > 0) nextBranch = branches[0].name;
    if (nextBranch) setCreateForm((prev) => ({ ...prev, vcs_branch: nextBranch }));
  }

  // Auto-focus search input when repository select opens
  useEffect(() => {
    if (repositorySelectOpen && repositorySearchInputRef.current) {
      setTimeout(() => {
        repositorySearchInputRef.current?.focus();
      }, 100);
    }
  }, [repositorySelectOpen]);

  // Auto-generate the name from repo-branch-path while the user hasn't touched it
  // (during render, keyed on the source fields).
  const autoNameKey = !nameTouched && createForm.vcs_repository
    ? `${createForm.vcs_repository}|${createForm.vcs_branch}|${createForm.playbook_path}`
    : null;
  const [prevAutoNameKey, setPrevAutoNameKey] = useState<string | null>(null);
  if (autoNameKey !== null && autoNameKey !== prevAutoNameKey) {
    setPrevAutoNameKey(autoNameKey);
    const repoName = createForm.vcs_repository.split('/').pop() || '';
    const branch = createForm.vcs_branch || '';
    const path = createForm.playbook_path?.replace(/\.ya?ml$/i, '').replace(/\//g, '-') || '';
    const parts = [repoName];
    if (branch) parts.push(branch);
    if (path && path !== 'site') parts.push(path);
    const autoName = parts.join('-').toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-');
    setCreateForm((prev) => ({ ...prev, name: autoName }));
  }

  // VCS provider filter options, derived from the loaded set so the dropdown only
  // lists providers actually in use (plus the "all" default).
  const providerOptions: ListControlOption[] = [
    { value: 'all', label: 'All providers' },
    ...Array.from(new Set(playbooks.map((pb) => pb.vcs_provider).filter((p): p is string => !!p)))
      .sort()
      .map((p) => ({ value: p, label: getVcsProviderLabel(p) })),
  ];

  const filtersActive = searchQuery !== '' || statusFilter !== 'all' || providerFilter !== 'all';

  // Transform order MUST be search → status/provider filter → sort → slice(window),
  // so sorting orders the FULL set, not just the visible page (see plan's critical constraint).
  const sortedPlaybooks = playbooks
    .filter((pb) =>
      pb.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      pb.description?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      pb.playbook_path?.toLowerCase().includes(searchQuery.toLowerCase())
    )
    .filter((pb) => statusFilter === 'all' || normalizeSyncState(pb.last_sync_status) === STATUS_FILTER_MATCH[statusFilter])
    .filter((pb) => providerFilter === 'all' || pb.vcs_provider === providerFilter)
    .slice()
    .sort((a, b) => {
      const dir = sortOrder === 'asc' ? 1 : -1;
      switch (sortBy) {
        case 'created_at':
          return dir * (new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
        case 'last_synced_at':
          return dir * ((a.last_synced_at ? new Date(a.last_synced_at).getTime() : 0) - (b.last_synced_at ? new Date(b.last_synced_at).getTime() : 0));
        case 'vcs_provider':
          return dir * (a.vcs_provider || '').localeCompare(b.vcs_provider || '');
        case 'last_sync_status':
          return dir * (syncStateRank(a.last_sync_status) - syncStateRank(b.last_sync_status));
        case 'name':
        default:
          return dir * (a.name || '').localeCompare(b.name || '');
      }
    });

  const PB_PAGE_SIZE = 12;
  const pbTotalPages = Math.max(1, Math.ceil(sortedPlaybooks.length / PB_PAGE_SIZE));
  const currentPbPage = Math.min(pbPage, pbTotalPages);
  const paginatedPlaybooks = sortedPlaybooks.slice(
    (currentPbPage - 1) * PB_PAGE_SIZE,
    currentPbPage * PB_PAGE_SIZE,
  );

  const clearFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
    setProviderFilter('all');
    setPbPage(1);
  };

  const handleDelete = async (force = false) => {
    if (!playbookToDelete) return;

    setDeleting(true);
    try {
      await ansiblePlaybooksApi.delete(playbookToDelete.id, { force });
      queryClient.setQueryData<AnsiblePlaybook[]>(playbooksQueryKey, (old) =>
        (old || []).filter((pb) => pb.id !== playbookToDelete.id)
      );
      setDeleteDialogOpen(false);
      setPlaybookToDelete(null);
      setForceDeleteDetail(null);
      toast.success(force ? 'Playbook and all dependent resources deleted' : 'Playbook deleted successfully');
    } catch (err: unknown) {
      console.error('Failed to delete playbook:', err);
      // A 409 means dependent resources block the delete - escalate the dialog
      // to offer force delete instead of just surfacing a toast.
      if (!force && (err as Error & { status?: number }).status === 409) {
        setForceDeleteDetail(err instanceof Error ? err.message : 'The playbook is referenced by other resources.');
        return;
      }
      const errorMessage = err instanceof Error ? err.message : 'Failed to delete playbook';
      toast.error(errorMessage);
    } finally {
      setDeleting(false);
    }
  };

  const handleCreate = async () => {
    if (!createForm.name.trim()) {
      toast.error('Name is required');
      return;
    }

    if (!createForm.vcs_connection_id || !createForm.vcs_repository || !createForm.vcs_branch) {
      toast.error('VCS connection, repository, and branch are required');
      return;
    }

    setCreating(true);
    try {
      const response = await ansiblePlaybooksApi.create(selectedOrg, {
        name: createForm.name,
        description: createForm.description || undefined,
        vcs_connection_id: createForm.vcs_connection_id,
        vcs_repository_id: createForm.vcs_repository_id || undefined,
        vcs_repository: createForm.vcs_repository,
        vcs_branch: createForm.vcs_branch,
        playbook_path: createForm.playbook_path || 'site.yml',
        source_mode: createForm.source_mode || 'cached',
      });
      const newPlaybook = getAnsiblePlaybookFromJsonApi(response.data);
      queryClient.setQueryData<AnsiblePlaybook[]>(playbooksQueryKey, (old) =>
        [...(old || []), newPlaybook]
      );
      setCreateDialogOpen(false);
      resetCreateForm();
      toast.success('Playbook created successfully');
    } catch (err: unknown) {
      console.error('Failed to create playbook:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to create playbook');
    } finally {
      setCreating(false);
    }
  };

  const resetCreateForm = () => {
    setCreateForm({
      name: '',
      description: '',
      vcs_connection_id: '',
      vcs_repository: '',
      vcs_repository_id: '',
      vcs_branch: '',
      playbook_path: 'site.yml',
      source_mode: 'cached',
    });
    setSelectedVcsProject('');
    setNameTouched(false);
    setRepositorySearch('');
    setPlaybookPathSearch('');
  };

  const handleSync = async (playbook: AnsiblePlaybook) => {
    setSyncing(playbook.id);
    try {
      await ansiblePlaybooksApi.sync(playbook.id);
      toast.success('Playbook sync started');

      // Poll for updated playbook status (sync is async)
      let pollCount = 0;
      const maxPolls = 30; // 30 polls * 2 seconds = 60 seconds max
      const pollInterval = setInterval(() => {
        void (async () => {
          pollCount++;
          try {
          const refreshed = await ansiblePlaybooksApi.get(playbook.id);
          const updated = getAnsiblePlaybookFromJsonApi(refreshed.data);
          queryClient.setQueryData<AnsiblePlaybook[]>(playbooksQueryKey, (old) =>
            (old || []).map((pb) => (pb.id === playbook.id ? updated : pb))
          );

          // If sync is complete (not syncing anymore), stop polling
          if (updated.last_sync_status !== 'syncing') {
            clearInterval(pollInterval);
            setSyncing((prevSyncing) => (prevSyncing === playbook.id ? null : prevSyncing));
            if (updated.last_sync_status === 'successful') {
              toast.success('Playbook synced successfully');
            } else if (updated.last_sync_status === 'failed') {
              toast.error('Playbook sync failed');
            }
          } else if (pollCount >= maxPolls) {
            // Timeout - stop polling
            clearInterval(pollInterval);
            setSyncing((prevSyncing) => (prevSyncing === playbook.id ? null : prevSyncing));
          }
        } catch (err) {
          console.warn('Failed to refresh playbook after sync:', err);
          clearInterval(pollInterval);
          setSyncing((prevSyncing) => (prevSyncing === playbook.id ? null : prevSyncing));
        }
        })();
      }, 2000); // Poll every 2 seconds
    } catch (err: unknown) {
      console.error('Failed to sync playbook:', err);
      const errorMessage = err instanceof Error ? err.message : 'Failed to sync playbook';
      toast.error(errorMessage);
      setSyncing(null);
    }
  };

  // Defined once and handed to both the header and the empty-state card: the header does not
  // render it while there is nothing to list, so the action never appears twice.
  const createAction = canManagePlaybooks ? (
    <GradientButton
      ramp="app"
      onClick={() => setCreateDialogOpen(true)}
      className="w-auto px-4 py-2"
    >
      <Plus className="h-4 w-4 mr-2" />
      New Playbook
    </GradientButton>
  ) : undefined;
  // The second way to add a playbook. It follows the primary action: in the header once
  // something is listed, in the empty-state card while nothing is.
  const importAction = canManagePlaybooks ? (
    <GradientButton
      ramp="app"
      emphasis="secondary"
      onClick={() => setImportDialogOpen(true)}
      className="w-auto px-4 py-2"
    >
      <FolderGit2 className="h-4 w-4 mr-2" />
      Import from repository
    </GradientButton>
  ) : undefined;
  const listState = loading
    ? 'loading'
    : loadFailed
      ? 'error'
      : playbooks.length === 0 && !filtersActive
        ? 'empty'
        : 'ready';
  const header = (
    <PageHeader
      icon={FileText}
      title="Playbooks"
      subtitle={`Manage Ansible playbooks for ${selectedOrg}`}
      // Held back while loading too: whether it belongs here or in the empty-state card is not
      // known yet, and the header would otherwise show it and then take it away.
      actions={listState === 'empty' || listState === 'loading' ? undefined : importAction}
      action={createAction}
      listState={listState}
    />
  );

  if (loading) {
    return (
      <Page>
        {header}
        <div className="flex items-center justify-center min-h-[400px]">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      </Page>
    );
  }

  return (
    <Page>
      {header}

      {/* Search + sort + filters */}
      <div className="flex flex-wrap items-center gap-3">
        <SearchField
          className="flex-1 min-w-[220px] max-w-md"
          placeholder="Search playbooks..."
          aria-label="Search playbooks"
          value={searchQuery}
          onChange={(e) => { setSearchQuery(e.target.value); setPbPage(1); }}
        />
        <ListFilterSelect
          ariaLabel="Filter by sync status"
          value={statusFilter}
          options={STATUS_FILTER_OPTIONS}
          onValueChange={(v) => { setStatusFilter(v as StatusFilter); setPbPage(1); }}
        />
        {providerOptions.length > 1 && (
          <ListFilterSelect
            ariaLabel="Filter by VCS provider"
            value={providerFilter}
            options={providerOptions}
            onValueChange={(v) => { setProviderFilter(v); setPbPage(1); }}
          />
        )}
        <ListSortControl
          value={sortBy}
          order={sortOrder}
          options={PB_SORT_OPTIONS}
          onValueChange={(v) => { setSortBy(v as PbSortKey); setPbPage(1); }}
          onOrderChange={(o) => { setSortOrder(o); setPbPage(1); }}
        />
        {filtersActive && (
          <Button variant="ghost" size="sm" onClick={clearFilters}>
            Clear filters
          </Button>
        )}
      </div>

      {/* Playbooks List */}
      {sortedPlaybooks.length === 0 ? (
        <PageEmptyState
          icon={FileText}
          title={statusFilter === 'failed' ? 'No failed playbooks 🎉' : 'No playbooks found'}
          description={filtersActive
            ? 'No playbooks match the current filters.'
            : 'No playbooks have been created yet. Create your first playbook to get started.'}
          action={loadFailed ? undefined : createAction}
          secondaryAction={listState === 'empty' ? importAction : undefined}
          filtered={filtersActive}
          onClearFilters={clearFilters}
        />
      ) : (
        <>
        <div className="grid gap-4">
          {paginatedPlaybooks.map((playbook) => (
            <Surface variant="card" interactive="border" key={playbook.id}>
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-purple-500/10">
                      <FileText className="h-5 w-5 text-purple-600 dark:text-purple-400" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <Link
                        to={`/app/${selectedOrg}/ansible/playbooks/${playbook.id}`}
                        className="touch-target block hover:underline"
                      >
                        <CardTitle className="text-lg truncate">
                          {playbook.name}
                        </CardTitle>
                      </Link>
                      {playbook.description && (
                        <CardDescription className="line-clamp-2 mt-1">
                          {playbook.description}
                        </CardDescription>
                      )}
                    </div>
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" aria-label="Playbook actions" className="shrink-0">
                        <MoreVertical className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem asChild>
                        <Link to={`/app/${selectedOrg}/ansible/playbooks/${playbook.id}`}>
                          <Eye className="h-4 w-4 mr-2" />
                          View Details
                        </Link>
                      </DropdownMenuItem>
                      {playbook.vcs_connection_id && (
                        <DropdownMenuItem
                          onClick={() => { void handleSync(playbook); }}
                          disabled={syncing === playbook.id}
                        >
                          {syncing === playbook.id ? (
                            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                          ) : (
                            <RefreshCw className="h-4 w-4 mr-2" />
                          )}
                          Sync from VCS
                        </DropdownMenuItem>
                      )}
                      {canManagePlaybooks && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            className="text-destructive focus:text-destructive"
                            onClick={() => {
                              setPlaybookToDelete(playbook);
                              setDeleteDialogOpen(true);
                            }}
                          >
                            <Trash2 className="h-4 w-4 mr-2" />
                            Delete
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </CardHeader>
              <CardContent>
                <div className="flex flex-wrap items-center gap-4 text-sm">
                  {/* VCS Badge - provider tag stays short/categorical; the repo path is
                      the navigation target rendered inline right after it (merged from #118). */}
                  {playbook.vcs_connection_id && playbook.vcs_provider && (
                    <Badge variant="outline" className="gap-1">
                      {getVcsProviderIcon(playbook.vcs_provider, 'h-3 w-3')}
                      {getVcsProviderLabel(playbook.vcs_provider)}
                    </Badge>
                  )}

                  {/* Repository (inline after the badge - replaces the old separate line) */}
                  {playbook.vcs_repository && (() => {
                    const repoUrl = getVcsRepoUrl(playbook.vcs_provider ?? '', playbook.vcs_repository ?? '', playbook.vcs_account_name);
                    return repoUrl ? (
                      <a href={repoUrl} target="_blank" rel="noopener noreferrer"
                        className="text-muted-foreground hover:text-foreground hover:underline truncate max-w-[16rem] max-sm:leading-11"
                        onClick={(e) => e.stopPropagation()}>
                        {playbook.vcs_repository}
                      </a>
                    ) : (
                      <span className="text-muted-foreground truncate max-w-[16rem]">{playbook.vcs_repository}</span>
                    );
                  })()}

                  {/* Playbook Path */}
                  {playbook.vcs_repository ? (() => {
                    const fileUrl = getVcsFileUrl(playbook.vcs_provider ?? '', playbook.vcs_repository ?? '', playbook.vcs_branch || 'main', playbook.playbook_path || 'site.yml', playbook.vcs_account_name);
                    return fileUrl ? (
                      <a href={fileUrl} target="_blank" rel="noopener noreferrer"
                        className="text-muted-foreground flex items-center gap-1 hover:text-foreground hover:underline max-sm:min-h-11"
                        onClick={(e) => e.stopPropagation()}>
                        <FileText className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
                        {playbook.playbook_path || 'site.yml'}
                      </a>
                    ) : (
                      <span className="text-muted-foreground flex items-center gap-1">
                        <FileText className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
                        {playbook.playbook_path || 'site.yml'}
                      </span>
                    );
                  })() : (
                    <span className="text-muted-foreground flex items-center gap-1">
                      <FileText className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
                      {playbook.playbook_path || 'site.yml'}
                    </span>
                  )}

                  {/* Branch */}
                  {playbook.vcs_branch && playbook.vcs_repository ? (() => {
                    const branchUrl = getVcsBranchUrl(playbook.vcs_provider ?? '', playbook.vcs_repository ?? '', playbook.vcs_branch, playbook.vcs_account_name);
                    return branchUrl ? (
                      <a href={branchUrl} target="_blank" rel="noopener noreferrer"
                        className="text-muted-foreground flex items-center gap-1 hover:text-foreground hover:underline max-sm:min-h-11"
                        onClick={(e) => e.stopPropagation()}>
                        <GitBranch className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
                        {playbook.vcs_branch}
                      </a>
                    ) : (
                      <span className="text-muted-foreground flex items-center gap-1">
                        <GitBranch className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
                        {playbook.vcs_branch}
                      </span>
                    );
                  })() : playbook.vcs_branch ? (
                    <span className="text-muted-foreground flex items-center gap-1">
                      <GitBranch className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
                      {playbook.vcs_branch}
                    </span>
                  ) : null}

                  {/* Sync status + last-synced time - one item; icon reflects the
                      state, hover reveals the error and the retry affordance */}
                  <SyncStatusIndicator
                    showLabel
                    status={playbook.last_sync_status}
                    error={playbook.last_sync_error}
                    syncedAt={playbook.last_synced_at}
                    detailHref={`/app/${selectedOrg}/ansible/playbooks/${playbook.id}`}
                    onRetry={playbook.vcs_connection_id ? () => { void handleSync(playbook); } : undefined}
                    retrying={syncing === playbook.id}
                  />

                  {/* Created */}
                  <span className="text-muted-foreground">
                    Created {formatRelativeTime(playbook.created_at)}
                  </span>
                </div>
              </CardContent>
            </Surface>
          ))}
        </div>
        <Pager page={currentPbPage} totalPages={pbTotalPages} onPageChange={setPbPage} />
        </>
      )}

      {/* Create Playbook Dialog - Uses VCS Integration like Terraform Workspaces */}
      <Dialog open={createDialogOpen} onOpenChange={(open) => {
        setCreateDialogOpen(open);
        if (!open) resetCreateForm();
      }}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Create Playbook</DialogTitle>
            <DialogDescription>
              Create a new Ansible playbook. Connect to a GitHub repository to sync your playbook files.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            {/* Name */}
            <div className="space-y-2">
              <Label htmlFor="name">Name *</Label>
              <Input
                id="name"
                value={createForm.name}
                onChange={(e) => {
                  setNameTouched(true);
                  setCreateForm({ ...createForm, name: e.target.value });
                }}
                placeholder="my-ansible-playbook"
              />
              {!nameTouched && createForm.vcs_repository && (
                <FieldHint size="sm">
                  Auto-generated from repository, branch, and playbook path
                </FieldHint>
              )}
            </div>

            {/* Description */}
            <div className="space-y-2">
              <Label htmlFor="description">Description</Label>
              <Textarea
                id="description"
                value={createForm.description}
                onChange={(e) => setCreateForm({ ...createForm, description: e.target.value })}
                placeholder="Optional description"
                rows={2}
              />
            </div>

            {/* VCS Connection */}
            <div className="space-y-2">
              <Label id="playbooks-vcs-connection">VCS Connection *</Label>
              {loadingVCS || defaultProject.isLoading ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading VCS connections...
                </div>
              ) : defaultProject.isError ? (
                <VcsConnectionLoadError message="Could not load the default project." retry={() => { void defaultProject.refetch(); }} />
              ) : vcsError ? (
                <VcsConnectionLoadError retry={() => { void refetchVCS(); }} />
              ) : vcsConnections.length === 0 ? (
                <VCSProviderSelector
                  orgName={selectedOrg}
                  projectFilter={projectFilter}
                  selectedConnectionId={undefined}
                  onConnectionSelect={(id) => {
                    setSelectedVcsProject('');
                    setCreateForm({
                      ...createForm,
                      vcs_connection_id: id || '',
                      vcs_repository: '',
                      vcs_repository_id: '',
                      vcs_branch: '',
                    });
                  }}
                  showConfigureOption={false}
                />
              ) : (
                <div role="group" aria-labelledby="playbooks-vcs-connection" className="space-y-2">
                  {vcsConnections.map((conn) => (
                    <VcsConnectionOption
                      key={conn.id}
                      connection={conn}
                      selected={createForm.vcs_connection_id === conn.id}
                      onToggle={() => {
                        const newValue = createForm.vcs_connection_id === conn.id ? '' : conn.id;
                        setSelectedVcsProject('');
                        setCreateForm({
                          ...createForm,
                          vcs_connection_id: newValue,
                          vcs_repository: '',
                          vcs_repository_id: '',
                          vcs_branch: '',
                        });
                      }}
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
            </div>

            {/* Project Selector (Azure DevOps only) */}
            {createForm.vcs_connection_id && !connectionUnavailable && (
              <VCSProjectSelect
                connectionId={createForm.vcs_connection_id}
                provider={vcsConnections.find(c => c.id === createForm.vcs_connection_id)?.provider}
                value={selectedVcsProject}
                onChange={(project) => {
                  setSelectedVcsProject(project);
                  setCreateForm(prev => ({ ...prev, vcs_repository: '', vcs_repository_id: '', vcs_branch: '' }));
                }}
              />
            )}

            {/* Repository Selector */}
            {manualRepository && (
              <ManualVcsRepository connection={manualRepository} repository={createForm.vcs_repository} branch={createForm.vcs_branch}
                onRepositoryChange={value => setCreateForm({ ...createForm, vcs_repository: value, vcs_repository_id: '', vcs_branch: '', playbook_path: '' })}
                onBranchChange={value => setCreateForm({ ...createForm, vcs_branch: value, playbook_path: '' })} />
            )}
            {repositoriesEnabled && (loadingRepos || reposError || loadedRepos) && (
              <div className="space-y-2">
                <Label htmlFor="playbooks-repository">Repository *</Label>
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
                      const conn = vcsConnections.find(c => c.id === createForm.vcs_connection_id);
                      const manageUrl = getVcsManageUrl(conn?.provider ?? '', conn?.installation_id ?? '', conn?.account_name ?? '', conn?.account_type ?? '');
                      return manageUrl ? (
                        <a
                          href={manageUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="underline"
                        >
                          Configure installation repository access on GitHub
                        </a>
                      ) : null;
                    })()}
                  </div>
                ) : (
                  <Select
                    value={createForm.vcs_repository}
                    onValueChange={(value) => {
                      setCreateForm({ ...createForm, vcs_repository: value, vcs_repository_id: repositories.find(repo => repo.full_name === value)?.id ?? '', vcs_branch: '' });
                    }}
                    open={repositorySelectOpen}
                    onOpenChange={setRepositorySelectOpen}
                  >
                    <SelectTrigger id="playbooks-repository">
                      <SelectValue placeholder="Select a repository" />
                    </SelectTrigger>
                    <SelectContent className="max-h-[300px]">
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
                                {getVcsProviderIcon(vcsConnections.find(c => c.id === createForm.vcs_connection_id)?.provider ?? '', 'h-4 w-4')}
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

            {/* Branch Selector */}
            {createForm.vcs_repository && !manualRepository && !connectionUnavailable && (
              <div className="space-y-2">
                <Label htmlFor="playbooks-branch">Branch *</Label>
                {loadingBranches ? (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Loading branches...
                  </div>
                ) : branchesError ? (
                  <p role="alert" className="text-sm text-destructive">{branchesError.message}</p>
                ) : (
                  <Select
                    value={createForm.vcs_branch}
                    onValueChange={(value) => setCreateForm({ ...createForm, vcs_branch: value })}
                  >
                    <SelectTrigger id="playbooks-branch">
                      <SelectValue placeholder="Select a branch" />
                    </SelectTrigger>
                    <SelectContent>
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

            {/* Playbook Path */}
            {createForm.vcs_connection_id && !connectionUnavailable && createForm.vcs_repository && createForm.vcs_branch && (
              <>
              <div className="space-y-2">
                <Label htmlFor="playbook_path">Playbook Path</Label>
                {filesError && <p role="alert" className="text-sm text-destructive">{filesError.message}</p>}
                {loadingPlaybookFiles ? (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Loading playbook files...
                  </div>
                ) : !filesError && playbookFiles.length > 0 ? (
                  <Select
                    value={createForm.playbook_path}
                    onValueChange={(value) => setCreateForm({ ...createForm, playbook_path: value })}
                    open={playbookPathSelectOpen}
                    onOpenChange={setPlaybookPathSelectOpen}
                  >
                    <SelectTrigger id="playbook_path">
                      <SelectValue placeholder="Select a playbook file" />
                    </SelectTrigger>
                    <SelectContent className="max-h-[300px]">
                      <div className="p-2 border-b sticky top-0 bg-background z-10">
                        <Input
                          ref={playbookPathSearchInputRef}
                          placeholder="Search playbook files..."
                          aria-label="Search playbook files"
                          value={playbookPathSearch}
                          onChange={(e) => {
                            setPlaybookPathSearch(e.target.value);
                            e.stopPropagation();
                          }}
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => e.stopPropagation()}
                          size="sm"
                          autoFocus
                        />
                      </div>
                      <div className="max-h-[250px] overflow-y-auto">
                        {playbookFiles
                          .filter((file) =>
                            file.toLowerCase().includes(playbookPathSearch.toLowerCase())
                          )
                          .map((file) => (
                            <SelectItem key={file} value={file}>
                              {file}
                            </SelectItem>
                          ))}
                        {playbookFiles.filter((file) =>
                          file.toLowerCase().includes(playbookPathSearch.toLowerCase())
                        ).length === 0 && (
                          <div className="px-2 py-6 text-center text-sm text-muted-foreground">
                            No playbook files found
                          </div>
                        )}
                      </div>
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    id="playbook_path"
                    value={createForm.playbook_path}
                    onChange={(e) => setCreateForm({ ...createForm, playbook_path: e.target.value })}
                    placeholder="site.yml or playbooks/main.yml"
                  />
                )}
                <FieldHint size="sm">
                  {!filesError && playbookFiles.length > 0
                    ? `Select a playbook file from the repository (${playbookFiles.length} found)`
                    : 'Path to the main playbook file within the repository (e.g., site.yml, playbooks/deploy.yml)'}
                </FieldHint>
              </div>
              <div className="space-y-2">
                <Label htmlFor="source_mode">Source</Label>
                <Select
                  value={createForm.source_mode}
                  onValueChange={(value) => setCreateForm({ ...createForm, source_mode: value })}
                >
                  <SelectTrigger id="source_mode">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cached">Cached snapshot (recommended)</SelectItem>
                    <SelectItem value="fresh">Fresh from remote</SelectItem>
                  </SelectContent>
                </Select>
                <FieldHint size="sm">
                  {createForm.source_mode === 'fresh'
                    ? 'Each run clones the playbook fresh from the VCS at runtime (always latest HEAD).'
                    : 'Runs the last synced snapshot from storage; the first run syncs it automatically. Keeps critical playbooks runnable even when the VCS is unreachable.'}
                </FieldHint>
              </div>
              </>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateDialogOpen(false)}>
              Cancel
            </Button>
            <GradientButton
              ramp="app"
              onClick={() => { void handleCreate(); }}
              disabled={creating || !createForm.name || !connectionAvailable || !createForm.vcs_repository || !createForm.vcs_branch}
              className="w-auto px-4 py-2"
            >
              {creating && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              Create Playbook
            </GradientButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog - escalates to force delete on a 409 */}
      <Dialog open={deleteDialogOpen} onOpenChange={(open) => { setDeleteDialogOpen(open); if (!open) { setPlaybookToDelete(null); setForceDeleteDetail(null); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{forceDeleteDetail ? 'Playbook Is Still in Use' : 'Delete Playbook'}</DialogTitle>
            <DialogDescription>
              {forceDeleteDetail ? (
                <>{forceDeleteDetail}</>
              ) : (
                <>
                  Are you sure you want to delete "{playbookToDelete?.name}"? This action
                  cannot be undone. Jobs that ran this playbook keep their history.
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          {forceDeleteDetail && (
            <div className="rounded-md border border-red-500/20 bg-red-500/5 p-3 text-sm text-muted-foreground">
              Force delete removes the playbook <span className="font-medium text-foreground">and everything built on it</span>:
              its job templates (with their jobs, schedules, and notification attachments),
              schedules that target it directly, and any workflow steps that run those templates.
              Jobs using it that have not finished are canceled. Jobs that ran the playbook
              without one of those templates keep their history. This cannot be undone.
            </div>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setDeleteDialogOpen(false);
                setPlaybookToDelete(null);
                setForceDeleteDetail(null);
              }}
            >
              Cancel
            </Button>
            {forceDeleteDetail ? (
              <Button variant="destructive" onClick={() => { void handleDelete(true); }} disabled={deleting}>
                {deleting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                Force Delete Everything
              </Button>
            ) : (
              <Button variant="destructive" onClick={() => { void handleDelete(); }} disabled={deleting}>
                {deleting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                Delete
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk import wizard */}
      <PlaybookImportWizard
        open={importDialogOpen}
        onOpenChange={setImportDialogOpen}
        organizationName={selectedOrg}
        defaultProject={defaultProject}
        playbooks={playbooks}
        onImported={() => { void queryClient.invalidateQueries({ queryKey: playbooksQueryKey }); }}
      />
    </Page>
  );
}
