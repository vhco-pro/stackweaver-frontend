// Copyright (c) 2025 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// eslint-disable-next-line no-restricted-imports -- legitimate dependency-based effect
import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useNavigate, Link, useSearchParams } from 'react-router-dom';
import { textScale } from '@/lib/controlStyles';
import { AnsibleValueHint } from '@/components/variables/AnsibleValueHint';
import { 
  ansibleJobTemplatesApi,
  ansibleJobsApi,
  ansiblePlaybooksApi,
  ansibleInventoriesApi,
  ansibleCredentialsApi,
  ansibleHostsApi,
  ansibleSchedulesApi,
  ansibleLaunchPoolsApi,
  type AnsibleSchedule,
  type AnsibleJobTemplate,
  type AnsibleTemplateJobType,
  type AnsibleJob,
  type AnsiblePlaybook,
  type AnsibleInventory,
  type AnsibleCredential,
} from '@/api/ansible';
import {
  variableSetsApi,
  agentPoolsApi,
  type VariableSet,
  type AgentPool,
} from '@/api/client';
import {
  getAnsibleJobTemplateFromJsonApi,
  getAnsibleJobFromJsonApi,
  getAnsiblePlaybookFromJsonApi,
  getAnsibleInventoryFromJsonApi,
  getAnsibleCredentialFromJsonApi,
  getAnsibleScheduleFromJsonApi,
  readLaunchPools,
} from '@/utils/ansible-jsonapi';
import { useAuth } from '@/contexts/AuthContext';
import { RecentJobsTable } from '@/components/ansible/RecentJobsTable';
import { useTemplateAccess, useTemplateCredentials, useTemplateNotifications } from '@/components/ansible/templateQueries';
import { IdentityCard } from '@/components/ansible/job-template-detail/IdentityCard';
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
import { formatDate, latestFailedJob, outcomeOf } from '@/components/ansible/playbook-detail/model';
import { foot } from '@/components/ansible/playbook-detail/tableStyle';
import { SectionSelectorBar, SectionSelectorTrigger } from '@/components/layout/SectionSelectorBar';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { fetchAllPages } from '@/lib/pagination';
import { usePermissions } from '@/hooks/usePermissions';
import { TemplateCredentialsCard } from '@/components/ansible/TemplateCredentialsCard';
import { TemplateNotificationsCard } from '@/components/ansible/TemplateNotificationsCard';
import { TemplateAccessCard } from '@/components/ansible/TemplateAccessCard';
import { PlaybookSourcePicker } from '@/components/ansible/PlaybookSourcePicker';
import { credentialsForProject, resolvePlaybookSelection, type PlaybookSelection } from '@/components/ansible/playbook-selection';
import { AgentPoolSelect } from '@/components/ansible/AgentPoolSelect';
import { TemplateRunModeFields, type TemplateRunMode } from '@/components/ansible/TemplateRunModeFields';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Input } from '@/components/ui/input';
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
import { MAX_RUN_TIMEOUT_MINUTES, minutesText, parseTimeoutMinutes } from '@/lib/runTimeout';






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

// Shape of all server data fetched for this page
interface TemplateDetailData {
  template: AnsibleJobTemplate;
  playbook: AnsiblePlaybook | null;
  inventory: AnsibleInventory | null;
  /** The ten newest jobs; null when the caller may not read them or the read was refused. */
  recentJobs: AnsibleJob[] | null;
  /** The newest failed run's failed job, which may be older than the ten newest jobs. */
  failedJob: AnsibleJob | null;
  credentials: AnsibleCredential[];
  inventories: AnsibleInventory[];
  variableSets: VariableSet[];
  templateVariables: TemplateVariable[];
}

/** The page's sections, in the section bar's order. */
type TemplateSection = 'jobs' | 'settings' | 'variables' | 'schedules' | 'notifications' | 'access';

// A stable empty pool list for the time before the read has data.
const NO_AGENT_POOLS: AgentPool[] = [];

