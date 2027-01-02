// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// eslint-disable-next-line no-restricted-imports -- legitimate dependency-based effect
import { useEffect, useMemo, useState } from 'react';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useNavigate, Link, useSearchParams } from 'react-router-dom';
import { textScale } from '@/lib/controlStyles';
import { AnsibleValueHint } from '@/components/variables/AnsibleValueHint';
import { 
  ansibleJobTemplatesApi,
  ansibleJobsApi,
  ansiblePlaybooksApi,
  ansibleInventoriesApi,
  ansibleHostsApi,
  ansibleSchedulesApi,
  ansibleLaunchPoolsApi,
  type AnsibleTemplateJobType,
  type AnsibleJob,
} from '@/api/ansible';
import {
  variableSetsApi,
  agentPoolsApi,
  type AgentPool,
} from '@/api/client';
import {
  getAnsibleJobTemplateFromJsonApi,
  getAnsibleJobFromJsonApi,
  getAnsiblePlaybookFromJsonApi,
  getAnsibleInventoryFromJsonApi,
  getAnsibleScheduleFromJsonApi,
  readLaunchPools,
} from '@/utils/ansible-jsonapi';
import { useAuth } from '@/contexts/AuthContext';
import { RecentJobsTable } from '@/components/ansible/RecentJobsTable';
import { useTemplateAccess, useTemplateCredentials, useTemplateNotifications } from '@/components/ansible/templateQueries';
import { IdentityCard } from '@/components/ansible/job-template-detail/IdentityCard';
import { InventoryLaunchError } from '@/components/ansible/job-template-detail/InventoryLaunchError';
import { TemplateBanner } from '@/components/ansible/job-template-detail/TemplateBanner';
import { TemplateTiles } from '@/components/ansible/job-template-detail/TemplateTiles';
import { SchedulesSection, SettingsSection } from '@/components/ansible/job-template-detail/sections';
import { VariablesSection } from '@/components/ansible/job-template-detail/VariablesSection';
import { effectiveVariablesKey } from '@/components/ansible/job-template-detail/queries';
import {
  formatTimeout,
  inheritedFrom,
  verbosityText,
  launchRuns,
  newestJobs,
  newestRunFailed,
  nextRun,
  templateBanner,
  templateRuns,
} from '@/components/ansible/job-template-detail/model';
import { LatestFailureNotice } from '@/components/ansible/playbook-detail/LatestFailureNotice';
import { useFailureDismissal } from '@/components/ansible/playbook-detail/failureDismissal';
import { formatDate, latestFailedJob, outcomeOf, updateAtStart } from '@/components/ansible/playbook-detail/model';
import { foot } from '@/components/ansible/playbook-detail/tableStyle';
import { SectionSelectorBar, SectionSelectorTrigger } from '@/components/layout/SectionSelectorBar';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { fetchAllPages } from '@/lib/pagination';
import { usePermissions } from '@/hooks/usePermissions';
import { TemplateCredentialsCard } from '@/components/ansible/TemplateCredentialsCard';
import { TemplateNotificationsCard } from '@/components/ansible/TemplateNotificationsCard';
import { TemplateAccessCard } from '@/components/ansible/TemplateAccessCard';
import { PlaybookSourcePicker } from '@/components/ansible/PlaybookSourcePicker';
import { resolvePlaybookSelection, type PlaybookSelection } from '@/components/ansible/playbook-selection';
import { AgentPoolSelect } from '@/components/ansible/AgentPoolSelect';
import { TemplateRunModeFields, type TemplateRunMode } from '@/components/ansible/TemplateRunModeFields';
import { LaunchPromptCheckbox, LaunchPromptGroup } from '@/components/ansible/LaunchPromptFields';
import { LaunchTemplateDialog } from '@/components/ansible/LaunchTemplateDialog';
import { hasLaunchPrompts, launchPromptsOf, NO_LAUNCH_PROMPTS, type TemplateLaunchPrompts } from '@/components/ansible/launch-prompts';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { ReadError } from '@/components/layout/ReadError';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Input } from '@/components/ui/input';
import { SensitiveValueInput } from '@/components/variables/SensitiveValueInput';
import {
  Card,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Field, FieldError, FieldHint } from '@/components/ui/field';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { Checkbox } from '@/components/ui/checkbox';
