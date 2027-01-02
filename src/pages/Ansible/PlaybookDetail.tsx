// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

/**
 * The playbook detail page, direction E of the design lab
 * (docs/internal/design/prototypes/playbook-detail-lab, decisions in
 * docs/internal/design/playbook-detail-decisions.md): the header, a sync banner only when
 * something is wrong, the source card, three status tiles, and the inventory page's section
 * selector opening one full-width section at a time.
 */

import { linkedRepository, matchesRepositoryName } from '@/lib/vcs';
import { useMemo, useRef, useState } from 'react';
import { useMountEffect } from '@/hooks/useMountEffect';
import { ReadError } from '@/components/layout/ReadError';
import { hasStatus } from '@/lib/apiError';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useHref, useParams, useNavigate, Link } from 'react-router-dom';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useAuth } from '@/contexts/AuthContext';
import { usePermissions } from '@/hooks/usePermissions';
import {
  ansiblePlaybooksApi,
  ansibleJobTemplatesApi,
  ansibleJobsApi,
  ansibleSchedulesApi,
  type AnsibleJob,
  type AnsibleJobTemplate,
  type AnsiblePlaybook,
} from '@/api/ansible';
import { vcsConnectionsApi } from '@/api/client';
import {
  getAnsiblePlaybookFromJsonApi,
  getAnsibleJobTemplateFromJsonApi,
  getAnsibleJobFromJsonApi,
  getAnsibleScheduleFromJsonApi,
} from '@/utils/ansible-jsonapi';
import { captureContentOf } from '@/lib/captureContent';
import { fetchAllPages } from '@/lib/pagination';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { SectionSelectorBar, SectionSelectorTrigger } from '@/components/layout/SectionSelectorBar';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { dangerGhostIcon } from '@/lib/surfaces';
import { getVcsProviderIcon, getVcsCompareUrl, getVcsManageUrl } from '@/lib/vcs';
import { VcsConnectionLoadError } from '@/components/vcs/VcsConnectionLoadError';
import { ManualVcsRepository } from '@/components/vcs/ManualVcsRepository';
import { vcsCanBrowse } from '@/lib/vcs';
import { VCSProviderSelector } from '@/components/vcs/VCSProviderSelector';
import { VCSProjectSelect } from '@/components/vcs/VCSProjectSelect';
import { LaunchTemplateDialog } from '@/components/ansible/LaunchTemplateDialog';
import { promptsOnLaunch } from '@/components/ansible/launch-prompts';
import { SourceCard } from '@/components/ansible/playbook-detail/SourceCard';
import { SyncBanner } from '@/components/ansible/playbook-detail/SyncBanner';
import { StatusTiles } from '@/components/ansible/playbook-detail/StatusTiles';
import { UsedBySection } from '@/components/ansible/playbook-detail/UsedBySection';
import { RecentJobsSection } from '@/components/ansible/playbook-detail/RecentJobsSection';
import { SourceSection } from '@/components/ansible/playbook-detail/SourceSection';
import { VariablesSection } from '@/components/ansible/playbook-detail/VariablesSection';
import { isMissingPlaybookSnapshot, usePlaybookFile } from '@/components/ansible/playbook-detail/usePlaybookFile';
import { missingPrompts, playbookVariables } from '@/components/ansible/playbook-detail/playbookFile';
import { anyTemplateNewestFailed, bannerCase, formatDate, formatRelativeTime, latestFailedJob, type SourceStatus } from '@/components/ansible/playbook-detail/model';
import { LatestFailureNotice } from '@/components/ansible/playbook-detail/LatestFailureNotice';
import { useFailureDismissal } from '@/components/ansible/playbook-detail/failureDismissal';
import {
  ArrowLeft,
  AlertTriangle,
  ArrowRight,
  Braces,
  CircleX,
  FileCode2,
  FileText,
  Layers,
  Loader2,
  Edit,
  Play,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { changedFields } from '@/lib/changedFields';
import { toast } from '@/lib/toast';
import { PlaybookSourceModeFields } from '@/components/ansible/PlaybookSourceModeFields';
import { FieldHint } from '@/components/ui/field';
import { useControlStyle } from '@/contexts/ControlStyleContext';
import { VcsConnectionOption } from '@/components/vcs/VcsConnectionOption';

type Section = 'used' | 'jobs' | 'source' | 'vars';

/** How many of the playbook's newest jobs the page loads. */
const RECENT_JOBS = 10;

export default function PlaybookDetail() {
  const { orgName, playbookId } = useParams<{ orgName: string; playbookId: string }>();
  return <PlaybookPage key={`${orgName}/${playbookId}`} orgName={orgName} playbookId={playbookId} />;
}

const MAX_SYNC_READ_FAILURES = 5;

function PlaybookPage({ orgName, playbookId }: { orgName?: string; playbookId?: string }) {
  const { currentOrg } = useOrganization();
  const selectedOrg = orgName || currentOrg?.name || '';
  const vcsConnectionsHref = useHref(`/app/${selectedOrg}/settings/vcs-connections`);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { canExecuteJobs, canManageAnsible } = usePermissions(selectedOrg);
  const { session } = useAuth();
  const [dismissedFailure, dismissFailure] = useFailureDismissal(session?.user.id ?? 'anonymous', playbookId ?? '');

  const [section, setSection] = useState<Section | null>(null);
  const [sourceView, setSourceView] = useState<'source' | 'outline'>('source');
  const [launchingIds, setLaunchingIds] = useState<string[]>([]);
  const [templateToLaunch, setTemplateToLaunch] = useState<AnsibleJobTemplate | null>(null);
  // Shows that a sync started here is being requested or followed.
  const [syncRequested, setSyncRequested] = useState(false);
  // Set when this user started the sync, so settling it shows a toast.
  const syncStartedHere = useRef(false);
  // Set from the sync request until a read shows it settled: a quick sync can finish before the
  // page ever reads `syncing`.
  const awaitingSettle = useRef(false);
  const failedSyncReads = useRef(0);
  const [syncFollowUpStopped, setSyncFollowUpStopped] = useState(false);
  const mounted = useRef(false);
  useMountEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  });
  // The header's actions take the lab's full-size button in Modern; Classic keeps the small one it
  // had, as Classic renders exactly as before.
  const headerButtonSize = useControlStyle() === 'modern' ? 'default' : 'sm';
  // Counts settled syncs. It is part of the branch comparison's key, so every settled sync, failed
  // ones included, starts a fresh comparison: TanStack Query hands an invalidated query whose first
  // fetch is still pending that same fetch, so invalidating alone could keep a stale comparison.
  const [settledSyncs, setSettledSyncs] = useState(0);

  // Edit playbook state
  const [editingPlaybookId, setEditingPlaybookId] = useState<string | null>(null);
  const [reselectRepository, setReselectRepository] = useState(false);
  const [saving, setSaving] = useState(false);
  const [playbookPathSelectOpen, setPlaybookPathSelectOpen] = useState(false);
  const [playbookPathSearch, setPlaybookPathSearch] = useState('');
  const playbookPathSearchInputRef = useRef<HTMLInputElement>(null);

  // VCS Integration state (mirrors create view)
  const [selectedVcsProject, setSelectedVcsProject] = useState<string>('');
  const [repositorySearch, setRepositorySearch] = useState('');
  const [repositorySelectOpen, setRepositorySelectOpen] = useState(false);
  const repositorySearchInputRef = useRef<HTMLInputElement>(null);
  
  const [editForm, setEditForm] = useState({ 
    name: '', 
    description: '',
    vcs_connection_id: '',
    vcs_repository: '',
    vcs_repository_id: '',
    vcs_branch: '',
    playbook_path: '',
    source_mode: 'cached',
    update_cache_timeout: undefined as number | undefined,
  });
  const [openedForm, setOpenedForm] = useState(editForm);
  
  // Delete playbook state
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // Set to the server's 409 dependency message when a plain delete is blocked;
  // switches the delete dialog into the force-delete escalation.
  const [forceDeleteDetail, setForceDeleteDetail] = useState<string | null>(null);
  

  const playbookKey = ['ansible-playbook', playbookId];
  const {
    isLoading: loading,
    data: playbook = null,
    refetch: refetchPlaybook,
    error: playbookError,
    isFetching: fetchingPlaybook,
  } = useQuery({
    queryKey: playbookKey,
    queryFn: async (): Promise<AnsiblePlaybook> => {
      const previous = queryClient.getQueryData<AnsiblePlaybook>(playbookKey);
      const following = previous?.last_sync_status === 'syncing' || awaitingSettle.current;
      try {
        const next = getAnsiblePlaybookFromJsonApi((await ansiblePlaybooksApi.get(playbookId!)).data);
        if (mounted.current) {
          failedSyncReads.current = 0;
          setSyncFollowUpStopped(false);
          if (following && next.last_sync_status !== 'syncing') {
            awaitingSettle.current = false;
            syncSettled(next);
          }
        }
        return next;
      } catch (error: unknown) {
        if (mounted.current && following &&
          (++failedSyncReads.current >= MAX_SYNC_READ_FAILURES || [401, 403, 404].some(status => hasStatus(error, status)))) {
          setSyncFollowUpStopped(true);
          setSyncRequested(false);
        }
        throw error;
      }
    },
    enabled: !!playbookId,
    // During sync follow-up the interval retries the read, up to the consecutive failure limit.
    retry: (count, error) => count < 4 && ![401, 403, 404].some(status => hasStatus(error, status)) &&
      !awaitingSettle.current && queryClient.getQueryData<AnsiblePlaybook>(playbookKey)?.last_sync_status !== 'syncing',
    refetchInterval: (query) => !syncFollowUpStopped &&
      (awaitingSettle.current || query.state.data?.last_sync_status === 'syncing') ? 1000 : false,
  });

  // Every template of the playbook: the server filters by playbook where it can, every page is
  // read, and the browser filters again for an API that ignores the filter.
  const { data: templates = [], isLoading: templatesLoading } = useQuery({
    queryKey: ['playbook-templates', selectedOrg, playbookId],
    queryFn: async () => {
      const { items } = await fetchAllPages((page, pageSize) =>
        ansibleJobTemplatesApi.listByOrganization(selectedOrg, { page, pageSize }, { playbookId: playbookId! }));
      return items.map(getAnsibleJobTemplateFromJsonApi).filter((t) => t.playbook_id === playbookId);
    },
    enabled: !!playbookId && !!selectedOrg,
  });

  const { data: jobs = [] } = useQuery({
    queryKey: ['playbook-jobs', selectedOrg, playbookId],
    queryFn: async ({ queryKey }) => {
      const res = await ansibleJobsApi.listByOrganization(selectedOrg, { page: 1, pageSize: RECENT_JOBS }, { playbookId: playbookId! });
      const next = (res.data || []).map(getAnsibleJobFromJsonApi);
      const previous = queryClient.getQueryData<typeof next>(queryKey);
      if (previous?.some((job, index) => job.id !== next[index]?.id || job.status !== next[index]?.status) ||
        (previous && previous.length !== next.length)) {
        void queryClient.invalidateQueries({ queryKey: ['playbook-templates', selectedOrg, playbookId] });
      }
      return next;
    },
    enabled: !!playbookId && !!selectedOrg,
    refetchInterval: (query) => (query.state.data?.some((j) => j.status === 'running' || j.status === 'pending') ? 5000 : false),
  });

  const { data: schedules = [] } = useQuery({
    queryKey: ['ansible-schedules', selectedOrg],
    queryFn: async () => {
      const { items } = await fetchAllPages((page, pageSize) => ansibleSchedulesApi.list(selectedOrg, { page, pageSize }));
      return items.map(getAnsibleScheduleFromJsonApi);
    },
    enabled: !!selectedOrg && templates.length > 0,
  });

  // The playbook file, read once per visit: Source, Variables and the selector all read it.
  const hasVcs = !!playbook?.vcs_connection_id && !!playbook.vcs_repository;
  const fileQuery = usePlaybookFile(playbook);
  const snapshotError = isMissingPlaybookSnapshot(fileQuery.error) ? fileQuery.error : null;
  const file = snapshotError ? undefined : fileQuery.data;
  // A failed later read leaves the file of the earlier one on the page.
  const fileError = file ? null : fileQuery.error;
  const variables = useMemo(
    () => (file ? playbookVariables(file.content, templates) : []),
    [file, templates],
  );
  const missing = useMemo(() => missingPrompts(variables, templates), [variables, templates]);

  // The branch compared with the published snapshot: a live provider read, so it is kept for a
  // minute and refreshed when a sync settles. The snapshot's currency and source mode also
  // change whether the comparison applies, even when the saved commit stays the same.
  // An API without the route answers 404: no banner.
  const { data: sourceStatus = null } = useQuery({
    queryKey: [
      'playbook-source-status', playbookId, playbook?.cached_commit, playbook?.cached_at,
      playbook?.snapshot_current, playbook?.source_mode, settledSyncs,
    ],
    queryFn: async (): Promise<SourceStatus | null> => {
      try {
        const res = await ansiblePlaybooksApi.sourceStatus(playbookId!);
        const s = res.meta?.['source-status'];
        return s
          ? {
              branch: s.branch, snapshot_commit: s['snapshot-commit'], head_commit: s['head-commit'],
              ahead_by: s['ahead-by'], behind_by: s['behind-by'], state: s.state, reason: s.reason,
              content: captureContentOf(s), from_tag: s['from-tag'],
            }
          : null;
      } catch (err: unknown) {
        if (err instanceof Error && (err as Error & { status?: number }).status === 404) return null;
        throw err;
      }
    },
    // A fresh playbook is compared with nothing, and still shows what its last capture held.
    enabled: hasVcs && !!playbook?.cached_commit,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });

  const editDialogOpen = editingPlaybookId !== null && editingPlaybookId === playbook?.id;
  const syncing = syncRequested || (!syncFollowUpStopped && playbook?.last_sync_status === 'syncing');

  function syncSettled(next: AnsiblePlaybook) {
    setSyncRequested(false);
    if (syncStartedHere.current) {
      syncStartedHere.current = false;
      if (next.last_sync_status === 'successful') toast.success('Playbook synced from VCS');
      else if (next.last_sync_status === 'failed') toast.error('Playbook sync failed');
    }
    setSettledSyncs((n) => n + 1);
    void queryClient.invalidateQueries({ queryKey: ['playbook-snapshot-file', playbookId] });
  }

  const handleSync = async () => {
    if (!playbook) return;
    setSyncRequested(true);
    syncStartedHere.current = true;
    try {
      await ansiblePlaybooksApi.sync(playbook.id);
      if (!mounted.current) return;
      failedSyncReads.current = 0;
      setSyncFollowUpStopped(false);
      awaitingSettle.current = true;
      await refetchPlaybook();
    } catch (err: unknown) {
      if (!mounted.current) return;
      toast.error(err instanceof Error ? err.message : 'Could not start playbook sync');
      syncStartedHere.current = false;
      awaitingSettle.current = false;
      setSyncRequested(false);
    }
  };

  const retryPlaybook = () => {
    failedSyncReads.current = 0;
    setSyncFollowUpStopped(false);
    setSyncRequested(awaitingSettle.current);
    void refetchPlaybook();
  };

  const showLaunchedJob = (job: AnsibleJob) => {
    setTemplateToLaunch(null);
    toast.success('Job launched successfully');
    void queryClient.invalidateQueries({ queryKey: ['playbook-jobs', selectedOrg, playbookId] });
    void queryClient.invalidateQueries({ queryKey: ['playbook-templates', selectedOrg, playbookId] });
    void Promise.resolve(navigate(`/app/${selectedOrg}/ansible/jobs/${job.id}`));
  };

  const handleLaunch = async (template: AnsibleJobTemplate) => {
    if (promptsOnLaunch(template)) {
      setTemplateToLaunch(template);
      return;
    }
    setLaunchingIds((ids) => [...ids, template.id]);
    try {
      const response = await ansibleJobTemplatesApi.launch(template.id);
      showLaunchedJob(getAnsibleJobFromJsonApi(response.data));
    } catch (err: unknown) {
      console.error('Failed to launch job:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to launch job');
    } finally {
      setLaunchingIds((ids) => ids.filter((id) => id !== template.id));
    }
  };

  const templateName = (job: AnsibleJob) =>
    templates.find((t) => t.id === job.job_template_id)?.name || job.name || 'Ad hoc';

  // VCS cascade for the edit dialog (connection -> repositories -> branches ->
  // YAML files), loaded via React Query. Each query is scoped to the dialog being
  // open and the relevant selection, so stale data clears automatically when a
  // selection is reset - no synchronous reset-in-effect needed.
  const savedRepository = !editForm.vcs_repository_id && editForm.vcs_connection_id === playbook?.vcs_connection_id &&
    editForm.vcs_repository === playbook?.vcs_repository;
  const browseRepository = (savedRepository && playbook?.vcs_repository_current) || editForm.vcs_repository;
  const browseRepositoryId = editForm.vcs_repository_id || (savedRepository ? playbook?.vcs_repository_id : undefined);
  const [pbOwner, pbRepo] = browseRepository.split('/');

  const projectFilter = playbook?.project_id || 'none';
  const { data: vcsConnections = [], isLoading: loadingVCS, isSuccess: loadedVCS, isError: vcsError, refetch: refetchVCS } = useQuery({
    queryKey: ['vcsConnections', selectedOrg, projectFilter],
    queryFn: () => vcsConnectionsApi.list(selectedOrg, projectFilter),
    enabled: !!selectedOrg && (editDialogOpen),
  });
  const selectedConnection = vcsConnections.find(conn => conn.id === editForm.vcs_connection_id);
  const connectionAvailable = !!selectedConnection;
  const manualRepository = selectedConnection && !vcsCanBrowse(selectedConnection, 'repository-listing') ? selectedConnection : undefined;


  const repositoriesEnabled = editDialogOpen && connectionAvailable && !manualRepository;
  const { data: repositories = [], isLoading: loadingRepos, isFetching: fetchingRepos, isSuccess: loadedRepos, error: reposError, refetch: refetchRepos } = useQuery({
    queryKey: ['pb-edit-repos', editForm.vcs_connection_id, selectedVcsProject],
    queryFn: () => vcsConnectionsApi.listAllRepositories(editForm.vcs_connection_id, selectedVcsProject || undefined),
    enabled: repositoriesEnabled,
  });

  const { data: branches = [], isLoading: loadingBranches, error: branchesError } = useQuery({
    queryKey: ['pb-edit-branches', editForm.vcs_connection_id, browseRepository, browseRepositoryId],
    queryFn: () => vcsConnectionsApi.listBranches(editForm.vcs_connection_id, pbOwner, pbRepo, browseRepositoryId),
    enabled: editDialogOpen && connectionAvailable && !manualRepository && !!pbOwner && !!pbRepo,
  });

  const { data: playbookFiles = [], isLoading: loadingPlaybookFiles, error: filesError } = useQuery({
    queryKey: ['pb-edit-playbook-files', selectedOrg, projectFilter, editForm.vcs_connection_id, browseRepository, browseRepositoryId, editForm.vcs_branch],
    queryFn: async () => {
      // Playbook candidates only: the discovery endpoint drops roles, vars,
      // inventories and tooling files (the same filter as the import wizard).
      const res = await ansiblePlaybooksApi.listVcsFiles(selectedOrg, {
        vcs_connection_id: editForm.vcs_connection_id,
        repository: browseRepository,
        repository_id: browseRepositoryId,
        branch: editForm.vcs_branch,
        project_id: projectFilter === 'none' ? undefined : projectFilter,
      });
      // Each file resource's id is its path.
      return (res.data || []).map((file) => file.id);
    },
    enabled: vcsCanBrowse(selectedConnection, 'file-browsing') && editDialogOpen && connectionAvailable && !!editForm.vcs_repository && !!editForm.vcs_branch && !!selectedOrg && !!pbOwner && !!pbRepo,
  });

  // Keep the playbook's current path selectable even when the candidate filter
  // hides it (e.g. a playbook registered before the filter existed), so the
  // Select never renders blank for an existing playbook.
  const playbookPathOptions = editForm.playbook_path && playbookFiles.length > 0 && !playbookFiles.includes(editForm.playbook_path)
    ? [editForm.playbook_path, ...playbookFiles]
    : playbookFiles;

  // Focus a select's search box once it opens.
  const openRepositorySelect = (open: boolean) => {
    setRepositorySelectOpen(open);
    if (open) setTimeout(() => { repositorySearchInputRef.current?.focus(); }, 100);
  };
  const openPlaybookPathSelect = (open: boolean) => {
    setPlaybookPathSelectOpen(open);
    if (open) setTimeout(() => { playbookPathSearchInputRef.current?.focus(); }, 100);
  };

  const openEditDialog = (reselectRepository = false) => {
    if (!playbook) return;
    setReselectRepository(reselectRepository);
    const opened = {
      name: playbook.name,
      description: playbook.description || '',
      vcs_connection_id: playbook.vcs_connection_id || '',
      vcs_repository: playbook.vcs_repository || '',
      vcs_repository_id: '',
      vcs_branch: playbook.vcs_branch || 'main',
      playbook_path: playbook.playbook_path || 'site.yml',
      source_mode: playbook.source_mode || 'cached',
      update_cache_timeout: playbook.update_cache_timeout,
    };
    setOpenedForm(opened);
    setEditForm(reselectRepository ? { ...opened, vcs_repository: '' } : opened);
    setSelectedVcsProject('');
    setRepositorySearch('');
    setPlaybookPathSearch('');
    setEditingPlaybookId(playbook.id);
  };

  const closeEditDialog = () => setEditingPlaybookId(null);

  const handleUpdate = async () => {
    if (!playbook || !editDialogOpen) return;
    if (!editForm.name.trim()) {
      toast.error('Name is required');
      return;
    }

    if (reselectRepository && (!editForm.vcs_connection_id || !editForm.vcs_repository)) {
      toast.error('Choose a VCS connection and repository');
      return;
    }
    if (editForm.vcs_connection_id && editForm.vcs_repository && !editForm.vcs_branch.trim()) {
      toast.error('Choose a branch');
      return;
    }
    setSaving(true);
    try {
      const changes = changedFields(openedForm, editForm);
      if (changes.vcs_connection_id !== undefined || changes.vcs_repository !== undefined || changes.vcs_repository_id !== undefined) {
        if (!editForm.vcs_connection_id || !editForm.vcs_repository || !editForm.vcs_branch.trim()) {
          toast.error('Choose a VCS connection, repository and branch');
          return;
        }
        changes.vcs_connection_id = editForm.vcs_connection_id;
        changes.vcs_repository_id = editForm.vcs_repository_id || undefined;
        changes.vcs_repository = editForm.vcs_repository;
        changes.vcs_branch = editForm.vcs_branch;
        // An empty path selects the API's default in the new repository.
        changes.playbook_path = editForm.playbook_path;
      }
      if (Object.keys(changes).length === 0) {
        closeEditDialog();
        return;
      }
      await ansiblePlaybooksApi.update(playbook.id, changes);
      void queryClient.invalidateQueries({ queryKey: ['playbooks', selectedOrg] });
      closeEditDialog();
      toast.success('Playbook updated successfully');
      void refetchPlaybook();
    } catch (err: unknown) {
      console.error('Failed to update playbook:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to update playbook');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (force = false) => {
    if (!playbook) return;

    setDeleting(true);
    try {
      await ansiblePlaybooksApi.delete(playbook.id, { force });
      void queryClient.invalidateQueries({ queryKey: ['playbooks', selectedOrg] });
      queryClient.removeQueries({ queryKey: playbookKey });
      toast.success(force ? 'Playbook and all dependent resources deleted' : 'Playbook deleted successfully');
      void Promise.resolve(navigate(`/app/${orgName}/ansible/playbooks`));
    } catch (err: unknown) {
      console.error('Failed to delete playbook:', err);
      // A 409 means dependent resources block the delete - escalate the dialog
      // to offer force delete instead of just surfacing a toast.
      if (!force && (err as Error & { status?: number }).status === 409) {
        setForceDeleteDetail(err instanceof Error ? err.message : 'The playbook is referenced by other resources.');
        return;
      }
      toast.error(err instanceof Error ? err.message : 'Failed to delete playbook');
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!playbook && playbookError && !hasStatus(playbookError, 404)) {
    return <ReadError message="Could not load playbook" retry={retryPlaybook} fetching={fetchingPlaybook} />;
  }

  if (!playbook) {
    return (
      <div className="container py-6">
        <div className="text-center py-12">
          <FileText className="h-12 w-12 mx-auto mb-4 text-muted-foreground" />
          <h3 className="text-lg font-semibold">Playbook Not Found</h3>
          <p className="text-muted-foreground mb-4">
            The playbook you're looking for doesn't exist or was deleted.
          </p>
          <Button asChild>
            <Link to={`/app/${orgName}/ansible/playbooks`}>
              <ArrowLeft className="h-4 w-4 mr-2" />
              Back to Playbooks
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  const banner = snapshotError
    ? { kind: 'snapshot-missing' as const, detail: snapshotError.message }
    : bannerCase(playbook, syncing, sourceStatus);
  const compareUrl = sourceStatus
    ? getVcsCompareUrl(playbook.vcs_provider ?? '', linkedRepository(playbook), sourceStatus.snapshot_commit, sourceStatus.head_commit, playbook.vcs_account_name)
    : null;
  const activeSection: Section = section ?? (templatesLoading || templates.length > 0 ? 'used' : 'source');
  const anyRunning = jobs.some((j) => j.status === 'running' || j.status === 'pending');
  // The red icon follows each template's newest run and ignores the notice's dismissal.
  const redIcon = anyTemplateNewestFailed(templates, jobs);
  const latestFailure = latestFailedJob(jobs);
  const showFailure = latestFailure !== null && latestFailure.id !== dismissedFailure;
  const branch = playbook.vcs_branch || 'main';
  const openSection = (next: Section) => { setSection(next); };

  return (
    <Page className="container py-6 max-w-6xl">
      {playbookError && (
        <ReadError message="Could not refresh playbook" retry={retryPlaybook} fetching={fetchingPlaybook} />
      )}
      <PageHeader
        title={playbook.name}
        subtitle={playbook.description || undefined}
        backTo={{ to: `/app/${orgName}/ansible/playbooks`, label: 'Back to playbooks' }}
        actions={
          <>
            <Button
              variant="outline"
              size={headerButtonSize}
              onClick={() => { void handleSync(); }}
              disabled={syncing || !playbook.vcs_connection_id}
              title={!playbook.vcs_connection_id ? 'Connect this playbook to version control to sync it' : undefined}
              className="min-h-11 sm:min-h-8"
            >
              {syncing ? (
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
              ) : (
                <RefreshCw className="h-4 w-4 mr-2" />
              )}
              Sync now
            </Button>
            <Button variant="outline" size={headerButtonSize} className="min-h-11 sm:min-h-8" onClick={() => { openEditDialog(); }}>
              <Edit className="h-4 w-4 mr-2" />
              Edit
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className={cn(dangerGhostIcon, 'h-11 w-11 sm:h-10 sm:w-10')}
              aria-label="Delete playbook"
              title="Delete playbook"
              onClick={() => setDeleteDialogOpen(true)}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </>
        }
      />

      <div className="space-y-4">
        {banner && (
          <SyncBanner
            banner={banner}
            playbook={playbook}
            orgName={selectedOrg}
            compareUrl={compareUrl}
            onSync={() => { void handleSync(); }}
            syncDisabled={syncing || !playbook.vcs_connection_id}
          />
        )}

        <SourceCard playbook={playbook} syncing={syncing} snapshotMissing={snapshotError !== null} content={sourceStatus?.content} fromTag={sourceStatus?.from_tag}
          organization={selectedOrg} onChooseRepository={() => { openEditDialog(true); }} />

        {(templates.length > 0 || jobs.length > 0) && (
          <StatusTiles
            jobs={jobs}
            templates={templates}
            schedules={schedules}
            templateName={templateName}
            onOpen={openSection}
          />
        )}

        <Tabs value={activeSection} onValueChange={(v) => { setSection(v as Section); }} className="space-y-4">
          <SectionSelectorBar
            phoneGrid
            className="light:rounded-xl"
            actions={
              <>
                {activeSection === 'used' && (
                  <GradientButton
                    ramp="app"
                    emphasis="secondary"
                    className="min-h-11 w-auto sm:min-h-8"
                    size="sm"
                    onClick={() => { void Promise.resolve(navigate(`/app/${orgName}/ansible/job-templates`)); }}
                  >
                    <Plus className="h-4 w-4 mr-2" />
                    New job template
                  </GradientButton>
                )}
                {activeSection === 'jobs' && jobs.length > 0 && (
                  <Button variant="outline" size="sm" className="min-h-11 sm:min-h-8" asChild>
                    <Link to={`/app/${orgName}/ansible/jobs?playbook=${playbook.id}`}>
                      All jobs for this playbook
                      <ArrowRight className="h-4 w-4 ml-2" />
                    </Link>
                  </Button>
                )}
                {activeSection === 'source' && (
                  <SegmentedControl
                    aria-label="File view"
                    options={[
                      { value: 'source', label: 'Source' },
                      { value: 'outline', label: 'Outline' },
                    ]}
                    value={sourceView}
                    onValueChange={setSourceView}
                    className="max-sm:w-full"
                  />
                )}
              </>
            }
          >
            <SectionSelectorTrigger value="used" icon={<Layers className="h-4 w-4 text-blue-500" />} count={templates.length}>
              Used by
            </SectionSelectorTrigger>
            <SectionSelectorTrigger
              value="jobs"
              icon={<Play className="h-4 w-4 text-green-500" />}
              count={jobs.length}
              indicator={
                <>
                  {anyRunning && (
                    <>
                      <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin text-blue-500" />
                      <span className="sr-only">, a job is running</span>
                    </>
                  )}
                  {redIcon && (
                    <span title="A template's last job failed" className="inline-flex" data-testid="recent-jobs-failed-icon">
                      <CircleX aria-hidden="true" className="h-3.5 w-3.5 text-red-500" />
                      <span className="sr-only">, a template's last job failed</span>
                    </span>
                  )}
                </>
              }
            >
              Recent jobs
            </SectionSelectorTrigger>
            <SectionSelectorTrigger value="source" icon={<FileCode2 className="h-4 w-4 text-purple-500" />}>
              Source
            </SectionSelectorTrigger>
            <SectionSelectorTrigger
              value="vars"
              icon={<Braces className="h-4 w-4 text-amber-500" />}
              count={fileQuery.isLoading ? <Skeleton className="inline-block h-3.5 w-4 align-middle" data-testid="variables-count-loading" /> : fileError ? undefined : variables.length}
              indicator={
                missing.length > 0 ? (
                  <span title="A template does not set a required variable" className="inline-flex" data-testid="variables-warning-icon">
                    <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5 text-amber-500" />
                    <span className="sr-only">, a template does not set a required variable</span>
                  </span>
                ) : undefined
              }
            >
              Variables
            </SectionSelectorTrigger>
          </SectionSelectorBar>

          {showFailure && (
            <LatestFailureNotice
              job={latestFailure}
              orgName={selectedOrg}
              templateName={templateName(latestFailure)}
              onDismiss={() => { dismissFailure(latestFailure.id); }}
            />
          )}

          <TabsContent value="used" className="mt-0">
            <UsedBySection
              orgName={selectedOrg}
              templates={templates}
              jobs={jobs}
              schedules={schedules}
              branch={branch}
              canLaunch={canExecuteJobs}
              launchingIds={launchingIds}
              onLaunch={(t) => { void handleLaunch(t); }}
            />
          </TabsContent>

          <TabsContent value="jobs" className="mt-0">
            <RecentJobsSection orgName={selectedOrg} jobs={jobs} templateName={templateName} />
          </TabsContent>

          <TabsContent value="source" className="mt-0">
            <SourceSection
              path={playbook.playbook_path}
              file={file}
              loading={fileQuery.isLoading}
              error={fileError}
              view={sourceView}
            />
          </TabsContent>

          <TabsContent value="vars" className="mt-0">
            <VariablesSection
              orgName={selectedOrg}
              variables={variables}
              missing={missing}
              templates={templates}
              loading={fileQuery.isLoading}
              error={fileError}
              onRetry={() => { void fileQuery.refetch(); }}
            />
          </TabsContent>
        </Tabs>

        <p className={cn('px-1 text-xs leading-[18px] text-muted-foreground dark:leading-4')}>
          Created {formatDate(playbook.created_at)} · updated {formatRelativeTime(playbook.updated_at)}
        </p>
      </div>

      {templateToLaunch && (
        <LaunchTemplateDialog
          template={templateToLaunch}
          jobTypesSupported={templateToLaunch.job_type !== undefined}
          open
          onOpenChange={(open) => { if (!open) setTemplateToLaunch(null); }}
          onLaunched={showLaunchedJob}
        />
      )}

      {/* Edit Dialog */}
      <Dialog open={editDialogOpen} onOpenChange={closeEditDialog}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Playbook</DialogTitle>
            <DialogDescription>
              Update the playbook configuration.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="name">Name</Label>
              <Input
                id="name"
                value={editForm.name}
                onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                placeholder="Playbook name"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="description">Description</Label>
              <Textarea
                id="description"
                value={editForm.description}
                onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                placeholder="Optional description"
                rows={3}
              />
            </div>

            {/* VCS Connection */}
            <div className="space-y-2">
              <Label id="playbookdetail-vcs-connection">VCS Connection *</Label>
              {loadedVCS && editForm.vcs_connection_id && !connectionAvailable && (
                <p className="text-sm text-muted-foreground">VCS connection not available</p>
              )}
              {loadingVCS ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading VCS connections...
                </div>
              ) : vcsError ? (
                <VcsConnectionLoadError retry={() => { void refetchVCS(); }} />
              ) : vcsConnections.length === 0 ? (
                <VCSProviderSelector
                  orgName={selectedOrg}
                    projectFilter={projectFilter}
                  selectedConnectionId={undefined}
                  onConnectionSelect={(id) => {
                    setSelectedVcsProject('');
                    setEditForm({
                      ...editForm,
                      vcs_connection_id: id || '',
                      vcs_repository: '',
                      vcs_repository_id: '',
                      vcs_branch: '',
                      playbook_path: '',
                    });
                  }}
                  showConfigureOption={false}
                />
              ) : (
                <div role="group" aria-labelledby="playbookdetail-vcs-connection" className="space-y-2">
                  {vcsConnections.map((conn) => (
                    <VcsConnectionOption
                      key={conn.id}
                      connection={conn}
                      selected={editForm.vcs_connection_id === conn.id}
                      onToggle={() => {
                        const newValue = editForm.vcs_connection_id === conn.id ? '' : conn.id;
                        setSelectedVcsProject('');
                        setEditForm({
                          ...editForm,
                          vcs_connection_id: newValue,
                          vcs_repository: '',
                          vcs_repository_id: '',
                          vcs_branch: '',
                          playbook_path: '',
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
            </div>

            {/* Project Selector (Azure DevOps only) */}
            {connectionAvailable && (
              <VCSProjectSelect
                connectionId={editForm.vcs_connection_id}
                provider={vcsConnections.find(c => c.id === editForm.vcs_connection_id)?.provider}
                value={selectedVcsProject}
                onChange={(project) => {
                  setSelectedVcsProject(project);
                  setEditForm(prev => ({ ...prev, vcs_repository: '', vcs_repository_id: '', vcs_branch: '', playbook_path: '' }));
                }}
              />
            )}

            {/* Repository Selector */}
            {manualRepository && (
              <ManualVcsRepository connection={manualRepository} repository={editForm.vcs_repository} branch={editForm.vcs_branch}
                onRepositoryChange={value => setEditForm({ ...editForm, vcs_repository: value, vcs_repository_id: '', vcs_branch: '', playbook_path: '' })}
                onBranchChange={value => setEditForm({ ...editForm, vcs_branch: value, playbook_path: '' })} />
            )}
            {repositoriesEnabled && (loadingRepos || reposError || loadedRepos) && (
              <div className="space-y-2">
                <Label htmlFor="playbookdetail-repository">Repository *</Label>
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
                      const conn = vcsConnections.find(c => c.id === editForm.vcs_connection_id);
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
                    value={browseRepository}
                    onValueChange={(value) => {
                      const repositoryId = repositories.find(repo => repo.full_name === value)?.id ?? '';
                      const sameRepository = editForm.vcs_connection_id === playbook.vcs_connection_id
                        && (matchesRepositoryName(selectedConnection?.provider, value, playbook.vcs_repository)
                          || matchesRepositoryName(selectedConnection?.provider, value, playbook.vcs_repository_current));
                      setEditForm({
                        ...editForm,
                        vcs_repository: value,
                        vcs_repository_id: repositoryId,
                        vcs_branch: sameRepository ? playbook.vcs_branch ?? '' : '',
                        playbook_path: sameRepository ? playbook.playbook_path ?? '' : '',
                      });
                    }}
                    open={repositorySelectOpen}
                    onOpenChange={openRepositorySelect}
                  >
                    <SelectTrigger id="playbookdetail-repository">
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
                                {getVcsProviderIcon(vcsConnections.find(c => c.id === editForm.vcs_connection_id)?.provider ?? '', 'h-4 w-4')}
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
            {editForm.vcs_repository && !manualRepository && (
              <div className="space-y-2">
                <Label htmlFor="playbookdetail-branch">Branch *</Label>
                {loadingBranches ? (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Loading branches...
                  </div>
                ) : branchesError ? (
                  <p role="alert" className="text-sm text-destructive">{branchesError.message}</p>
                ) : (
                  <Select
                    value={editForm.vcs_branch}
                    onValueChange={(value) => setEditForm({ ...editForm, vcs_branch: value, playbook_path: '' })}
                  >
                    <SelectTrigger id="playbookdetail-branch">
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
            {editForm.vcs_connection_id && editForm.vcs_repository && editForm.vcs_branch && (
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
                    value={editForm.playbook_path}
                    onValueChange={(value) => setEditForm({ ...editForm, playbook_path: value })}
                    open={playbookPathSelectOpen}
                    onOpenChange={openPlaybookPathSelect}
                  >
                    <SelectTrigger id="playbook_path">
                      <SelectValue placeholder="Select a playbook file" />
                    </SelectTrigger>
                    <SelectContent className="max-h-[min(300px,var(--radix-select-content-available-height,300px))]">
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
                        {playbookPathOptions
                          .filter((file) =>
                            file.toLowerCase().includes(playbookPathSearch.toLowerCase())
                          )
                          .map((file) => (
                            <SelectItem key={file} value={file}>
                              {file}
                            </SelectItem>
                          ))}
                        {playbookPathOptions.filter((file) =>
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
                    value={editForm.playbook_path}
                    onChange={(e) => setEditForm({ ...editForm, playbook_path: e.target.value })}
                    placeholder="site.yml"
                  />
                )}
                {playbookFiles.length > 0 && (
                  <FieldHint size="sm">
                    Select a playbook file from the repository ({playbookFiles.length} found)
                  </FieldHint>
                )}
              </div>
            )}

            {editForm.vcs_connection_id && editForm.vcs_repository && (
              <PlaybookSourceModeFields
                value={{ source_mode: editForm.source_mode, update_cache_timeout: editForm.update_cache_timeout }}
                onChange={(source) => setEditForm({ ...editForm, ...source })}
              />
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={closeEditDialog}>
              Cancel
            </Button>
            <GradientButton ramp="app" className="w-auto px-4 py-2" onClick={() => { void handleUpdate(); }} disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              Save Changes
            </GradientButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={(open) => { setDeleteDialogOpen(open); if (!open) setForceDeleteDetail(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{forceDeleteDetail ? 'Playbook Is Still in Use' : 'Delete Playbook'}</DialogTitle>
            <DialogDescription>
              {forceDeleteDetail ? (
                <>{forceDeleteDetail}</>
              ) : (
                <>
                  Are you sure you want to delete "{playbook.name}"? This action cannot be undone.
                  Jobs that ran this playbook keep their history. A job template that uses it,
                  or a job using it that has not finished, blocks the delete.
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          {forceDeleteDetail && canManageAnsible && (
            <div className="rounded-md border border-red-500/20 bg-red-500/5 p-3 text-sm text-muted-foreground">
              Force delete removes the playbook <span className="font-medium text-foreground">and everything built on it</span>:
              its job templates (with their jobs, schedules, and notification attachments),
              schedules that target it directly, and any workflow steps that run those templates.
              Jobs using it that have not finished are canceled. Jobs that ran the playbook
              without one of those templates keep their history. This cannot be undone.
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => { setDeleteDialogOpen(false); setForceDeleteDetail(null); }}>
              Cancel
            </Button>
            {forceDeleteDetail && canManageAnsible && (
              <Button variant="destructive" onClick={() => { void handleDelete(true); }} disabled={deleting}>
                {deleting && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                Force Delete Everything
              </Button>
            )}
            {!forceDeleteDetail && (
              <Button variant="destructive" onClick={() => { void handleDelete(); }} disabled={deleting}>
                {deleting && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                Delete Playbook
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
