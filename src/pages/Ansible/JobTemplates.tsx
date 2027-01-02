// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { useOrganization } from '@/contexts/OrganizationContext';
import { usePermissions } from '@/hooks/usePermissions';
import {
  ansibleJobTemplatesApi, 
  ansiblePlaybooksApi,
  ansibleInventoriesApi,
  ansibleCredentialsApi,
  ansibleJobsApi,
  ansibleLaunchPoolsApi,
  type AnsibleJobTemplate,
  type AnsiblePlaybook,
  type AnsibleInventory,
  type AnsibleCredential,
  type AnsibleJob,
} from '@/api/ansible';
import { agentPoolsApi, type AgentPool } from '@/api/client';
import { PlaybookSourcePicker } from '@/components/ansible/PlaybookSourcePicker';
import { credentialsForProject, defaultProjectId, resolvePlaybookSelection, type PlaybookSelection } from '@/components/ansible/playbook-selection';
import { AgentPoolSelect } from '@/components/ansible/AgentPoolSelect';
import { Switch } from '@/components/ui/switch';
import { FieldHint } from '@/components/ui/field';
import { TemplateRunModeFields, type TemplateRunMode } from '@/components/ansible/TemplateRunModeFields';
import { LaunchPromptGroup } from '@/components/ansible/LaunchPromptFields';
import { LaunchTemplateDialog } from '@/components/ansible/LaunchTemplateDialog';
import { listSupportsLaunchPrompts, listSupportsLaunchSourceMode, NO_LAUNCH_PROMPTS, promptsOnLaunch, type TemplateLaunchPrompts } from '@/components/ansible/launch-prompts';
import {
  getAnsibleJobTemplateFromJsonApi,
  getAnsiblePlaybookFromJsonApi,
  getAnsibleInventoryFromJsonApi,
  getAnsibleCredentialFromJsonApi,
  getAnsibleJobFromJsonApi,
  readLaunchPools,
} from '@/utils/ansible-jsonapi';
import { fetchAllPages } from '@/lib/pagination';
import { Pager } from '@/components/ui/pager';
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
import { ForksInputField } from '@/components/ansible/ForksInputField';
import { formatForks, parseForks } from '@/lib/ansibleForks';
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
  Ban,
  Layers,
  Plus,
  MoreVertical,
  Trash2,
  Play,
  PlayCircle,
  Eye,
  Edit,
  Loader2,
  FileText,
  Server,
  Key,
  CheckCircle,
  XCircle,
  Clock,
} from 'lucide-react';
import { toast } from '@/lib/toast';
import { StatusPill } from '@/components/ui/status-pill';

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

// Status styling for last run
function getStatusStyles(status: string) {
  switch (status) {
    case 'successful':
      return { icon: <CheckCircle className="h-3 w-3" />, className: 'text-green-600 dark:text-green-400' };
    case 'running':
      return { icon: <Loader2 className="h-3 w-3 animate-spin" />, className: 'text-blue-600 dark:text-blue-400' };
    case 'pending':
      return { icon: <Clock className="h-3 w-3" />, className: 'text-yellow-600 dark:text-yellow-400' };
    case 'failed':
    case 'error':
      return { icon: <XCircle className="h-3 w-3" />, className: 'text-red-600 dark:text-red-400' };
    case 'canceled':
      return { icon: <XCircle className="h-3 w-3" />, className: 'text-gray-600 dark:text-gray-400' };
    default:
      return { icon: null, className: 'text-muted-foreground' };
  }
}

/** What the list query holds: the organization's templates, and its jobs for the "last run". */
interface JobTemplatesListData {
  templates: AnsibleJobTemplate[];
  jobs: AnsibleJob[];
  /** Whether the API has the launch prompts, which its list says also without a template (#1118). */
  promptsSupported: boolean;
  /** Whether the API's launches take a playbook source (#725). */
  sourceModeSupported: boolean;
}

/** What the create dialog's pickers offer. */
interface JobTemplateFormData {
  playbooks: AnsiblePlaybook[];
  inventories: AnsibleInventory[];
  credentials: AnsibleCredential[];
}

// Stable fallbacks for the time before a query has data, so that memoised values derived from
// them do not change identity on every render.
const NO_TEMPLATES: AnsibleJobTemplate[] = [];
const NO_JOBS: AnsibleJob[] = [];
const NO_AGENT_POOLS: AgentPool[] = [];