export default function JobTemplateDetail() {
  const { orgName, templateId } = useParams<{ orgName: string; templateId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // The job templates list (JobTemplates.tsx) caches the organization's templates and jobs under
  // this key and renders from it. Whatever this page changes that the list shows has to reach
  // that entry, or a client-side return to the list inside the stale window shows the old state.
  const listQueryKey = ['jobTemplates', orgName];

  const [section, setSection] = useState<TemplateSection>('jobs');
  const [attachOpen, setAttachOpen] = useState(false);
  const { canManageJobTemplates } = usePermissions(orgName || '');

  // Edit state
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editParamHandled, setEditParamHandled] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editForm, setEditForm] = useState({
    name: '',
    description: '',
    limit: '',
    tags: '',
    skip_tags: '',
    verbosity: 0,
    forks: 5,
    inventory_id: '',
    agent_pool_id: '',
    enabled: true,
    // Minutes as entered, like the project's and the organization's; '' inherits.
    timeout_minutes: '',
    // '' inherits from the project, the organization or the platform (#933, D0).
    run_image_id: '',
    identity_binding_id: '',
    allow_simultaneous: false,
    retention_days: '', // '' = inherit org setting
    job_slice_count: 1,
    allow_callbacks: false,
    launch_on_webhook: false,
  });
  // The template's job type, diff mode and launch prompts as the edit dialog sets them (#1376).
  const [editRunMode, setEditRunMode] = useState<TemplateRunMode>({
    job_type: 'run',
    diff_mode: false,
    ask_job_type_on_launch: false,
    ask_diff_mode_on_launch: false,
  });
  const editTimeout = parseTimeoutMinutes(editForm.timeout_minutes);
  const { data: effective } = useQuery({
    queryKey: ['effectiveSettings', 'job-template', templateId],
    queryFn: () => effectiveSettingsApi.get('job-template', templateId!),
    enabled: !!templateId,
  });
  const { data: runImages } = useRunImages(orgName || '');
  const { data: bindingOptions } = useIdentityBindingOptions(orgName || '');
  const [editPlaybooks, setEditPlaybooks] = useState<AnsiblePlaybook[]>([]);
  const [editPlaybookSelection, setEditPlaybookSelection] = useState<PlaybookSelection>(null);

  // Delete state
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Launch state
  const [launchDialogOpen, setLaunchDialogOpen] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [launchOverrides, setLaunchOverrides] = useState({
    extra_vars: '',
    limit: '',
    tags: '',
    skip_tags: '',
    job_type: 'run' as AnsibleTemplateJobType,
    diff_mode: false,
  });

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

  // Fetch template details - return actual data instead of setting state
  const { data: queryData, isLoading: loading, refetch } = useQuery({
    queryKey: ['jobTemplateDetail', templateId, orgName],
    queryFn: async (): Promise<TemplateDetailData> => {
      const tmplRes = await ansibleJobTemplatesApi.get(templateId!);
      const tmpl = getAnsibleJobTemplateFromJsonApi(tmplRes.data);

      let fetchedPlaybook: AnsiblePlaybook | null = null;
      if (tmpl.playbook_id) {
        try {
          const pbRes = await ansiblePlaybooksApi.get(tmpl.playbook_id);
          fetchedPlaybook = getAnsiblePlaybookFromJsonApi(pbRes.data);
        } catch (err) {
          console.warn('Could not load playbook:', err);
        }
      }

      let fetchedInventory: AnsibleInventory | null = null;
      if (tmpl.inventory_id) {
        try {
          const invRes = await ansibleInventoriesApi.get(tmpl.inventory_id);
          fetchedInventory = getAnsibleInventoryFromJsonApi(invRes.data);
        } catch (err) {
          console.warn('Could not load inventory:', err);
        }
      }

      // The template's jobs come from its project's list, narrowed to the template, under the
      // project job read that recent-runs reflects. A null recent-runs means that read is not
      // granted, so no job request is sent; a refused read never stops the page.
      let relatedJobs: AnsibleJob[] | null = null;
      let failedJob: AnsibleJob | null = null;
      if (tmpl.recent_runs !== null && tmpl.project_id) {
        try {
          const jobsRes = await ansibleJobsApi.listByProject(tmpl.project_id, { page: 1, pageSize: 10 }, { jobTemplateId: templateId! });
          relatedJobs = (jobsRes.data || []).map(getAnsibleJobFromJsonApi);
        } catch (err) {
          console.warn('Could not load the template\'s jobs:', err);
        }
        // The notice names the newest failed run's failed job, read by id when it is older than
        // the ten newest jobs (a sliced launch has up to 50).
        const failedId = (tmpl.recent_runs ?? []).find((r) => outcomeOf(r.status) === 'failed')?.failed_job_id;
        if (relatedJobs && failedId) {
          failedJob = relatedJobs.find((j) => j.id === failedId) ?? null;
          if (!failedJob) {
            try {
              failedJob = getAnsibleJobFromJsonApi((await ansibleJobsApi.get(failedId)).data);
            } catch (err) {
              console.warn('Could not load the failed job:', err);
            }
          }
        }
      }

      let fetchedCredentials: AnsibleCredential[] = [];
      let fetchedInventories: AnsibleInventory[] = [];
      try {
        const [credRes, invListRes] = await Promise.all([
          ansibleCredentialsApi.list(orgName!),
          ansibleInventoriesApi.list(orgName!),
        ]);
        fetchedCredentials = (credRes.data || []).map(getAnsibleCredentialFromJsonApi);
        fetchedInventories = (invListRes.data || []).map(getAnsibleInventoryFromJsonApi);
      } catch (err) {
        console.warn('Failed to load credentials/inventories:', err);
      }

      let fetchedVariableSets: VariableSet[] = [];
      try {
        const assignedSets = await variableSetsApi.listByJobTemplate(templateId!);
        const setsWithDetails = await Promise.all(
          assignedSets.map(async (vs) => {
            try {
              const fullSet = await variableSetsApi.get(orgName!, vs.id);
              return fullSet;
            } catch (err) {
              console.error(`Failed to load details for variable set ${vs.id}:`, err);
              return null;
            }
          })
        );
        fetchedVariableSets = setsWithDetails.filter((vs): vs is VariableSet => vs !== null);
      } catch (err) {
        console.warn('Failed to load variable sets for job template:', err);
      }

      let fetchedTemplateVariables: TemplateVariable[] = [];
      try {
        const vars = await ansibleJobTemplatesApi.listVariables(templateId!);
        fetchedTemplateVariables = Array.isArray(vars) ? vars : [];
      } catch (err) {
        console.warn('Failed to load template variables:', err);
      }

      return {
        template: tmpl,
        playbook: fetchedPlaybook,
        inventory: fetchedInventory,
        recentJobs: relatedJobs,
        failedJob,
        credentials: credentialsForProject(fetchedCredentials, tmpl.project_id),
        inventories: fetchedInventories,
        variableSets: fetchedVariableSets,
        templateVariables: fetchedTemplateVariables,
      };
    },
    enabled: !!templateId && !!orgName,
  });

  // Derive component variables from query data
  const template = queryData?.template ?? null;
  const playbook = queryData?.playbook ?? null;
  const inventory = queryData?.inventory ?? null;
  const recentJobs = queryData?.recentJobs ?? null;
  const credentials = useMemo(() => queryData?.credentials ?? [], [queryData?.credentials]);
  const inventories = useMemo(() => queryData?.inventories ?? [], [queryData?.inventories]);
  const variableSets = useMemo(() => queryData?.variableSets ?? [], [queryData?.variableSets]);
  const templateVariables = useMemo(() => queryData?.templateVariables ?? [], [queryData?.templateVariables]);

  // The pools a launch in the template's project may use (#1376): the edit dialog's pool choices
  // and the names the identity card shows, readable without pool management. Null is an API
  // without the read, which keeps the earlier pool choices.
  const { data: launchPools, isSuccess: launchPoolsRead } = useQuery({
    queryKey: ['ansibleLaunchPools', 'project', template?.project_id],
    queryFn: () => readLaunchPools(() => ansibleLaunchPoolsApi.forProject(template!.project_id)),
    enabled: !!template?.project_id,
  });
  // The organization's agent pools, which only a pool manager may list, are read only against an
  // API without the launch-pools read: for the edit dialog's choices and the pool names.
  const { data: agentPools = NO_AGENT_POOLS } = useQuery<AgentPool[]>({
    queryKey: ['agentPools', orgName],
    queryFn: async () => (await agentPoolsApi.list(orgName!)).data || [],
    enabled: !!orgName && launchPoolsRead && !launchPools,
  });
  // The API has template job types when the template read carries one, or the launch-pools read
  // answered. Against an older API the page shows and sends none of them.
  const jobTypesSupported = template?.job_type !== undefined || !!launchPools;
  const templateJobType: AnsibleTemplateJobType = template?.job_type ?? 'run';
  // The identity card's reads: the effective pool's name, the inventory's host count (the hosts
  // list's total), and the attached credentials.
  const poolNames = useMemo(
    () => new Map([...(launchPools?.pools ?? []), ...agentPools].map((p) => [p.id, p.name])),
    [launchPools, agentPools],
  );
  const inventoryId = template?.inventory_id;
  const { data: hostCount } = useQuery({
    queryKey: ['inventoryHostCount', inventoryId],
    queryFn: async () => {
      const res = await ansibleHostsApi.list(inventoryId!, { page: 1, pageSize: 1 });
      return res.meta?.pagination?.['total-count'] ?? (res.data ?? []).length;
    },
    enabled: !!inventoryId,
  });
  const { data: attachedCredentials = [] } = useTemplateCredentials(templateId ?? '');
  const { data: notificationAttachments } = useTemplateNotifications(templateId ?? '');
  const { data: teamAccess } = useTemplateAccess(templateId ?? '');
  // Every page of the schedule list narrowed to this template. An API without the filter answers
  // with every schedule, so the rows are narrowed here too; null when the read is refused.
  const { data: schedules } = useQuery({
    queryKey: ['templateSchedules', orgName, templateId],
    queryFn: async (): Promise<AnsibleSchedule[] | null> => {
      try {
        const { items } = await fetchAllPages((page, pageSize) =>
          ansibleSchedulesApi.list(orgName!, { page, pageSize }, { jobTemplateId: templateId! }));
        return items.map(getAnsibleScheduleFromJsonApi).filter((sch) => sch.job_template_id === templateId);
      } catch {
        return null;
      }
    },
    enabled: !!orgName && !!templateId,
  });
  const { session } = useAuth();
  const [dismissedFailure, dismissFailure] = useFailureDismissal(session?.user.id ?? 'anonymous', templateId ?? '', 'job-template');

  // Auto-open edit dialog if ?edit=true in URL. The open is a guarded during-render
  // state set; the URL param is cleared in an effect (router navigation, not state).
  if (!loading && searchParams.get('edit') === 'true' && !editParamHandled) {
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
      setEditForm({
        name: template.name || '',
        description: template.description || '',
        limit: template.limit || '',
        tags: template.tags || '',
        skip_tags: template.skip_tags || '',
        verbosity: template.verbosity || 0,
        forks: template.forks || 5,
        inventory_id: template.inventory_id || '',
        agent_pool_id: template.agent_pool_id || '',
        enabled: template.enabled,
        timeout_minutes: minutesText(template.timeout_seconds),
        run_image_id: template.run_image_id ?? '',
        identity_binding_id: template.identity_binding_id ?? '',
        allow_simultaneous: template.allow_simultaneous,
        retention_days: template.retention_days == null ? '' : String(template.retention_days),
        job_slice_count: template.job_slice_count || 1,
        allow_callbacks: template.allow_callbacks,
        launch_on_webhook: template.launch_on_webhook,
      });
      setEditRunMode({
        job_type: template.job_type ?? 'run',
        diff_mode: template.diff_mode ?? false,
        ask_job_type_on_launch: template.ask_job_type_on_launch ?? false,
        ask_diff_mode_on_launch: template.ask_diff_mode_on_launch ?? false,
      });
      setEditPlaybookSelection(template.playbook_id ? { kind: 'registered', playbookId: template.playbook_id } : null);
    }
  }

  // Load registered playbooks while the edit dialog is open (async setState in .then - not a
  // synchronous effect set).
  useEffect(() => {
    if (!editDialogOpen || !orgName) return;
    void fetchAllPages((page, pageSize) =>
      ansiblePlaybooksApi.listByOrganization(orgName, { page, pageSize }))
      .then(({ items }) => setEditPlaybooks(items.map(getAnsiblePlaybookFromJsonApi)))
      .catch((err) => console.error('Failed to load playbooks:', err));
  }, [editDialogOpen, orgName]);

  // Initialize launch overrides each time the launch dialog opens.
  const [prevLaunchDialogOpen, setPrevLaunchDialogOpen] = useState(launchDialogOpen);
  if (launchDialogOpen !== prevLaunchDialogOpen) {
    setPrevLaunchDialogOpen(launchDialogOpen);
    if (launchDialogOpen && template) {
      setLaunchOverrides({
        extra_vars: template.extra_vars ? JSON.stringify(template.extra_vars, null, 2) : '',
        limit: template.limit || '',
        tags: template.tags || '',
        skip_tags: template.skip_tags || '',
        job_type: template.job_type ?? 'run',
        diff_mode: template.diff_mode ?? false,
      });
    }
  }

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

    setSaving(true);
    try {
      // A repository-file selection registers the playbook now (find-or-create).
      const { playbookId } = await resolvePlaybookSelection(orgName || '', editPlaybookSelection, template.project_id);
      const updateData = {
        name: editForm.name,
        description: editForm.description || undefined,
        limit: editForm.limit || undefined,
        tags: editForm.tags || undefined,
        skip_tags: editForm.skip_tags || undefined,
        verbosity: editForm.verbosity,
        forks: editForm.forks,
        enabled: editForm.enabled,
        timeout_seconds: editTimeout.seconds ?? 0,
        run_image_id: editForm.run_image_id,
        identity_binding_id: editForm.identity_binding_id,
        allow_simultaneous: editForm.allow_simultaneous,
        // '' = inherit org setting; the API clears the override on -1
        retention_days: editForm.retention_days === '' ? -1 : Number(editForm.retention_days),
        job_slice_count: editForm.job_slice_count,
        allow_callbacks: editForm.allow_callbacks,
        launch_on_webhook: editForm.launch_on_webhook,
        playbook_id: playbookId,
        inventory_id: editForm.inventory_id,
        // Credentials are managed by the Credentials card (the set is the source
        // of truth), so the edit dialog deliberately leaves them untouched.
        agent_pool_id: editForm.agent_pool_id === '' ? '' : (editForm.agent_pool_id || undefined),
        ...(jobTypesSupported ? editRunMode : {}),
      };
      
      // Debug logging (only in development)
      if (import.meta.env.DEV) {
        console.log('[DEBUG] JobTemplateDetail.handleUpdate: Sending update request:', {
          template_id: template.id,
          inventory_id: updateData.inventory_id,
        });
      }
      
      await ansibleJobTemplatesApi.update(template.id, updateData);
      await refetch();
      // The list shows the name, the description and the enabled badge.
      void queryClient.invalidateQueries({ queryKey: listQueryKey });
      // A repository-file selection registered a playbook, which the Playbooks page lists.
      void queryClient.invalidateQueries({ queryKey: ['playbooks', orgName] });
      setEditDialogOpen(false);
      toast.success('Job template updated successfully');
    } catch (err: unknown) {
      console.error('Failed to update job template:', err);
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

  const handleLaunch = async () => {
    if (!template) return;

    setLaunching(true);
    try {
      let parsedExtraVars: Record<string, unknown> | undefined = undefined;
      if (launchOverrides.extra_vars.trim()) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(launchOverrides.extra_vars) as unknown;
        } catch {
          toast.error('Invalid JSON in extra variables');
          setLaunching(false);
          return;
        }
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
          toast.error('Extra variables must be a JSON object');
          setLaunching(false);
          return;
        }
        parsedExtraVars = parsed as Record<string, unknown>;
      }

      // The dialog opens with the template's limit, tags and skip tags filled in, so the three
      // fields are sent as they stand: the job runs with what the dialog shows, and a field the
      // user emptied drops the template's value instead of silently falling back to it.
      // The job type and diff mode go as the dialog shows them (#1376). The API accepts a value
      // equal to the template's and refuses a different one the template does not prompt for, so a
      // template changed since this page loaded is refused instead of launched as something the
      // dialog did not show. An older API refuses both as attributes it does not read.
      const res = await ansibleJobTemplatesApi.launch(template.id, {
        extra_vars: parsedExtraVars,
        limit: launchOverrides.limit,
        tags: launchOverrides.tags,
        skip_tags: launchOverrides.skip_tags,
        ...(jobTypesSupported ? { job_type: launchOverrides.job_type, diff_mode: launchOverrides.diff_mode } : {}),
      });
      const job = getAnsibleJobFromJsonApi(res.data);
      toast.success('Job launched successfully');
      setLaunchDialogOpen(false);
      // The launch added a job: this page lists it under "Recent Jobs" and the list shows it as
      // the template's last run. Without this, the Back button returns to a page that is up to
      // thirty seconds behind (#896).
      void queryClient.invalidateQueries({ queryKey: ['jobTemplateDetail', template.id] });
      void queryClient.invalidateQueries({ queryKey: listQueryKey });
      // Navigate to the job detail page
      void Promise.resolve(navigate(`/app/${orgName}/ansible/jobs/${job.id}`));
    } catch (err: unknown) {
      console.error('Failed to launch job:', err);
      const message = err instanceof Error ? err instanceof Error ? err.message : 'Unknown error' : 'Failed to launch job';
      toast.error(message);
    } finally {
      setLaunching(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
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
  const jobsVisible = runs !== null && recentJobs !== null;
  const jobs = jobsVisible ? newestJobs(recentJobs) : [];
  // An API without failed-job-id: the newest failed job among those loaded.
  const latestFailure = jobsVisible ? (queryData?.failedJob ?? (runs.some((r) => r.failed_job_id) ? null : latestFailedJob(jobs))) : null;
  const showFailure = latestFailure !== null && latestFailure.id !== dismissedFailure;
  const banner = templateBanner(template, playbook);
  const runsFrom = playbook ? launchRuns(playbook) : null;
  const poolId = effective?.agent_pool_id?.value;
  const poolName = effective?.agent_pool_id === undefined ? undefined : poolId ? (poolNames?.get(poolId) ?? poolId) : null;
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
    ['Forks', String(template.forks ?? 5)],
    ['Privilege escalation', template.become ? 'on (become)' : 'off'],
    ...(jobTypesSupported ? [['Job type', templateJobType === 'check' ? 'Check' : 'Run'] as [string, React.ReactNode]] : []),
    ['Diff mode', template.diff_mode ? 'on' : 'off'],
    ...(jobTypesSupported
      ? [
          ['Prompt for job type on launch', template.ask_job_type_on_launch ? 'yes' : 'no'],
          ['Prompt for diff mode on launch', template.ask_diff_mode_on_launch ? 'yes' : 'no'],
        ] as [string, React.ReactNode][]
      : []),
    ['Timeout', <>{formatTimeout(effective?.run_timeout?.value ?? template.timeout_seconds)}{inherited(effective?.run_timeout?.level)}</>],
    ['Job slices', String(template.job_slice_count || 1)],
    ['Concurrent jobs', template.allow_simultaneous ? 'allowed' : 'not allowed'],
    ['Provisioning callbacks', template.allow_callbacks ? 'on' : 'off'],
    ['Launch on push', template.launch_on_webhook ? 'on' : 'off'],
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

        <IdentityCard
          orgName={orgName ?? ''}
          template={template}
          playbook={playbook ? { id: playbook.id, name: playbook.name } : null}
          runsCommit={runsFrom?.kind === 'commit' ? runsFrom.commit : null}
          inventory={inventory ? { id: inventory.id, name: inventory.name } : null}
          hostCount={hostCount}
          credentials={attachedCredentials.map((c) => ({ id: c.id, name: c.name, type: c.credential_type }))}
          poolName={poolName}
          poolInherited={inheritedFrom(effective?.agent_pool_id?.level)}
          timeoutSeconds={effective?.run_timeout?.value ?? template.timeout_seconds}
          timeoutInherited={inheritedFrom(effective?.run_timeout?.level)}
        />

        <TemplateTiles runs={runs} next={nextRun(template, schedules === undefined ? [] : schedules)} onOpen={setSection} />

        <Tabs value={section} onValueChange={(v) => { setSection(v as TemplateSection); }} className="space-y-4">
          <SectionSelectorBar
            phoneGrid
            actions={
              <>
                {section === 'jobs' && jobsVisible && (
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
                {section === 'notifications' && canManageJobTemplates && (
                  <GradientButton ramp="app" emphasis="secondary" size="sm" className="min-h-11 w-auto sm:min-h-8" onClick={() => { setAttachOpen(true); }}>
                    <Plus className="h-4 w-4 mr-2" />
                    Attach
                  </GradientButton>
                )}
                {section === 'schedules' && canManageJobTemplates && (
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
              count={jobsVisible ? jobs.length : undefined}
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
            {!jobsVisible ? (
              <PageEmptyState icon={Play} title="You cannot see this template's jobs" description="Your access lets you read this template but not its project's jobs." />
            ) : jobs.length === 0 ? (
              <PageEmptyState icon={Play} title="No jobs yet" description="Launch the template, or add a schedule, to run it." />
            ) : (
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
              <TemplateCredentialsCard templateId={template.id} canManage={canManageJobTemplates} orgCredentials={credentials} />
            </SettingsSection>
          </TabsContent>

          <TabsContent value="variables" className="mt-0 space-y-6">
            <VariablesSection
              orgName={orgName ?? ''}
              templateId={template.id}
              templateVariables={templateVariables}
              extraVars={template.extra_vars ?? {}}
              variableSets={variableSets.map((vs) => ({ id: vs.id, name: vs.name, variables: vs.variables }))}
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
            <SchedulesSection orgName={orgName ?? ''} schedules={schedules ?? []} templateEnabled={template.enabled} />
          </TabsContent>

          <TabsContent value="notifications" className="mt-0">
            <TemplateNotificationsCard
              templateId={template.id}
              orgName={orgName ?? ''}
              canManage={canManageJobTemplates}
              attachOpen={attachOpen}
              onAttachOpenChange={setAttachOpen}
            />
          </TabsContent>

          <TabsContent value="access" className="mt-0">
            <TemplateAccessCard templateId={template.id} />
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
              <Input
                id="var-value"
                aria-describedby="var-value-hint"
                type={variableForm.sensitive ? 'password' : 'text'}
                value={variableForm.value}
                onChange={(e) => setVariableForm({ ...variableForm, value: e.target.value })}
                placeholder={editingTemplateVariable?.sensitive ? 'Enter new value (current value is hidden)' : 'variable_value'}
              />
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
                await refetch();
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
                    await refetch();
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
          <div className="space-y-4 py-4 max-h-[calc(100vh-200px)] overflow-y-auto">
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
              <div className="space-y-2">
                <Label htmlFor="forks">Forks</Label>
                <Input
                  id="forks"
                  type="number"
                  min="1"
                  value={editForm.forks}
                  onChange={(e) => setEditForm({ ...editForm, forks: parseInt(e.target.value) || 5 })}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="timeout_minutes">Timeout (minutes)</Label>
                <Input
                  id="timeout_minutes"
                  type="number"
                  min={0}
                  max={MAX_RUN_TIMEOUT_MINUTES}
                  step="any"
                  inputMode="decimal"
                  aria-invalid={!!editTimeout.error}
                  value={editForm.timeout_minutes}
                  onChange={(e) => setEditForm({ ...editForm, timeout_minutes: e.target.value })}
                  placeholder="Inherit"
                />
                <FieldHint size="sm">Empty or 0 uses the project's, then the organization's, then the platform default. A job exceeding it is stopped.</FieldHint>
                {editTimeout.error && <FieldError size="sm" data-testid="template-timeout-error">{editTimeout.error}</FieldError>}
                {!editTimeout.error && !editTimeout.seconds && (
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
                  Auto-launch this template when its playbook's repository receives a push. Pair with the playbook's "fresh" source mode to always run the pushed commit.
                </FieldHint>
              </div>
              <Switch
                id="launch_on_webhook"
                checked={editForm.launch_on_webhook}
                onCheckedChange={(checked) => setEditForm({ ...editForm, launch_on_webhook: checked })}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="tags">Tags</Label>
                <Input
                  id="tags"
                  value={editForm.tags}
                  onChange={(e) => setEditForm({ ...editForm, tags: e.target.value })}
                  placeholder="Comma-separated tags"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="skip_tags">Skip Tags</Label>
                <Input
                  id="skip_tags"
                  value={editForm.skip_tags}
                  onChange={(e) => setEditForm({ ...editForm, skip_tags: e.target.value })}
                  placeholder="Comma-separated tags to skip"
                />
              </div>
            </div>
            <PlaybookSourcePicker
              key={String(editDialogOpen)}
              organizationName={orgName || ''}
              // A job runs a playbook of its own project only.
              playbooks={editPlaybooks.filter((pb) => pb.project_id === template.project_id)}
              offeredOnly
              value={editPlaybookSelection}
              onChange={setEditPlaybookSelection}
            />
            {playbook && playbook.project_id !== template.project_id
              && editPlaybookSelection?.kind === 'registered' && editPlaybookSelection.playbookId === playbook.id && (
              <p className="text-sm text-destructive">
                The current playbook belongs to another project, so this template cannot be launched. Choose a playbook of this project.
              </p>
            )}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="inventory_id">Inventory *</Label>
                <Select
                  value={editForm.inventory_id}
                  onValueChange={(value) => setEditForm({ ...editForm, inventory_id: value })}
                >
                  <SelectTrigger>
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
              value={editForm.agent_pool_id}
              onChange={(agentPoolId) => { setEditForm({ ...editForm, agent_pool_id: agentPoolId }); }}
            />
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
              poolId={editForm.agent_pool_id || undefined}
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
            <GradientButton ramp="app" className="w-auto px-4 py-2" onClick={() => { void handleUpdate(); }} disabled={saving || !!editTimeout.error}>
              {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              Save Changes
            </GradientButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Launch Dialog */}
      <Dialog open={launchDialogOpen} onOpenChange={setLaunchDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Launch Job</DialogTitle>
            <DialogDescription>
              Launch a job from this template. You can override the default settings.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            {jobTypesSupported && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="launch_job_type">Job type</Label>
                  <Select
                    value={launchOverrides.job_type}
                    onValueChange={(value) => setLaunchOverrides({ ...launchOverrides, job_type: value === 'check' ? 'check' : 'run' })}
                    disabled={!template.ask_job_type_on_launch}
                  >
                    <SelectTrigger id="launch_job_type">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="run">Run</SelectItem>
                      <SelectItem value="check">Check</SelectItem>
                    </SelectContent>
                  </Select>
                  {!template.ask_job_type_on_launch && (
                    <FieldHint size="sm">Set by the template, which does not prompt for it.</FieldHint>
                  )}
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-3 rounded-md border px-3 py-2">
                    <Label htmlFor="launch_diff_mode">Diff mode</Label>
                    <Switch
                      id="launch_diff_mode"
                      checked={launchOverrides.diff_mode}
                      onCheckedChange={(checked) => setLaunchOverrides({ ...launchOverrides, diff_mode: checked })}
                      disabled={!template.ask_diff_mode_on_launch}
                    />
                  </div>
                  {!template.ask_diff_mode_on_launch && (
                    <FieldHint size="sm">Set by the template, which does not prompt for it.</FieldHint>
                  )}
                </div>
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="launch_limit">Limit (optional)</Label>
              <Input
                id="launch_limit"
                value={launchOverrides.limit}
                onChange={(e) => setLaunchOverrides({ ...launchOverrides, limit: e.target.value })}
                placeholder="Host pattern (e.g., webservers)"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="launch_tags">Tags (optional)</Label>
              <Input
                id="launch_tags"
                value={launchOverrides.tags}
                onChange={(e) => setLaunchOverrides({ ...launchOverrides, tags: e.target.value })}
                placeholder="Comma-separated tags"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="launch_skip_tags">Skip Tags (optional)</Label>
              <Input
                id="launch_skip_tags"
                value={launchOverrides.skip_tags}
                onChange={(e) => setLaunchOverrides({ ...launchOverrides, skip_tags: e.target.value })}
                placeholder="Comma-separated tags to skip"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="launch_extra_vars">Extra Variables (JSON, optional)</Label>
              <Textarea
                id="launch_extra_vars"
                value={launchOverrides.extra_vars}
                onChange={(e) => setLaunchOverrides({ ...launchOverrides, extra_vars: e.target.value })}
                placeholder='{"key": "value"}'
                rows={4}
                mono
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLaunchDialogOpen(false)}>
              Cancel
            </Button>
            <GradientButton ramp="app" className="w-auto px-4 py-2" onClick={() => { void handleLaunch(); }} disabled={launching}>
              {launching && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              Launch Job
            </GradientButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
