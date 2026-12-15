// Copyright (c) 2025 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { memo, useCallback, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { useOrganization } from '@/contexts/OrganizationContext';
import { usePermissions } from '@/hooks/usePermissions';
import {
  ansibleSchedulesApi,
  ansibleJobTemplatesApi,
  ansibleWorkflowsApi,
  ansibleInventoriesApi,
  type AnsibleSchedule,
  type ScheduleType,
  type ScheduleStatus,
  type CreateScheduleInput,
} from '@/api/ansible';
import {
  getAnsibleScheduleFromJsonApi,
  getAnsibleJobTemplateFromJsonApi,
  getAnsibleInventoryFromJsonApi,
} from '@/utils/ansible-jsonapi';
import { fetchAllPages } from '@/lib/pagination';
import { Pager } from '@/components/ui/pager';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { Input } from '@/components/ui/input';
import { SearchField } from '@/components/ui/search-field';
import { Badge } from '@/components/ui/badge';
import { RAMPS } from '@/lib/ramps';
import { cn } from '@/lib/utils';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Field, FieldHint } from '@/components/ui/field';
import { Combobox } from '@/components/ui/combobox';
import { Textarea } from '@/components/ui/textarea';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Plus,
  MoreVertical,
  Loader2,
  CheckCircle,
  AlertCircle,
  Clock,
  Calendar,
  Play,
  Pause,
  Trash2,
  RefreshCw,
  Search,
  Globe,
} from 'lucide-react';
import { toast } from '@/lib/toast';
import { scheduleTimezones } from '@/lib/schedules/timezones';

// Common cron presets
const CRON_PRESETS = [
  { label: 'Every 15 minutes', value: '*/15 * * * *' },
  { label: 'Every hour', value: '0 * * * *' },
  { label: 'Every day at midnight', value: '0 0 * * *' },
  { label: 'Every day at 2 AM', value: '0 2 * * *' },
  { label: 'Every day at 9 AM', value: '0 9 * * *' },
  { label: 'Weekdays at 9 AM', value: '0 9 * * 1-5' },
  { label: 'Every Sunday at midnight', value: '0 0 * * 0' },
  { label: 'First day of month at midnight', value: '0 0 1 * *' },
];


// The label of each schedule type, the same in the create dialog, the badge and the filter.
const SCHEDULE_TYPE_LABELS: Record<ScheduleType, string> = {
  job_template: 'Job Template',
  inventory_source: 'Inventory source sync',
  playbook_sync: 'Playbook VCS Sync',
  workflow: 'Workflow',
  inventory_sync: 'Inventory sync',
};

// What an Inventory sync schedule's form says about eligibility and what each sync does (#1112).
// Shown in front of the notice when no inventory reads as sync-schedulable (#1333).
const NO_SCHEDULABLE_INVENTORY = 'No inventory has synced successfully yet; sync one first.';

const INVENTORY_SYNC_NOTICE =
  'Only an inventory whose file has synced successfully once can be synced on a schedule. ' +
  'Each sync applies the file: hosts and groups it no longer lists are removed with their hand-set values, ' +
  'hand-made hosts and variables from before this release are replaced, and a hand edit saved while a sync applies can be lost. ' +
  'Sync by hand once and check the hosts before scheduling.';

const EMPTY_SCHEDULE_FORM: CreateScheduleInput = {
  name: '',
  description: '',
  type: 'job_template',
  cron: '0 2 * * *',
  timezone: 'UTC',
};

// Format relative time for next run
function formatNextRun(dateString?: string): string {
  if (!dateString) return 'Not scheduled';
  
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = date.getTime() - now.getTime();
  
  if (diffMs < 0) return 'Overdue';
  
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffMins < 60) return `in ${diffMins} minute${diffMins !== 1 ? 's' : ''}`;
  if (diffHours < 24) return `in ${diffHours} hour${diffHours !== 1 ? 's' : ''}`;
  if (diffDays < 7) return `in ${diffDays} day${diffDays !== 1 ? 's' : ''}`;
  return date.toLocaleDateString();
}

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

// The create dialog's time zone picker: every zone the browser knows (a few hundred), searchable.
// It is memoized so typing in the other fields of the dialog does not rebuild the option list.
const TimezoneSelect = memo(function TimezoneSelect({ value, onChange }: { value: string; onChange: (timezone: string) => void }) {
  return (
    <Combobox
      id="schedule-timezone"
      icon={<Globe />}
      placeholder="Select timezone"
      searchPlaceholder="Search time zones"
      options={scheduleTimezones(value).map((tz) => ({ value: tz, label: tz }))}
      value={value}
      onValueChange={onChange}
    />
  );
});