/** A new template's job type, diff mode and launch prompts: AWX's defaults (#1376). */
const DEFAULT_RUN_MODE: TemplateRunMode = {
  job_type: 'run',
  diff_mode: false,
  ask_job_type_on_launch: false,
  ask_diff_mode_on_launch: false,
};

export default function JobTemplates() {
  const { orgName } = useParams<{ orgName: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { currentOrg } = useOrganization();
  const selectedOrg = orgName || currentOrg?.name || '';
  const { canManageAnsible, canManageJobTemplates, canExecuteJobs } = usePermissions(selectedOrg);

  const [searchQuery, setSearchQuery] = useState('');
  const [tplPage, setTplPage] = useState(1);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [templateToDelete, setTemplateToDelete] = useState<AnsibleJobTemplate | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [launchingIds, setLaunchingIds] = useState<string[]>([]);
  // The template whose launch dialog is open. The last one stays while the dialog closes.
  const [launchDialogOpen, setLaunchDialogOpen] = useState(false);
  const [templateToLaunch, setTemplateToLaunch] = useState<AnsibleJobTemplate | null>(null);

  // Create dialog state
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createForm, setCreateForm] = useState({
    name: '',
    description: '',
    inventory_id: '',
    credential_id: '',
    agent_pool_id: '',
    verbosity: 0,
    // '' means 0 (set by ansible.cfg, or Ansible's default of 5).
    forks: '',
    become: false,
  });
  const [playbookSelection, setPlaybookSelection] = useState<PlaybookSelection>(null);
  const [createRunMode, setCreateRunMode] = useState<TemplateRunMode>(DEFAULT_RUN_MODE);
  const [createPrompts, setCreatePrompts] = useState<TemplateLaunchPrompts>(NO_LAUNCH_PROMPTS);

  // Templates and jobs. The query returns what it fetched and the page renders from the query's
  // data: a query function that stored the lists in component state and returned nothing left
  // the cache empty, so a second mount inside the stale window (a launch, then Back) fetched
  // nothing and listed nothing (#896). The handlers below change the list through the cache for
  // the same reason.
  const listQueryKey = ['jobTemplates', selectedOrg];
  const { data: listData, isLoading: loading, isError: loadFailed } = useQuery({
    queryKey: listQueryKey,
    queryFn: async (): Promise<JobTemplatesListData> => {
      let promptsSupported = false;
      let sourceModeSupported = false;
      const templatesRes = await fetchAllPages(
        (page, pageSize) => ansibleJobTemplatesApi.listByOrganization(selectedOrg, { page, pageSize }),
        (meta) => {
          promptsSupported = listSupportsLaunchPrompts(meta);
          sourceModeSupported = listSupportsLaunchSourceMode(meta);
        },
      );
      const templates = templatesRes.items.map(getAnsibleJobTemplateFromJsonApi);
      const jobs = templates.some((template) => template.recent_runs === undefined)
        ? (await fetchAllPages((page, pageSize) => ansibleJobsApi.listByOrganization(selectedOrg, { page, pageSize }))).items
            .map(getAnsibleJobFromJsonApi)
        : [];
      return {
        templates,
        jobs,
        promptsSupported,
        sourceModeSupported,
      };
    },
    enabled: !!selectedOrg,
  });
  const templates = listData?.templates ?? NO_TEMPLATES;
  const jobs = listData?.jobs ?? NO_JOBS;

  // Map template IDs to their last job
  const lastJobByTemplate = useMemo(() => {
    const map = new Map<string, AnsibleJob>();
    // Jobs are typically returned sorted by created_at desc, so first match is latest
    for (const job of jobs) {
      if (job.job_template_id && !map.has(job.job_template_id)) {
        map.set(job.job_template_id, job);
      }
    }
    return map;
  }, [jobs]);

  // Playbooks, inventories and credentials for the create dialog, fetched when it
  // first opens. Whether the dialog is open decides when the query runs and is not part of its
  // key, so reopening the dialog reads the same entry.
  const formDataQueryKey = ['jobTemplateFormData', selectedOrg];
  const { data: formData, isError: formDataFailed, refetch: refetchFormData } = useQuery({
    queryKey: formDataQueryKey,
    queryFn: async (): Promise<JobTemplateFormData> => {
      const [playbooksRes, inventoriesRes, credentialsRes] = await Promise.all([
        fetchAllPages((page, pageSize) => ansiblePlaybooksApi.listByOrganization(selectedOrg, { page, pageSize })),
        fetchAllPages((page, pageSize) => ansibleInventoriesApi.list(selectedOrg, { page, pageSize })),
        fetchAllPages((page, pageSize) => ansibleCredentialsApi.list(selectedOrg, undefined, { page, pageSize })),
      ]);
      return {
        playbooks: playbooksRes.items.map(getAnsiblePlaybookFromJsonApi),
        inventories: inventoriesRes.items.map(getAnsibleInventoryFromJsonApi),
        credentials: credentialsRes.items.map(getAnsibleCredentialFromJsonApi),
      };
    },
    enabled: createDialogOpen && !!selectedOrg,
  });
  // Looked up again each time the dialog opens: a repository file is registered in this project.
  const { data: defaultProject, isError: defaultProjectFailed, isFetching: defaultProjectFetching, refetch: refetchDefaultProject } = useQuery({
    queryKey: ['jobTemplateDefaultProject', selectedOrg],
    queryFn: () => defaultProjectId(selectedOrg),
    enabled: createDialogOpen && !!selectedOrg,
    staleTime: 0,
  });
  const playbooks = formData?.playbooks ?? [];
  const inventories = formData?.inventories ?? [];
  // A new template belongs to its playbook's project, since a job runs a playbook of its own project
  // only. That project decides the credentials and pools it may use, whatever the inventory's is. A
  // repository file is registered in the default project. Undefined is no playbook picked yet, and
  // null is no default project to register the file in.
  const projectOf = (selection: PlaybookSelection) => {
    if (!selection) return undefined;
    return selection.kind === 'registered'
      ? playbooks.find((pb) => pb.id === selection.playbookId)?.project_id || undefined
      : defaultProject ?? null;
  };
  const templateProject = projectOf(playbookSelection);
  // Registering a file in the default project needs that project as it is now, not a cached one.
  const defaultProjectUnsettled = playbookSelection?.kind === 'file' && (defaultProjectFailed || defaultProjectFetching);
  const credentials = credentialsForProject(formData?.credentials ?? [], templateProject);
  // That project's launch-pools read names the project default and the pools it may use (#1376);
  // null is an API without the read, which keeps the earlier pool choices.
  const {
    data: launchPools, error: launchPoolsError, isError: launchPoolsFailed,
    isFetching: launchPoolsFetching, refetch: refetchLaunchPools,
  } = useQuery({
    queryKey: ['ansibleLaunchPools', 'project', templateProject],
    queryFn: () => readLaunchPools(() => ansibleLaunchPoolsApi.forProject(templateProject ?? '')),
    enabled: createDialogOpen && !!templateProject,
  });
  const { data: agentPools = NO_AGENT_POOLS } = useQuery<AgentPool[]>({
    queryKey: ['agentPools', selectedOrg],
    queryFn: async () => (await agentPoolsApi.list(selectedOrg).catch(() => ({ data: [] as AgentPool[] }))).data || [],
    enabled: createDialogOpen && !!selectedOrg && launchPools === null,
  });
  const launchPoolsUnsettled = !!templateProject && launchPools === undefined;
  // The API has template job types when a template read carries one, or its launch-pools read
  // answered; against an older API the dialog sends none of them.
  const jobTypesSupported = templates.some((tpl) => tpl.job_type !== undefined) || !!launchPools;
  const promptsSupported = listData?.promptsSupported ?? false;

  // A launch adds a job, which the list shows as the template's last run and the template's own
  // page (JobTemplateDetail, keyed ['jobTemplateDetail', templateId, orgName]) lists under
  // "Recent Jobs". Both are marked out of date; the list refetches at once while it is mounted,
  // and the returned promise settles when it has.
  const invalidateAfterLaunch = (templateId: string) => {
    void queryClient.invalidateQueries({ queryKey: ['jobTemplateDetail', templateId] });
    return queryClient.invalidateQueries({ queryKey: listQueryKey });
  };

  // Filter templates
  const filteredTemplates = templates.filter((tpl) =>
    tpl.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    tpl.description?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const TPL_PAGE_SIZE = 12;
  const tplTotalPages = Math.max(1, Math.ceil(filteredTemplates.length / TPL_PAGE_SIZE));
  const currentTplPage = Math.min(tplPage, tplTotalPages);
  const paginatedTemplates = filteredTemplates.slice(
    (currentTplPage - 1) * TPL_PAGE_SIZE,
    currentTplPage * TPL_PAGE_SIZE,
  );

  // A credential picked for one project is cleared, and said so, when the playbook moves the
  // template to a project that may not use it.
  const handlePlaybookChange = (selection: PlaybookSelection) => {
    setPlaybookSelection(selection);
    const usable = credentialsForProject(formData?.credentials ?? [], projectOf(selection));
    if (createForm.credential_id && !usable.some((c) => c.id === createForm.credential_id)) {
      setCreateForm({ ...createForm, credential_id: '' });
      toast.info("The credential was cleared: it belongs to another project than the playbook's");
    }
  };

  const handleCreate = async () => {
    if (launchPoolsUnsettled) return;
    if (!createForm.name.trim()) {
      toast.error('Name is required');
      return;
    }
    if (!playbookSelection) {
      toast.error('Playbook is required');
      return;
    }
    if (!createForm.inventory_id) {
      toast.error('Inventory is required');
      return;
    }
    const parsedForks = parseForks(createForm.forks);
    if (parsedForks.error) {
      toast.error(parsedForks.error);
      return;
    }

    setCreating(true);
    try {
      // A draft kept while the dialog was closed can hold a credential its project may no longer use.
      // The credentials are read again before that is decided; the form shows a read that failed.
      if (createForm.credential_id && !credentials.some((c) => c.id === createForm.credential_id)) {
        const refreshed = await refetchFormData();
        if (refreshed.isError) return;
        const usable = credentialsForProject(refreshed.data?.credentials ?? [], templateProject);
        if (!usable.some((c) => c.id === createForm.credential_id)) {
          setCreateForm({ ...createForm, credential_id: '' });
          toast.error('The credential was cleared: the template\'s project cannot use it. Pick another, or create the template without one.');
          return;
        }
      }
      // A repository-file selection registers the playbook now (find-or-create).
      const { playbookId, projectId } = await resolvePlaybookSelection(selectedOrg, playbookSelection, templateProject ?? undefined);
      const res = await ansibleJobTemplatesApi.create(selectedOrg, {
        name: createForm.name,
        // The credentials and pools the dialog offered are that project's, so the template is created there.
        project_id: projectId,
        description: createForm.description || undefined,
        playbook_id: playbookId,
        inventory_id: createForm.inventory_id,
        credential_ids: createForm.credential_id ? [createForm.credential_id] : undefined,
        agent_pool_id: createForm.agent_pool_id || undefined,
        verbosity: createForm.verbosity,
        forks: parsedForks.forks,
        become: createForm.become,
        ...(jobTypesSupported ? createRunMode : {}),
        ...(promptsSupported ? createPrompts : {}),
      });
      const newTemplate = getAnsibleJobTemplateFromJsonApi(res.data);
      queryClient.setQueryData<JobTemplatesListData>(listQueryKey, (old) =>
        old ? { ...old, templates: [...old.templates, newTemplate] } : old);
      // Saving a repository file registers it as a playbook, so the pickers' options may have
      // grown and are fetched again.
      void queryClient.invalidateQueries({ queryKey: formDataQueryKey });
      // The Playbooks page lists that playbook too.
      void queryClient.invalidateQueries({ queryKey: ['playbooks', selectedOrg] });
      setCreateDialogOpen(false);
      setCreateForm({
        name: '',
        description: '',
        inventory_id: '',
        credential_id: '',
        agent_pool_id: '',
        verbosity: 0,
        forks: '',
        become: false,
      });
      setPlaybookSelection(null);
      setCreateRunMode(DEFAULT_RUN_MODE);
      setCreatePrompts(NO_LAUNCH_PROMPTS);
      toast.success('Job template created successfully');
    } catch (err: unknown) {
      console.error('Failed to create job template:', err);
      const message = err instanceof Error ? err instanceof Error ? err.message : 'Unknown error' : 'Failed to create job template';
      toast.error(message);
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async () => {
    if (!templateToDelete) return;

    setDeleting(true);
    try {
      await ansibleJobTemplatesApi.delete(templateToDelete.id);
      const deletedId = templateToDelete.id;
      queryClient.setQueryData<JobTemplatesListData>(listQueryKey, (old) =>
        old ? { ...old, templates: old.templates.filter((tpl) => tpl.id !== deletedId) } : old);
      setDeleteDialogOpen(false);
      setTemplateToDelete(null);
      toast.success('Job template deleted successfully');
    } catch (err: unknown) {
      console.error('Failed to delete job template:', err);
      const errorMessage = err instanceof Error ? err instanceof Error ? err.message : 'Unknown error' : 'Failed to delete job template';
      toast.error(errorMessage);
    } finally {
      setDeleting(false);
    }
  };

  const handleToggleEnabled = async (template: AnsibleJobTemplate) => {
    try {
      const res = await ansibleJobTemplatesApi.update(template.id, { enabled: !template.enabled });
      const updated = getAnsibleJobTemplateFromJsonApi(res.data);
      queryClient.setQueryData<JobTemplatesListData>(listQueryKey, (old) =>
        old ? { ...old, templates: old.templates.map((tpl) => (tpl.id === template.id ? updated : tpl)) } : old);
      // The template's own page shows the same switch.
      void queryClient.invalidateQueries({ queryKey: ['jobTemplateDetail', template.id] });
      toast.success(`Template ${updated.enabled ? 'enabled' : 'disabled'}`);
    } catch (err: unknown) {
      console.error('Failed to toggle template:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to update template');
    }
  };

  // The job a launch started: said, shown in the list and opened.
  const showLaunchedJob = (template: AnsibleJobTemplate, job: AnsibleJob) => {
    toast.success('Job launched successfully');
    // Not awaited: the move to the job page does not wait for the list. The refetch carries
    // on after this page is gone, so the Back button returns to a list that has the new job.
    void invalidateAfterLaunch(template.id);
    void Promise.resolve(navigate(`/app/${selectedOrg}/ansible/jobs/${job.id}`));
  };

  // Launch and navigate to the job, through the dialog when the template prompts for a value
  const handleLaunch = async (template: AnsibleJobTemplate) => {
    if (launchingIds.includes(template.id)) return;
    if (promptsOnLaunch(template)) {
      setTemplateToLaunch(template);
      setLaunchDialogOpen(true);
      return;
    }
    setLaunchingIds((ids) => [...ids, template.id]);
    try {
      const response = await ansibleJobTemplatesApi.launch(template.id);
      showLaunchedJob(template, getAnsibleJobFromJsonApi(response.data));
    } catch (err: unknown) {
      console.error('Failed to launch job:', err);
      const errorMessage = err instanceof Error ? err.message : 'Failed to launch job';
      toast.error(errorMessage);
    } finally {
      setLaunchingIds((ids) => ids.filter((id) => id !== template.id));
    }
  };

  // Launch in background (no navigation), always with the template's own values
  const handleBackgroundLaunch = async (template: AnsibleJobTemplate) => {
    if (launchingIds.includes(template.id)) return;
    setLaunchingIds((ids) => [...ids, template.id]);
    try {
      await ansibleJobTemplatesApi.launch(template.id);
      toast.success('Job launched in background');
      // Refresh the list to show the new job as the template's last run
      await invalidateAfterLaunch(template.id);
    } catch (err: unknown) {
      console.error('Failed to launch job:', err);
      const errorMessage = err instanceof Error ? err.message : 'Failed to launch job';
      toast.error(errorMessage);
    } finally {
      setLaunchingIds((ids) => ids.filter((id) => id !== template.id));
    }
  };

  // Defined once and handed to both the header and the empty-state card: the header does not
  // render it while there is nothing to list, so the action never appears twice.
  const createAction = canManageAnsible ? (
    <GradientButton
      ramp="app"
      onClick={() => setCreateDialogOpen(true)}
      className="w-auto px-4 py-2"
    >
      <Plus className="h-4 w-4 mr-2" />
      New Job Template
    </GradientButton>
  ) : undefined;
  const listState = loading
    ? 'loading'
    : loadFailed
      ? 'error'
      : templates.length === 0 && searchQuery === ''
        ? 'empty'
        : 'ready';
  const header = (
    <PageHeader
      icon={Layers}
      title="Job Templates"
      subtitle={`Manage reusable Ansible job configurations for ${selectedOrg}`}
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

      {/* Search */}
      <div className="flex items-center gap-4">
        <SearchField
          className="flex-1 max-w-md"
          placeholder="Search job templates..."
          aria-label="Search job templates"
          value={searchQuery}
          onChange={(e) => { setSearchQuery(e.target.value); setTplPage(1); }}
        />
      </div>

      {/* Templates List */}
      {filteredTemplates.length === 0 ? (
        <PageEmptyState
          icon={Layers}
          title="No job templates found"
          description={searchQuery
            ? 'No job templates match your search criteria.'
            : 'No job templates have been created yet. Create your first job template to get started.'}
          action={loadFailed ? undefined : createAction}
          filtered={searchQuery !== ''}
          onClearFilters={() => { setSearchQuery(''); setTplPage(1); }}
        />
      ) : (
        <>
        <div className="grid gap-4 grid-cols-1">
          {paginatedTemplates.map((template) => (
            <Surface
              variant="card"
              interactive="border"
              key={template.id}
              className="relative cursor-pointer"
            >
              <CardHeader className="pb-3">
                {/* On a phone the name has its own row, above Launch and the actions menu. */}
                <div className="flex items-start justify-between max-sm:flex-wrap max-sm:justify-end max-sm:gap-2">
                  <div className="flex items-start gap-3 min-w-0 flex-1 max-sm:basis-full">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-purple-500/10">
                      <Layers className="h-5 w-5 text-purple-500" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <CardTitle className="text-lg truncate flex items-center gap-2">
                        <Link
                          to={`/app/${selectedOrg}/ansible/job-templates/${template.id}`}
                          className="truncate after:absolute after:inset-0 hover:underline focus-visible:outline-hidden focus-visible:after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
                        >
                          {template.name}
                        </Link>
                        {!template.enabled && (
                          <Badge variant="outline" className="text-muted-foreground border-dashed shrink-0">Disabled</Badge>
                        )}
                      </CardTitle>
                      {template.description && (
                        <CardDescription className="line-clamp-2 mt-1">
                          {template.description}
                        </CardDescription>
                      )}
                    </div>
                  </div>
                  <div className="relative z-10 flex items-center gap-2 shrink-0">
                    {canExecuteJobs && (
                      <GradientButton
                        ramp="app"
                        emphasis="secondary"
                        size="sm"
                        onClick={() => { void handleLaunch(template); }}
                        disabled={launchingIds.includes(template.id) || !template.enabled}
                        title={!template.enabled ? 'This template is disabled' : undefined}
                        className="w-auto px-3 py-1"
                      >
                        {launchingIds.includes(template.id) ? (
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        ) : (
                          <Play className="h-4 w-4 mr-2" />
                        )}
                        Launch
                      </GradientButton>
                    )}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" aria-label="Job template actions">
                          <MoreVertical className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem asChild>
                          <Link to={`/app/${selectedOrg}/ansible/job-templates/${template.id}`}>
                            <Eye className="h-4 w-4 mr-2" />
                            View Details
                          </Link>
                        </DropdownMenuItem>
                        {canManageJobTemplates && (
                          <DropdownMenuItem asChild>
                            <Link to={`/app/${selectedOrg}/ansible/job-templates/${template.id}?edit=true`} onClick={(e) => e.stopPropagation()}>
                              <Edit className="h-4 w-4 mr-2" />
                              Edit
                            </Link>
                          </DropdownMenuItem>
                        )}
                        {canExecuteJobs && (
                          <DropdownMenuItem
                            onClick={() => { void handleBackgroundLaunch(template); }}
                            disabled={launchingIds.includes(template.id) || !template.enabled}
                          >
                            <PlayCircle className="h-4 w-4 mr-2" />
                            Background Launch
                          </DropdownMenuItem>
                        )}
                        {canManageJobTemplates && (
                          <DropdownMenuItem onClick={() => { void handleToggleEnabled(template); }}>
                            {template.enabled ? (
                              <><Ban className="h-4 w-4 mr-2" />Disable</>
                            ) : (
                              <><CheckCircle className="h-4 w-4 mr-2" />Enable</>
                            )}
                          </DropdownMenuItem>
                        )}
                        {canManageJobTemplates && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              className="text-destructive focus:text-destructive"
                              onClick={() => {
                                setTemplateToDelete(template);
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
                </div>
              </CardHeader>
              <CardContent>
                <div className="flex flex-wrap items-center gap-4 text-sm">
                  {/* Playbook */}
                  {template.playbook_id && (
                    <span className="text-muted-foreground flex items-center gap-1">
                      <FileText className="h-3.5 w-3.5" />
                      Playbook: {template.playbook_id.slice(0, 8)}...
                    </span>
                  )}

                  {/* Inventory */}
                  {template.inventory_id && (
                    <span className="text-muted-foreground flex items-center gap-1">
                      <Server className="h-3.5 w-3.5" />
                      Inventory
                    </span>
                  )}

                  {/* Credentials */}
                  {template.credential_ids && template.credential_ids.length > 0 && (
                    <span className="text-muted-foreground flex items-center gap-1">
                      <Key className="h-3.5 w-3.5" />
                      {template.credential_ids.length === 1
                        ? 'Credential'
                        : `${template.credential_ids.length} credentials`}
                    </span>
                  )}

                  {/* Verbosity */}
                  <Badge variant="outline" className="gap-1">
                    Verbosity: {template.verbosity || 0}
                  </Badge>

                  {/* Forks */}
                  <Badge variant="secondary" className="gap-1">
                    Forks: {formatForks(template.forks)}
                  </Badge>

                  {/* Become */}
                  {template.become && (
                    <StatusPill tone="warn">Privilege Escalation</StatusPill>
                  )}

                  {/* Limit */}
                  {template.limit && (
                    <Badge variant="outline" className="gap-1">
                      Limit: {template.limit}
                    </Badge>
                  )}

                  {/* Tags */}
                  {template.tags && (
                    <Badge variant="outline" className="gap-1">
                      Tags: {template.tags}
                    </Badge>
                  )}

                  {/* Last Run - right aligned */}
                  <div className="ml-auto flex items-center gap-3">
                    {(() => {
                      if (template.recent_runs === null) {
                        return <span className="text-muted-foreground text-sm">Run history unavailable</span>;
                      }
                      const run = template.recent_runs === undefined
                        ? lastJobByTemplate.get(template.id)
                        : template.recent_runs[0];
                      if (!run) return <span className="text-muted-foreground text-sm">Never run</span>;
                      const { icon, className } = getStatusStyles(run.status);
                      return (
                        <Link
                          to={`/app/${selectedOrg}/ansible/jobs/${('failed_job_id' in run && run.failed_job_id) || run.id}`}
                          className="touch-target relative z-10 flex items-center gap-1.5 text-sm hover:underline"
                        >
                          <span className={className}>{icon}</span>
                          <span className={`capitalize ${className}`}>{run.status}</span>
                          <span className="text-muted-foreground">{formatRelativeTime(run.created_at)}</span>
                        </Link>
                      );
                    })()}
                  </div>
                </div>
              </CardContent>
            </Surface>
          ))}
        </div>
        <Pager page={currentTplPage} totalPages={tplTotalPages} onPageChange={setTplPage} />
        </>
      )}

      {/* Create Job Template Dialog */}
      <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Create Job Template</DialogTitle>
            <DialogDescription>
              Create a reusable job template. Select a playbook, inventory, and optional credentials.
            </DialogDescription>
          </DialogHeader>
          <fieldset disabled={creating} className="min-w-0 space-y-4 py-4">
            {(formDataFailed || defaultProjectFailed) && (
              <div role="alert" className="flex items-center justify-between gap-4 text-sm text-destructive">
                <span>
                  {formDataFailed
                    ? 'The playbooks, inventories and credentials could not be loaded.'
                    : 'The default project could not be loaded, so a repository file cannot be used yet.'}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (formDataFailed) void refetchFormData();
                    if (defaultProjectFailed) void refetchDefaultProject();
                  }}
                >
                  Try again
                </Button>
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="template_name">Name *</Label>
              <Input
                id="template_name"
                value={createForm.name}
                onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                placeholder="My Job Template"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="template_description">Description</Label>
              <Textarea
                id="template_description"
                value={createForm.description}
                onChange={(e) => setCreateForm({ ...createForm, description: e.target.value })}
                placeholder="Optional description"
                rows={2}
              />
            </div>
            <PlaybookSourcePicker
              key={String(createDialogOpen)}
              organizationName={selectedOrg}
              projectId={defaultProject}
              playbooks={playbooks}
              value={playbookSelection}
              onChange={handlePlaybookChange}
              disabled={creating}
            />
            <div className="space-y-2">
              <Label htmlFor="inventory_id">Inventory *</Label>
              <Select
                value={createForm.inventory_id}
                onValueChange={(value) => setCreateForm({ ...createForm, inventory_id: value })}
              >
                <SelectTrigger id="inventory_id">
                  <SelectValue placeholder="Select an inventory" />
                </SelectTrigger>
                <SelectContent emptyMessage="No inventories available">
                  {inventories.map((inv) => (
                    <SelectItem key={inv.id} value={inv.id}>{inv.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="credential_id">Credential (Optional)</Label>
              <Select
                value={createForm.credential_id || '__none__'}
                onValueChange={(value) => setCreateForm({ ...createForm, credential_id: value === '__none__' ? '' : value })}
              >
                <SelectTrigger id="credential_id">
                  <SelectValue placeholder="Select a credential (optional)" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">None</SelectItem>
                  {credentials.map((cred) => (
                    <SelectItem key={cred.id} value={cred.id}>
                      {cred.credential_type_name ? `${cred.name} (${cred.credential_type_name})` : cred.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {templateProject && (
              <AgentPoolSelect
                id="agent_pool_id"
                agentPools={agentPools}
                launchPools={launchPools}
                launchPoolsError={launchPoolsError?.message}
                retryLaunchPools={launchPoolsFailed && !launchPoolsFetching ? () => { void refetchLaunchPools(); } : undefined}
                value={createForm.agent_pool_id}
                onChange={(agentPoolId) => { setCreateForm({ ...createForm, agent_pool_id: agentPoolId }); }}
              />
            )}
            <div className="flex items-center justify-between rounded-md border p-3">
              <div className="min-w-0">
                <Label htmlFor="create_become">Privilege escalation (become)</Label>
                <FieldHint size="sm">Runs tasks as root, or as the become user that the credential or the playbook names.</FieldHint>
              </div>
              <Switch
                id="create_become"
                checked={createForm.become}
                onCheckedChange={(checked) => { setCreateForm({ ...createForm, become: checked }); }}
              />
            </div>
            {jobTypesSupported && (
              <TemplateRunModeFields idPrefix="create" value={createRunMode} onChange={setCreateRunMode} />
            )}
            {promptsSupported && (
              <LaunchPromptGroup
                idPrefix="create"
                value={createPrompts}
                onChange={setCreatePrompts}
                fields={[
                  'ask_variables_on_launch', 'ask_limit_on_launch', 'ask_tags_on_launch', 'ask_skip_tags_on_launch',
                  ...(listData?.sourceModeSupported ? ['ask_source_mode_on_launch' as const] : []),
                ]}
              />
            )}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="verbosity">Verbosity</Label>
                <Select
                  value={String(createForm.verbosity)}
                  onValueChange={(value) => setCreateForm({ ...createForm, verbosity: parseInt(value) })}
                >
                  <SelectTrigger id="verbosity">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="0">0 (Normal)</SelectItem>
                    <SelectItem value="1">1 (-v)</SelectItem>
                    <SelectItem value="2">2 (-vv)</SelectItem>
                    <SelectItem value="3">3 (-vvv)</SelectItem>
                    <SelectItem value="4">4 (-vvvv)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <ForksInputField
                id="forks"
                value={createForm.forks}
                onChange={(value) => setCreateForm({ ...createForm, forks: value })}
              />
            </div>
          </fieldset>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateDialogOpen(false)}>
              Cancel
            </Button>
            <GradientButton ramp="app" onClick={() => { void handleCreate(); }} disabled={creating || !formData || defaultProjectUnsettled || launchPoolsUnsettled} className="w-auto px-4 py-2">
              {creating && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              Create Template
            </GradientButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {templateToLaunch && (
        <LaunchTemplateDialog
          template={templateToLaunch}
          jobTypesSupported={templateToLaunch.job_type !== undefined}
          open={launchDialogOpen}
          onOpenChange={setLaunchDialogOpen}
          onLaunched={(job) => {
            setLaunchDialogOpen(false);
            showLaunchedJob(templateToLaunch, job);
          }}
        />
      )}

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Job Template</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete "{templateToDelete?.name}"? This action
              cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setDeleteDialogOpen(false);
                setTemplateToDelete(null);
              }}
            >
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => { void handleDelete(); }} disabled={deleting}>
              {deleting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
