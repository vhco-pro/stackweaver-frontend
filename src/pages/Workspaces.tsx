// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// eslint-disable-next-line no-restricted-imports -- legitimate dependency-based effect
import { useEffect, useRef, useState } from 'react';
import { useMountEffect } from '@/hooks/useMountEffect';
import { useInfiniteQuery, useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { isWorkspaceUnsafeDeleteConflict, workspacesApi, organizationsApi, projectsApi, changeRequestsApi, type Organization, type Project, type Workspace } from '@/api/client';
import { usePermissions } from '@/hooks/usePermissions';
import { EditWorkspaceDialog } from '@/components/workspace/EditWorkspaceDialog';
import { useWorkspaceSearchText, workspaceSearchDelay } from '@/components/workspaces/useWorkspaceSearchText';
import { getRunStatus, getRunOperation, getAttribute, type JsonApiResource } from '@/utils/jsonapi';
import {
  hasActiveWorkspaceRun,
  evaluatePendingCreateDialog,
  latestRunResource,
  countWorkspacesByStatus,
  workspaceMatchesStatus,
  readWorkspaceFilters,
  type WorkspaceStatusFilter,
} from './Workspaces.helpers';
import { useOrganization } from '@/contexts/OrganizationContext';
import { DeletionNotice } from '@/components/settings/DeletionNotice';
import { useDeletionRetention } from '@/hooks/useDeletionRetention';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { Input } from '@/components/ui/input';
import { SearchField } from '@/components/ui/search-field';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusBadge } from '@/components/runs/StatusBadge';
import { computeDisplayStatus } from '@/utils/runStatus';
import {
  FolderOpen,
  X,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  XCircle,
  Pause,
  Clock,
  MoreVertical,
  Plus,
  Edit,
  Trash2,
  ExternalLink,
  Lock,
  ClipboardList,
  Layers
} from 'lucide-react';
import { StatusFilterChip, StatusFilterChips } from '@/components/filters/StatusFilterChips';
import { getVcsProviderIcon, getVcsRepoUrl } from '@/lib/vcs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { CreateWorkspaceDialog } from '@/components/workspace/CreateWorkspaceDialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/lib/toast';

type StatusFilter = WorkspaceStatusFilter;
const emptyOrganizations: Organization[] = [];
const changeRequestSubjectLimit = 255;

interface WorkspaceWithStats extends Workspace {
  project?: Pick<Project, 'id' | 'name'>;
  latestRun?: JsonApiResource;
}

type WorkspaceTag = NonNullable<ReturnType<typeof readWorkspaceFilters>['tag']>;

