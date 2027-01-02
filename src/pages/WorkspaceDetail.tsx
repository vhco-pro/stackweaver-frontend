// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { RepositoryRename, RepositoryStatusNotice } from '@/components/vcs/RepositoryStatusNotice';
import { lazy, Suspense, useCallback, useRef, useState } from 'react';
import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  isWorkspaceUnsafeDeleteConflict,
  workspacesApi,
  projectsApi,
  runsApi,
  offersRunCreateAttribute,
  stateVersionsApi,
  variablesApi,
  variableSetsApi,
  vcsConnectionsApi,
  type Run,
  type RunIntent,
  type Variable,
} from '@/api/client';
import { getRunFromJsonApi } from '@/utils/jsonapi';
import { calculateRunDuration, isRunActive, listedRuns, runMatchesStatusFilter, RUN_FILTER_STATUSES, readRunList, workspaceRunsPollInterval, type RunStatusFilter } from './WorkspaceDetail.helpers';
import { variableSetAttachmentSummary } from '@/lib/variableSets';
import { useWorkspaceSearchText } from '@/components/workspaces/useWorkspaceSearchText';
import { useMountEffect } from '@/hooks/useMountEffect';
import { useNow } from '@/hooks/useNow';
import { useAuth } from '@/contexts/AuthContext';
import { workspaceDiagramApi } from '@/api/workspaceDiagram';
// READMEs are untrusted: vhcopress renders them without raw HTML (no trustedHtml).
import { MarkdownRenderer } from 'vhcopress/renderer';
import { RunCard } from '@/components/runs/RunCard';
import { RunSourceDisplay } from '@/components/runs/RunSourceDisplay';
import { EditWorkspaceDialog } from '@/components/workspace/EditWorkspaceDialog';
import { MoveWorkspaceDialog } from '@/components/workspace/MoveWorkspaceDialog';
import { CreateRunDialog, type ApplyableRunOptions, type RunOperation } from '@/components/workspace/CreateRunDialog';
import { WorkspaceTags } from '@/components/workspace/WorkspaceTags';
import { WorkspaceNotifications } from '@/components/workspace/WorkspaceNotifications';
import { TeamAccessSection } from '@/components/access/TeamAccessSection';
import { WorkspaceChangeRequests } from '@/components/workspace/WorkspaceChangeRequests';
import { WorkspaceRunTasks } from '@/components/workspace/WorkspaceRunTasks';
import { WorkspacePreparation, WorkspaceToolFact } from '@/components/workspace/WorkspacePreparation';
import { WorkspaceProviderLock } from '@/components/workspace/WorkspaceProviderLock';
import { RunTimeoutDialog } from '@/components/workspace/RunTimeoutDialog';
import { RunTimeoutSummary } from '@/components/workspace/RunTimeoutSummary';
import { WorkspaceGitCredentials } from '@/components/workspace/WorkspaceGitCredentials';
import { ImportEnvDialog, type ImportedVariable, type ImportAction } from '@/components/variables/ImportEnvDialog';
import { DeletionNotice } from '@/components/settings/DeletionNotice';
import { useDeletionRetention } from '@/hooks/useDeletionRetention';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { GradientButton } from '@/components/ui/gradient-button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EndingApplyNotice } from '@/components/runs/EndingApplyNotice';
import { KeptStateList, KeptStateRow } from '@/components/runs/KeptStates';
import { ReadError } from '@/components/layout/ReadError';
import { Pager } from '@/components/ui/pager';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import { StatusBadge } from '@/components/runs/StatusBadge';
import { computeDisplayStatus } from '@/utils/runStatus';
import { Input } from '@/components/ui/input';
import { SensitiveValueInput } from '@/components/variables/SensitiveValueInput';
import { Field } from '@/components/ui/field';
import { SearchField } from '@/components/ui/search-field';
import { Label } from '@/components/ui/label';
import {
  ArrowLeft,
  BookOpen,
  Lock,
  Unlock,
  Plus,
  Loader2,
  CheckCircle2,
  XCircle,
  Clock,
  Trash2,
  FolderOpen,
  Tag,
  Copy,
  Edit,
  PlayCircle,
  Pause,
  ChevronRight,
  Users,
  Package,
  ArrowRight,
  Minus,
  RotateCw,
  ExternalLink,
  AlertTriangle,
  Info,
  ChevronDown,
  Check,
  X,
  Server,
  Ellipsis,
  FileUp,
  Layers
} from 'lucide-react';
import { StatusFilterChip, StatusFilterChips } from '@/components/filters/StatusFilterChips';
import { cn } from '@/lib/utils';
import { dangerGhostIcon, dangerOutline } from '@/lib/surfaces';
import { currentRepository, linkedRepository, getVcsProviderIcon, getVcsRepoUrl, getVcsCommitUrl } from '@/lib/vcs';
import { apiErrorDetail, hasStatus } from '@/lib/apiError';
import { toast } from '@/lib/toast';
import { effectiveSettingsApi } from '@/api/runPlacement';
import {
  Dialog,
  DialogContent,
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
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/tabs';
import {
  Checkbox
} from '@/components/ui/checkbox';
import { CodeBlock } from '@/components/code/CodeBlock';

// Single source of truth for the tabs. The union and the `?tab=` allowlist are derived from this, so a
// new tab cannot be deep-linkable in one place and not the other. (They previously drifted: `tags` and
// `notifications` were added as tabs but never here, so `?tab=tags` silently fell back to overview.)
const WorkspaceDiagram = lazy(() => import('@/components/workspace-diagram/WorkspaceDiagram'));
const TABS = ['overview', 'runs', 'states', 'diagram', 'variables', 'tags', 'notifications', 'change-requests', 'run-tasks', 'team-access'] as const;
type TabType = (typeof TABS)[number];

function isTabType(value: string | null): value is TabType {
  return value !== null && (TABS as readonly string[]).includes(value);
}

// cleanStateProvider shortens a Terraform provider reference for display, e.g.
// `provider["registry.terraform.io/hashicorp/null"]` → `hashicorp/null`.
function cleanStateProvider(provider: string | undefined): string {
  if (!provider) return 'unknown';
  const match = provider.match(/provider\["([^"]+)"\]/);
  if (match) provider = match[1];
  if (provider.includes('/')) {
    return provider.split('/').slice(-2).join('/');
  }
  return provider;
}


/** Dialogs and drafts belong to the workspace where they were opened. */
export default function WorkspaceDetail() {
  const { orgName, workspaceName } = useParams<{
    orgName: string;
    workspaceName: string;
  }>();
  return <WorkspacePage key={`${orgName}/${workspaceName}`} orgName={orgName} workspaceName={workspaceName} />;
}

function WorkspacePage({ orgName, workspaceName }: { orgName?: string; workspaceName?: string }) {
  const navigate = useNavigate();
  const mounted = useRef(false);
  useMountEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  });
  const queryClient = useQueryClient();
  const [moveDialogOpen, setMoveDialogOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const { session } = useAuth();
  // workspace, runs, stateVersions, variables, variableSets, platformVariableKeys
  // are derived from the main useQuery below (workspaceData)
  // The tab and the run list are read from the address once. After that this page is the only one
  // that changes them, and writeAddress keeps the address in step for back, reload and a copied link.
  const [activeTab, setActiveTab] = useState<TabType>(() => {
    const tabParam = searchParams.get('tab');
    return isTabType(tabParam) ? tabParam : 'overview';
  });
  const [askedRuns] = useState(() => readRunList(searchParams));
  const runSearch = useWorkspaceSearchText(askedRuns.q);
  const [statusFilter, setStatusFilter] = useState<'all' | RunStatusFilter>(askedRuns.status);
  const [createRunDialogOpen, setCreateRunDialogOpen] = useState(false);
  const [isCreatingRun, setIsCreatingRun] = useState(false);
  const [createVariableDialogOpen, setCreateVariableDialogOpen] = useState(false);
  const [editingVariable, setEditingVariable] = useState<Variable | null>(null);
  const [workspaceToDelete, setWorkspaceToDelete] = useState<{ id: string; name: string } | null>(null);
  const deletionRetention = useDeletionRetention(orgName, workspaceToDelete !== null);
  const [deleting, setDeleting] = useState(false);
  const [forceDeleteMode, setForceDeleteMode] = useState(false);
  const [deleteConfirmName, setDeleteConfirmName] = useState('');
  const [lockDialogOpen, setLockDialogOpen] = useState(false);
  const [lockReason, setLockReason] = useState('');
  const [forceUnlockDialogOpen, setForceUnlockDialogOpen] = useState(false);
  const [forceUnlocking, setForceUnlocking] = useState(false);
  const [timeoutDialogOpen, setTimeoutDialogOpen] = useState(false);
  const [deleteVariableDialogOpen, setDeleteVariableDialogOpen] = useState(false);
  const [variableToDelete, setVariableToDelete] = useState<Variable | null>(null);
  const [deletingVariable, setDeletingVariable] = useState(false);
  const [editWorkspaceDialogOpen, setEditWorkspaceDialogOpen] = useState(false);
  const [reselectRepository, setReselectRepository] = useState(false);
  const [resourceFilter, setResourceFilter] = useState('');
  const [deleteResourceDialogOpen, setDeleteResourceDialogOpen] = useState(false);
  const [resourceToDelete, setResourceToDelete] = useState<{ address: string; stateVersionId: string } | null>(null);
  const [deletingResource, setDeletingResource] = useState(false);
  const [variableForm, setVariableForm] = useState({
    key: '',
    value: '',
    description: '',
    category: 'terraform' as 'terraform' | 'env',
    hcl: false,
    sensitive: false,
    encrypted: false, // Legacy field, kept for compatibility
  });
  const variableKeyError = [...variableForm.key].length > 255 ? 'Key must be at most 255 characters.' : undefined;
  const variableUsesHcl = variableForm.category === 'terraform' && variableForm.hcl;
  const [importEnvDialogOpen, setImportEnvDialogOpen] = useState(false);
  const [platformVariableOverrideWarningOpen, setPlatformVariableOverrideWarningOpen] = useState(false);
  const [pendingVariableCreate, setPendingVariableCreate] = useState<(() => void) | null>(null);
  const [platformVariablesSectionOpen, setPlatformVariablesSectionOpen] = useState(false);
  
  // Inline description editing state
  const [isEditingDescription, setIsEditingDescription] = useState(false);
  const [inlineDescription, setInlineDescription] = useState('');
  const [savingDescription, setSavingDescription] = useState(false);

  // Helper function to format duration
  // Helper function to construct commit URL for state versions
  const getCommitUrl = (hash: string): string | null =>
    getVcsCommitUrl(
      workspace?.vcs_provider ?? '',
      workspace ? linkedRepository(workspace) : '',
      hash,
      workspace?.vcs_account_name,
    );

  // Helper function to count resources changed - removed unused function

  // Helper function to calculate resource impact summary
  interface ResourceImpactSummary {
    add: number;
    update: number;
    replace: number;
    delete: number;
  }

  const calculateResourceImpact = (planOutput: Record<string, unknown> | null | undefined): ResourceImpactSummary | null => {
    if (!planOutput) return null;
    
    const resourceChanges = planOutput.resource_changes;
    if (!Array.isArray(resourceChanges)) return null;
    
    const summary: ResourceImpactSummary = {
      add: 0,
      update: 0,
      replace: 0,
      delete: 0,
    };
    
    resourceChanges.forEach((resource: Record<string, unknown>) => {
      const change = resource?.change as { actions?: string[] } | undefined;
      if (change && Array.isArray(change.actions)) {
        const actions = change.actions;
        
        // Check if this is a replace (both delete and create)
        const hasReplace = actions.includes('delete') && actions.includes('create');
        
        if (hasReplace) {
          // Count as replace, not as separate add and delete
          summary.replace++;
        } else {
          // Count individual actions
          actions.forEach((action: string) => {
            if (action === 'create') {
              summary.add++;
            } else if (action === 'update') {
              summary.update++;
            } else if (action === 'delete') {
              summary.delete++;
            }
            // Note: 'replace' as a single action is handled above
          });
        }
      }
    });
    
    // Return null if no changes
    if (summary.add === 0 && summary.update === 0 && summary.replace === 0 && summary.delete === 0) {
      return null;
    }
    
    return summary;
  };

  // The page belongs to what was asked for: a new filter or search starts at its first page.
  const runsQuestion = `${statusFilter} ${runSearch.q.trim()}`;
  const [requestedRuns, setRequestedRuns] = useState({ question: runsQuestion, page: askedRuns.page });
  const requestedRunsPage = requestedRuns.question === runsQuestion ? requestedRuns.page : 1;
  const addressOf = ({ tab = activeTab, q = runSearch.text, status = statusFilter, page = requestedRunsPage }:
    { tab?: TabType; q?: string; status?: typeof statusFilter; page?: number } = {}) => {
    const next = new URLSearchParams(searchParams);
    const put = (key: string, value: string, unset: string) => {
      if (value === unset) next.delete(key);
      else next.set(key, value);
    };
    next.set('tab', tab);
    put('q', q, '');
    put('status', status, 'all');
    put('page', String(page), '1');
    return next;
  };
  // Replaced, not added: one step back leaves the page instead of undoing a filter.
  const writeAddress = (change: Parameters<typeof addressOf>[0]) => { setSearchParams(addressOf(change), { replace: true }); };
  const setRunsPage = (page: number) => {
    setRequestedRuns({ question: runsQuestion, page });
    // A search still being typed starts at its first page once it is asked.
    writeAddress({ page: runSearch.text === runSearch.q ? page : 1 });
  };
  const chooseStatus = (status: typeof statusFilter) => {
    setStatusFilter(status);
    writeAddress({ status, page: 1 });
  };
  const searchRuns = (q: string) => {
    runSearch.change(q);
    writeAddress({ q, page: 1 });
  };
  const [requestedStatesPage, setStatesPage] = useState(1);

  // Workspace details and settings
  const workspaceDetailKey = ['workspace-detail', orgName, workspaceName] as const;
  const { isLoading: loading, isFetching, isError: workspaceReadError, error: workspaceError, data: workspaceData, refetch: refetchData } = useQuery({
    queryKey: workspaceDetailKey,
    queryFn: async () => {
      console.log('WorkspaceDetail: Fetching workspace', { orgName, workspaceName });
      const workspaceRes = await workspacesApi.get(orgName!, workspaceName!);
      
      if (!workspaceRes || !workspaceRes.id) {
        console.error('WorkspaceDetail: Invalid workspace response', workspaceRes);
        toast.error('Failed to load workspace: Invalid response');
        return null;
      }

      // Fetch all data in parallel
      const [statesRes, varsRes, varSetsRes, platformKeysRes] = await Promise.all([
        stateVersionsApi.list(workspaceRes.id).catch(() => null),
        variablesApi.list(workspaceRes.id).catch(() => null),
        variableSetsApi.listForWorkspace(workspaceRes.id).catch(() => null),
        variablesApi.getPlatformVariableKeys(workspaceRes.id).catch(() => []),
      ]);
      
      return {
        workspace: workspaceRes,
        stateVersions: statesRes?.data ?? null,
        statesPagination: statesRes?.pagination,
        variablesReadError: varsRes === null,
        variables: varsRes ?? [],
        variableSets: varSetsRes,
        platformVariableKeys: Array.isArray(platformKeysRes) ? platformKeysRes as string[] : [],
      };
    },
    enabled: !!orgName && !!workspaceName,
    // An ended apply that keeps the workspace busy ends its hold by itself.
    refetchInterval: query => (query.state.data?.workspace.ending_apply ? 15_000 : false),
  });

  // Derive fetched data from the query result
  const workspace = workspaceData?.workspace ?? null;
  const runHistory = useQuery({
    // Keep workspace invalidations inclusive of its run history.
    queryKey: [...workspaceDetailKey, 'runs', workspace?.id],
    queryFn: workspace ? async ({ queryKey }) => {
      const runsRes = await runsApi.list(workspace.id);
      const uniqueRuns = listedRuns(Array.isArray(runsRes?.data) ? runsRes.data : []);
      const previousRuns = queryClient.getQueryData<{ runs: Run[] }>(queryKey)?.runs;
      if (previousRuns?.some(previous => isRunActive(previous) &&
        uniqueRuns.some(run => run.id === previous.id && !isRunActive(run)))) {
        // An apply publishes its state before it reports its end, also one that failed or was
        // canceled. Refresh the state list through the workspace query even when this is the last
        // run poll.
        void queryClient.invalidateQueries({ queryKey: workspaceDetailKey, exact: true });
        // A filtered list may gain or lose the run that just came to rest, after its last poll.
        void queryClient.invalidateQueries({ queryKey: ['workspace-runs', workspace.id] });
      }
      return { runs: uniqueRuns, meta: runsRes.meta };
    } : skipToken,
    refetchInterval: ({ state }) => {
      if (state.status === 'error') {
        return [401, 403, 404].some(status => hasStatus(state.error, status)) ? false : 15_000;
      }
      return workspaceRunsPollInterval(state.data?.runs ?? []);
    },
  });
  const repository = currentRepository(workspace);
  const diagramAvailability = useQuery({
    queryKey: ['workspace-diagram-access', workspace?.id, session?.id],
    queryFn: ({ signal }) => workspaceDiagramApi.available(workspace!.id, session!.id, signal),
    enabled: !!workspace?.id && !!session?.id,
    refetchInterval: activeTab === 'diagram' ? 2500 : false,
    gcTime: 0,
    // One more try for a first check; a later failure keeps the last answer, and the graph hides
    // itself once that answer is old.
    retry: 1,
  });
  const diagramAvailable = diagramAvailability.data?.available === true && !!session?.id;
  const effectiveTab = activeTab === 'diagram' && !diagramAvailable ? 'overview' : activeTab;
  function selectTab(value: TabType) {
    setActiveTab(value);
    writeAddress({ tab: value });
  }
  const revealActiveTab = useCallback((list: HTMLDivElement | null) => {
    const tab = list?.querySelector(`[data-state="active"][data-workspace-tab="${effectiveTab}"]`);
    if (!list || !tab) return;
    const visible = list.getBoundingClientRect();
    const selected = tab.getBoundingClientRect();
    if (selected.left < visible.left) list.scrollLeft += selected.left - visible.left - 4;
    if (selected.right > visible.right) list.scrollLeft += selected.right - visible.right + 4;
  }, [effectiveTab]);

  const { data: project } = useQuery({
    queryKey: ['workspace-project', workspace?.project_id],
    queryFn: () => projectsApi.getById(workspace?.project_id ?? ''),
    enabled: !!workspace?.project_id,
    retry: false,
  });
  // The run timeout the workspace inherits when it sets none (#933, D0).
  const { data: effectiveSettings } = useQuery({
    queryKey: ['effectiveSettings', 'workspace', workspace?.id, workspace?.run_timeout, workspace?.provider_lock_mode, workspace?.project_id],
    queryFn: () => effectiveSettingsApi.get('workspace', workspace!.id),
    enabled: !!workspace?.id,
  });
  const effectiveVersion = effectiveSettings?.tofu_version;
  const runsDenied = [401, 403, 404].some(status => hasStatus(runHistory.error, status));
  const runs = runsDenied ? [] : runHistory.data?.runs ?? [];
  const runsError = runHistory.error && (
    <ReadError message={`Could not load run history. ${runHistory.error.message}`}
      retry={() => { void runHistory.refetch(); }} fetching={runHistory.isFetching} />
  );
  const stateVersions = workspaceData?.stateVersions ?? [];
  const allRunsPages = runsDenied ? 1 : Math.max(1, runHistory.data?.meta?.pagination?.['total-pages'] ?? 1);
  const statesTotalPages = Math.max(1, workspaceData?.statesPagination?.['total-pages'] ?? 1);
  const statesPage = Math.min(requestedStatesPage, statesTotalPages);
  const runsFiltered = statusFilter !== 'all' || runSearch.q.trim() !== '';
  const wantedRunsPage = runsFiltered ? requestedRunsPage : Math.min(requestedRunsPage, allRunsPages);
  // Every page but the first of the whole history, which runHistory already holds.
  const olderRuns = useQuery({
    queryKey: ['workspace-runs', workspace?.id, runsQuestion, wantedRunsPage],
    queryFn: async () => {
      const read = (page: number) => runsApi.list(workspace!.id, page, {
        statuses: statusFilter === 'all' ? undefined : RUN_FILTER_STATUSES[statusFilter],
        search: runSearch.q.trim(),
      });
      let page = wantedRunsPage;
      let result = await read(page);
      const pages = result.meta?.pagination?.['total-pages'] ?? 1;
      if (page > pages && pages > 0) {
        // Runs left the filter since the page was offered: show the last one there is.
        page = pages;
        result = await read(page);
      }
      return { runs: listedRuns(result.data), page, pagination: result.meta?.pagination };
    },
    enabled: !!workspace?.id && activeTab === 'runs' && (runsFiltered || wantedRunsPage > 1),
    // The pager keeps its total while the next page of the same list loads.
    placeholderData: (previous, previousQuery) => previousQuery?.queryKey[2] === runsQuestion ? previous : undefined,
    refetchInterval: (query) => workspaceRunsPollInterval([...(query.state.data?.runs ?? []), ...(runsFiltered ? runs : [])]),
  });
  const olderRunsLoading = olderRuns.isPending || olderRuns.isPlaceholderData;
  const olderStates = useQuery({
    queryKey: ['workspace-state-versions', workspace?.id, statesPage],
    queryFn: async () => (await stateVersionsApi.list(workspace!.id, statesPage)).data,
    enabled: !!workspace?.id && activeTab === 'states' && statesPage > 1,
  });
  const olderRunsDenied = [401, 403, 404].some(status => hasStatus(olderRuns.error, status));
  const firstRunsPage = !runsFiltered && wantedRunsPage === 1;
  const runsPage = !firstRunsPage && !olderRunsLoading && olderRuns.data ? olderRuns.data.page : wantedRunsPage;
  // A page that could not be read keeps the way back to the one before it.
  const runsTotalPages = runsFiltered ? Math.max(olderRuns.isError ? wantedRunsPage : 1, olderRuns.data?.pagination?.['total-pages'] ?? 1) : allRunsPages;
  const pageRuns = firstRunsPage ? runs : olderRunsDenied ? [] : olderRuns.data?.runs ?? [];
  // The orchestrator skips a run trigger whose target has no configuration yet, and a repository
  // workspace gets its first one from a run, so the empty run list says so.
  const { data: runTriggerSources = [] } = useQuery({
    queryKey: ['workspace-run-trigger-sources', workspace?.id],
    queryFn: () => workspacesApi.runTriggerSources(workspace!.id),
    enabled: !!workspace?.vcs_connection_id && !!workspace.vcs_repository && activeTab === 'runs'
      && !runsFiltered && (firstRunsPage ? runHistory.isSuccess : olderRuns.isSuccess) && pageRuns.length === 0,
  });
  const pageStates = statesPage === 1 ? stateVersions : olderStates.data ?? [];
  const variables: Variable[] = workspaceData?.variables ?? [];
  const variableSets = workspaceData?.variableSets ?? [];
  const platformVariableKeys = workspaceData?.platformVariableKeys ?? [];

  // `inlineDescription` is seeded when editing starts (the "Add description"
  // button) and reset on cancel; the read-only view renders workspace.description
  // directly. So no sync effect is needed - and removing it avoids clobbering an
  // in-progress edit when a poll refetch returns a new workspace object.

  // Fetch README from VCS repository
  const { data: readmeContent, isLoading: readmeLoading } = useQuery({
    queryKey: ['workspace-readme', workspace?.vcs_connection_id, repository, workspace?.vcs_repository_id, workspace?.vcs_branch, workspace?.working_directory],
    queryFn: async () => {
      const parts = repository.split('/');
      if (parts.length !== 2) return null;
      const [owner, repo] = parts;
      const dir = workspace!.working_directory ? `${workspace!.working_directory}/` : '';
      const candidates = [`${dir}README.md`, `${dir}readme.md`, `${dir}Readme.md`];
      for (const filepath of candidates) {
        try {
          const result = await vcsConnectionsApi.getFileContent(
            workspace!.vcs_connection_id!,
            owner,
            repo,
            filepath,
            workspace!.vcs_branch || undefined,
            workspace!.vcs_repository_id,
          );
          return result.content;
        } catch {
          // Try next candidate
        }
      }
      return null;
    },
    enabled: !!workspace?.vcs_connection_id && !!repository && workspace.vcs_status !== 'repository-not-found',
  });

  // Fetch plan output for latest run
  const latestRun = runs.length > 0 ? runs[0] : null;
  // Ticking clock for the live run-duration display - only ticks while the
  // latest run is in progress. Passed into the pure calculateRunDuration so it
  // never calls Date.now() during render (react-hooks/purity).
  const now = useNow(!!latestRun && isRunActive(latestRun));
  // The latest run's plan, once it finished: planned-at is set the moment a plan finishes.
  const shouldFetchPlan = !!latestRun?.['status-timestamps']?.['planned-at'];
  const { data: latestRunPlanOutput } = useQuery({
    queryKey: ['plan-output', latestRun?.id, latestRun?.status],
    queryFn: async () => {
      const planOutput: unknown = await runsApi.getPlan(latestRun!.id);
      if (planOutput && typeof planOutput === 'object' && Object.keys(planOutput).length > 0) {
        return planOutput as Record<string, unknown>;
      }
      return null;
    },
    enabled: !!shouldFetchPlan,
  });

  // TFE-compatible: Support "Plan only", "Plan and Apply", and "Destroy"
  // "Plan and Apply" is a single run that goes through both phases (planning → planned → applying → applied)
  const handleCreateRun = (operation: RunOperation, options?: ApplyableRunOptions) => {
    if (!workspace || isCreatingRun) return; // Prevent duplicate calls

    setIsCreatingRun(true);
    
    const isDestroy = operation === 'destroy';

    // Let the API use the workspace's auto-apply settings for runs queued from this page.
    const intent: RunIntent =
      operation === 'plan-only' || operation === 'save-plan'
        ? { kind: operation }
        : { kind: operation, allowEmptyApply: options?.allowEmptyApply === true };

    void runsApi.create({ workspaceId: workspace.id, intent, options: options?.planOptions })
      .then((runRes) => {
        // Convert JSON:API format to Run object
        const run = getRunFromJsonApi(runRes.data);
        const message = isDestroy ? 'Destroy run created' : 'Plan run created';
        toast.success(message);
        setCreateRunDialogOpen(false);
        // The cached run list lacks this run; read it again when the page is next shown.
        void queryClient.invalidateQueries({ queryKey: ['workspace-detail', orgName, workspaceName], refetchType: 'none' });
        // Navigate to the run detail page
        if (run?.id) {
          void navigate(`/app/${orgName}/workspaces/${workspaceName}/runs/${run.id}`);
        } else {
          void runHistory.refetch();
        }
      })
      .catch((err: unknown) => {
        console.error('Failed to create run:', err);
        // The API client puts the response's error detail in the message, so a refusal such as
        // a disallowed destroy plan reads as what it is. The dialog stays open on the step it was on.
        toast.error(err instanceof Error && err.message ? err.message : 'Failed to create run');
        // A refusal can mean the caller's rights changed: read the workspace's permissions again.
        if (err instanceof Error && 'status' in err && err.status === 403) {
          void refetchData();
        }
      })
      .finally(() => {
        setIsCreatingRun(false);
      });
  };

  const handleCreateVariable = () => {
    // An empty value is allowed (#674): a deliberately blank flag is ordinary configuration, and
    // TFE accepts it. Only the key is required.
    if (!workspace || !variableForm.key.trim()) {
      toast.error('Key is required');
      return;
    }

    // Editing a sensitive variable starts with a blank value field because the current value is
    // never sent to the browser. Left blank, it means "keep the hidden value", so the value is
    // omitted from the update; any other blank value is an explicit request to clear it (#815).
    const keepsHiddenValue = editingVariable?.sensitive === true && variableForm.value === '';

    // The API rejects this too (422), but an HCL variable with no value is a mistake the form can
    // name immediately: it would be written as a bare `key =` into the generated tfvars and fail
    // the run while OpenTofu parses a file the user never wrote.
    if (variableUsesHcl && !keepsHiddenValue && !variableForm.value.trim()) {
      toast.error('An HCL variable needs a value - an empty one is not valid HCL');
      return;
    }

    // Check if this would override a platform variable (only for new variables, not edits)
    if (!editingVariable && platformVariableKeys.includes(variableForm.key.trim())) {
      // Show warning dialog
      setPendingVariableCreate(() => () => {
        // This function will be called if user confirms
        const apiCall = variablesApi.create(workspace.id, { ...variableForm, hcl: variableUsesHcl });
        void apiCall
          .then(() => {
            toast.success('Variable created');
            setCreateVariableDialogOpen(false);
            setEditingVariable(null);
            setVariableForm({ key: '', value: '', description: '', category: 'terraform', hcl: false, sensitive: false, encrypted: false });
            void refetchData();
          })
          .catch((err) => {
            console.error('Failed to save variable:', err);
            toast.error('Failed to save variable');
          });
      });
      setPlatformVariableOverrideWarningOpen(true);
      return;
    }

    // Normal create/update flow
    const apiCall = editingVariable
      ? variablesApi.update(workspace.id, editingVariable.id, {
          key: variableForm.key !== editingVariable.key ? variableForm.key : undefined,
          value: variableForm.value !== (editingVariable.sensitive ? '' : editingVariable.value) ? variableForm.value : undefined,
          description: variableForm.description !== (editingVariable.description ?? '') ? variableForm.description : undefined,
          category: variableForm.category !== (editingVariable.category || 'terraform') ? variableForm.category : undefined,
          hcl: variableUsesHcl !== (editingVariable.hcl ?? false) ? variableUsesHcl : undefined,
          sensitive: variableForm.sensitive !== editingVariable.sensitive ? variableForm.sensitive : undefined,
        })
      : variablesApi.create(workspace.id, { ...variableForm, hcl: variableUsesHcl });

    void apiCall
      .then(() => {
        toast.success(editingVariable ? 'Variable updated' : 'Variable created');
        setCreateVariableDialogOpen(false);
        setEditingVariable(null);
        setVariableForm({ key: '', value: '', description: '', category: 'terraform', hcl: false, sensitive: false, encrypted: false });
        void refetchData();
      })
      .catch((err) => {
        console.error('Failed to save variable:', err);
        toast.error(err instanceof Error ? err.message : 'Failed to save variable');
      });
  };

  // Writes one variable coming from a .env import. The dialog calls this per
  // row and turns a rejection into a failed row, so one bad key does not abort
  // the rest of the import.
  const handleImportEnvVariable = async (variable: ImportedVariable, action: ImportAction) => {
    if (!workspace) throw new Error('Workspace not loaded');

    if (action === 'overwrite') {
      const existing = variables.find((v) => v.key === variable.key);
      if (existing) {
        // Category is left alone on purpose: flipping an existing Terraform
        // variable to an environment variable would silently change how the
        // run consumes it, which is not what "replace the value" implies.
        await variablesApi.update(workspace.id, existing.id, {
          value: variable.value,
          sensitive: variable.sensitive,
        });
        return;
      }
    }

    await variablesApi.create(workspace.id, {
      key: variable.key,
      value: variable.value,
      category: variable.category,
      sensitive: variable.sensitive,
    });
  };

  const handleDeleteResource = async () => {
    if (!workspace || !resourceToDelete) return;

    try {
      setDeletingResource(true);
      await stateVersionsApi.removeResource(workspace.id, resourceToDelete.address, resourceToDelete.stateVersionId);
      toast.success(`Resource ${resourceToDelete.address} removed from state`);
      setDeleteResourceDialogOpen(false);
      setResourceToDelete(null);
      // Reload data to refresh the resources view
      void refetchData();
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to remove resource from state';
      toast.error(errorMessage);
      if (err instanceof Error && 'status' in err && err.status === 409) {
        setDeleteResourceDialogOpen(false);
        setResourceToDelete(null);
        void refetchData();
      }
    } finally {
      setDeletingResource(false);
    }
  };

  const handleSaveInlineDescription = async () => {
    if (!workspace || !orgName || !workspaceName) return;

    setSavingDescription(true);
    try {
      await workspacesApi.update(orgName, workspaceName, {
        name: workspace.name,
        // "" clears the description; leaving it out would keep the old one.
        description: inlineDescription.trim(),
      });
      void refetchData();
      setIsEditingDescription(false);
      toast.success('Description updated successfully');
    } catch (err: unknown) {
      console.error('Failed to update description:', err);
      const errorMessage = err instanceof Error ? err.message : 'Failed to update description';
      toast.error(errorMessage);
    } finally {
      setSavingDescription(false);
    }
  };

  const handleCancelInlineDescription = () => {
    setInlineDescription(workspace?.description || '');
    setIsEditingDescription(false);
  };

  // Runs only from the force-unlock confirmation, which opens when a normal unlock is refused
  // because another user holds the lock.
  const handleForceUnlock = async () => {
    if (!workspace) return;
    setForceUnlocking(true);
    try {
      await workspacesApi.forceUnlock(workspace.id);
      void refetchData();
      toast.success('Workspace force unlocked');
    } catch (err: unknown) {
      toast.error(apiErrorDetail(err, 'Failed to toggle lock'));
    } finally {
      setForceUnlocking(false);
      setForceUnlockDialogOpen(false);
    }
  };

  const handleDeleteVariable = () => {
    if (!workspace || !variableToDelete) return;

    setDeletingVariable(true);
    void variablesApi.delete(workspace.id, variableToDelete.id)
      .then(() => {
        toast.success('Variable deleted');
        setDeleteVariableDialogOpen(false);
        setVariableToDelete(null);
        void refetchData();
      })
      .catch((err) => {
        console.error('Failed to delete variable:', err);
        toast.error('Failed to delete variable');
      })
      .finally(() => {
        setDeletingVariable(false);
      });
  };

  const handleDeleteWorkspace = async (force = false) => {
    if (!workspaceToDelete || !orgName) return;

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
      void queryClient.invalidateQueries({ queryKey: ['deleted-resources', orgName, 'deleted-workspaces'] });
      void queryClient.invalidateQueries({ queryKey: ['workspaces', orgName] });
      toast.success('Workspace deleted successfully');
      setWorkspaceToDelete(null);
      void navigate(`/app/${orgName}/workspaces`);
    } catch (error: unknown) {
      if (!force && isWorkspaceUnsafeDeleteConflict(error)) {
        setForceDeleteMode(true);
        return;
      }

      toast.error(apiErrorDetail(error, 'Could not delete the workspace.'));
    } finally {
      setDeleting(false);
    }
  };

  // Compute run status badge using unified utility
  const getRunStatusBadge = (run: Run) => {
    // Use has-changes from API response (backend includes it in attributes)
    const hasChanges = run['has-changes'];
    
    const displayStatus = computeDisplayStatus({
      status: run.status,
      operation: run.operation,
      planOnly: run.plan_only,
      hasChanges,
      isConfirmable: run.actions?.['is-confirmable'],
    });
    return <StatusBadge status={displayStatus} variant="outline" />;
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

  // A count covers the whole history or is left out: one page that holds every run, or the filter in use.
  const countRuns = (filter: RunStatusFilter) => {
    if (statusFilter === filter && runSearch.q.trim() === '' && !olderRunsLoading) return olderRuns.data?.pagination?.['total-count'] ?? undefined;
    return allRunsPages === 1 && !runHistory.isError ? runs.filter((run) => runMatchesStatusFilter(run, filter)).length : undefined;
  };

  const latestStateVersionSummary = stateVersions.length > 0 ? stateVersions[0] : null;

  // Fetch latest state version metadata (created_at, version) - used for the CREATED column
  // and as an existence guard. Resources/outputs come from the materialized endpoints below,
  // not from the (deprecated) inline state_data blob.
  const { data: latestStateVersion } = useQuery({
    queryKey: ['latest-state-version-full', latestStateVersionSummary?.id],
    queryFn: () => stateVersionsApi.get(latestStateVersionSummary!.id),
    enabled: !!latestStateVersionSummary?.id,
  });

  // Materialized current-state resources/outputs (State Storage Rework) - served from the
  // dedicated tables, so the tabs/counts no longer parse the raw state blob.
  const currentResources = useQuery({
    queryKey: ['current-state-resources', workspace?.id, latestStateVersionSummary?.id],
    retry: false,
    queryFn: () => stateVersionsApi.currentResources(workspace!.id),
    enabled: !!workspace?.id,
  });
  const currentOutputs = useQuery({
    queryKey: ['current-state-outputs', workspace?.id, latestStateVersionSummary?.id],
    retry: false,
    queryFn: () => stateVersionsApi.currentOutputs(workspace!.id),
    enabled: !!workspace?.id,
  });
  const managedResources = (currentResources.data ?? []).filter(r => r.mode === 'managed');
  const dataSources = (currentResources.data ?? []).filter(r => r.mode === 'data');
  const stateOutputs = currentOutputs.data ?? [];
  const outputsError = currentOutputs.error;
  const outputsErrorDetail = outputsError instanceof Error && 'status' in outputsError &&
    (outputsError.status === 403 || outputsError.status === 409 || outputsError.status === 422) ? outputsError.message : null;
  const stateCreatedAt = latestStateVersion?.created_at;

  function refreshAfterMove(workspaceId: string) {
    void Promise.all([
      queryClient.invalidateQueries({ queryKey: ['workspace-detail', orgName, workspaceName] }),
      queryClient.invalidateQueries({ queryKey: ['workspaces', orgName] }),
      queryClient.invalidateQueries({ queryKey: ['projectDetail', orgName] }),
      queryClient.invalidateQueries({ queryKey: ['effectiveSettings', 'workspace', workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ['workspaceEffectiveTags', workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ['workspaceRunTasks', workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ['workspace-task-plan-access', workspaceId] }),
    ]);
  }

  if (loading) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <div className="text-center space-y-4">
          <Loader2 className="h-8 w-8 animate-spin mx-auto text-primary" />
          <p className="text-muted-foreground">Loading workspace...</p>
        </div>
      </div>
    );
  }

  if (!workspace) {
    const missing = workspaceError instanceof Error && 'status' in workspaceError && workspaceError.status === 404;
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <div className="text-center space-y-4">
          {missing ? (
            <p className="text-muted-foreground">Workspace not found</p>
          ) : (
            <div className="space-y-4" role="alert">
              <p>Could not load workspace.</p>
              <Button variant="outline" disabled={isFetching} onClick={() => { void refetchData(); }}>
                Retry workspace
              </Button>
            </div>
          )}
          <Button variant="outline" onClick={() => { void navigate(`/app/${orgName}/workspaces`); }}>
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to Workspaces
          </Button>
        </div>
      </div>
    );
  }

  const mayStartRun = workspace.permissions?.['can-queue-run'] !== false;
  const startRunRefusal = 'Starting a run requires Plan permission on this workspace.';

  return (
    <Page>
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <span>{orgName}</span>
        <span>/</span>
        <Link to={`/app/${orgName}/workspaces`} className="touch-target hover:text-foreground">
          Workspaces
        </Link>
        <span>/</span>
        <span className="text-foreground font-medium">{workspace.name}</span>
      </div>

      {/* Lock Banner */}
      {workspace.locked && (
        <div className="bg-orange-500/10 border border-orange-500/20 rounded-lg p-4 flex items-center gap-3">
          <Lock className="h-5 w-5 text-orange-600 dark:text-orange-400" />
          <div className="flex-1">
            <div className="font-medium text-orange-600 dark:text-orange-400">
              Workspace manually locked
            </div>
            <div className="text-sm text-muted-foreground">
              This workspace has been manually locked{workspace.locked_at ? ` at ${new Date(workspace.locked_at).toLocaleString()}` : ''}.
              {workspace.locked_by ? ` Locked by: ${workspace.locked_by}` : ''}
              {workspace.locked_reason ? ` Reason: ${workspace.locked_reason}` : ''}
            </div>
          </div>
        </div>
      )}

      {workspace.ending_apply && (
        <EndingApplyNotice apply={workspace.ending_apply} runPath={`/app/${orgName}/workspaces/${workspaceName}/runs/${workspace.ending_apply.run_id}`} />
      )}
      {activeTab !== 'states' && <KeptStateRow workspaceId={workspace.id} runsPath={`/app/${orgName}/workspaces/${workspaceName}/runs`} />}

      {/* Header */}
      <PageHeader
        title={workspace.name}
        subtitle={
          <>
            <div className="flex items-center gap-2 text-sm text-muted-foreground mb-4">
              <span>ID: {workspace.id}</span>
              <button
                type="button"
                aria-label="Copy workspace ID"
                title="Copy workspace ID"
                className="inline-flex h-6 w-6 items-center justify-center rounded-sm transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring max-sm:h-11 max-sm:w-11"
                onClick={() => { void navigator.clipboard.writeText(workspace.id).then(() => {
                  toast.success('Workspace ID copied');
                }); }}
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              {project && <Link className="hover:text-foreground max-sm:inline-flex max-sm:min-h-11 max-sm:min-w-11 max-sm:items-center" to={`/app/${orgName}/projects/by-id/${encodeURIComponent(project.id)}`}>{project.name}</Link>}
            </div>
            {isEditingDescription ? (
              <div className="flex items-center gap-2">
                <Input
                  value={inlineDescription}
                  onChange={(e) => setInlineDescription(e.target.value)}
                  placeholder="Add workspace description"
                  className="max-w-md"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      void handleSaveInlineDescription();
                    } else if (e.key === 'Escape') {
                      handleCancelInlineDescription();
                    }
                  }}
                  autoFocus
                />
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Save description"
                  onClick={() => { void handleSaveInlineDescription(); }}
                  disabled={savingDescription}
                >
                  {savingDescription ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Check className="h-4 w-4" />
                  )}
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Cancel editing description"
                  onClick={handleCancelInlineDescription}
                  disabled={savingDescription}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ) : (
              <button
                type="button"
                className="touch-target text-sm text-muted-foreground hover:text-foreground transition-colors"
                onClick={() => {
                  setInlineDescription(workspace.description || '');
                  setIsEditingDescription(true);
                }}
              >
                {workspace.description || 'Add workspace description.'}
              </button>
            )}
          </>
        }
        stats={
          <>
            <WorkspaceToolFact workspaceId={workspace.id} />
            <div className="flex items-center gap-1.5 text-muted-foreground whitespace-nowrap">
              {workspace.locked ? (
                <>
                  <Lock className="h-4 w-4" />
                  <span>Locked{workspace.locked_by ? ` by ${workspace.locked_by}` : ''}</span>
                </>
              ) : (
                <>
                  <Unlock className="h-4 w-4" />
                  <span>Unlocked</span>
                </>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-muted-foreground">
              <FolderOpen className="h-4 w-4" />
              <span>Resources{currentResources.isSuccess && ` ${managedResources.length}`}</span>
            </div>
            <div className="flex items-center gap-1.5 text-muted-foreground">
              <Tag className="h-4 w-4" />
              <span>Outputs{currentOutputs.isSuccess && ` ${stateOutputs.length}`}</span>
            </div>
            {(effectiveVersion?.setting || effectiveVersion?.value || workspace.terraform_version) && (
              <div className="flex items-center gap-1.5 text-muted-foreground">
                <span>
                  OpenTofu {effectiveVersion?.setting || effectiveVersion?.value || workspace.terraform_version}
                  {effectiveVersion?.setting &&
                    (effectiveVersion.value ? `, currently ${effectiveVersion.value}` : ', no enabled version matches')}
                </span>
              </div>
            )}
            <div className="flex items-center gap-1.5 text-muted-foreground">
              <Clock className="h-4 w-4" />
              <span>Updated {formatTimeAgo(new Date(workspace.updated_at))}</span>
            </div>
            {workspace.execution_overwritten !== false && workspace.execution_mode === 'agent' && workspace.agent_pool_name && (
              <div className="flex items-center gap-1.5 text-teal-600 dark:text-teal-400">
                <Server className="h-4 w-4" />
                <span>{workspace.agent_pool_name}</span>
              </div>
            )}
          </>
        }
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => { setReselectRepository(false); setEditWorkspaceDialogOpen(true); }}
              disabled={!workspace}
            >
              <Edit className="mr-2 h-4 w-4" />
              Edit
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void (async () => {
                  if (!workspace) return;
                  try {
                    if (workspace.locked) {
                      // Try normal unlock first
                      try {
                        await workspacesApi.unlock(workspace.id);
                        void refetchData();
                        toast.success('Workspace unlocked');
                      } catch (unlockErr: unknown) {
                        // Another user or token holds the lock, so offer a force-unlock.
                        if (hasStatus(unlockErr, 409) && unlockErr.message.includes('different user')) {
                          // The force-unlock itself runs from the confirmation dialog (handleForceUnlock)
                          setForceUnlockDialogOpen(true);
                        } else {
                          throw unlockErr;
                        }
                      }
                    } else {
                      // Open dialog for lock reason
                      setLockReason('');
                      setLockDialogOpen(true);
                    }
                  } catch (err: unknown) {
                    toast.error(apiErrorDetail(err, 'Failed to toggle lock'));
                  }
                })();
              }}
              disabled={!workspace}
            >
              {workspace?.locked ? (
                <>
                  <Unlock className="mr-2 h-4 w-4" />
                  Unlock
                </>
              ) : (
                <>
                  <Lock className="mr-2 h-4 w-4" />
                  Lock
                </>
              )}
            </Button>
            <Button
              variant="outline"
              size="sm"
              className={dangerOutline}
              disabled={!workspace}
              onClick={() => {
                if (workspace) setWorkspaceToDelete({ id: workspace.id, name: workspace.name });
              }}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              Delete
            </Button>
            {workspace.permissions?.['can-move'] === true && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" aria-label="Workspace actions"><Ellipsis className="h-4 w-4" /></Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => { setMoveDialogOpen(true); }}>Move to project</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </>
        }
        action={
          // The title sits on the span because a disabled button takes no pointer events.
          <span title={mayStartRun ? undefined : startRunRefusal}>
            <GradientButton
              ramp="app"
              className="w-auto px-4 py-2"
              disabled={!mayStartRun}
              aria-describedby={mayStartRun ? undefined : 'start-run-refusal'}
              onClick={() => { setCreateRunDialogOpen(true); }}
            >
              <Plus className="mr-2 h-4 w-4" />
              New run
            </GradientButton>
            {!mayStartRun && <span id="start-run-refusal" className="sr-only">{startRunRefusal}</span>}
          </span>
        }
      />
      <RepositoryStatusNotice
        status={workspace.vcs_status}
        account={workspace.vcs_account_name}
        organization={orgName ?? ''}
        onChooseRepository={() => { setReselectRepository(true); setEditWorkspaceDialogOpen(true); }}
      />


      {moveDialogOpen && orgName && (
        <MoveWorkspaceDialog key={workspace.id} orgName={orgName} workspaceId={workspace.id} projectId={workspace.project_id}
          onOpenChange={setMoveDialogOpen} onWorkspaceChanged={() => { refreshAfterMove(workspace.id); }}
          onMoved={() => { refreshAfterMove(workspace.id); toast.success('Workspace moved'); }} />
      )}

      {/* Tabs */}
      <Tabs value={effectiveTab} onValueChange={value => { if (isTabType(value)) selectTab(value); }}>
        <TabsList ref={revealActiveTab} className="w-full justify-start overflow-x-auto max-sm:h-auto [&>[role=tab]]:shrink-0 [&>[role=tab]]:grow max-sm:[&>[role=tab]]:min-h-11">
          <TabsTrigger value="overview" data-workspace-tab="overview">Overview</TabsTrigger>
          <TabsTrigger value="runs" data-workspace-tab="runs">Runs</TabsTrigger>
          <TabsTrigger value="states" data-workspace-tab="states">States</TabsTrigger>
          {diagramAvailable && <TabsTrigger value="diagram" data-workspace-tab="diagram">Diagram</TabsTrigger>}
          <TabsTrigger value="variables" data-workspace-tab="variables">Variables</TabsTrigger>
          <TabsTrigger value="tags" data-workspace-tab="tags">Tags</TabsTrigger>
          <TabsTrigger value="notifications" data-workspace-tab="notifications">Notifications</TabsTrigger>
          <TabsTrigger value="change-requests" data-workspace-tab="change-requests">Change Requests</TabsTrigger>
          <TabsTrigger value="run-tasks" data-workspace-tab="run-tasks">Run Tasks</TabsTrigger>
          <TabsTrigger value="team-access" data-workspace-tab="team-access">Team access</TabsTrigger>
        </TabsList>

        {/* Overview Tab */}
        <TabsContent value="overview" className="space-y-6 mt-6">
          {runsError}
          {latestRun && (
            <div>
              <h2 className="text-xl font-semibold mb-4">Latest Run</h2>
              <Link
                to={`/app/${orgName}/workspaces/${workspaceName}/runs/${latestRun.id}`}
                className="block border rounded-lg p-6 bg-muted/30 hover:bg-muted/50 transition-colors"
              >
                <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-1 basis-52 items-center gap-3">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-purple-500/30 bg-gradient-to-br from-purple-500/20 via-indigo-500/20 to-purple-500/20">
                      <PlayCircle className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold wrap-anywhere">
                        {latestRun.operation === 'plan-and-apply' ? 'Plan-and-apply Run' :
                         latestRun.operation === 'plan-only' ? 'Plan Only Run' :
                         latestRun.operation === 'destroy' ? 'Destroy Run' :
                         latestRun.operation.charAt(0).toUpperCase() + latestRun.operation.slice(1) + ' Run'} {latestRun.id}
                      </div>
                      <div className="text-sm text-muted-foreground mt-1">
                        <RunSourceDisplay run={latestRun} />
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-2">
                    {getRunStatusBadge(latestRun)}
                  </div>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-6 mt-4 text-sm">
                  <div className="flex flex-col items-center">
                    <div className="text-muted-foreground mb-2 text-center">Policy checks</div>
                    <div className="font-medium text-center">-</div>
                  </div>
                  <div className="flex flex-col items-center">
                    <div className="text-muted-foreground mb-2 text-center">Estimated cost change</div>
                    <div className="font-medium text-center">-</div>
                  </div>
                  <div className="flex flex-col items-center">
                    <div className="text-muted-foreground mb-2 text-center">Plan & apply duration</div>
                    <div className="font-medium text-center">{calculateRunDuration(latestRun, now) ?? '-'}</div>
                  </div>
                  <div className="flex flex-col items-center">
                    <div className="text-muted-foreground mb-2 text-center">
                      {latestRun.operation === 'destroy' ? 'Resources destroyed' : 'Resource impact'}
                    </div>
                    {(() => {
                      // Use plan output from state if available, otherwise use run's plan_output
                      const planOutput = latestRunPlanOutput ?? latestRun.plan_output;
                      const impact = calculateResourceImpact(planOutput);
                      
                      if (!impact) {
                        return <div className="font-medium text-center">-</div>;
                      }
                      
                      // For destroy runs, only show delete count
                      if (latestRun.operation === 'destroy') {
                        return (
                          <div className="flex flex-wrap items-center justify-center gap-2">
                            {impact.delete > 0 && (
                              <div className="flex items-center gap-1.5 px-2 py-1 rounded-md border border-red-500/20">
                                <Minus className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
                                <span className="text-xs font-semibold text-red-600 dark:text-red-400">{impact.delete}</span>
                              </div>
                            )}
                          </div>
                        );
                      }
                      
                      // For other runs, show all action types
                      return (
                        <div className="flex flex-wrap items-center justify-center gap-2">
                          {impact.add > 0 && (
                            <div className="flex items-center gap-1.5 px-2 py-1 rounded-md border border-green-500/20">
                              <Plus className="h-3.5 w-3.5 text-green-600 dark:text-green-400" />
                              <span className="text-xs font-semibold text-green-600 dark:text-green-400">{impact.add}</span>
                            </div>
                          )}
                          {impact.update > 0 && (
                            <div className="flex items-center gap-1.5 px-2 py-1 rounded-md border border-blue-500/20">
                              <ArrowRight className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                              <span className="text-xs font-semibold text-blue-600 dark:text-blue-400">{impact.update}</span>
                            </div>
                          )}
                          {impact.replace > 0 && (
                            <div className="flex items-center gap-1.5 px-2 py-1 rounded-md border border-orange-500/20">
                              <RotateCw className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />
                              <span className="text-xs font-semibold text-orange-600 dark:text-orange-400">{impact.replace}</span>
                            </div>
                          )}
                          {impact.delete > 0 && (
                            <div className="flex items-center gap-1.5 px-2 py-1 rounded-md border border-red-500/20">
                              <Minus className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
                              <span className="text-xs font-semibold text-red-600 dark:text-red-400">{impact.delete}</span>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </div>
                <div className="mt-4">
                  {/* The card is the link; this only looks like a button. */}
                  <Button asChild variant="outline" size="sm">
                    <span>See details</span>
                  </Button>
                </div>
              </Link>
            </div>
          )}

          {/* Resources and Outputs Section */}
          <div className="space-y-6">
            <Tabs defaultValue="resources" className="w-full">
              <TabsList className="max-w-full justify-start overflow-x-auto">
                <TabsTrigger value="resources">
                  Resources{currentResources.isSuccess && ` (${managedResources.length})`}
                </TabsTrigger>
                <TabsTrigger value="data-sources">
                  Data Sources{currentResources.isSuccess && ` (${dataSources.length})`}
                </TabsTrigger>
                <TabsTrigger value="outputs">
                  Outputs{currentOutputs.isSuccess && ` (${stateOutputs.length})`}
                </TabsTrigger>
              </TabsList>
              
              <TabsContent value="resources" className="mt-4">
                <div className="border rounded-lg overflow-hidden">
                  {currentResources.isError ? (
                    <div className="p-8 text-center" role="alert">
                      <p>{currentResources.error.message || 'Could not load resources.'}</p>
                      <Button variant="outline" className="mt-2" onClick={() => { void currentResources.refetch(); }}>
                        Retry resources
                      </Button>
                    </div>
                  ) : currentResources.isPending ? (
                    <p className="p-8 text-center text-muted-foreground">Loading resources...</p>
                  ) : managedResources.length === 0 ? (
                    <div className="p-8 text-center text-muted-foreground">
                      <p>This workspace does not have any resources.</p>
                      <p className="text-sm mt-2">Resources will appear here after you apply your first OpenTofu configuration.</p>
                    </div>
                  ) : (() => {
                    const created = stateCreatedAt
                      ? new Date(stateCreatedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                      : '-';
                    const filtered = managedResources.filter((resource) => {
                      if (!resourceFilter.trim()) return true;
                      const f = resourceFilter.toLowerCase();
                      return resource.address.toLowerCase().includes(f) ||
                             resource.type.toLowerCase().includes(f) ||
                             cleanStateProvider(resource.provider).toLowerCase().includes(f);
                    });
                    return (
                      <>
                        <div className="p-4 border-b bg-muted/30 flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Input
                              placeholder="Filter resources by address..."
                              aria-label="Filter resources by address"
                              className="max-w-sm"
                              value={resourceFilter}
                              onChange={(e) => setResourceFilter(e.target.value)}
                            />
                          </div>
                          <p className="text-sm text-muted-foreground">
                            Current as of the most recent state version.
                          </p>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full">
                            <thead className="bg-muted/50 border-b">
                              <tr>
                                <th scope="col" className="text-left px-4 py-3 text-sm font-semibold">NAME</th>
                                <th scope="col" className="text-left px-4 py-3 text-sm font-semibold">PROVIDER</th>
                                <th scope="col" className="text-left px-4 py-3 text-sm font-semibold">TYPE</th>
                                <th scope="col" className="text-left px-4 py-3 text-sm font-semibold">MODULE</th>
                                <th scope="col" className="text-left px-4 py-3 text-sm font-semibold">CREATED</th>
                                <th scope="col" className="text-right px-4 py-3 text-sm font-semibold">ACTIONS</th>
                              </tr>
                            </thead>
                            <tbody>
                              {filtered.map((resource, idx) => (
                                <tr key={idx} className="border-b hover:bg-muted/30 transition-colors">
                                  <td className="px-4 py-3">
                                    <div className="font-mono text-sm">{resource.address}</div>
                                  </td>
                                  <td className="px-4 py-3">
                                    <div className="text-sm text-muted-foreground">{cleanStateProvider(resource.provider)}</div>
                                  </td>
                                  <td className="px-4 py-3">
                                    <div className="text-sm">{resource.type}</div>
                                  </td>
                                  <td className="px-4 py-3">
                                    <div className="text-sm text-muted-foreground">{resource.module || 'root'}</div>
                                  </td>
                                  <td className="px-4 py-3">
                                    <div className="text-sm text-muted-foreground">{created}</div>
                                  </td>
                                  <td className="px-4 py-3 text-right">
                                    <Button
                                      variant="ghost" size="icon"
                                      disabled={!resource.stateVersionId}
                                      aria-label={`Remove ${resource.address} from state`}
                                      onClick={() => {
                                        setResourceToDelete({ address: resource.address, stateVersionId: resource.stateVersionId ?? '' });
                                        setDeleteResourceDialogOpen(true);
                                      }}
                                      className={dangerGhostIcon}
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </>
                    );
                  })()}
                </div>
              </TabsContent>
              
              <TabsContent value="data-sources" className="mt-4">
                <div className="border rounded-lg overflow-hidden">
                  {currentResources.isError ? (
                    <div className="p-8 text-center" role="alert">
                      <p>{currentResources.error.message || 'Could not load data sources.'}</p>
                      <Button variant="outline" className="mt-2" onClick={() => { void currentResources.refetch(); }}>
                        Retry resources
                      </Button>
                    </div>
                  ) : currentResources.isPending ? (
                    <p className="p-8 text-center text-muted-foreground">Loading data sources...</p>
                  ) : dataSources.length === 0 ? (
                    <div className="p-8 text-center text-muted-foreground">
                      <p>This workspace does not have any data sources.</p>
                      <p className="text-sm mt-2">Data sources will appear here after you apply your first OpenTofu configuration.</p>
                    </div>
                  ) : (() => {
                    const created = stateCreatedAt
                      ? new Date(stateCreatedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                      : '-';
                    const filtered = dataSources.filter((resource) => {
                      if (!resourceFilter.trim()) return true;
                      const f = resourceFilter.toLowerCase();
                      return resource.address.toLowerCase().includes(f) ||
                             resource.type.toLowerCase().includes(f) ||
                             cleanStateProvider(resource.provider).toLowerCase().includes(f);
                    });
                    return (
                      <>
                        <div className="p-4 border-b bg-muted/30 flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Input
                              placeholder="Filter data sources by address..."
                              aria-label="Filter data sources by address"
                              className="max-w-sm"
                              value={resourceFilter}
                              onChange={(e) => setResourceFilter(e.target.value)}
                            />
                          </div>
                          <p className="text-sm text-muted-foreground">
                            Current as of the most recent state version.
                          </p>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full">
                            <thead className="bg-muted/50 border-b">
                              <tr>
                                <th scope="col" className="text-left px-4 py-3 text-sm font-semibold">NAME</th>
                                <th scope="col" className="text-left px-4 py-3 text-sm font-semibold">PROVIDER</th>
                                <th scope="col" className="text-left px-4 py-3 text-sm font-semibold">TYPE</th>
                                <th scope="col" className="text-left px-4 py-3 text-sm font-semibold">MODULE</th>
                                <th scope="col" className="text-left px-4 py-3 text-sm font-semibold">CREATED</th>
                              </tr>
                            </thead>
                            <tbody>
                              {filtered.map((resource, idx) => (
                                <tr key={`${resource.address}-${idx}`} className="border-b hover:bg-muted/30 transition-colors">
                                  <td className="px-4 py-3">
                                    <div className="font-mono text-sm">{resource.name}</div>
                                  </td>
                                  <td className="px-4 py-3">
                                    <div className="text-sm">{cleanStateProvider(resource.provider)}</div>
                                  </td>
                                  <td className="px-4 py-3">
                                    <div className="text-sm">{resource.type}</div>
                                  </td>
                                  <td className="px-4 py-3">
                                    <div className="text-sm text-muted-foreground">{resource.module || 'root'}</div>
                                  </td>
                                  <td className="px-4 py-3">
                                    <div className="text-sm text-muted-foreground">{created}</div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </>
                    );
                  })()}
                </div>
              </TabsContent>
              
              <TabsContent value="outputs" className="mt-4">
                <div className="border rounded-lg overflow-hidden">
                  {currentOutputs.isError ? (
                    <div className="p-8 text-center" role="alert">
                      <p>{outputsErrorDetail ?? 'Could not load outputs.'}</p>
                      {outputsErrorDetail === null && (
                        <Button variant="outline" className="mt-2" onClick={() => { void currentOutputs.refetch(); }}>
                          Retry outputs
                        </Button>
                      )}
                    </div>
                  ) : currentOutputs.isPending ? (
                    <p className="p-8 text-center text-muted-foreground">Loading outputs...</p>
                  ) : stateOutputs.length === 0 ? (
                    <div className="p-8 text-center text-muted-foreground">
                      <p>No outputs available.</p>
                      <p className="text-sm mt-2">Outputs will appear here when defined in your OpenTofu configuration.</p>
                    </div>
                  ) : (
                    <>
                      <div className="p-4 border-b bg-muted/30">
                        <p className="text-sm text-muted-foreground">
                          Current as of the most recent state version.
                        </p>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full">
                          <thead className="bg-muted/50 border-b">
                            <tr>
                              <th scope="col" className="text-left px-4 py-3 text-sm font-semibold">NAME</th>
                              <th scope="col" className="text-left px-4 py-3 text-sm font-semibold">VALUE</th>
                            </tr>
                          </thead>
                          <tbody>
                            {stateOutputs.map((output) => (
                              <tr key={output.name} className="border-b hover:bg-muted/30 transition-colors">
                                <td className="px-4 py-3">
                                  <div className="font-mono text-sm font-medium">{output.name}</div>
                                </td>
                                <td className="px-4 py-3">
                                  <div className="text-sm">
                                    {output.sensitive ? (
                                      <span className="text-muted-foreground italic">(sensitive)</span>
                                    ) : (
                                      <CodeBlock
                                        code={JSON.stringify(output.value, null, 2)}
                                        language="json"
                                        maxHeight="16rem"
                                        label={`Output ${output.name}`}
                                        className="max-w-2xl"
                                      />
                                    )}
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </div>
              </TabsContent>
            </Tabs>
          </div>

          {/* README Section */}
          {workspace.vcs_connection_id && workspace.vcs_repository && (
            readmeLoading ? (
              <div className="border rounded-lg p-6 bg-muted/30">
                <div className="flex items-center gap-2 mb-4">
                  <BookOpen className="h-5 w-5 text-muted-foreground" />
                  <h3 className="text-lg font-semibold">README</h3>
                </div>
                <div className="flex items-center gap-2 text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span className="text-sm">Loading README...</span>
                </div>
              </div>
            ) : readmeContent ? (
              <div className="border rounded-lg p-6 bg-muted/30">
                <div className="flex items-center gap-2 mb-4">
                  <BookOpen className="h-5 w-5 text-muted-foreground" />
                  <h3 className="text-lg font-semibold">README</h3>
                </div>
                <div className="max-w-4xl">
                  <MarkdownRenderer
                    content={readmeContent}
                    enableCallouts={true}
                    enableCodeGroups={true}
                    enableMermaid={true}
                  />
                </div>
              </div>
            ) : null
          )}

          {/* Right Sidebar Info */}
          <div className="border rounded-lg p-6 bg-muted/30">
            <h3 className="text-lg font-semibold mb-4">Workspace Settings</h3>
            <div className="space-y-4 text-sm">
              <div>
                <div className="text-muted-foreground mb-1">Execution Mode</div>
                <div className="font-medium">{workspace.execution_overwritten === false ? 'Inherited' : workspace.execution_mode || 'Remote'}</div>
              </div>
              <div>
                <div className="text-muted-foreground mb-1">Auto-apply settings</div>
                <div className="space-y-1">
                  <div>Auto-apply API, UI, & VCS runs: {workspace.auto_apply ? 'On' : 'Off'}</div>
                  {workspace.auto_apply_policy !== undefined && (
                    <div>Auto-apply policy: {workspace.auto_apply_policy.replaceAll('-', ' ')}</div>
                  )}
                  {workspace.auto_apply_policy !== undefined && workspace.plan_expiry_hours !== undefined && (
                    <div>Plan confirmation window: {workspace.plan_expiry_hours === 0 ? 'Never expires' : `${workspace.plan_expiry_hours} h`}</div>
                  )}
                  <div>Auto-apply run triggers: {workspace.auto_apply_run_trigger ? 'On' : 'Off'}</div>
                  <div>Auto-destroy: Off</div>
                </div>
              </div>
              <div>
                <div className="text-muted-foreground mb-1">Destruction and Deletion</div>
                <div className="space-y-1">
                  {/* On unless the workspace says otherwise, the reading the new-run and edit dialogs use. */}
                  <div>Allow destroy plans: {workspace.allow_destroy_plan !== false ? 'On' : 'Off'}</div>
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <div className="text-muted-foreground">Run Timeout</div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setTimeoutDialogOpen(true);
                    }}
                    className="h-6 px-2 text-xs"
                    id="edit-timeout"
                    name="edit-timeout"
                  >
                    <Edit className="h-3 w-3 mr-1" />
                    Edit
                  </Button>
                </div>
                <RunTimeoutSummary own={workspace.run_timeout} effective={effectiveSettings?.run_timeout} />
                <div className="text-xs text-muted-foreground mt-1">
                  Applies will be automatically cancelled after this duration
                </div>
              </div>
              {orgName && <WorkspacePreparation
                orgName={orgName}
                workspaceId={workspace.id}
                canEdit={workspace.permissions?.['can-update'] === true}
              />}
              {orgName && workspaceName && <WorkspaceProviderLock
                orgName={orgName}
                workspaceName={workspaceName}
                mode={workspace.provider_lock_mode}
                effective={effectiveSettings?.provider_lock_mode}
                onUpdated={() => { void refetchData(); }}
              />}
              {workspace.vcs_repository ? (() => {
                const repoUrl = getVcsRepoUrl(
                  workspace.vcs_provider ?? '',
                  linkedRepository(workspace),
                  workspace.vcs_account_name,
                );
                return (
                  <div>
                    <div className="text-muted-foreground mb-1">Source</div>
                    {repoUrl ? (
                      <a
                        href={repoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1.5 text-blue-600 dark:text-blue-400 hover:underline max-sm:min-h-11"
                      >
                        {getVcsProviderIcon(workspace.vcs_provider ?? '', 'h-3.5 w-3.5')}
                        <span>{repository}</span>
                      </a>
                    ) : (
                      <span className="flex items-center gap-1.5 text-foreground">
                        {getVcsProviderIcon(workspace.vcs_provider ?? '', 'h-3.5 w-3.5')}
                        <span>{repository}</span>
                      </span>
                    )}
                    <RepositoryRename configured={workspace.vcs_repository} current={repository} />
                    <div className="mt-1 text-xs text-muted-foreground">{workspace.vcs_branch || 'Default branch'}</div>
                  </div>
                );
              })() : (
                <div>
                  <div className="text-muted-foreground mb-1">Source</div>
                  <span>No repository connected</span>
                </div>
              )}
            </div>
          </div>
          
          {orgName && workspaceName && (
            <RunTimeoutDialog
              open={timeoutDialogOpen}
              onOpenChange={setTimeoutDialogOpen}
              orgName={orgName}
              workspaceName={workspaceName}
              seconds={workspace?.run_timeout}
              onSaved={() => { void refetchData(); }}
            />
          )}
        </TabsContent>

        {/* Runs Tab */}
        <TabsContent value="runs" className="space-y-6 mt-6">
          <div className="flex items-center justify-between gap-4 max-lg:flex-col max-lg:items-stretch">
            {/* Icon and count only once the full labels no longer fit beside the search */}
            <StatusFilterChips className="lg:flex-1">
              <StatusFilterChip icon={Layers} label="All" count={runHistory.isError ? undefined : allRunsPages === 1 ? runs.length : runHistory.data?.meta?.pagination?.['total-count'] ?? undefined} tone="purple"
                active={statusFilter === 'all'} onClick={() => { chooseStatus('all'); }} />
              <StatusFilterChip icon={XCircle} label="Errored" count={countRuns('errored')} tone="red"
                active={statusFilter === 'errored'} onClick={() => { chooseStatus('errored'); }} />
              <StatusFilterChip icon={Loader2} iconClassName={[...runs, ...pageRuns].some(r => runMatchesStatusFilter(r, 'running')) ? 'animate-spin' : undefined}
                label="Running" count={countRuns('running')} tone="blue"
                active={statusFilter === 'running'} onClick={() => { chooseStatus('running'); }} />
              <StatusFilterChip icon={Pause} label="On Hold" count={countRuns('on_hold')} tone="gray"
                active={statusFilter === 'on_hold'} onClick={() => { chooseStatus('on_hold'); }} />
              <StatusFilterChip icon={CheckCircle2} label="Success" count={countRuns('success')} tone="green"
                active={statusFilter === 'success'} onClick={() => { chooseStatus('success'); }} />
            </StatusFilterChips>
            <div className="flex min-w-0 shrink-0 items-center gap-2 max-sm:flex-wrap">
              <SearchField
                placeholder="Message, committer, commit, run ID"
                aria-label="Search runs by message, committer, commit or run ID"
                value={runSearch.text}
                onChange={(e) => { searchRuns(e.target.value); }}
                className="flex-1 max-sm:basis-full lg:w-[325px] lg:flex-none"
              />
              <Select value={statusFilter} onValueChange={(value) => { chooseStatus(value as typeof statusFilter); }}>
                <SelectTrigger className="w-[150px] shrink-0">
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="on_hold">On Hold</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="running">Running</SelectItem>
                  <SelectItem value="success">Completed</SelectItem>
                  <SelectItem value="errored">Failed</SelectItem>
                  <SelectItem value="canceled">Canceled</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {runsError}
          {!firstRunsPage && olderRuns.isError && (
            <ReadError message="Could not load these runs" fetching={olderRuns.isFetching} retry={() => { void olderRuns.refetch(); }} />
          )}
          {firstRunsPage && runHistory.isLoading ? (
            <p role="status" className="text-center py-12 text-muted-foreground">Loading run history...</p>
          ) : !firstRunsPage && olderRunsLoading ? (
            <p role="status">Loading runs…</p>
          ) : runsFiltered && !olderRuns.isError && pageRuns.length === 0 ? (
            <p className="py-12 text-center text-muted-foreground">
              No runs match.{runSearch.q.trim() !== '' && ' The search covers the message, committer, start of the commit hash and full run ID.'}
            </p>
          ) : pageRuns.length === 0 ? !(firstRunsPage ? runHistory.isError : olderRuns.isError) && (
            <div className="text-center py-12 text-muted-foreground border rounded-lg">
              <p>No runs found.</p>
              <p className="text-sm mt-2">
                {runTriggerSources.length > 0
                  ? `An apply of ${new Intl.ListFormat('en', { type: 'disjunction' }).format(runTriggerSources)} queues no run here until this workspace has a configuration. Create the first run to fetch it from the repository.`
                  : 'Create a run to get started.'}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {pageRuns.map((run) => (
                <RunCard 
                  key={run.id} 
                  run={run} 
                  formatTimeAgo={formatTimeAgo} 
                  getRunStatusBadge={getRunStatusBadge}
                  orgName={orgName || ''}
                  workspaceName={workspaceName || ''}
                  listSearch={`?${addressOf().toString()}`}
                />
              ))}
            </div>
          )}
          <Pager page={runsPage} totalPages={runsTotalPages} onPageChange={setRunsPage} />
        </TabsContent>

        {/* States Tab */}
        <TabsContent value="states" className="space-y-6 mt-6">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-semibold">State Versions</h2>
          </div>

          {workspaceData?.stateVersions === null ? (
            <div className="p-8 text-center border rounded-lg" role="alert">
              <p>Could not load state versions.</p>
              <Button variant="outline" className="mt-2" disabled={isFetching} onClick={() => { void refetchData(); }}>
                Retry state versions
              </Button>
            </div>
          ) : statesPage > 1 && olderStates.isError ? (
            <ReadError message="Could not load state versions." fetching={olderStates.isFetching} retry={() => { void olderStates.refetch(); }} />
          ) : statesPage > 1 && olderStates.isPending ? (
            <p role="status">Loading state versions…</p>
          ) : pageStates.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground border rounded-lg">
              <p>No state versions found.</p>
              <p className="text-sm mt-2">State versions are created when runs are applied.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {pageStates.map((stateVersion) => (
                <Link
                  key={stateVersion.id}
                  to={`/app/${orgName}/${workspaceName}/states/${stateVersion.id}`}
                  className="block border rounded-lg p-4 hover:bg-muted/30 transition-colors"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex min-w-0 flex-1 basis-52 items-center gap-3">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted">
                        <FolderOpen className="h-4 w-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="font-semibold">
                          State version #{stateVersion.version}
                        </div>
                        <div className="text-sm text-muted-foreground space-y-1 mt-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            {stateVersion.run_id && (
                              <>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    e.preventDefault();
                                    void navigate(`/app/${orgName}/workspaces/${workspaceName}/runs/${stateVersion.run_id}`);
                                  }}
                                  className="font-mono text-xs text-blue-500 dark:text-blue-400 hover:underline flex items-center gap-1 bg-transparent border-0 p-0 cursor-pointer"
                                >
                                  {stateVersion.run_id}
                                  <ExternalLink className="h-3 w-3" />
                                </button>
                                <span>•</span>
                              </>
                            )}
                            {stateVersion.commit_hash && (() => {
                              const commitUrl = getCommitUrl(stateVersion.commit_hash);
                              const shortHash = stateVersion.commit_hash.slice(0, 7);
                              
                              if (commitUrl) {
                                return (
                                  <>
                                    <button
                                      type="button"
                                      onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
                                        e.stopPropagation();
                                        e.preventDefault();
                                        window.open(commitUrl, '_blank', 'noopener,noreferrer');
                                      }}
                                      className="font-mono text-xs text-blue-500 dark:text-blue-400 hover:underline flex items-center gap-1 bg-transparent border-0 p-0 cursor-pointer"
                                    >
                                      {shortHash}
                                      <ExternalLink className="h-3 w-3" />
                                    </button>
                                    <span>•</span>
                                  </>
                                );
                              }
                              
                              return (
                                <>
                                  <span className="font-mono text-xs">{shortHash}</span>
                                  <span>•</span>
                                </>
                              );
                            })()}
                            {stateVersion.committer && (
                              <>
                                <span>{stateVersion.committer}</span>
                                <span>•</span>
                              </>
                            )}
                            <span>{formatTimeAgo(new Date(stateVersion.created_at))}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-muted-foreground font-mono">{stateVersion.id}</span>
                      <Button variant="ghost" size="sm" asChild>
                        <span>
                          <ChevronRight className="h-4 w-4" />
                        </span>
                      </Button>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}

          <Pager page={statesPage} totalPages={statesTotalPages} onPageChange={setStatesPage} />

          {workspace?.id && (
            <KeptStateList workspaceId={workspace.id} runsPath={`/app/${orgName}/workspaces/${workspaceName}/runs`} />
          )}
        </TabsContent>

        {diagramAvailable && effectiveTab === 'diagram' && workspace && session && <TabsContent value="diagram" className="mt-6">
          <Suspense fallback={<div className="flex items-center gap-2 p-6 text-muted-foreground" role="status"><Loader2 className="size-4 animate-spin" /> Loading diagram…</div>}>
            <WorkspaceDiagram key={workspace.id + ':' + session.id} workspaceID={workspace.id} sessionID={session.id} confirmedAt={diagramAvailability.data?.confirmedAt ?? 0} renew={() => { void diagramAvailability.refetch(); }} showStates={() => selectTab('states')} />
          </Suspense>
        </TabsContent>}

        {/* Variables Tab */}
        <TabsContent value="variables" className="space-y-6 mt-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1 basis-64">
              <h2 className="text-xl font-semibold">Variables</h2>
              <p className="text-sm text-muted-foreground mt-1">
                Terraform uses all Terraform and Environment variables for all plans and applies in this workspace. A workspace variable overrides a variable with the same type and key from a variable set, unless that set has priority.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" onClick={() => { setImportEnvDialogOpen(true); }}>
                <FileUp className="mr-2 h-4 w-4" />
                Import .env
              </Button>
              <GradientButton ramp="app" emphasis="secondary" className="w-auto" onClick={() => {
                setEditingVariable(null);
                setVariableForm({ key: '', value: '', description: '', category: 'terraform', hcl: false, sensitive: false, encrypted: false });
                setCreateVariableDialogOpen(true);
              }}>
                <Plus className="mr-2 h-4 w-4" />
                Add variable
              </GradientButton>
            </div>
          </div>

          {workspaceData?.variableSets === null && (
            <ReadError message="Could not load variable sets" retry={() => { void refetchData(); }} fetching={isFetching} />
          )}
          {/* Variable Sets Section */}
          {variableSets.length > 0 && (
            <div className="space-y-4">
              <div>
                <h3 className="text-lg font-semibold">Variable Sets ({variableSets.length})</h3>
                <p className="text-sm text-muted-foreground mt-1">
                  Variable sets allow you to reuse variables across multiple workspaces within your organization. We recommend creating a variable set for variables used in more than one workspace.
                </p>
              </div>
              {variableSets.map((variableSet) => (
                <div key={variableSet.id} className="border rounded-lg p-4 hover:bg-muted/30 transition-colors">
                  <div className="flex items-start justify-between mb-3">
                    <div className="flex-1">
                      <div className="font-semibold text-base">{variableSet.name}</div>
                      {variableSet.description && (
                        <div className="text-sm text-muted-foreground mt-1">{variableSet.description}</div>
                      )}
                      <div className="flex items-center gap-3 mt-3 text-sm text-muted-foreground">
                        <div className="flex items-center gap-1.5">
                          <Users className="h-4 w-4" />
                          <span>{variableSet.project_id ? 'Owned by project' : 'Owned by organization'}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <FolderOpen className="h-4 w-4" />
                          <span>
                            {variableSetAttachmentSummary(variableSet) || 'Applies to this workspace'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Package className="h-4 w-4" />
                          <span>{variableSet.variables?.length || 0} variable{(variableSet.variables?.length || 0) !== 1 ? 's' : ''}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                  {variableSet.variables && variableSet.variables.length > 0 ? (
                    <div className="mt-4 border-t pt-3">
                      <div className="overflow-x-auto rounded-lg border">
                        <table className="w-full">
                          <thead className="bg-muted/50 border-b">
                            <tr>
                              <th scope="col" className="text-left px-4 py-3 text-sm font-semibold">Key</th>
                              <th scope="col" className="text-left px-4 py-3 text-sm font-semibold">Value</th>
                              <th scope="col" className="text-left px-4 py-3 text-sm font-semibold">Category</th>
                            </tr>
                          </thead>
                          <tbody>
                            {variableSet.variables.map((varSetVar) => (
                              <tr key={varSetVar.id} className="border-b hover:bg-muted/30">
                                <td className="px-4 py-3">
                                  <div className="font-medium">{varSetVar.key}</div>
                                  {varSetVar.sensitive && (
                                    <Badge variant="outline" className="text-xs mt-1">Sensitive</Badge>
                                  )}
                                </td>
                                <td className="px-4 py-3">
                                  {varSetVar.sensitive ? (
                                    <span className="text-muted-foreground italic">••••••••</span>
                                  ) : (
                                    <span className="font-mono text-xs">{varSetVar.value}</span>
                                  )}
                                </td>
                                <td className="px-4 py-3">
                                  <Badge variant="outline" className="text-xs">
                                    {varSetVar.category || 'terraform'}
                                  </Badge>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : (
                    <div className="text-sm text-muted-foreground mt-2">No variables in this set.</div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Workspace Variables Section */}
          <div>
            <h3 className="text-lg font-semibold mb-4">Workspace variables{workspaceData?.variablesReadError ? '' : ` (${variables.length})`}</h3>
            <p className="text-sm text-muted-foreground mb-4">
              These variables override variables with the same type and key from ordinary variable sets.
            </p>
            {workspaceData?.variablesReadError ? (
              <ReadError message="Could not load workspace variables" retry={() => { void refetchData(); }} fetching={isFetching} />
            ) : variables.length === 0 ? (
              <div className="text-center py-12 text-muted-foreground border rounded-lg">
                <p>There are no variables added.</p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full">
                  <thead className="bg-muted/50 border-b">
                    <tr>
                      <th scope="col" className="text-left px-4 py-3 text-sm font-semibold">Key</th>
                      <th scope="col" className="text-left px-4 py-3 text-sm font-semibold">Value</th>
                      <th scope="col" className="text-left px-4 py-3 text-sm font-semibold">Category</th>
                      <th scope="col" className="text-right px-4 py-3 text-sm font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {variables.map((variable) => (
                      <tr key={variable.id} className="border-b hover:bg-muted/30">
                        <td className="px-4 py-3">
                          <div className="font-medium">{variable.key}</div>
                          {variable.sensitive && (
                            <Badge variant="outline" className="text-xs mt-1">Sensitive</Badge>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {variable.sensitive ? (
                            <span className="text-muted-foreground italic">••••••••</span>
                          ) : (
                            <span className="font-mono text-sm">{variable.value}</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-sm text-muted-foreground">
                          {variable.category || 'terraform'}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex justify-end gap-2">
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Edit variable ${variable.key}`}
                              onClick={() => {
                                setEditingVariable(variable);
                                setVariableForm({
                                  key: variable.key,
                                  value: variable.sensitive ? '' : variable.value,
                                  description: variable.description || '',
                                  category: (variable.category || 'terraform') as 'terraform' | 'env',
                                  hcl: variable.hcl || false,
                                  sensitive: variable.sensitive,
                                  encrypted: variable.encrypted,
                                });
                                setCreateVariableDialogOpen(true);
                              }}
                            >
                              <Edit className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Delete variable ${variable.key}`}
                              className={dangerGhostIcon}
                              onClick={() => {
                                setVariableToDelete(variable);
                                setDeleteVariableDialogOpen(true);
                              }}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Platform Variables Section (Collapsed by default) */}
          {platformVariableKeys.length > 0 && (
            <div className="mt-8 border-t pt-6">
              <button
                onClick={() => { setPlatformVariablesSectionOpen(!platformVariablesSectionOpen); }}
                className="w-full flex items-center justify-between text-left hover:text-foreground transition-colors"
              >
                <h3 className="text-sm font-medium text-muted-foreground">Platform Variables ({platformVariableKeys.length})</h3>
                <ChevronDown className={cn(
                  "h-4 w-4 text-muted-foreground transition-transform",
                  platformVariablesSectionOpen && "rotate-180"
                )} />
              </button>
                {platformVariablesSectionOpen && (
                  <div className="mt-4 space-y-3">
                    <div className="bg-blue-500/10 border border-blue-500/30 rounded-lg p-3">
                      <div className="flex items-start gap-2">
                        <Info className="h-4 w-4 text-blue-600 dark:text-blue-400 mt-0.5 shrink-0" />
                        <p className="text-sm text-blue-600 dark:text-blue-400">
                          These are system-provided variables. They cannot be modified, but can be overridden by creating a workspace variable with the same key.
                        </p>
                      </div>
                    </div>
                    <div className="overflow-x-auto rounded-lg border bg-muted/20">
                      <table className="w-full">
                        <thead className="bg-muted/50 border-b">
                          <tr>
                            <th scope="col" className="text-left px-4 py-3 text-sm font-semibold">Key</th>
                            <th scope="col" className="text-left px-4 py-3 text-sm font-semibold">Description</th>
                          </tr>
                        </thead>
                        <tbody>
                          {platformVariableKeys.map((key) => (
                            <tr key={key} className="border-b hover:bg-muted/30">
                              <td className="px-4 py-3">
                                <div className="font-mono text-sm">{key}</div>
                              </td>
                              <td className="px-4 py-3 text-sm text-muted-foreground">
                                {key === 'TF_WORKSPACE_NAME' && 'The name of this workspace'}
                                {key === 'TF_WORKSPACE_ID' && 'The ID of this workspace'}
                                {key === 'TF_PROJECT_NAME' && 'The name of the project this workspace belongs to'}
                                {key === 'TF_PROJECT_ID' && 'The ID of the project this workspace belongs to'}
                                {key === 'TF_ORGANIZATION_NAME' && 'The name of the organization'}
                                {key === 'TF_ORGANIZATION_ID' && 'The ID of the organization'}
                                {!['TF_WORKSPACE_NAME', 'TF_WORKSPACE_ID', 'TF_PROJECT_NAME', 'TF_PROJECT_ID', 'TF_ORGANIZATION_NAME', 'TF_ORGANIZATION_ID'].includes(key) && 'System-provided variable'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
            </div>
          )}

          {/* Git credentials: shown only when the organization offers them to this caller. */}
          {orgName && workspace.id && (
            <WorkspaceGitCredentials
              orgName={orgName}
              workspace={workspace}
              onSshKeyChange={() => { void refetchData(); }}
            />
          )}
        </TabsContent>

        {/* Tags Tab */}
        <TabsContent value="tags" className="space-y-6 mt-6">
          {workspace.id && orgName && <WorkspaceTags workspaceId={workspace.id} orgName={orgName} />}
        </TabsContent>

        {/* Notifications Tab */}
        <TabsContent value="notifications" className="space-y-6 mt-6">
          {workspace.id && <WorkspaceNotifications scope="workspaces" id={workspace.id} canManage={workspace.permissions?.['can-update'] !== false} />}
        </TabsContent>

        {/* Change Requests Tab */}
        <TabsContent value="change-requests" className="space-y-6 mt-6">
          {workspace.id && orgName && <WorkspaceChangeRequests workspaceId={workspace.id} orgName={orgName} />}
        </TabsContent>

        <TabsContent value="run-tasks" className="space-y-6 mt-6">
          {workspace.id && orgName && <WorkspaceRunTasks workspaceId={workspace.id} orgName={orgName} />}
        </TabsContent>
        <TabsContent value="team-access" className="mt-6">
          {workspace.id && orgName && (
            <TeamAccessSection
              key={workspace.id} scope="workspaces" id={workspace.id} org={orgName}
              canManage={workspace.permissions?.['can-manage-team-access'] === true && !workspaceReadError}
              refreshTarget={refetchData}
            />
          )}
        </TabsContent>
      </Tabs>

      {/* Create Run Dialog */}
      {workspace && (
        <CreateRunDialog
          open={createRunDialogOpen}
          onOpenChange={setCreateRunDialogOpen}
          workspace={workspace}
          isCreatingRun={isCreatingRun}
          onCreateRun={handleCreateRun}
          offersEmptyApply={offersRunCreateAttribute(runHistory.data?.meta, 'allow-empty-apply')}
          runCreateMeta={runHistory.data?.meta}
          canWriteRunVariables={workspace.permissions?.['can-update-variable'] === true}
          canQueueApply={workspace.permissions?.['can-queue-apply']}
        />
      )}

      {/* Create/Edit Variable Dialog */}
      <Dialog open={createVariableDialogOpen} onOpenChange={(open) => {
        setCreateVariableDialogOpen(open);
        if (!open) {
          setEditingVariable(null);
          setVariableForm({ key: '', value: '', description: '', category: 'terraform', hcl: false, sensitive: false, encrypted: false });
        }
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingVariable ? 'Edit Variable' : 'Add Variable'}</DialogTitle>
            <DialogDescription>
              {editingVariable
                ? 'Update the variable. For sensitive variables, the value will be hidden in the UI.'
                : 'Add a new variable to this workspace.'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <Field label="Key" error={variableKeyError}>
              <Input
                id="var-key"
                value={variableForm.key}
                onChange={(e) => setVariableForm({ ...variableForm, key: e.target.value })}
                placeholder="variable_name"
              />
            </Field>
            <div>
              <Label htmlFor="var-value">Value</Label>
              {variableForm.sensitive ? (
                <SensitiveValueInput
                  id="var-value"
                  value={variableForm.value}
                  onValueChange={(value) => { setVariableForm((form) => ({ ...form, value })); }}
                  placeholder={editingVariable?.sensitive ? 'Enter new value (current value is hidden)' : 'variable_value'}
                />
              ) : (
                <Input
                  id="var-value"
                  value={variableForm.value}
                  onChange={(event) => { setVariableForm((form) => ({ ...form, value: event.target.value })); }}
                  placeholder="variable_value"
                />
              )}
            </div>
            <div>
              <Label htmlFor="var-description">Description (optional)</Label>
              <Input
                id="var-description"
                value={variableForm.description}
                onChange={(e) => setVariableForm({ ...variableForm, description: e.target.value })}
                placeholder="Variable description"
              />
            </div>
            <div>
              <Label htmlFor="var-category">Category</Label>
              <Select
                value={variableForm.category}
                onValueChange={(value) => setVariableForm({ ...variableForm, category: value as 'terraform' | 'env' })}
              >
                <SelectTrigger id="var-category">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="terraform">OpenTofu</SelectItem>
                  <SelectItem value="env">Environment</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center space-x-2">
              <Checkbox
                id="var-hcl"
                checked={variableUsesHcl}
                onCheckedChange={(checked) => setVariableForm({ ...variableForm, hcl: checked as boolean })}
                disabled={variableForm.category === 'env'} // HCL only applies to terraform variables
              />
              <Label variant="choice" htmlFor="var-hcl">
                HCL - Evaluate value as HCL code (OpenTofu variables only)
              </Label>
            </div>
            <div className="flex items-center space-x-2">
              <Checkbox
                id="var-sensitive"
                checked={variableForm.sensitive}
                onCheckedChange={(checked) => setVariableForm({ ...variableForm, sensitive: checked as boolean })}
              />
              <Label variant="choice" htmlFor="var-sensitive">
                Sensitive - Variable value will be hidden in the UI
              </Label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateVariableDialogOpen(false)}>
              Cancel
            </Button>
            <GradientButton ramp="app" className="w-auto px-4 py-2" disabled={!!variableKeyError} onClick={() => { void handleCreateVariable(); }}>
              {editingVariable ? 'Update' : 'Create'}
            </GradientButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk .env import - an extra entry point next to the single-variable form above */}
      <ImportEnvDialog
        open={importEnvDialogOpen}
        onOpenChange={setImportEnvDialogOpen}
        existingKeys={variables.map((v) => v.key)}
        overrideWarningKeys={platformVariableKeys}
        targetLabel="workspace"
        onImportVariable={handleImportEnvVariable}
        onImported={() => { void refetchData(); }}
      />

      {/* Platform Variable Override Warning Dialog */}
      <Dialog open={platformVariableOverrideWarningOpen} onOpenChange={(open) => {
        setPlatformVariableOverrideWarningOpen(open);
        if (!open) {
          setPendingVariableCreate(null);
        }
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-yellow-600 dark:text-yellow-500" />
              Override Platform Variable
            </DialogTitle>
            <DialogDescription>
              This variable will override the platform-provided variable <code className="px-1.5 py-0.5 bg-muted rounded-sm text-sm font-mono">{variableForm.key}</code>
            </DialogDescription>
          </DialogHeader>
          <div className="py-4 space-y-3">
            <div className="bg-yellow-50 dark:bg-yellow-950/20 border border-yellow-200 dark:border-yellow-800 rounded-lg p-4">
              <p className="text-sm text-yellow-900 dark:text-yellow-200">
                Platform variables are system-generated and cannot be modified directly. Creating this workspace variable will override the platform value for this workspace.
              </p>
            </div>
            <div className="text-sm text-muted-foreground">
              <p>Platform variables provide context about your workspace, project, and organization. They are automatically available in all OpenTofu runs.</p>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setPlatformVariableOverrideWarningOpen(false);
                setPendingVariableCreate(null);
              }}
            >
              Cancel
            </Button>
            <GradientButton
              ramp="app"
              className="w-auto px-4 py-2"
              onClick={() => {
                if (pendingVariableCreate) {
                  pendingVariableCreate();
                  setPlatformVariableOverrideWarningOpen(false);
                  setPendingVariableCreate(null);
                }
              }}
            >
              Create Anyway
            </GradientButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Variable Dialog */}
      <Dialog open={deleteVariableDialogOpen} onOpenChange={(open) => {
        setDeleteVariableDialogOpen(open);
        if (!open) {
          setVariableToDelete(null);
        }
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Variable</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete the variable "{variableToDelete?.key}"? 
              This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setDeleteVariableDialogOpen(false);
                setVariableToDelete(null);
              }}
              disabled={deletingVariable}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => { void handleDeleteVariable(); }}
              disabled={deletingVariable}
            >
              {deletingVariable && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Delete Variable
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Resource Dialog */}
      <Dialog open={deleteResourceDialogOpen} onOpenChange={(open) => {
        setDeleteResourceDialogOpen(open);
        if (!open) {
          setResourceToDelete(null);
        }
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove Resource from State</DialogTitle>
            <DialogDescription>
              Are you sure you want to remove <span className="font-mono font-semibold">{resourceToDelete?.address}</span> from Terraform state?
              <br />
              <br />
              <strong>Warning:</strong> This action is equivalent to <code className="text-xs bg-muted px-1 py-0.5 rounded-sm">terraform state rm {resourceToDelete?.address}</code>.
              The resource will be removed from state but will NOT be destroyed in the actual infrastructure.
              <br />
              <br />
              This cannot be undone without manually re-importing the resource.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setDeleteResourceDialogOpen(false);
                setResourceToDelete(null);
              }}
              disabled={deletingResource}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => { void handleDeleteResource(); }}
              disabled={deletingResource}
            >
              {deletingResource ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Removing...
                </>
              ) : (
                'Remove from State'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Workspace Dialog */}
      <Dialog open={workspaceToDelete !== null} onOpenChange={(open) => {
        if (!open && !deleting) {
          setWorkspaceToDelete(null);
          setForceDeleteMode(false);
          setDeleteConfirmName('');
        }
      }}>
        <DialogContent hideCloseButton={deleting}>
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
            <Button variant="outline" onClick={() => { setWorkspaceToDelete(null); setForceDeleteMode(false); setDeleteConfirmName(''); }} disabled={deleting}>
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

      {/* Lock Workspace Dialog */}
      <Dialog open={lockDialogOpen} onOpenChange={setLockDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Lock Workspace</DialogTitle>
            <DialogDescription>
              New runs that can apply wait until the workspace is unlocked. Plan-only runs still run.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="lock-reason">Reason (optional)</Label>
              <Input
                id="lock-reason"
                placeholder="Enter a reason for locking..."
                value={lockReason}
                onChange={(e) => setLockReason(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLockDialogOpen(false)}>
              Cancel
            </Button>
            <GradientButton
              ramp="app"
              className="w-auto px-4 py-2"
              onClick={() => {
                void (async () => {
                  if (!workspace) return;
                  try {
                    await workspacesApi.lock(workspace.id, lockReason || undefined);
                    void refetchData();
                    setLockDialogOpen(false);
                    setLockReason('');
                    toast.success('Workspace locked');
                  } catch (err: unknown) {
                    const errorMessage = apiErrorDetail(err, 'Failed to lock workspace');
                    toast.error(errorMessage);
                  }
                })();
              }}
            >
              <Lock className="mr-2 h-4 w-4" />
              Lock Workspace
            </GradientButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Force Unlock Confirmation */}
      <ConfirmDialog
        open={forceUnlockDialogOpen}
        onOpenChange={setForceUnlockDialogOpen}
        title="Force unlock workspace?"
        description="This workspace is locked by a different user or token. Would you like to force unlock it?"
        confirmLabel="Force unlock"
        variant="destructive"
        loading={forceUnlocking}
        onConfirm={handleForceUnlock}
      />

      {/* Edit Workspace Dialog */}
      {orgName && workspaceName && (
        <EditWorkspaceDialog
          open={editWorkspaceDialogOpen}
          reselectRepository={reselectRepository}
          onOpenChange={setEditWorkspaceDialogOpen}
          orgName={orgName}
          workspace={workspace}
          onUpdated={(name) => {
            if (name !== workspaceName) {
              if (!mounted.current) return;
              void navigate(`/app/${orgName}/workspaces/${encodeURIComponent(name)}${activeTab === 'overview' ? '' : `?tab=${activeTab}`}`, { replace: true });
              return;
            }
            void refetchData();
          }}
        />
      )}
    </Page>
  );
}