import {
  ArrowLeft,
  Layers,
  Loader2,
  Edit,
  Trash2,
  Play,
  Plus,
  ArrowRight,
  Bell,
  Braces,
  CalendarClock,
  CircleX,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { dangerGhostIcon } from '@/lib/surfaces';
import { effectiveSettingsApi } from '@/api/runPlacement';
import { IdentityBindingSelect, InheritedHint, RunImageSelect } from '@/components/settings/RunPlacementFields';
import { useIdentityBindingOptions, useRunImages } from '@/hooks/useRunPlacement';
import { bindingLabel, formatSeconds, runImageLabel } from '@/lib/runPlacement';
import { attributeRefusal } from '@/lib/attributeRefusal';
import { ForksInputField } from '@/components/ansible/ForksInputField';
import { formatForks, forksText, parseForks } from '@/lib/ansibleForks';
import { TIMEOUT_HINT, minutesText, parseTimeoutMinutes } from '@/lib/runTimeout';






// Type for template variables returned by the API
interface TemplateVariable {
  id: string;
  job_template_id: string;
  key: string;
  value: string;
  description?: string;
  category?: string;
  hcl?: boolean;
  encrypted: boolean;
  sensitive: boolean;
  created_at: string;
  updated_at: string;
}

/** The page's sections, in the section bar's order. */
type TemplateSection = 'jobs' | 'settings' | 'variables' | 'schedules' | 'notifications' | 'access';

// A stable empty pool list for the time before the read has data.
const NO_AGENT_POOLS: AgentPool[] = [];

const EMPTY_EDIT_FORM = {
  name: '',
  description: '',
  limit: '',
  tags: '',
  skip_tags: '',
  verbosity: 0,
  // '' means 0 (set by ansible.cfg, or Ansible's default of 5).
  forks: '',
  inventory_id: '',
  agent_pool_id: '',
  enabled: true,
  // Minutes as entered, like the project's and the organization's; '' inherits.
  timeout_minutes: '',
  // '' inherits from the project, the organization or the platform (#933, D0).
  run_image_id: '',
  identity_binding_id: '',
  become: false,
  allow_simultaneous: false,
  retention_days: '', // '' = inherit org setting
  job_slice_count: 1,
  allow_callbacks: false,
  launch_on_webhook: false,
  launch_on_inventory_change: false,
};

/** The values the edit dialog saves, as the API takes them. */
function templateEdit(form: typeof EMPTY_EDIT_FORM, runMode: TemplateRunMode, prompts: TemplateLaunchPrompts, supportsInventoryTrigger: boolean) {
  const { forks, timeout_minutes, retention_days, launch_on_inventory_change, ...values } = form;
  return {
    ...values,
    ...(supportsInventoryTrigger ? { launch_on_inventory_change } : {}),
    forks: parseForks(forks).forks ?? 0,
    timeout_seconds: parseTimeoutMinutes(timeout_minutes).seconds ?? 0,
    // '' = inherit org setting; the API clears the override on -1
    retention_days: retention_days === '' ? -1 : Number(retention_days),
    // Credentials are managed by the Credentials card (the set is the source
    // of truth), so the edit dialog deliberately leaves them untouched.
    ...runMode,
    ...prompts,
  };
}

type TemplateEdit = ReturnType<typeof templateEdit> & { playbook_id: string };

export default function JobTemplateDetail() {
  const { orgName, templateId } = useParams<{ orgName: string; templateId: string }>();
  return <JobTemplatePage key={`${orgName}/${templateId}`} orgName={orgName} templateId={templateId} />;
}

function JobTemplatePage({ orgName, templateId }: { orgName?: string; templateId?: string }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // The job templates list (JobTemplates.tsx) caches the organization's templates and jobs under
  // this key and renders from it. Whatever this page changes that the list shows has to reach
  // that entry, or a client-side return to the list inside the stale window shows the old state.
  const listQueryKey = ['jobTemplates', orgName];

  const [section, setSection] = useState<TemplateSection>('jobs');
  const [attachOpen, setAttachOpen] = useState(false);
  const { canManageAnsible, canManageJobTemplates } = usePermissions(orgName || '');

  // Edit state
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editParamHandled, setEditParamHandled] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editForm, setEditForm] = useState(EMPTY_EDIT_FORM);
  // The template's job type, diff mode and launch prompts as the edit dialog sets them (#1376).
  const [editRunMode, setEditRunMode] = useState<TemplateRunMode>({
    job_type: 'run',
    diff_mode: false,
    ask_job_type_on_launch: false,
    ask_diff_mode_on_launch: false,
  });
  // Which launch values the template prompts for, as the edit dialog sets them (#1118).
  const [editPrompts, setEditPrompts] = useState<TemplateLaunchPrompts>(NO_LAUNCH_PROMPTS);
  // What the dialog held when it opened. A save sends only what differs from it, so it leaves alone
  // what someone else saved in the meantime.
  const [editOpened, setEditOpened] = useState<Partial<TemplateEdit>>({});
  const editTimeout = parseTimeoutMinutes(editForm.timeout_minutes);
  // The API's message when it refused the timeout: only it knows the operator's maximum.
  const [timeoutRefused, setTimeoutRefused] = useState<string>();
  const editTimeoutError = editTimeout.error ?? timeoutRefused;
  const editForks = parseForks(editForm.forks);
  const [forksRefused, setForksRefused] = useState<string>();
  const effectiveQuery = useQuery({
    queryKey: ['effectiveSettings', 'job-template', templateId],
    queryFn: () => effectiveSettingsApi.get('job-template', templateId!),
    enabled: !!templateId,
  });
  const { data: effective, refetch: refetchEffective } = effectiveQuery;
  const { data: runImages } = useRunImages(orgName || '');
  const { data: bindingOptions } = useIdentityBindingOptions(orgName || '');
  const [editPlaybookSelection, setEditPlaybookSelection] = useState<PlaybookSelection>(null);

  // Delete state
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Launch state
  const [launchDialogOpen, setLaunchDialogOpen] = useState(false);

  // Template Variable state
  const [createVariableDialogOpen, setCreateVariableDialogOpen] = useState(false);
  const [editingTemplateVariable, setEditingTemplateVariable] = useState<TemplateVariable | null>(null);
  const [deleteVariableDialogOpen, setDeleteVariableDialogOpen] = useState(false);
  const [variableToDelete, setVariableToDelete] = useState<TemplateVariable | null>(null);
  const [deletingVariable, setDeletingVariable] = useState(false);
  const [variableForm, setVariableForm] = useState({
    key: '',
    value: '',
    description: '',
    category: 'env' as 'terraform' | 'env',
    hcl: false,
    sensitive: false,
    encrypted: false,
  });

  const detailKey = ['jobTemplateDetail', templateId, orgName];
  const templateQuery = useQuery({
    queryKey: detailKey,
    queryFn: async () => getAnsibleJobTemplateFromJsonApi((await ansibleJobTemplatesApi.get(templateId!)).data),
    enabled: !!templateId && !!orgName,
  });
  const { data: template, isLoading: loading, refetch } = templateQuery;
  const playbookQuery = useQuery({
    queryKey: [...detailKey, 'playbook', template?.playbook_id],
    queryFn: async () => getAnsiblePlaybookFromJsonApi((await ansiblePlaybooksApi.get(template!.playbook_id)).data),
    enabled: !!template?.playbook_id,
  });
  const inventoryQuery = useQuery({
    queryKey: [...detailKey, 'inventory', template?.inventory_id],
    queryFn: async () => getAnsibleInventoryFromJsonApi((await ansibleInventoriesApi.get(template!.inventory_id)).data),
    enabled: !!template?.inventory_id,
  });
  // A null recent-runs means the caller cannot read this project's jobs.
  const mayReadJobs = !!template?.project_id && template.recent_runs !== null;
  const jobsQuery = useQuery({
    queryKey: [...detailKey, 'recent-jobs', template?.project_id],
    queryFn: async () => {
      const response = await ansibleJobsApi.listByProject(template!.project_id, { page: 1, pageSize: 10 }, { jobTemplateId: templateId! });
      return (response.data ?? []).map(getAnsibleJobFromJsonApi);
    },
    enabled: mayReadJobs,
  });
  const failedId = template?.recent_runs?.find((run) => outcomeOf(run.status) === 'failed')?.failed_job_id;
  // A sliced launch can have more jobs than the recent list holds.
  const recentFailedJob = jobsQuery.data?.find((job) => job.id === failedId);
  const failedJobQuery = useQuery({
    queryKey: [...detailKey, 'failed-job', failedId],
    queryFn: async () => getAnsibleJobFromJsonApi((await ansibleJobsApi.get(failedId!)).data),
    enabled: mayReadJobs && !!failedId && (jobsQuery.isSuccess || jobsQuery.isError) && !recentFailedJob,
  });
  const inventoriesQuery = useQuery({
    queryKey: [...detailKey, 'inventories'],
    queryFn: async () => {
      const { items } = await fetchAllPages((page, pageSize) => ansibleInventoriesApi.list(orgName!, { page, pageSize }));
      return items.map(getAnsibleInventoryFromJsonApi);
    },
    enabled: !!template,
  });
  const variableSetsQuery = useQuery({
    queryKey: [...detailKey, 'variable-sets'],
    queryFn: () => variableSetsApi.listByJobTemplate(templateId!),
    enabled: !!template,
  });
  const variableSetDetails = useQueries({
    queries: (variableSetsQuery.data ?? []).map((set) => ({
      queryKey: [...detailKey, 'variable-set', set.id],
      queryFn: () => variableSetsApi.get(orgName!, set.id),
    })),
  });
  const templateVariablesQuery = useQuery({
    queryKey: [...detailKey, 'template-variables'],
    queryFn: async (): Promise<TemplateVariable[]> => {
      const variables = await ansibleJobTemplatesApi.listVariables(templateId!);
      return Array.isArray(variables) ? variables : [];
    },
    enabled: !!template,
  });

  const playbook = playbookQuery.data ?? null;
  const inventory = inventoryQuery.data ?? null;
  const recentJobs = jobsQuery.data;
  const inventories = inventoriesQuery.data ?? [];
  const variableSets = variableSetsQuery.data?.map((set, index) => {
    const details = variableSetDetails[index].data;
    return details ?? { id: set.id, name: set.name };
  });
  // Unknown counts as possible: the API decides for an inventory the list does not hold.
  const editInventory = inventories.find((inv) => inv.id === editForm.inventory_id)
    ?? (inventory?.id === editForm.inventory_id ? inventory : undefined);
  const editInventoryNotVcs = editInventory !== undefined && editInventory.type !== 'vcs';

  // The pools a launch in the template's project may use (#1376): the edit dialog's pool choices
  // and the names the identity card shows, readable without pool management. Null is an API
  // without the read, which keeps the earlier pool choices.
  const {
    data: launchPools, error: launchPoolsError, isError: launchPoolsFailed,
    isFetching: launchPoolsFetching, refetch: refetchLaunchPools,
  } = useQuery({
    queryKey: ['ansibleLaunchPools', 'project', template?.project_id],
    queryFn: () => readLaunchPools(() => ansibleLaunchPoolsApi.forProject(template!.project_id)),
    enabled: !!template?.project_id,
  });
  // The organization's agent pools, which only a pool manager may list, are read only against an
  // API without the launch-pools read: for the edit dialog's choices and the pool names.
  const agentPoolsQuery = useQuery<AgentPool[]>({
    queryKey: ['agentPools', orgName],
    queryFn: async () => (await agentPoolsApi.list(orgName!)).data || [],
    enabled: !!orgName && launchPools === null,
  });
  // The API has template job types when the template read carries one, or the launch-pools read
  // answered. Against an older API the page shows and sends none of them.
  const agentPools = agentPoolsQuery.data ?? NO_AGENT_POOLS;
  const jobTypesSupported = template?.job_type !== undefined || !!launchPools;
  const promptsSupported = !!template && hasLaunchPrompts(template);
  const templateJobType: AnsibleTemplateJobType = template?.job_type ?? 'run';
  // The identity card's reads: the effective pool's name, the inventory's host count (the hosts
  // list's total), and the attached credentials.
  const poolNames = useMemo(
    () => new Map((launchPools === null ? agentPools : launchPools?.pools ?? []).map((p) => [p.id, p.name])),
    [launchPools, agentPools],
  );
  const inventoryId = template?.inventory_id;
  const hostCountQuery = useQuery({
    queryKey: ['inventoryHostCount', inventoryId],
    queryFn: async () => {
      const res = await ansibleHostsApi.list(inventoryId!, { page: 1, pageSize: 1 });
      return res.meta?.pagination?.['total-count'] ?? (res.data ?? []).length;
    },
    enabled: !!inventoryId,
  });
  const credentialsQuery = useTemplateCredentials(templateId ?? '');
  const attachedCredentials = credentialsQuery.isError && !credentialsQuery.data?.length
    ? undefined : credentialsQuery.data;
  const { data: notificationAttachments } = useTemplateNotifications(templateId ?? '');
  const { data: teamAccess } = useTemplateAccess(templateId ?? '');
  // The API may ignore the template filter, so narrow every page to this template.
  const scheduleQuery = useQuery({
    queryKey: ['templateSchedules', orgName, templateId],
    queryFn: async () => {
      const { items } = await fetchAllPages((page, pageSize) =>
        ansibleSchedulesApi.list(orgName!, { page, pageSize }, { jobTemplateId: templateId! }));
      return items.map(getAnsibleScheduleFromJsonApi).filter((sch) => sch.job_template_id === templateId);
    },
    enabled: !!orgName && !!templateId,
  });
  const schedules = scheduleQuery.data;
  const { session } = useAuth();
  const [dismissedFailure, dismissFailure] = useFailureDismissal(session?.user.id ?? 'anonymous', templateId ?? '', 'job-template');

  // Auto-open edit dialog if ?edit=true in URL. The open is a guarded during-render
  // state set; the URL param is cleared in an effect (router navigation, not state).
  if (template && !loading && searchParams.get('edit') === 'true' && !editParamHandled) {
    setEditParamHandled(true);
    setEditDialogOpen(true);
  }
  useEffect(() => {
    if (editParamHandled && searchParams.get('edit') === 'true') {
      setSearchParams({});
    }
  }, [editParamHandled, searchParams, setSearchParams]);

  // Initialize the edit form each time the dialog opens (during-render reset keyed
  // on the previous open state).
  const [prevEditDialogOpen, setPrevEditDialogOpen] = useState(editDialogOpen);
  if (editDialogOpen !== prevEditDialogOpen) {
    setPrevEditDialogOpen(editDialogOpen);
    if (editDialogOpen && template) {
      setTimeoutRefused(undefined);
      setForksRefused(undefined);
      const form = {
        name: template.name || '',
        description: template.description || '',
        limit: template.limit || '',
        tags: template.tags || '',
        skip_tags: template.skip_tags || '',
        verbosity: template.verbosity || 0,
        forks: forksText(template.forks),
        inventory_id: template.inventory_id || '',
        agent_pool_id: template.agent_pool_id || '',
        enabled: template.enabled,
        timeout_minutes: minutesText(template.timeout_seconds),
        run_image_id: template.run_image_id ?? '',
        identity_binding_id: template.identity_binding_id ?? '',
        become: template.become,
        allow_simultaneous: template.allow_simultaneous,
        retention_days: template.retention_days == null ? '' : String(template.retention_days),
        job_slice_count: template.job_slice_count || 1,
        allow_callbacks: template.allow_callbacks,
        launch_on_webhook: template.launch_on_webhook,
        launch_on_inventory_change: template.launch_on_inventory_change ?? false,
      };
      const runMode: TemplateRunMode = {
        job_type: template.job_type ?? 'run',
        diff_mode: template.diff_mode ?? false,
        ask_job_type_on_launch: template.ask_job_type_on_launch ?? false,
        ask_diff_mode_on_launch: template.ask_diff_mode_on_launch ?? false,
      };
      const prompts = launchPromptsOf(template);
      setEditForm(form);
      setEditRunMode(runMode);
      setEditPrompts(prompts);
      setEditOpened({ ...templateEdit(form, runMode, prompts, template.launch_on_inventory_change !== undefined), playbook_id: template.playbook_id });
      setEditPlaybookSelection(template.playbook_id ? { kind: 'registered', playbookId: template.playbook_id } : null);
    }
  }

  const editPlaybooksQuery = useQuery({
    queryKey: [...detailKey, 'registered-playbooks'],
    queryFn: async () => {
      const { items } = await fetchAllPages((page, pageSize) =>
        ansiblePlaybooksApi.listByOrganization(orgName!, { page, pageSize }));
      return items.map(getAnsiblePlaybookFromJsonApi);
    },
    enabled: editDialogOpen && !!orgName,
  });

  const handleUpdate = async () => {
    if (!template || !editForm.name.trim()) {
      toast.error('Name is required');
      return;
    }

    if (!editForm.inventory_id) {
      toast.error('Inventory is required');
      return;
    }

    if (!editPlaybookSelection) {
      toast.error('Playbook is required');
      return;
    }

    if (editTimeout.error) {
      toast.error(editTimeout.error);
      return;
    }

    if (editForks.error) {
      toast.error(editForks.error);
      return;
    }

    setSaving(true);
    try {
      // A repository-file selection registers the playbook now (find-or-create).
      const { playbookId } = await resolvePlaybookSelection(orgName || '', editPlaybookSelection, template.project_id);
      const edit: TemplateEdit = { ...templateEdit(editForm, editRunMode, editPrompts, template.launch_on_inventory_change !== undefined), playbook_id: playbookId };
      if (template.launch_on_inventory_change !== undefined) {
        edit.launch_on_inventory_change = editForm.launch_on_inventory_change && !editInventoryNotVcs;
      }
      // An emptied field differs from what it held, so it is sent empty and cleared.
      const updateData: Partial<TemplateEdit> = Object.fromEntries(
        Object.entries(edit).filter(([key, value]) => value !== editOpened[key as keyof TemplateEdit]),
      );

      // Debug logging (only in development)
      if (import.meta.env.DEV) {
        console.log('[DEBUG] JobTemplateDetail.handleUpdate: Sending update request:', {
          template_id: template.id,
          inventory_id: updateData.inventory_id,
        });
      }
      
      await ansibleJobTemplatesApi.update(template.id, updateData);
      await Promise.all([refetch(), refetchEffective()]);
      // The list shows the name, the description and the enabled badge.
      void queryClient.invalidateQueries({ queryKey: listQueryKey });
      // The schedule editor offers the launch values the template prompts for.
      void queryClient.invalidateQueries({ queryKey: ['schedule-targets', orgName] });
      // A repository-file selection registered a playbook, which the Playbooks page lists.
      void queryClient.invalidateQueries({ queryKey: ['playbooks', orgName] });
      setEditDialogOpen(false);
      toast.success('Job template updated successfully');
    } catch (err: unknown) {
      console.error('Failed to update job template:', err);
      const refused = attributeRefusal(err, 'timeout-seconds');
      setTimeoutRefused(refused);
      const refusedForks = attributeRefusal(err, 'forks');
      setForksRefused(refusedForks);
      if (refused || refusedForks) return;
      const message = err instanceof Error ? err instanceof Error ? err.message : 'Unknown error' : 'Failed to update job template';
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!template) return;

    setDeleting(true);
    try {
      await ansibleJobTemplatesApi.delete(template.id);
      toast.success('Job template deleted successfully');
      // Dropped rather than marked out of date: the list this moves to must not show the
      // deleted template first and lose it a moment later.
      queryClient.removeQueries({ queryKey: listQueryKey });
      void Promise.resolve(navigate(`/app/${orgName}/ansible/job-templates`));
    } catch (err: unknown) {
      console.error('Failed to delete job template:', err);
      const message = err instanceof Error ? err instanceof Error ? err.message : 'Unknown error' : 'Failed to delete job template';
      toast.error(message);
    } finally {
      setDeleting(false);
    }
  };

  const handleLaunched = (job: AnsibleJob) => {
    toast.success('Job launched successfully');
    setLaunchDialogOpen(false);
    // The launch added a job: this page lists it under "Recent Jobs" and the list shows it as
    // the template's last run. Without this, the Back button returns to a page that is up to
    // thirty seconds behind (#896).
    void queryClient.invalidateQueries({ queryKey: ['jobTemplateDetail', templateId] });
    void queryClient.invalidateQueries({ queryKey: listQueryKey });
    void Promise.resolve(navigate(`/app/${orgName}/ansible/jobs/${job.id}`));
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!template && templateQuery.isError && (templateQuery.error as { status?: number })?.status !== 404) {
    return <ReadError message="Could not load job template" retry={() => { void refetch(); }} fetching={templateQuery.isFetching} />;
  }

  if (!template) {
    return (
      <div className="container py-6">
        <div className="text-center py-12">
          <Layers className="h-12 w-12 mx-auto mb-4 text-muted-foreground" />
          <h3 className="text-lg font-semibold">Job Template Not Found</h3>
          <p className="text-muted-foreground mb-4">
            The job template you're looking for doesn't exist or was deleted.
          </p>
          <Button asChild>
            <Link to={`/app/${orgName}/ansible/job-templates`}>
              <ArrowLeft className="h-4 w-4 mr-2" />
              Back to Job Templates
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  const runs = templateRuns(template);
  const jobs = recentJobs ? newestJobs(recentJobs) : [];
  // An API without failed-job-id: the newest failed job among those loaded.
  const latestFailure = mayReadJobs ? recentFailedJob ?? failedJobQuery.data ?? (failedId ? null : latestFailedJob(jobs)) : null;
  const showFailure = latestFailure !== null && latestFailure.id !== dismissedFailure;
  const banner = templateBanner(template, playbook);
  const runsFrom = playbook ? launchRuns(playbook) : null;
  const poolId = effective?.agent_pool_id?.value;
  const inheritedBindingPool = effective?.agent_pool_id?.level === 'job-template' ? undefined : effective?.agent_pool_id;
  const defaultLaunchPool = launchPools?.pools.find(pool => pool.default);
  const bindingPoolId = editForm.agent_pool_id || (inheritedBindingPool ? inheritedBindingPool.value : defaultLaunchPool?.id);
  const poolName = poolId
    ? poolNames.get(poolId) ?? effective?.agent_pool_id?.name ?? 'Unavailable pool'
    : effective?.agent_pool_id?.value;
  // Every execution setting; the playbook and inventory live in the identity card alone.
  const inherited = (level: Parameters<typeof inheritedFrom>[0]) => {
    const from = inheritedFrom(level);
    return from ? <span className="ml-1.5 font-sans text-muted-foreground">{from}</span> : null;
  };
  const settingRows: [string, React.ReactNode][] = [
    ['Limit', template.limit],
    ['Tags', template.tags],
    ['Skip tags', template.skip_tags],
    ['Verbosity', verbosityText(template.verbosity)],
    ['Forks', formatForks(template.forks)],
    ['Privilege escalation', template.become ? 'on (become)' : 'off'],
    ...(jobTypesSupported ? [['Job type', templateJobType === 'check' ? 'Check' : 'Run'] as [string, React.ReactNode]] : []),
    ['Diff mode', template.diff_mode ? 'on' : 'off'],
    ...(jobTypesSupported
      ? [
          ['Prompt for job type on launch', template.ask_job_type_on_launch ? 'yes' : 'no'],
          ['Prompt for diff mode on launch', template.ask_diff_mode_on_launch ? 'yes' : 'no'],
        ] as [string, React.ReactNode][]
      : []),
    ...(promptsSupported
      ? [
          ['Prompt for variables on launch', template.ask_variables_on_launch ? 'yes' : 'no'],
          ['Prompt for limit on launch', template.ask_limit_on_launch ? 'yes' : 'no'],
          ['Prompt for tags on launch', template.ask_tags_on_launch ? 'yes' : 'no'],
          ['Prompt for skip tags on launch', template.ask_skip_tags_on_launch ? 'yes' : 'no'],
        ] as [string, React.ReactNode][]
      : []),
    ...(template.ask_source_mode_on_launch !== undefined
      ? [['Prompt for playbook source on launch', template.ask_source_mode_on_launch ? 'yes' : 'no'] as [string, React.ReactNode]]
      : []),
    ['Timeout', <>{formatTimeout(effective?.run_timeout?.value ?? template.timeout_seconds)}{inherited(effective?.run_timeout?.level)}</>],
    ['Job slices', String(template.job_slice_count || 1)],
    ['Concurrent jobs', template.allow_simultaneous ? 'allowed' : 'not allowed'],
    ['Provisioning callbacks', template.allow_callbacks ? 'on' : 'off'],
    ['Launch on push', template.launch_on_webhook ? 'on' : 'off'],
    ...(template.launch_on_inventory_change !== undefined
      ? [['Launch on inventory change', template.launch_on_inventory_change ? 'on' : 'off'] as [string, React.ReactNode]]
      : []),
    ['Job retention', template.retention_days == null ? <>organization default</> : `${template.retention_days} days`],
    ['Runs on', <>{poolName === null ? 'hosted capacity' : (poolName ?? '')}{inherited(effective?.agent_pool_id?.level)}</>],
    ['Run image', <>{runImageLabel(runImages, effective?.run_image_id?.value ?? null)}{inherited(effective?.run_image_id?.level)}</>],
    ['Identity binding', <>{bindingLabel(bindingOptions, effective?.identity_binding_id?.value ?? null)}{inherited(effective?.identity_binding_id?.level)}</>],
  ];

  return (
    <Page className="container py-6 max-w-6xl">
      <PageHeader
        title={template.name}
        subtitle={template.description}
        backTo={{ to: `/app/${orgName}/ansible/job-templates`, label: 'Back to job templates' }}
        actionPlacement="start"
        actions={
          <>
            <Button variant="outline" size="sm" className="min-h-11 sm:min-h-8" onClick={() => setEditDialogOpen(true)}>
              <Edit className="h-4 w-4 mr-2" />
              Edit
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className={cn(dangerGhostIcon, 'h-11 w-11 sm:h-10 sm:w-10')}
              aria-label="Delete job template"
              title="Delete job template"
              onClick={() => setDeleteDialogOpen(true)}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </>
        }
        action={
          <GradientButton
            ramp="app"
            className="w-auto px-4 py-2"
            disabled={!template.enabled}
            title={!template.enabled ? 'This template is disabled' : undefined}
            onClick={() => setLaunchDialogOpen(true)}
          >
            <Play className="h-4 w-4 mr-2" />
            Launch
          </GradientButton>
        }
      />

      <div className="space-y-4">
        {banner && (
          <TemplateBanner
            banner={banner}
            orgName={orgName ?? ''}
            playbookId={template.playbook_id}
            canEdit={canManageJobTemplates}
            onEdit={() => setEditDialogOpen(true)}
          />
        )}
        {template.launch_on_inventory_change !== undefined && template.inventory_change_launch_error && (
          <InventoryLaunchError error={template.inventory_change_launch_error} />
        )}

        <IdentityCard
          orgName={orgName ?? ''}
          template={template}
          playbook={playbook ?? (template.playbook_id ? undefined : null)}
          runsCommit={runsFrom?.kind === 'commit' ? runsFrom.commit : null}
          updates={playbook ? updateAtStart(playbook, 'the last sync') : undefined}
          inventory={inventory ?? (template.inventory_id ? undefined : null)}
          hostCount={hostCountQuery.data}
          credentials={attachedCredentials?.map((c) => ({ id: c.id, name: c.name, type: c.type_label }))}
          poolName={poolName}
          poolInherited={inheritedFrom(effective?.agent_pool_id?.level)}
          timeoutSeconds={effective?.run_timeout?.value ?? template.timeout_seconds}
          timeoutInherited={inheritedFrom(effective?.run_timeout?.level)}
        />

        {([
          ['job template', templateQuery],
          ['playbook', playbookQuery],
          ['inventory', inventoryQuery],
          ['recent jobs', jobsQuery],
          ['the failed job', failedJobQuery],
          ['inventory host count', hostCountQuery],
          ['credentials', credentialsQuery],
          ['effective settings', effectiveQuery],
          ['agent pools', agentPoolsQuery],
        ] as const).map(([name, query]) => query.isError && (name !== 'the failed job' || !recentFailedJob) && (name !== 'credentials' || section !== 'settings') && (
          <ReadError key={name} message={`Could not load ${name}`} retry={() => { void query.refetch(); }} fetching={query.isFetching} />
        ))}
        <TemplateTiles runs={runs} next={nextRun(template, schedules ?? (scheduleQuery.isError ? null : []))} onOpen={setSection} />

        <Tabs value={section} onValueChange={(v) => { setSection(v as TemplateSection); }} className="space-y-4">
          <SectionSelectorBar
            phoneGrid
            actions={
              <>
                {section === 'jobs' && mayReadJobs && (
                  <Button variant="outline" size="sm" className="min-h-11 sm:min-h-8" asChild>
                    <Link to={`/app/${orgName}/ansible/jobs?template=${template.id}`}>
                      All jobs for this template
                      <ArrowRight className="h-4 w-4 ml-2" />
                    </Link>
                  </Button>
                )}
                {section === 'variables' && canManageJobTemplates && (
                  <GradientButton ramp="app" emphasis="secondary" size="sm" className="min-h-11 w-auto sm:min-h-8" onClick={() => setCreateVariableDialogOpen(true)}>
                    <Plus className="h-4 w-4 mr-2" />
                    Add variable
                  </GradientButton>
                )}
                {section === 'notifications' && canManageAnsible && (
                  <GradientButton ramp="app" emphasis="secondary" size="sm" className="min-h-11 w-auto sm:min-h-8" onClick={() => { setAttachOpen(true); }}>
                    <Plus className="h-4 w-4 mr-2" />
                    Attach
                  </GradientButton>
                )}
                {section === 'schedules' && canManageAnsible && (
                  <GradientButton ramp="app" emphasis="secondary" size="sm" className="min-h-11 w-auto sm:min-h-8" asChild>
                    <Link to={`/app/${orgName}/ansible/schedules/new?type=job_template&target=${template.id}`}>
                      <Plus className="h-4 w-4 mr-2" />
                      New schedule
                    </Link>
                  </GradientButton>
                )}
              </>
            }
          >
            <SectionSelectorTrigger
              value="jobs"
              icon={<Play className="h-4 w-4 text-green-500" />}
              count={recentJobs ? jobs.length : undefined}
              indicator={
                newestRunFailed(runs) ? (
                  <span title="The last job failed" className="inline-flex" data-testid="recent-jobs-failed-icon">
                    <CircleX aria-hidden="true" className="h-3.5 w-3.5 text-red-500" />
                    <span className="sr-only">, the last job failed</span>
                  </span>
                ) : undefined
              }
            >
              Recent jobs
            </SectionSelectorTrigger>
            <SectionSelectorTrigger value="settings" icon={<SlidersHorizontal className="h-4 w-4 text-purple-500" />}>
              Settings
            </SectionSelectorTrigger>
            <SectionSelectorTrigger value="variables" icon={<Braces className="h-4 w-4 text-amber-500" />}>
              Variables
            </SectionSelectorTrigger>
            <SectionSelectorTrigger value="schedules" icon={<CalendarClock className="h-4 w-4 text-blue-500" />} count={schedules?.length}>
              Schedules
            </SectionSelectorTrigger>
            <SectionSelectorTrigger value="notifications" icon={<Bell className="h-4 w-4 text-cyan-500" />} count={notificationAttachments?.length}>
              Notifications
            </SectionSelectorTrigger>
            <SectionSelectorTrigger value="access" icon={<Users className="h-4 w-4 text-slate-500" />} count={teamAccess?.length}>
              Access
            </SectionSelectorTrigger>
          </SectionSelectorBar>

          {showFailure && latestFailure && (
            <LatestFailureNotice
              job={latestFailure}
              orgName={orgName ?? ''}
              templateName={latestFailure.name}
              onDismiss={() => { dismissFailure(latestFailure.id); }}
            />
          )}

          <TabsContent value="jobs" className="mt-0">
            {!mayReadJobs ? (
              <PageEmptyState icon={Play} title="You cannot see this template's jobs" description="Your access lets you read this template but not its project's jobs." />
            ) : jobsQuery.isLoading ? (
              <Loader2 className="mx-auto my-6 h-5 w-5 animate-spin text-muted-foreground" />
            ) : recentJobs && jobs.length === 0 && !jobsQuery.isError ? (
              <PageEmptyState icon={Play} title="No jobs yet" description="Launch the template, or add a schedule, to run it." />
            ) : jobs.length > 0 && (
              <Card className="overflow-hidden">
                <RecentJobsTable
                  orgName={orgName ?? ''}
                  jobs={jobs}
                  name={(j) => j.name}
                  secondLine={(j) => <span className="font-mono">{j.id.slice(0, 12)}</span>}
                />
                <div className={foot}>
                  The last {jobs.length} job{jobs.length === 1 ? '' : 's'}.
                </div>
              </Card>
            )}
          </TabsContent>

          <TabsContent value="settings" className="mt-0">
            <SettingsSection rows={settingRows}>
              <TemplateCredentialsCard templateId={template.id} canManage={canManageJobTemplates} orgName={orgName!} projectId={template.project_id} />
            </SettingsSection>
          </TabsContent>

          <TabsContent value="variables" className="mt-0 space-y-6">
            {variableSetsQuery.isError && (
              <ReadError message="Could not load variable sets" retry={() => { void variableSetsQuery.refetch(); }} fetching={variableSetsQuery.isFetching} />
            )}
            {templateVariablesQuery.isError && (
              <ReadError message="Could not load template variables" retry={() => { void templateVariablesQuery.refetch(); }} fetching={templateVariablesQuery.isFetching} />
            )}
            {variableSetDetails.map((query, index) => query.isError && (
              <ReadError key={variableSets![index].id} message={`Could not load details for variable set ${variableSets![index].name}`} retry={() => { void query.refetch(); }} fetching={query.isFetching} />
            ))}
            <VariablesSection
              orgName={orgName ?? ''}
              templateId={template.id}
              templateVariables={templateVariablesQuery.data}
              extraVars={template.extra_vars ?? {}}
              variableSets={variableSets}
              canManage={canManageJobTemplates}
              onEditVariable={(variable) => {
                setEditingTemplateVariable(variable);
                setVariableForm({
                  key: variable.key,
                  value: variable.sensitive ? '' : variable.value,
                  description: variable.description || '',
                  category: (variable.category || 'env') as 'terraform' | 'env',
                  hcl: variable.hcl || false,
                  sensitive: variable.sensitive,
                  encrypted: variable.encrypted,
                });
                setCreateVariableDialogOpen(true);
              }}
              onDeleteVariable={(variable) => {
                setVariableToDelete(variable);
                setDeleteVariableDialogOpen(true);
              }}
            />
          </TabsContent>

          <TabsContent value="schedules" className="mt-0">
            {scheduleQuery.isError && (
              <ReadError message="Could not load schedules" retry={() => { void scheduleQuery.refetch(); }} fetching={scheduleQuery.isFetching} />
            )}
            {schedules && <SchedulesSection orgName={orgName ?? ''} schedules={schedules} templateEnabled={template.enabled} />}
          </TabsContent>

          <TabsContent value="notifications" className="mt-0">
            <TemplateNotificationsCard
              templateId={template.id}
              orgName={orgName ?? ''}
              canManage={canManageAnsible}
              attachOpen={attachOpen}
              onAttachOpenChange={setAttachOpen}
            />
          </TabsContent>

          <TabsContent value="access" className="mt-0">
            <TemplateAccessCard templateId={template.id} org={orgName ?? ''} projectId={template.project_id} />
          </TabsContent>
        </Tabs>

        <p className={cn("px-1 text-muted-foreground", textScale.meta)} data-testid="template-dates">
          Created {formatDate(template.created_at)} · updated {formatDate(template.updated_at)}
        </p>
      </div>

      {/* Create/Edit Template Variable Dialog */}
      <Dialog open={createVariableDialogOpen} onOpenChange={(open) => {
        setCreateVariableDialogOpen(open);
        if (!open) {
          setEditingTemplateVariable(null);
          setVariableForm({ key: '', value: '', description: '', category: 'env', hcl: false, sensitive: false, encrypted: false });
        }
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingTemplateVariable ? 'Edit Template Variable' : 'Add Template Variable'}</DialogTitle>
            <DialogDescription>
              {editingTemplateVariable
                ? 'Update the template variable. For sensitive variables, the value will be hidden in the UI.'
                : 'Add a new variable to this job template.'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div>
              <Label htmlFor="var-key">Key</Label>
              <Input
                id="var-key"
                value={variableForm.key}
                onChange={(e) => setVariableForm({ ...variableForm, key: e.target.value })}
                placeholder="variable_name"
              />
            </div>
            <div>
              <Label htmlFor="var-value">Value</Label>
              {variableForm.sensitive ? (
                <SensitiveValueInput
                  id="var-value"
                  aria-describedby="var-value-hint"
                  value={variableForm.value}
                  onValueChange={(value) => { setVariableForm((form) => ({ ...form, value })); }}
                  placeholder={editingTemplateVariable?.sensitive ? 'Enter new value (current value is hidden)' : 'variable_value'}
                />
              ) : (
                <Input
                  id="var-value"
                  aria-describedby="var-value-hint"
                  value={variableForm.value}
                  onChange={(event) => { setVariableForm((form) => ({ ...form, value: event.target.value })); }}
                  placeholder="variable_value"
                />
              )}
              <AnsibleValueHint id="var-value-hint" category={variableForm.category} />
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
                  <SelectItem value="env">Environment</SelectItem>
                  <SelectItem value="terraform">OpenTofu</SelectItem>
                </SelectContent>
              </Select>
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
            <GradientButton ramp="app" className="w-auto px-4 py-2" onClick={() => { void (async () => {
              if (!template || !variableForm.key.trim() || !variableForm.value.trim()) {
                toast.error('Key and value are required');
                return;
              }

              try {
                if (editingTemplateVariable) {
                  await ansibleJobTemplatesApi.updateVariable(template.id, editingTemplateVariable.id, variableForm);
                  toast.success('Template variable updated');
                } else {
                  await ansibleJobTemplatesApi.createVariable(template.id, variableForm);
                  toast.success('Template variable created');
                }
                setCreateVariableDialogOpen(false);
                setEditingTemplateVariable(null);
                setVariableForm({ key: '', value: '', description: '', category: 'env', hcl: false, sensitive: false, encrypted: false });
                // Reload all data including template variables, and the preview they feed
                void queryClient.invalidateQueries({ queryKey: effectiveVariablesKey(template.id) });
                await templateVariablesQuery.refetch();
              } catch (err) {
                console.error('Failed to save template variable:', err);
                toast.error(err instanceof Error ? err.message : 'Failed to save template variable');
              }
            })(); }}>
              {editingTemplateVariable ? 'Update' : 'Create'}
            </GradientButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Template Variable Dialog */}
      <Dialog open={deleteVariableDialogOpen} onOpenChange={(open) => {
        setDeleteVariableDialogOpen(open);
        if (!open) {
          setVariableToDelete(null);
        }
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Template Variable</DialogTitle>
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
              onClick={() => {
                void (async () => {
                  if (!template || !variableToDelete) return;

                  setDeletingVariable(true);
                  try {
                    await ansibleJobTemplatesApi.deleteVariable(template.id, variableToDelete.id);
                    toast.success('Template variable deleted');
                    setDeleteVariableDialogOpen(false);
                    setVariableToDelete(null);
                    // Reload all data including template variables, and the preview they feed
                    void queryClient.invalidateQueries({ queryKey: effectiveVariablesKey(template.id) });
                    await templateVariablesQuery.refetch();
                  } catch (err) {
                    console.error('Failed to delete template variable:', err);
                    toast.error('Failed to delete template variable');
                  } finally {
                    setDeletingVariable(false);
                  }
                })();
              }}
              disabled={deletingVariable}
            >
              {deletingVariable && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Delete Variable
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Dialog */}
      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Edit Job Template</DialogTitle>
            <DialogDescription>
              Update the job template configuration.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4 max-h-[calc(100vh-200px)] max-sm:max-h-[calc(100dvh-16rem)] overflow-y-auto">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="name">Name</Label>
                <Input
                  id="name"
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  placeholder="Template name"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="limit">Limit</Label>
                <Input
                  id="limit"
                  value={editForm.limit}
                  onChange={(e) => setEditForm({ ...editForm, limit: e.target.value })}
                  placeholder="Host pattern (e.g., webservers)"
                />
                {promptsSupported && (
                  <LaunchPromptCheckbox
                    idPrefix="edit"
                    id="edit_ask_limit_on_launch"
                    field="limit"
                    checked={editPrompts.ask_limit_on_launch}
                    onChange={(checked) => { setEditPrompts({ ...editPrompts, ask_limit_on_launch: checked }); }}
                  />
                )}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="description">Description</Label>
              <Textarea
                id="description"
                value={editForm.description}
                onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                placeholder="Optional description"
                rows={2}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="verbosity">Verbosity</Label>
                <Input
                  id="verbosity"
                  type="number"
                  min="0"
                  max="5"
                  value={editForm.verbosity}
                  onChange={(e) => setEditForm({ ...editForm, verbosity: parseInt(e.target.value) || 0 })}
                />
              </div>
              <ForksInputField
                id="forks"
                value={editForm.forks}
                onChange={(value) => { setEditForm({ ...editForm, forks: value }); setForksRefused(undefined); }}
                refusedError={forksRefused}
                errorTestId="template-forks-error"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="timeout_minutes">Timeout (minutes)</Label>
                <Input
                  id="timeout_minutes"
                  inputMode="decimal"
                  aria-invalid={!!editTimeoutError}
                  value={editForm.timeout_minutes}
                  onChange={(e) => { setEditForm({ ...editForm, timeout_minutes: e.target.value }); setTimeoutRefused(undefined); }}
                  placeholder="Inherit"
                />
                <FieldHint size="sm">{TIMEOUT_HINT} A job exceeding it is stopped.</FieldHint>
                {editTimeoutError && <FieldError size="sm" data-testid="template-timeout-error">{editTimeoutError}</FieldError>}
                {!editTimeoutError && !editTimeout.seconds && (
                  <InheritedHint
                    setting={effective?.run_timeout}
                    ownLevel="job-template"
                    describe={formatSeconds}
                    testId="template-timeout-inherited"
                  />
                )}
              </div>
              <Field
                label="Job slices"
                hint={<>&gt;1 splits a launch into N jobs over an even partition of the inventory. Not for playbooks that orchestrate across hosts.</>}
                hintSize="sm"
              >
                <Input
                  id="job_slice_count"
                  type="number"
                  min="1"
                  max="50"
                  value={editForm.job_slice_count}
                  onChange={(e) => setEditForm({ ...editForm, job_slice_count: parseInt(e.target.value) || 1 })}
                />
              </Field>
              <Field label="Job retention (days)" hint="Empty = inherit org. 0 = keep forever." hintSize="sm">
                <Input
                  id="retention_days"
                  type="number"
                  min="0"
                  placeholder="Inherit organization setting"
                  value={editForm.retention_days}
                  onChange={(e) => setEditForm({ ...editForm, retention_days: e.target.value })}
                />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="flex items-center justify-between rounded-md border p-3">
                <div>
                  <Label htmlFor="template_enabled">Enabled</Label>
                  <FieldHint size="sm">Disabled templates reject every launch.</FieldHint>
                </div>
                <Switch
                  id="template_enabled"
                  checked={editForm.enabled}
                  onCheckedChange={(checked) => setEditForm({ ...editForm, enabled: checked })}
                />
              </div>
              <div className="flex items-center justify-between rounded-md border p-3">
                <div>
                  <Label htmlFor="allow_simultaneous">Concurrent jobs</Label>
                  <FieldHint size="sm">Off: new launches wait for the active run.</FieldHint>
                </div>
                <Switch
                  id="allow_simultaneous"
                  checked={editForm.allow_simultaneous}
                  onCheckedChange={(checked) => setEditForm({ ...editForm, allow_simultaneous: checked })}
                />
              </div>
            </div>
            <div className="flex items-center justify-between rounded-md border p-3">
              <div className="min-w-0">
                <Label htmlFor="allow_callbacks">Provisioning callbacks</Label>
                <FieldHint size="sm">
                  Hosts can request their own configuration via the callback endpoint.
                </FieldHint>
                {template.allow_callbacks && template.host_config_key && (
                  <p className={cn("font-mono mt-1 break-all text-muted-foreground", textScale.meta)}>key: {template.host_config_key}</p>
                )}
              </div>
              <Switch
                id="allow_callbacks"
                checked={editForm.allow_callbacks}
                onCheckedChange={(checked) => setEditForm({ ...editForm, allow_callbacks: checked })}
              />
            </div>
            <div className="flex items-center justify-between rounded-md border p-3">
              <div className="min-w-0">
                <Label htmlFor="launch_on_webhook">Launch on push (webhook)</Label>
                <FieldHint size="sm">
                  Launches this template on every push to its playbook's repository and branch. The job waits for a new snapshot of the branch, which can be newer than the push.
                </FieldHint>
              </div>
              <Switch
                id="launch_on_webhook"
                checked={editForm.launch_on_webhook}
                onCheckedChange={(checked) => setEditForm({ ...editForm, launch_on_webhook: checked })}
              />
            </div>
            {template.launch_on_inventory_change !== undefined && (
              <div className="flex items-center justify-between rounded-md border p-3">
                <div className="min-w-0">
                  <Label htmlFor="launch_on_inventory_change">Launch when the inventory changes</Label>
                  <FieldHint id="launch_on_inventory_change_hint" size="sm">
                    {editInventoryNotVcs
                      ? 'Needs an inventory synced from a repository.'
                      : "Runs this template after a commit changes its repository inventory's hosts or variables."}
                  </FieldHint>
                </div>
                <Switch
                  id="launch_on_inventory_change"
                  aria-describedby="launch_on_inventory_change_hint"
                  checked={editForm.launch_on_inventory_change && !editInventoryNotVcs}
                  disabled={editInventoryNotVcs}
                  onCheckedChange={(checked) => setEditForm({ ...editForm, launch_on_inventory_change: checked })}
                />
              </div>
            )}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="tags">Tags</Label>
                <Input
                  id="tags"
                  value={editForm.tags}
                  onChange={(e) => setEditForm({ ...editForm, tags: e.target.value })}
                  placeholder="Comma-separated tags"
                />
                {promptsSupported && (
                  <LaunchPromptCheckbox
                    idPrefix="edit"
                    id="edit_ask_tags_on_launch"
                    field="tags"
                    checked={editPrompts.ask_tags_on_launch}
                    onChange={(checked) => { setEditPrompts({ ...editPrompts, ask_tags_on_launch: checked }); }}
                  />
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="skip_tags">Skip Tags</Label>
                <Input
                  id="skip_tags"
                  value={editForm.skip_tags}
                  onChange={(e) => setEditForm({ ...editForm, skip_tags: e.target.value })}
                  placeholder="Comma-separated tags to skip"
                />
                {promptsSupported && (
                  <LaunchPromptCheckbox
                    idPrefix="edit"
                    id="edit_ask_skip_tags_on_launch"
                    field="skip tags"
                    checked={editPrompts.ask_skip_tags_on_launch}
                    onChange={(checked) => { setEditPrompts({ ...editPrompts, ask_skip_tags_on_launch: checked }); }}
                  />
                )}
              </div>
            </div>
            {promptsSupported && (
              <LaunchPromptGroup
                idPrefix="edit"
                value={editPrompts}
                onChange={setEditPrompts}
                fields={template.ask_source_mode_on_launch === undefined
                  ? ['ask_variables_on_launch']
                  : ['ask_variables_on_launch', 'ask_source_mode_on_launch']}
              />
            )}
            <PlaybookSourcePicker
              key={String(editDialogOpen)}
              organizationName={orgName || ''}
              projectId={template.project_id}
              // A job runs a playbook of its own project only.
              playbooks={(editPlaybooksQuery.data ?? []).filter((pb) => pb.project_id === template.project_id)}
              offeredOnly
              value={editPlaybookSelection}
              onChange={setEditPlaybookSelection}
            />
            {editPlaybooksQuery.isError && (
              <ReadError message="Could not load registered playbooks" retry={() => { void editPlaybooksQuery.refetch(); }} fetching={editPlaybooksQuery.isFetching} />
            )}
            {playbook && playbook.project_id !== template.project_id
              && editPlaybookSelection?.kind === 'registered' && editPlaybookSelection.playbookId === playbook.id && (
              <p className="text-sm text-destructive">
                The current playbook belongs to another project, so this template cannot be launched. Choose a playbook of this project.
              </p>
            )}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="inventory_id">Inventory *</Label>
                {inventoriesQuery.isError && (
                  <ReadError message="Could not load inventories" retry={() => { void inventoriesQuery.refetch(); }} fetching={inventoriesQuery.isFetching} />
                )}
                <Select
                  value={editForm.inventory_id}
                  onValueChange={(value) => setEditForm({ ...editForm, inventory_id: value })}
                >
                  <SelectTrigger id="inventory_id">
                    <SelectValue placeholder="Select an inventory" />
                  </SelectTrigger>
                  <SelectContent>
                    {inventories.map((inv) => (
                      <SelectItem key={inv.id} value={inv.id}>{inv.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <AgentPoolSelect
              id="agent_pool_id"
              agentPools={agentPools}
              launchPools={launchPools}
              launchPoolsError={launchPoolsError?.message}
              retryLaunchPools={launchPoolsFailed && !launchPoolsFetching ? () => { void refetchLaunchPools(); } : undefined}
              unavailablePoolName={editForm.agent_pool_id === poolId ? effective?.agent_pool_id?.name : undefined}
              value={editForm.agent_pool_id}
              onChange={(agentPoolId) => { setEditForm({ ...editForm, agent_pool_id: agentPoolId }); }}
            />
            <div className="flex items-center justify-between rounded-md border p-3">
              <div className="min-w-0">
                <Label htmlFor="edit_become">Privilege escalation (become)</Label>
                <FieldHint size="sm">Runs tasks as root, or as the become user that the credential or the playbook names.</FieldHint>
              </div>
              <Switch
                id="edit_become"
                checked={editForm.become}
                onCheckedChange={(checked) => { setEditForm({ ...editForm, become: checked }); }}
              />
            </div>
            {jobTypesSupported && (
              <TemplateRunModeFields idPrefix="edit" value={editRunMode} onChange={setEditRunMode} />
            )}
            {/* Run image (an execution environment) and identity binding (#933, D6, D8). */}
            <RunImageSelect
              id="template-run-image"
              label="Execution environment"
              orgName={orgName || ''}
              kind="ansible"
              value={editForm.run_image_id}
              onChange={v => setEditForm({ ...editForm, run_image_id: v })}
              hint={!editForm.run_image_id && (
                <InheritedHint
                  setting={effective?.run_image_id}
                  ownLevel="job-template"
                  describe={v => runImageLabel(runImages, v)}
                  testId="template-run-image-inherited"
                />
              )}
            />
            <IdentityBindingSelect
              id="template-identity-binding"
              orgName={orgName || ''}
              pool={{ id: bindingPoolId }}
              value={editForm.identity_binding_id}
              onChange={v => setEditForm({ ...editForm, identity_binding_id: v })}
              hint={!editForm.identity_binding_id && (
                <InheritedHint
                  setting={effective?.identity_binding_id}
                  ownLevel="job-template"
                  describe={v => bindingLabel(bindingOptions, v)}
                  testId="template-identity-binding-inherited"
                />
              )}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditDialogOpen(false)}>
              Cancel
            </Button>
            <GradientButton ramp="app" className="w-auto px-4 py-2" onClick={() => { void handleUpdate(); }} disabled={saving || !!editTimeout.error || (launchPools === undefined && editForm.agent_pool_id !== editOpened.agent_pool_id)}>
              {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              Save Changes
            </GradientButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <LaunchTemplateDialog
        template={template}
        jobTypesSupported={jobTypesSupported}
        open={launchDialogOpen}
        onOpenChange={setLaunchDialogOpen}
        onLaunched={handleLaunched}
      />

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Job Template</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete "{template.name}"? This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteDialogOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => { void handleDelete(); }} disabled={deleting}>
              {deleting && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              Delete Template
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