export default function Schedules() {
  const { orgName } = useParams<{ orgName: string }>();
  const { currentOrg } = useOrganization();
  const selectedOrg = orgName || currentOrg?.name || '';
  const { canManageSchedules } = usePermissions(selectedOrg);

  const { data: queryData, isLoading: loading, isError: loadFailed, refetch: refetchSchedules } = useQuery({
    queryKey: ['schedules', selectedOrg],
    queryFn: async () => {
      // The schedule list's meta names the types the API accepts; an API without the meta offers
      // the types it always had, so Inventory sync appears only where the API serves it (#1112).
      let acceptedTypes: string[] | undefined;
      let createAttributes: string[] | undefined;
      const [schedulesRes, templatesRes, workflowsRes, inventoriesRes] = await Promise.all([
        fetchAllPages(
          (page, pageSize) => ansibleSchedulesApi.list(selectedOrg, { page, pageSize }),
          (meta) => {
            acceptedTypes ??= meta?.['schedule-types'];
            // An API that accepts status on create lists it here; an older one ignores it (#1324).
            createAttributes ??= meta?.['schedule-create-attributes'];
          },
        ),
        fetchAllPages((page, pageSize) => ansibleJobTemplatesApi.listByOrganization(selectedOrg, { page, pageSize })),
        ansibleWorkflowsApi.list(selectedOrg, { page: 1, pageSize: 100 }),
        fetchAllPages((page, pageSize) => ansibleInventoriesApi.list(selectedOrg, { page, pageSize })),
      ]);
      return {
        schedules: schedulesRes.items.map(getAnsibleScheduleFromJsonApi),
        jobTemplates: templatesRes.items.map(getAnsibleJobTemplateFromJsonApi),
        workflows: (workflowsRes.data || []).map((w) => ({ id: w.id, name: (w.attributes?.name as string) || '' })),
        vcsInventories: inventoriesRes.items.map(getAnsibleInventoryFromJsonApi).filter((inv) => inv.type === 'vcs'),
        offersInventorySync: acceptedTypes?.includes('inventory_sync') ?? false,
        offersCreateStatus: createAttributes?.includes('status') ?? false,
      };
    },
    enabled: !!selectedOrg,
  });

  const schedules = queryData?.schedules ?? [];
  const jobTemplates = queryData?.jobTemplates ?? [];
  const workflows = queryData?.workflows ?? [];
  const vcsInventories = queryData?.vcsInventories ?? [];
  const offersInventorySync = queryData?.offersInventorySync ?? false;
  const offersCreateStatus = queryData?.offersCreateStatus ?? false;
  // An API that reports sync-schedulable narrows the picker to the inventories a schedule may
  // target; against one without it every VCS inventory is offered, as before (#1333).
  const schedulableInventories = vcsInventories.filter((inv) => inv.sync_schedulable ?? true);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<ScheduleStatus | 'all'>('all');
  const [typeFilter, setTypeFilter] = useState<ScheduleType | 'all'>('all');
  const [schedPage, setSchedPage] = useState(1);
  
  // Create schedule state
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [scheduleForm, setScheduleForm] = useState<CreateScheduleInput>(EMPTY_SCHEDULE_FORM);
  // A stable setter, so the memoized zone picker does not re-render while other fields change.
  const setTimezone = useCallback((timezone: string) => {
    setScheduleForm((form) => ({ ...form, timezone }));
  }, []);
  
  // Action states
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  // The schedule the confirmation dialog is about. Nothing is deleted until it is confirmed.
  // It stays set after the dialog closes, so the wording does not change while it fades out.
  const [pendingDelete, setPendingDelete] = useState<AnsibleSchedule | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const handleCreate = async () => {
    if (!scheduleForm.name.trim()) {
      toast.error('Schedule name is required');
      return;
    }
    if (!scheduleForm.cron.trim()) {
      toast.error('Cron expression is required');
      return;
    }
    if (scheduleForm.type === 'job_template' && !scheduleForm.job_template_id) {
      toast.error('Please select a job template');
      return;
    }
    if (scheduleForm.type === 'workflow' && !scheduleForm.workflow_id) {
      toast.error('Please select a workflow');
      return;
    }
    if (scheduleForm.type === 'inventory_sync' && !scheduleForm.inventory_id) {
      toast.error('Please select an inventory');
      return;
    }

    setCreating(true);
    try {
      const res = await ansibleSchedulesApi.create(selectedOrg, scheduleForm);
      getAnsibleScheduleFromJsonApi(res.data);
      void refetchSchedules();
      setCreateDialogOpen(false);
      setScheduleForm(EMPTY_SCHEDULE_FORM);
      toast.success('Schedule created successfully');
    } catch (err: unknown) {
      console.error('Failed to create schedule:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to create schedule');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleStatus = async (schedule: AnsibleSchedule) => {
    setTogglingId(schedule.id);
    try {
      if (schedule.status === 'enabled') {
        await ansibleSchedulesApi.disable(schedule.id);
        void refetchSchedules();
        toast.success('Schedule disabled');
      } else {
        await ansibleSchedulesApi.enable(schedule.id);
        void refetchSchedules();
        toast.success('Schedule enabled');
      }
    } catch (err: unknown) {
      console.error('Failed to toggle schedule:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to toggle schedule');
    } finally {
      setTogglingId(null);
    }
  };

  const handleRunNow = async (scheduleId: string) => {
    setRunningId(scheduleId);
    try {
      const res = await ansibleSchedulesApi.runNow(scheduleId);
      // Run now answers once the run is requested: a job launched (it may be held) or a sync
      // queued for a launcher. The row shows which, and what it became. An inventory_sync run
      // that could request no sync answers failed with its reason (#1112).
      const ran = getAnsibleScheduleFromJsonApi(res.data);
      if (ran.last_run_status === 'failed') {
        toast.error(ran.last_run_error || 'The schedule ran and failed');
      } else {
        toast.success('Schedule triggered');
      }
      void refetchSchedules();
    } catch (err: unknown) {
      console.error('Failed to run schedule:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to run schedule');
    } finally {
      setRunningId(null);
    }
  };

  const handleDelete = async (scheduleId: string) => {
    setDeletingId(scheduleId);
    try {
      await ansibleSchedulesApi.delete(scheduleId);
      void refetchSchedules();
      toast.success('Schedule deleted');
    } catch (err: unknown) {
      console.error('Failed to delete schedule:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to delete schedule');
    } finally {
      setDeletingId(null);
    }
  };

  const confirmDelete = async () => {
    setConfirmingDelete(false);
    if (!pendingDelete) return;
    await handleDelete(pendingDelete.id);
  };

  const getStatusBadge = (status: ScheduleStatus) => {
    if (status === 'enabled') {
      return <Badge variant="default" className="bg-green-600"><CheckCircle className="h-3 w-3 mr-1" />Enabled</Badge>;
    }
    return <Badge variant="secondary"><Pause className="h-3 w-3 mr-1" />Disabled</Badge>;
  };

  const getTypeBadge = (type: ScheduleType) => (
    <Badge variant="outline">{SCHEDULE_TYPE_LABELS[type] ?? type}</Badge>
  );

  const getLastRunStatusBadge = (schedule: AnsibleSchedule) => {
    const status = schedule.last_run_status;
    if (!status) return null;
    // A failed run that started no job and no sync was refused before it began (a disabled
    // template or source, a target or config the scheduler cannot use), not failed while running.
    if (status === 'failed' && !schedule.last_job_id && !schedule.last_work_item_id) {
      return <Badge variant="destructive"><AlertCircle className="h-3 w-3 mr-1" />Launch refused</Badge>;
    }
    switch (status) {
      case 'successful':
        return <Badge variant="default" className="bg-green-600"><CheckCircle className="h-3 w-3 mr-1" />Success</Badge>;
      case 'failed':
        return <Badge variant="destructive"><AlertCircle className="h-3 w-3 mr-1" />Failed</Badge>;
      case 'running':
        return <Badge variant="secondary"><Loader2 className="h-3 w-3 mr-1 animate-spin" />Running</Badge>;
      case 'pending':
        // A launched job or a requested sync, waiting for a launcher.
        return (
          <Badge
            variant="outline"
            className="border-violet-500/30 bg-violet-500/10 text-violet-700 dark:border-violet-400/30 dark:bg-violet-400/10 dark:text-violet-300"
          >
            <Clock className={cn('h-3 w-3 mr-1', RAMPS.app.icon)} />Queued
          </Badge>
        );
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  // Filter schedules
  const filteredSchedules = schedules.filter((schedule: AnsibleSchedule) => {
    if (statusFilter !== 'all' && schedule.status !== statusFilter) return false;
    if (typeFilter !== 'all' && schedule.type !== typeFilter) return false;
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      return (
        schedule.name.toLowerCase().includes(query) ||
        schedule.description?.toLowerCase().includes(query) ||
        schedule.cron.includes(query)
      );
    }
    return true;
  });

  const SCHED_PAGE_SIZE = 15;
  const schedTotalPages = Math.max(1, Math.ceil(filteredSchedules.length / SCHED_PAGE_SIZE));
  const currentSchedPage = Math.min(schedPage, schedTotalPages);
  const paginatedSchedules = filteredSchedules.slice(
    (currentSchedPage - 1) * SCHED_PAGE_SIZE,
    currentSchedPage * SCHED_PAGE_SIZE,
  );

  const filtersActive = searchQuery !== '' || statusFilter !== 'all' || typeFilter !== 'all';
  const clearFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
    setTypeFilter('all');
    setSchedPage(1);
  };

  // Defined once and handed to both the header and the empty-state card: the header does not
  // render it while there is nothing to list, so the action never appears twice.
  const createAction = canManageSchedules ? (
    <GradientButton ramp="app" onClick={() => setCreateDialogOpen(true)} className="w-auto px-4 py-2">
      <Plus className="h-4 w-4 mr-2" />
      New Schedule
    </GradientButton>
  ) : undefined;
  const listState = loading
    ? 'loading'
    : loadFailed
      ? 'error'
      : schedules.length === 0 && !filtersActive
        ? 'empty'
        : 'ready';

  const header = (
    <PageHeader
      icon={Calendar}
      title="Schedules"
      subtitle="Manage scheduled job template runs and inventory syncs"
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

      <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Create Schedule</DialogTitle>
            <DialogDescription>
              Set up a recurring schedule to run jobs automatically.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4 max-h-[60vh] overflow-y-auto">
            <Field label="Name" required>
              <Input
                id="schedule-name"
                placeholder="nightly-backup"
                value={scheduleForm.name}
                onChange={(e) => setScheduleForm({ ...scheduleForm, name: e.target.value })}
              />
            </Field>
            <Field label="Description">
              <Textarea
                id="schedule-description"
                placeholder="Run backup playbook every night"
                value={scheduleForm.description}
                onChange={(e) => setScheduleForm({ ...scheduleForm, description: e.target.value })}
              />
            </Field>
            <Field label="Schedule Type" htmlFor="schedule-type">
              <Select
                value={scheduleForm.type}
                onValueChange={(value: ScheduleType) =>
                  // A new type starts with no target, so no other type's selection is sent with it.
                  setScheduleForm({
                    ...scheduleForm,
                    type: value,
                    job_template_id: undefined,
                    inventory_source_id: undefined,
                    playbook_id: undefined,
                    workflow_id: undefined,
                    inventory_id: undefined,
                  })
                }
              >
                <SelectTrigger id="schedule-type">
                  <SelectValue placeholder="Select type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="job_template">{SCHEDULE_TYPE_LABELS.job_template}</SelectItem>
                  <SelectItem value="inventory_source">{SCHEDULE_TYPE_LABELS.inventory_source}</SelectItem>
                  <SelectItem value="playbook_sync">{SCHEDULE_TYPE_LABELS.playbook_sync}</SelectItem>
                  <SelectItem value="workflow">{SCHEDULE_TYPE_LABELS.workflow}</SelectItem>
                  {offersInventorySync && (
                    <SelectItem value="inventory_sync">{SCHEDULE_TYPE_LABELS.inventory_sync}</SelectItem>
                  )}
                </SelectContent>
              </Select>
            </Field>

            {scheduleForm.type === 'workflow' && (
              <Field label="Workflow" required>
                <Combobox
                  id="schedule-workflow"
                  icon={<Search />}
                  placeholder="Select workflow"
                  searchPlaceholder="Search workflows"
                  options={workflows.map((wf) => ({ value: wf.id, label: wf.name }))}
                  value={scheduleForm.workflow_id}
                  onValueChange={(value) => setScheduleForm({ ...scheduleForm, workflow_id: value })}
                />
              </Field>
            )}

            {scheduleForm.type === 'job_template' && (
              <Field label="Job Template" required>
                <Combobox
                  id="schedule-template"
                  icon={<Search />}
                  placeholder="Select job template"
                  searchPlaceholder="Search job templates"
                  options={jobTemplates.map((template) => ({ value: template.id, label: template.name }))}
                  value={scheduleForm.job_template_id}
                  onValueChange={(value) => setScheduleForm({ ...scheduleForm, job_template_id: value })}
                />
              </Field>
            )}

            {scheduleForm.type === 'inventory_sync' && (
              <Field
                label="Inventory"
                required
                hint={schedulableInventories.length === 0 ? `${NO_SCHEDULABLE_INVENTORY} ${INVENTORY_SYNC_NOTICE}` : INVENTORY_SYNC_NOTICE}
                hintSize="sm"
              >
                <Combobox
                  id="schedule-inventory"
                  icon={<Search />}
                  placeholder="Select VCS inventory"
                  searchPlaceholder="Search inventories"
                  options={schedulableInventories.map((inv) => ({ value: inv.id, label: inv.name }))}
                  value={scheduleForm.inventory_id}
                  onValueChange={(value) => setScheduleForm({ ...scheduleForm, inventory_id: value })}
                />
              </Field>
            )}

            <Field
              label="Cron Expression"
              required
              htmlFor="schedule-cron"
              hint={'Format: minute hour day month weekday (e.g., "0 2 * * *" = every day at 2 AM)'}
              hintSize="sm"
            >
              <div className="flex gap-2">
                <Input
                  id="schedule-cron"
                  mono
                  placeholder="0 2 * * *"
                  aria-describedby="schedule-cron-hint"
                  value={scheduleForm.cron}
                  onChange={(e) => setScheduleForm({ ...scheduleForm, cron: e.target.value })}
                  className="flex-1"
                />
                <Select
                  value=""
                  onValueChange={(value) => setScheduleForm({ ...scheduleForm, cron: value })}
                >
                  <SelectTrigger className="w-[180px]" aria-label="Cron presets">
                    <SelectValue placeholder="Presets" />
                  </SelectTrigger>
                  <SelectContent>
                    {CRON_PRESETS.map(preset => (
                      <SelectItem key={preset.value} value={preset.value}>
                        {preset.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </Field>

            <Field label="Timezone" htmlFor="schedule-timezone">
              <TimezoneSelect value={scheduleForm.timezone || 'UTC'} onChange={setTimezone} />
            </Field>

            {offersCreateStatus && (
              <div className="flex items-center justify-between rounded-md border p-3">
                <div>
                  <Label htmlFor="schedule-start-enabled">Start enabled</Label>
                  <FieldHint size="sm">Off creates the schedule disabled: it does not run until you enable it.</FieldHint>
                </div>
                <Switch
                  id="schedule-start-enabled"
                  checked={scheduleForm.status !== 'disabled'}
                  onCheckedChange={(checked) =>
                    setScheduleForm({ ...scheduleForm, status: checked ? undefined : 'disabled' })
                  }
                />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateDialogOpen(false)}>
              Cancel
            </Button>
            <GradientButton ramp="app" className="w-auto px-4 py-2" onClick={() => { void handleCreate(); }} disabled={creating}>
              {creating && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Create Schedule
            </GradientButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Stats Cards */}
      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Schedules</CardTitle>
            <Calendar className="h-4 w-4 text-blue-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{schedules.length}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Active</CardTitle>
            <CheckCircle className="h-4 w-4 text-green-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-600">
              {schedules.filter(s => s.status === 'enabled').length}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Disabled</CardTitle>
            <Pause className="h-4 w-4 text-yellow-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-yellow-600">
              {schedules.filter(s => s.status === 'disabled').length}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Runs</CardTitle>
            <RefreshCw className="h-4 w-4 text-purple-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {schedules.reduce((sum, s) => sum + s.run_count, 0)}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <div className="flex items-center gap-4">
        <SearchField
          className="flex-1 max-w-sm"
          classicInset="pl-9"
          placeholder="Search schedules..."
          aria-label="Search schedules"
          value={searchQuery}
          onChange={(e) => { setSearchQuery(e.target.value); setSchedPage(1); }}
        />
        <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v as ScheduleStatus | 'all'); setSchedPage(1); }}>
          <SelectTrigger className="w-[150px]">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            <SelectItem value="enabled">Enabled</SelectItem>
            <SelectItem value="disabled">Disabled</SelectItem>
          </SelectContent>
        </Select>
        <Select value={typeFilter} onValueChange={(v) => { setTypeFilter(v as ScheduleType | 'all'); setSchedPage(1); }}>
          <SelectTrigger className="w-[180px]" aria-label="Filter by type">
            <SelectValue placeholder="Type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Types</SelectItem>
            {(Object.keys(SCHEDULE_TYPE_LABELS) as ScheduleType[])
              .filter((type) => type !== 'inventory_sync' || offersInventorySync)
              .map((type) => (
                <SelectItem key={type} value={type}>{SCHEDULE_TYPE_LABELS[type]}</SelectItem>
              ))}
          </SelectContent>
        </Select>
      </div>

      {/* Schedules Table */}
      {filteredSchedules.length === 0 ? (
        <PageEmptyState
          icon={Calendar}
          title="No schedules found"
          description={filtersActive
            ? 'No schedules match your current filters.'
            : 'Create a schedule to automatically run job templates on a recurring basis.'}
          action={loadFailed ? undefined : createAction}
          filtered={filtersActive}
          onClearFilters={clearFilters}
        />
      ) : (
        <>
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Cron</TableHead>
                <TableHead>Next Run</TableHead>
                <TableHead>Last Run</TableHead>
                <TableHead>Runs</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-[70px]"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginatedSchedules.map((schedule) => (
                <TableRow key={schedule.id}>
                  <TableCell>
                    <div>
                      <div className="font-medium">{schedule.name}</div>
                      {schedule.description && (
                        <div className="text-sm text-muted-foreground truncate max-w-[200px]">
                          {schedule.description}
                        </div>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>{getTypeBadge(schedule.type)}</TableCell>
                  <TableCell>
                    <code className="text-sm bg-muted px-1 py-0.5 rounded-sm">
                      {schedule.cron}
                    </code>
                    <div className="text-xs text-muted-foreground">{schedule.timezone}</div>
                  </TableCell>
                  <TableCell>
                    {schedule.status === 'enabled' ? (
                      <div className="flex items-center gap-1 text-sm">
                        <Clock className="h-3 w-3" />
                        {formatNextRun(schedule.next_run_at)}
                      </div>
                    ) : (
                      <span className="text-muted-foreground text-sm">-</span>
                    )}
                  </TableCell>
                  <TableCell>
                    {schedule.last_run_at ? (
                      <div>
                        <div className="text-sm">{formatRelativeTime(schedule.last_run_at)}</div>
                        {getLastRunStatusBadge(schedule)}
                        {schedule.last_run_error && (
                          <div className="mt-1 max-w-xs text-xs text-red-600 dark:text-red-400">{schedule.last_run_error}</div>
                        )}
                      </div>
                    ) : (
                      <span className="text-muted-foreground text-sm">Never</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <span className="font-medium">{schedule.run_count}</span>
                  </TableCell>
                  <TableCell>{getStatusBadge(schedule.status)}</TableCell>
                  <TableCell>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" aria-label="Schedule actions">
                          <MoreVertical className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {canManageSchedules && (
                          <DropdownMenuItem
                            onClick={() => { void handleRunNow(schedule.id); }}
                            disabled={runningId === schedule.id}
                          >
                            {runningId === schedule.id ? (
                              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                            ) : (
                              <Play className="h-4 w-4 mr-2" />
                            )}
                            Run Now
                          </DropdownMenuItem>
                        )}
                        {canManageSchedules && (
                          <DropdownMenuItem
                            onClick={() => { void handleToggleStatus(schedule); }}
                            disabled={togglingId === schedule.id}
                          >
                            {togglingId === schedule.id ? (
                              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                            ) : schedule.status === 'enabled' ? (
                              <Pause className="h-4 w-4 mr-2" />
                            ) : (
                              <Play className="h-4 w-4 mr-2" />
                            )}
                            {schedule.status === 'enabled' ? 'Disable' : 'Enable'}
                          </DropdownMenuItem>
                        )}
                        {canManageSchedules && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              className="text-destructive"
                              onClick={() => {
                                setPendingDelete(schedule);
                                setConfirmingDelete(true);
                              }}
                              disabled={deletingId === schedule.id}
                            >
                              {deletingId === schedule.id ? (
                                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                              ) : (
                                <Trash2 className="h-4 w-4 mr-2" />
                              )}
                              Delete
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
        <Pager page={currentSchedPage} totalPages={schedTotalPages} onPageChange={setSchedPage} />
        </>
      )}

      <ConfirmDialog
        open={confirmingDelete}
        onOpenChange={setConfirmingDelete}
        title={`Delete schedule "${pendingDelete?.name ?? ''}"?`}
        description={`"${pendingDelete?.name ?? ''}" will be removed and will no longer run. This action cannot be undone.`}
        confirmLabel="Delete schedule"
        variant="destructive"
        onConfirm={confirmDelete}
      />
    </Page>
  );
}