function WorkspaceTagFilter({ org, tag, onChange }: {
  org: string;
  tag?: WorkspaceTag;
  onChange: (tag?: WorkspaceTag) => void;
}) {
  const [open, setOpen] = useState(false);
  const { text, q, change, reset } = useWorkspaceSearchText();
  const search = useRef<HTMLInputElement>(null);
  const options = useRef<HTMLDivElement>(null);
  const values = useInfiniteQuery({
    queryKey: ['workspaces', org, 'tag-values', q],
    queryFn: ({ pageParam }) => workspacesApi.tagValues(org, { q, page: pageParam }),
    initialPageParam: 1,
    getNextPageParam: response => response.meta.pagination['next-page'] ?? undefined,
    enabled: open,
  });
  const searching = text !== q;
  const tags = searching ? [] : values.data?.pages.flatMap(page => page.data) ?? [];
  return (
    <DropdownMenu open={open} onOpenChange={next => { setOpen(next); if (!next) reset(); }}>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" aria-label="Filter by tag" className="max-w-56">
          <span className="truncate">{tag ? `${tag.key}: ${tag.value}` : 'Tags'}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="w-64"
        onFocus={event => {
          if (event.target === event.currentTarget) {
            // Keep the menu's roving focus from moving to the first item on entry.
            event.preventDefault();
            search.current?.focus();
          }
        }}
      >
        <SearchField
          ref={search}
          value={text}
          aria-label="Search tags"
          placeholder="Search tags..."
          onChange={event => change(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              options.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus();
            }
            if (event.key !== 'Escape' && event.key !== 'Tab') event.stopPropagation();
          }}
        />
        <div ref={options} className="max-h-60 overflow-y-auto">
          <DropdownMenuItem
            onSelect={() => onChange()}
            onKeyDown={event => {
              if (event.key === 'ArrowUp') {
                event.preventDefault();
                search.current?.focus();
              }
            }}
          >
            All Tags
          </DropdownMenuItem>
          {(searching || values.isLoading) && <Skeleton className="m-2 h-8" aria-label="Loading tags" />}
          {!searching && values.isError && (
            <DropdownMenuItem onSelect={event => { event.preventDefault(); void values.refetch(); }}>
              Retry loading tags
            </DropdownMenuItem>
          )}
          {!searching && values.isSuccess && tags.length === 0 && (
            <p className="p-2 text-sm text-muted-foreground">{q ? 'No matching tags' : 'No tags yet'}</p>
          )}
          {tags.map(value => (
            <DropdownMenuItem key={value.id} onSelect={() => onChange({ key: value.key, value: value.value })}>
              <span className="min-w-0 flex-1 truncate">{value.key}: {value.value}</span>
              <span className="tabular-nums text-muted-foreground">{value.workspaceCount}</span>
            </DropdownMenuItem>
          ))}
          {!searching && values.hasNextPage && (
            <DropdownMenuItem
              disabled={values.isFetching}
              onSelect={event => { event.preventDefault(); void values.fetchNextPage(); }}
            >
              More tags
            </DropdownMenuItem>
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default function Workspaces() {
  const { orgName } = useParams<{ orgName: string }>();
  const { currentOrg } = useOrganization();
  const selectedOrg = orgName || currentOrg?.name || '';
  return <WorkspaceList key={selectedOrg} selectedOrg={selectedOrg} orgName={orgName} />;
}

function WorkspaceList({ selectedOrg, orgName }: { selectedOrg: string; orgName?: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { currentOrg } = useOrganization();
  const [searchParams, setSearchParams] = useSearchParams();
  const { q, status: statusFilter, tag: tagFilter, page: currentPage } = readWorkspaceFilters(searchParams);
  const [draft, setDraft] = useState<{ params: URLSearchParams; value: string }>();
  const searchQuery = draft?.params === searchParams ? draft.value : q;
  const searchTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const activeParams = useRef<URLSearchParams | null>(null);
  useEffect(() => {
    activeParams.current = searchParams;
    return () => {
      activeParams.current = null;
      clearTimeout(searchTimer.current);
    };
  }, [searchParams]);

  function updateUrl(changes: Record<string, string | undefined>, replace = false) {
    clearTimeout(searchTimer.current);
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(changes)) {
      if (value === undefined) next.delete(key);
      else next.set(key, value);
    }
    if (next.toString() !== searchParams.toString()) setSearchParams(next, { replace });
  }

  function searchChanged(value: string) {
    setDraft({ params: searchParams, value });
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      updateUrl({ q: value || undefined, page: undefined }, true);
    }, workspaceSearchDelay);
  }

  const setStatusFilter = (status: StatusFilter) =>
    updateUrl({ q: searchQuery || undefined, status: status === 'all' ? undefined : status, page: undefined });
  const setTagFilter = (tag?: WorkspaceTag) =>
    updateUrl({ q: searchQuery || undefined, 'tag-key': tag?.key, 'tag-value': tag?.value, page: undefined });
  const setCurrentPage = (page: number) => {
    if (searchQuery !== q) {
      updateUrl({ q: searchQuery || undefined, page: undefined });
      return;
    }
    updateUrl({ page: page === 1 ? undefined : String(page) });
  };
  const clearFilters = () => {
    setDraft({ params: searchParams, value: '' });
    updateUrl({ q: undefined, status: undefined, 'tag-key': undefined, 'tag-value': undefined, page: undefined });
  };
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const rowActionButtons = useRef(new Map<string, HTMLButtonElement>());
  const dialogWorkspaceId = useRef<string>(null);
  const restoreRowActionsFocus = (event: Event) => {
    const opener = rowActionButtons.current.get(dialogWorkspaceId.current ?? '');
    if (opener?.isConnected) {
      event.preventDefault();
      opener.focus();
    }
  };
  const deletionRetention = useDeletionRetention(selectedOrg, deleteDialogOpen);
  const [workspaceToDelete, setWorkspaceToDelete] = useState<WorkspaceWithStats | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [forceDeleteMode, setForceDeleteMode] = useState(false);
  const [deleteConfirmName, setDeleteConfirmName] = useState('');
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [workspaceToEdit, setWorkspaceToEdit] = useState<WorkspaceWithStats | null>(null);
  const itemsPerPage = 20;

  // Filing a change request is a per-workspace action on the row's menu, alongside Edit and Delete.
  // The API takes target_ids as a list (TFE files one request against many workspaces from its
  // Explorer), but we have no Explorer and a table full of checkboxes is the wrong price to pay for it,
  // so we send a single id.
  const { canManageWorkspaces } = usePermissions(selectedOrg);
  const [fileDialogOpen, setFileDialogOpen] = useState(false);
  const [workspaceToFileAgainst, setWorkspaceToFileAgainst] = useState<WorkspaceWithStats | null>(null);
  const [crSubject, setCrSubject] = useState('');
  const [crMessage, setCrMessage] = useState('');

  // Reopen the Create Workspace dialog after a GitHub OAuth install redirect.
  // The redirect is a full page load (the OAuth flow navigates away and back), so
  // this is genuinely a mount-once concern: `selectedOrg`/`orgName` come from the
  // URL and are available at mount, and the `openDialog` param only exists right
  // after the redirect (client-side org navigation never carries it).
  useMountEffect(() => {
    const { open, clearUrl, clearStorage } = evaluatePendingCreateDialog(selectedOrg, orgName);
    if (open) setCreateDialogOpen(true);
    if (clearUrl) {
      const next = new URLSearchParams(searchParams);
      next.delete('openDialog');
      setSearchParams(next, { replace: true });
    }
    if (clearStorage) localStorage.removeItem('pendingWorkspaceDialog');
  });

  // Load organizations (for org selector if multiple orgs)
  const { data: organizationsData } = useQuery({
    queryKey: ['organizations'],
    queryFn: async () => {
      const res = await organizationsApi.list();
      return res.data || [];
    },
  });
  const organizations = organizationsData ?? emptyOrganizations;

  // Redirect to first org if no org in URL
  useEffect(() => {
    if (!orgName && organizations.length > 0 && !currentOrg) {
      void navigate(`/app/${organizations[0].name}/workspaces`, { replace: true });
    }
  }, [orgName, navigate, currentOrg, organizations]);

  const queryKey = ['workspaces', selectedOrg, 'fleet', itemsPerPage, q, statusFilter, tagFilter?.key, tagFilter?.value, currentPage];
  const { isPending: loading, isError, isFetching, data: workspacesData, refetch: refetchWorkspaces, isPlaceholderData } = useQuery({
    queryKey,
    queryFn: async () => {
      const result = await workspacesApi.search(selectedOrg, {
        q,
        statusGroup: statusFilter === 'all' ? undefined : statusFilter,
        tag: tagFilter,
        page: currentPage,
        pageSize: itemsPerPage,
        counts: true,
        include: ['effective_tag_bindings', 'project'],
      });
      const fleet = result.meta['fleet-search'] === true;
      const [list, projects] = fleet ? [result, result.projects] : await Promise.all([
        workspacesApi.list(selectedOrg),
        projectsApi.list(selectedOrg).then(response => response.data),
      ]);
      const projectsById = new Map(projects.map(project => [project.id, project]));
      const workspaces: WorkspaceWithStats[] = list.data.map(workspace => ({
        ...workspace,
        project: projectsById.get(workspace.project_id),
        latestRun: latestRunResource(workspace),
      }));
      return {
        workspaces,
        fleet,
        pagination: result.meta.pagination,
        counts: result.meta['status-group-counts'],
      };
    },
    enabled: !!selectedOrg,
    placeholderData: (previous, previousQuery) => {
      if (previousQuery?.queryKey.length === queryKey.length
        && queryKey.slice(0, -1).every((part, index) => part === previousQuery.queryKey[index])) {
        return previous;
      }
    },
    refetchInterval: ({ state: { data } }) =>
      data?.counts?.running || data?.counts?.on_hold || hasActiveWorkspaceRun(data?.workspaces ?? []) ? 5000 : false,
  });

  const workspaces = workspacesData?.workspaces ?? [];
  const fleet = workspacesData?.fleet === true;
  const loadFailed = isError && !workspacesData;
  const invalidateFleet = () =>
    queryClient.invalidateQueries({ queryKey: ['workspaces', selectedOrg] });

  const handleDeleteWorkspace = async (force = false) => {
    if (!workspaceToDelete || !selectedOrg) return;

    // Force delete requires typing the workspace name
    if (force && deleteConfirmName !== workspaceToDelete.name) {
      toast.error('Please type the workspace name to confirm force deletion');
      return;
    }

    setDeleting(true);
    try {
      if (force) {
        await workspacesApi.forceDeleteById(workspaceToDelete.id);
      } else {
        await workspacesApi.safeDeleteById(workspaceToDelete.id);
      }
      void queryClient.invalidateQueries({ queryKey: ['deleted-resources', selectedOrg, 'deleted-workspaces'] });
      toast.success('Workspace deleted successfully');
      setDeleteDialogOpen(false);
      setWorkspaceToDelete(null);
      setForceDeleteMode(false);
      setDeleteConfirmName('');

      if (activeParams.current === searchParams && currentPage > 1 && currentPage === totalPages && paginatedWorkspaces.length === 1) {
        setCurrentPage(currentPage - 1);
      }
      // The row goes at once; the fleet refreshes in the background without blocking the next dialog.
      queryClient.setQueryData<typeof workspacesData>(queryKey, prev =>
        prev && { ...prev, workspaces: prev.workspaces.filter(w => w.id !== workspaceToDelete.id) });
      void invalidateFleet();
    } catch (error: unknown) {
      if (!force && isWorkspaceUnsafeDeleteConflict(error)) {
        setForceDeleteMode(true);
        return;
      }

      toast.error(error instanceof Error ? error.message : 'Could not delete the workspace.');
    } finally {
      setDeleting(false);
    }
  };

  const getRunStatusBadge = (run?: JsonApiResource) => {
    if (!run) {
      return <StatusBadge status="no-runs" variant="outline" className="text-muted-foreground" />;
    }

    const status = getRunStatus(run);
    const operation = getRunOperation(run);
    const planOnly = getAttribute<boolean>(run, 'plan-only', false);
    const hasChanges = getAttribute<boolean>(run, 'has-changes', undefined);
    const actions = getAttribute<Record<string, boolean>>(run, 'actions', {});

    const displayStatus = computeDisplayStatus({
      status,
      operation,
      planOnly,
      hasChanges,
      isConfirmable: actions?.['is-confirmable'],
    });

    return <StatusBadge status={displayStatus} variant="outline" />;
  };

  const getLatestChangeTime = (workspace: WorkspaceWithStats) => {
    if (fleet && workspace.latest_change_at) return new Date(workspace.latest_change_at);
    if (workspace.latestRun) {
      const completedAt = getAttribute<string>(workspace.latestRun, 'completed-at');
      const createdAt = getAttribute<string>(workspace.latestRun, 'created-at');
      if (completedAt) {
        return new Date(completedAt);
      } else if (createdAt) {
        return new Date(createdAt);
      }
    }
    if (workspace.updated_at) {
      return new Date(workspace.updated_at);
    }
    return new Date(workspace.created_at);
  };

  const formatTimeAgo = (date: Date) => {
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);
    const diffMonths = Math.floor(diffDays / 30);
    const diffYears = Math.floor(diffDays / 365);

    if (diffMins < 1) return 'just now';
    if (diffMins < 60) return `${diffMins} minute${diffMins > 1 ? 's' : ''} ago`;
    if (diffHours < 24) return `${diffHours} hour${diffHours > 1 ? 's' : ''} ago`;
    if (diffDays < 30) return `${diffDays} day${diffDays > 1 ? 's' : ''} ago`;
    if (diffMonths < 12) return `${diffMonths} month${diffMonths > 1 ? 's' : ''} ago`;
    return `${diffYears} year${diffYears > 1 ? 's' : ''} ago`;
  };

  const filteredWorkspaces = fleet ? workspaces : workspaces.filter(workspace => {
    const text = searchQuery.toLowerCase();
    const matchesSearch = !text || [workspace.name, workspace.description, workspace.vcs_repository]
      .some(value => value?.toLowerCase().includes(text));
    const matchesStatus = workspaceMatchesStatus(workspace.latestRun, statusFilter);
    const matchesTag = !tagFilter || workspace.tags?.some(tag => tag.key === tagFilter.key && tag.value === tagFilter.value);
    return matchesSearch && matchesStatus && matchesTag;
  });

  const legacyTags = new Map(workspaces.flatMap(workspace => (workspace.tags ?? [])
    .map(tag => [JSON.stringify([tag.key, tag.value]), tag] as const)));

  const subject = crSubject.trim();
  const subjectTooLong = [...subject].length > changeRequestSubjectLimit;

  const closeFileDialog = () => {
    setFileDialogOpen(false);
    setCrSubject('');
    setCrMessage('');
    setWorkspaceToFileAgainst(null);
  };

  const fileChangeRequest = useMutation({
    mutationFn: () =>
      changeRequestsApi.file(selectedOrg, [workspaceToFileAgainst?.id ?? ''], subject, crMessage.trim()),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['changeRequests'] });
      closeFileDialog();
      toast.success('Change request filed');
    },
    onError: (e: unknown) => { toast.error(e instanceof Error ? e.message : 'Failed to file change request'); },
  });

  const counts = workspacesData?.counts;
  const localCounts = fleet ? undefined : countWorkspacesByStatus(workspaces);
  const pagination = workspacesData?.pagination;
  const visiblePage = fleet ? pagination?.['current-page'] ?? currentPage : currentPage;
  const totalCount = fleet ? pagination?.['total-count'] ?? 0 : filteredWorkspaces.length;
  const totalPages = fleet ? pagination?.['total-pages'] ?? 0 : Math.ceil(totalCount / itemsPerPage);
  const pageOutOfRange = totalCount > 0 && visiblePage > totalPages;
  useEffect(() => {
    if (!pageOutOfRange || isPlaceholderData || searchQuery !== q) return;
    const next = new URLSearchParams(searchParams);
    if (totalPages === 1) next.delete('page');
    else next.set('page', String(totalPages));
    setSearchParams(next, { replace: true });
  }, [pageOutOfRange, isPlaceholderData, q, searchQuery, searchParams, setSearchParams, totalPages]);
  const paginatedWorkspaces = fleet ? workspaces : filteredWorkspaces.slice(
    (currentPage - 1) * itemsPerPage, currentPage * itemsPerPage,
  );
  const filtersActive = searchQuery !== '' || statusFilter !== 'all' || !!tagFilter;

  // Defined once and handed to both the header and the empty-state card: the header does not
  // render it while there is nothing to list, so the action never appears twice.
  const newWorkspaceAction = selectedOrg ? (
    <GradientButton ramp="app" onClick={() => setCreateDialogOpen(true)} className="w-auto px-4 py-2">
      <Plus className="h-4 w-4 mr-2" />
      New Workspace
    </GradientButton>
  ) : undefined;
  const listState = loading ? 'loading' : loadFailed ? 'error' : totalCount === 0 && !filtersActive ? 'empty' : 'ready';
  const header = (
    <PageHeader
      icon={FolderOpen}
      title="Workspaces"
      subtitle="Manage and monitor your infrastructure workspaces"
      action={newWorkspaceAction}
      listState={listState}
    />
  );

  return (
    <Page>
      {header}
      {!loading && !loadFailed && (
        <StatusFilterChips className="p-3 sm:p-4 bg-muted/50 rounded-lg border border-border/40">
          <StatusFilterChip icon={Layers} label="All" count={counts?.all ?? workspaces.length} tone="purple"
            active={statusFilter === 'all'} onClick={() => { setStatusFilter('all'); }} />
          <StatusFilterChip icon={AlertTriangle} label="Needs Attention" count={counts?.needs_attention ?? localCounts?.needsAttention ?? 0} tone="orange"
            active={statusFilter === 'needs_attention'} onClick={() => { setStatusFilter('needs_attention'); }} />
          <StatusFilterChip icon={XCircle} label="Errored" count={counts?.errored ?? localCounts?.errored ?? 0} tone="red"
            active={statusFilter === 'errored'} onClick={() => { setStatusFilter('errored'); }} />
          <StatusFilterChip icon={Loader2} iconClassName={(counts?.running ?? localCounts?.running ?? 0) > 0 ? 'animate-spin' : undefined}
            label="Running" count={counts?.running ?? localCounts?.running ?? 0} tone="blue"
            active={statusFilter === 'running'} onClick={() => { setStatusFilter('running'); }} />
          <StatusFilterChip icon={Pause} label="On Hold" count={counts?.on_hold ?? localCounts?.onHold ?? 0} tone="gray"
            active={statusFilter === 'on_hold'} onClick={() => { setStatusFilter('on_hold'); }} />
          <StatusFilterChip icon={CheckCircle2} label="Success" count={counts?.success ?? localCounts?.success ?? 0} tone="green"
            active={statusFilter === 'success'} onClick={() => { setStatusFilter('success'); }} />
        </StatusFilterChips>
      )}

      <div className="flex flex-wrap items-center gap-4">
        <SearchField
          className="flex-1 max-w-md max-sm:max-w-none max-sm:basis-full"
          placeholder="Search workspaces..."
          aria-label="Search workspaces"
          value={searchQuery}
          onChange={event => searchChanged(event.target.value)}
        />
        {!loading && !loadFailed && (fleet ? (
          <WorkspaceTagFilter org={selectedOrg} tag={tagFilter} onChange={setTagFilter} />
        ) : (
          <Select
            value={tagFilter ? JSON.stringify([tagFilter.key, tagFilter.value]) : 'all'}
            onValueChange={value => setTagFilter(legacyTags.get(value))}
          >
            <SelectTrigger aria-label="Filter by tag" className="w-[150px]">
              <SelectValue placeholder="Tags" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Tags</SelectItem>
              {[...legacyTags.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([id, pair]) => (
                <SelectItem key={id} value={id}>{pair.key}: {pair.value}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        ))}
        <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as StatusFilter)}>
          <SelectTrigger className="w-[150px]">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            <SelectItem value="needs_attention">Needs Attention</SelectItem>
            <SelectItem value="errored">Errored</SelectItem>
            <SelectItem value="running">Running</SelectItem>
            <SelectItem value="on_hold">On Hold</SelectItem>
            <SelectItem value="success">Success</SelectItem>
          </SelectContent>
        </Select>
        {filtersActive && (
          <Button
            variant="ghost"
            size="sm"
            onClick={clearFilters}
            className="gap-2"
          >
            <X className="h-4 w-4" />
            Clear all
          </Button>
        )}
      </div>

      {isError && workspacesData && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p role="status" className="text-sm text-muted-foreground">Could not refresh workspaces</p>
          <Button type="button" variant="outline" size="sm" disabled={isFetching}
            onClick={() => { void refetchWorkspaces(); }}>
            Retry
          </Button>
        </div>
      )}

      {loading || pageOutOfRange ? (
        <div role="status" className="space-y-3">
          <span className="sr-only">Loading workspaces...</span>
          {[0, 1, 2, 3].map(row => <Skeleton key={row} className="h-14 w-full" />)}
        </div>
      ) : loadFailed ? (
        <PageEmptyState
          icon={AlertTriangle}
          title="Could not load workspaces"
          action={<Button variant="outline" onClick={() => { void refetchWorkspaces(); }}>Retry</Button>}
        />
      ) : paginatedWorkspaces.length > 0 ? (
        <div className="border rounded-lg border-border/40 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-muted/50 border-b border-border/40">
                <tr>
                  <th scope="col" className="text-left px-4 py-3 text-sm font-semibold text-muted-foreground">Workspace Name</th>
                  <th scope="col" className="text-left px-4 py-3 text-sm font-semibold text-muted-foreground">Run Status</th>
                  <th scope="col" className="text-left px-4 py-3 text-sm font-semibold text-muted-foreground">Repo</th>
                  <th scope="col" className="text-left px-4 py-3 text-sm font-semibold text-muted-foreground">Latest Change</th>
                  <th scope="col" className="text-right px-4 py-3 text-sm font-semibold text-muted-foreground"></th>
                </tr>
              </thead>
              <tbody>
                {paginatedWorkspaces.map((workspace) => (
                  <tr
                    key={workspace.id}
                    className="border-b border-border/40 hover:bg-muted/30 transition-colors"
                  >
                    <td className="px-4 py-3">
                      <Link
                        to={`/app/${selectedOrg}/workspaces/${workspace.name}`}
                        className="flex items-center gap-2 group"
                      >
                        {workspace.locked ? (
                          <Lock className="h-4 w-4 text-orange-500 dark:text-orange-400 group-hover:text-orange-600 dark:group-hover:text-orange-300 transition-colors" />
                        ) : (
                          <FolderOpen className="h-4 w-4 text-muted-foreground group-hover:text-primary transition-colors" />
                        )}
                        <div>
                          <div className="font-medium group-hover:text-primary transition-colors">
                            {workspace.name}
                          </div>
                          {(workspace.project || fleet) && (
                            <div className="text-xs text-muted-foreground mt-0.5">
                              {workspace.project?.name ?? 'Restricted project'}
                            </div>
                          )}
                        </div>
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      {getRunStatusBadge(workspace.latestRun)}
                    </td>
                    <td className="px-4 py-3">
                      {workspace.vcs_repository ? (() => {
                        const repoUrl = getVcsRepoUrl(workspace.vcs_provider ?? '', workspace.vcs_repository ?? '', workspace.vcs_account_name);
                        return repoUrl ? (
                          <a
                            href={repoUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center gap-1.5 text-sm text-foreground hover:underline group max-sm:min-h-11"
                          >
                            {getVcsProviderIcon(workspace.vcs_provider ?? '', 'h-3.5 w-3.5')}
                            <span className="truncate max-w-[200px]">{workspace.vcs_repository}</span>
                            <ExternalLink className="h-3 w-3 text-blue-500 dark:text-blue-400 shrink-0" />
                          </a>
                        ) : (
                          <span className="flex items-center gap-1.5 text-sm text-foreground">
                            {getVcsProviderIcon(workspace.vcs_provider ?? '', 'h-3.5 w-3.5')}
                            <span className="truncate max-w-[200px]">{workspace.vcs_repository}</span>
                          </span>
                        );
                      })() : (
                        <span className="text-sm text-muted-foreground">-</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
                        <Clock className="h-3.5 w-3.5" />
                        {formatTimeAgo(getLatestChangeTime(workspace))}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              ref={button => {
                                if (button) rowActionButtons.current.set(workspace.id, button);
                                else rowActionButtons.current.delete(workspace.id);
                              }}
                              variant="ghost" size="icon" aria-label={`Workspace actions for ${workspace.name}`} className="h-8 w-8"
                            >
                              <MoreVertical className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem asChild>
                              <Link to={`/app/${selectedOrg}/workspaces/${workspace.name}`}>
                                View Details
                              </Link>
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => {
                                setWorkspaceToEdit(workspace);
                                setEditDialogOpen(true);
                              }}
                            >
                              <Edit className="mr-2 h-4 w-4" />
                              Edit
                            </DropdownMenuItem>
                            {canManageWorkspaces && (
                              <DropdownMenuItem
                                onClick={() => {
                                  dialogWorkspaceId.current = workspace.id;
                                  setWorkspaceToFileAgainst(workspace);
                                  setFileDialogOpen(true);
                                }}
                              >
                                <ClipboardList className="mr-2 h-4 w-4" />
                                File change request
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem
                              className="text-destructive"
                              onClick={() => {
                                dialogWorkspaceId.current = workspace.id;
                                setWorkspaceToDelete(workspace);
                                setDeleteDialogOpen(true);
                              }}
                            >
                              <Trash2 className="mr-2 h-4 w-4" />
                              Delete
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : totalCount === 0 && filtersActive ? (
        <PageEmptyState
          icon={FolderOpen}
          title="No workspaces found"
          description="Try adjusting your filters to see more results"
          filtered
          onClearFilters={clearFilters}
        />
      ) : totalCount === 0 ? (
        <PageEmptyState
          icon={FolderOpen}
          title="No workspaces found"
          description="Create your first workspace to start managing infrastructure"
          action={listState === 'empty' ? newWorkspaceAction : undefined}
        />
      ) : null}

      {/* Pagination */}
      {!loading && !loadFailed && !pageOutOfRange && totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm text-muted-foreground">
            Showing {((visiblePage - 1) * itemsPerPage) + 1}-{Math.min(visiblePage * itemsPerPage, totalCount)} of {totalCount}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
              disabled={currentPage === 1 || isPlaceholderData}
            >
              Previous
            </Button>
            <div className="flex items-center gap-1">
              {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                let pageNum;
                if (totalPages <= 5) {
                  pageNum = i + 1;
                } else if (currentPage <= 3) {
                  pageNum = i + 1;
                } else if (currentPage >= totalPages - 2) {
                  pageNum = totalPages - 4 + i;
                } else {
                  pageNum = currentPage - 2 + i;
                }
                return (
                  <Button
                    key={pageNum}
                    variant={currentPage === pageNum ? "default" : "outline"}
                    size="sm"
                    onClick={() => setCurrentPage(pageNum)}
                    disabled={isPlaceholderData}
                    className="w-10"
                  >
                    {pageNum}
                  </Button>
                );
              })}
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))}
              disabled={currentPage === totalPages || isPlaceholderData}
            >
              Next
            </Button>
          </div>
        </div>
      )}

      {/* Create Workspace Dialog */}
      {orgName && (
        <CreateWorkspaceDialog
          open={createDialogOpen}
          onOpenChange={(open) => {
            setCreateDialogOpen(open);
            if (!open) {
              void invalidateFleet();
            }
          }}
          orgName={orgName}
        />
      )}

      {/* Edit Workspace Dialog */}
      {orgName && workspaceToEdit && (
        <EditWorkspaceDialog
          open={editDialogOpen}
          onOpenChange={(open) => {
            setEditDialogOpen(open);
            if (!open) {
              setWorkspaceToEdit(null);
              void invalidateFleet();
            }
          }}
          orgName={orgName}
          workspace={workspaceToEdit}
          onUpdated={() => {
            void invalidateFleet();
          }}
        />
      )}

      {/* File Change Request Dialog - records an action item on the workspace chosen from its row menu. */}
      <Dialog
        open={fileDialogOpen}
        onOpenChange={(open) => { if (!open && !fileChangeRequest.isPending) closeFileDialog(); }}
      >
        <DialogContent onCloseAutoFocus={restoreRowActionsFocus} hideCloseButton={fileChangeRequest.isPending}>
          <DialogHeader>
            <DialogTitle>File a change request</DialogTitle>
            <DialogDescription>
              Records an action item on <span className="font-medium text-foreground">{workspaceToFileAgainst?.name}</span>.
              The teams with access are notified, and a team member archives it once the work is done.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="cr-subject">Subject</Label>
              <Input
                id="cr-subject"
                value={crSubject}
                onChange={e => { setCrSubject(e.target.value); }}
                aria-describedby="cr-subject-limit"
                aria-invalid={subjectTooLong}
                placeholder="e.g. Upgrade the deprecated network module"
              />
              <p id="cr-subject-limit" className={subjectTooLong ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
                {subjectTooLong
                  ? `Subject must be ${changeRequestSubjectLimit} characters or fewer.`
                  : `Maximum ${changeRequestSubjectLimit} characters.`}
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="cr-message">Message</Label>
              <Textarea
                id="cr-message"
                value={crMessage}
                onChange={e => { setCrMessage(e.target.value); }}
                placeholder="Describe the goal. Markdown is supported."
                rows={4}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={closeFileDialog} disabled={fileChangeRequest.isPending}>Cancel</Button>
            <GradientButton
              ramp="app"
              className="w-auto px-4 py-2 gap-1.5"
              disabled={!subject || subjectTooLong || !workspaceToFileAgainst || fileChangeRequest.isPending}
              onClick={() => { fileChangeRequest.mutate(); }}
            >
              {fileChangeRequest.isPending
                ? <Loader2 className="h-4 w-4 animate-spin" />
                : <ClipboardList className="h-4 w-4" />}
              File request
            </GradientButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Workspace Dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={(open) => {
        if (deleting) return;
        setDeleteDialogOpen(open);
        if (!open) {
          setForceDeleteMode(false);
          setDeleteConfirmName('');
        }
      }}>
        <DialogContent hideCloseButton={deleting} onCloseAutoFocus={restoreRowActionsFocus}>
          <DialogHeader>
            <DialogTitle>{forceDeleteMode ? 'Force Delete Workspace' : 'Delete Workspace'}</DialogTitle>
            <DialogDescription>
              {forceDeleteMode ? (
                <>
                  This workspace may be managing infrastructure. Force deleting removes the workspace{deletionRetention === undefined ? ' and all its data' : ''} and leaves any managed resources in place.
                  This may leave orphaned infrastructure in your cloud provider.
                  {deletionRetention !== undefined && <> <DeletionNotice days={deletionRetention} /></>}
                  <br /><br />
                  Type <strong>{workspaceToDelete?.name}</strong> to confirm.
                </>
              ) : (
                <>
                  Are you sure you want to delete the workspace &quot;{workspaceToDelete?.name}&quot;?{' '}
                  <DeletionNotice days={deletionRetention}>
                    This action cannot be undone and will delete all associated runs, state versions, and variables.
                  </DeletionNotice>
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          {forceDeleteMode && (
            <div className="py-2">
              <Input
                placeholder={workspaceToDelete?.name}
                value={deleteConfirmName}
                onChange={(e) => { setDeleteConfirmName(e.target.value); }}
                autoFocus
              />
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => { setDeleteDialogOpen(false); setForceDeleteMode(false); setDeleteConfirmName(''); }} disabled={deleting}>
              Cancel
            </Button>
            {forceDeleteMode ? (
              <Button
                variant="destructive"
                onClick={() => { void handleDeleteWorkspace(true); }}
                disabled={deleting || deleteConfirmName !== workspaceToDelete?.name}
              >
                {deleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Force Delete
              </Button>
            ) : (
              <Button variant="destructive" onClick={() => { void handleDeleteWorkspace(); }} disabled={deleting}>
                {deleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Delete
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
