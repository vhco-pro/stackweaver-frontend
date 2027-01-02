// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useOrganization } from '@/contexts/OrganizationContext';
import { usePermissions } from '@/hooks/usePermissions';
import { ansibleJobTemplatesApi, ansibleJobsApi, ansiblePlaybooksApi, ansibleSchedulesApi, type AnsibleJob, type AnsibleJobStatus } from '@/api/ansible';
import { getAnsibleJobFromJsonApi, getAnsibleJobTemplateFromJsonApi, getAnsiblePlaybookFromJsonApi, getAnsibleScheduleFromJsonApi } from '@/utils/ansible-jsonapi';
import { RecentJobsTable } from '@/components/ansible/RecentJobsTable';
import { Card } from '@/components/ui/card';
import { FilterChip } from '@/components/ui/filter-chip';
import { fetchAllPages } from '@/lib/pagination';
import { apiErrorDetail, hasStatus } from '@/lib/apiError';
import { Pager } from '@/components/ui/pager';
import { Button } from '@/components/ui/button';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { SearchField } from '@/components/ui/search-field';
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
  Play,
  MoreVertical,
  XCircle,
  RefreshCw,
  Loader2,
  Eye,
  Trash2,
} from 'lucide-react';
import { toast } from '@/lib/toast';
import { canRelaunchJob, relaunchRefusal } from '@/components/ansible/jobPlaybook';


type JobStatusFilter = AnsibleJobStatus | 'all' | 'failed-or-error';

const URL_STATUS_FILTERS: JobStatusFilter[] = [
  'pending',
  'running',
  'successful',
  'failed',
  'canceled',
  'error',
  'failed-or-error',
];

function statusFilterFrom(requested: string | null): JobStatusFilter {
  return URL_STATUS_FILTERS.find(status => status === requested) ?? 'all';
}

export default function Jobs() {
  const { orgName } = useParams<{ orgName: string }>();
  const { currentOrg } = useOrganization();
  const selectedOrg = orgName || currentOrg?.name || '';
  const { canExecuteJobs } = usePermissions(selectedOrg);
  const [searchParams, setSearchParams] = useSearchParams();
  // `?playbook=<id>`, `?template=<id>` and `?schedule=<id>` narrow the list to one playbook's, one
  // template's or one schedule's jobs; the playbook, job template and schedule pages link here with
  // them, and they combine with each other and the status filter.
  const playbookFilter = searchParams.get('playbook') ?? '';
  const templateFilter = searchParams.get('template') ?? '';
  const scheduleFilter = searchParams.get('schedule') ?? '';
  const apiFilter =
    playbookFilter || templateFilter || scheduleFilter
      ? {
          ...(playbookFilter && { playbookId: playbookFilter }),
          ...(templateFilter && { jobTemplateId: templateFilter }),
          ...(scheduleFilter && { scheduleId: scheduleFilter }),
        }
      : undefined;

  const { data: jobs = [], isLoading: loading, isError: loadFailed, refetch: refetchJobs } = useQuery({
    queryKey: ['jobs', selectedOrg, playbookFilter, templateFilter, scheduleFilter],
    queryFn: async () => {
      const { items } = await fetchAllPages((page, pageSize) =>
        ansibleJobsApi.listByOrganization(selectedOrg, { page, pageSize }, apiFilter));
      const parsed = items.map(getAnsibleJobFromJsonApi);
      // An API without filter[schedule-id] ignores it; keep only the jobs the schedule started.
      return scheduleFilter ? parsed.filter((j) => j.schedule_id === scheduleFilter) : parsed;
    },
    enabled: !!selectedOrg,
    refetchInterval: (query) => query.state.data?.some((job) => job.status === 'pending' || job.status === 'running') ? 5000 : false,
  });
  const { data: filterPlaybookName } = useQuery({
    queryKey: ['ansible-playbook-name', playbookFilter],
    queryFn: async () => {
      const res = await ansiblePlaybooksApi.get(playbookFilter);
      return getAnsiblePlaybookFromJsonApi(res.data).name;
    },
    enabled: !!playbookFilter,
  });
  const { data: filterTemplateName } = useQuery({
    queryKey: ['ansible-job-template-name', templateFilter],
    queryFn: async () => {
      const res = await ansibleJobTemplatesApi.get(templateFilter);
      return getAnsibleJobTemplateFromJsonApi(res.data).name;
    },
    enabled: !!templateFilter,
  });
  const { data: filterScheduleName } = useQuery({
    queryKey: ['ansible-schedule-name', scheduleFilter],
    queryFn: async () => {
      const res = await ansibleSchedulesApi.get(scheduleFilter);
      return getAnsibleScheduleFromJsonApi(res.data).name;
    },
    enabled: !!scheduleFilter,
  });
  /** Removes one URL filter, keeping the others and the status. */
  const clearUrlFilter = (name: 'playbook' | 'template' | 'schedule') => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete(name);
      return next;
    });
    setJobsPage(1);
  };
  const clearPlaybookFilter = () => { clearUrlFilter('playbook'); };
  const clearTemplateFilter = () => { clearUrlFilter('template'); };
  const clearScheduleFilter = () => { clearUrlFilter('schedule'); };
  const [searchQuery, setSearchQuery] = useState('');
  const statusFilter = statusFilterFrom(searchParams.get('status'));
  const [jobsPage, setJobsPage] = useState(1);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [jobToCancel, setJobToCancel] = useState<AnsibleJob | null>(null);
  const [canceling, setCanceling] = useState(false);
  const [relaunchingIds, setRelaunchingIds] = useState<string[]>([]);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [jobToDelete, setJobToDelete] = useState<AnsibleJob | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Filter jobs
  const filteredJobs = jobs.filter((job) => {
    const matchesSearch = 
      job.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      job.id.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesStatus = statusFilter === 'failed-or-error'
      ? job.status === 'failed' || job.status === 'error'
      : statusFilter === 'all' || job.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const JOBS_PAGE_SIZE = 15;
  const jobsTotalPages = Math.max(1, Math.ceil(filteredJobs.length / JOBS_PAGE_SIZE));
  const currentJobsPage = Math.min(jobsPage, jobsTotalPages);
  const paginatedJobs = filteredJobs.slice(
    (currentJobsPage - 1) * JOBS_PAGE_SIZE,
    currentJobsPage * JOBS_PAGE_SIZE,
  );

  const handleCancel = async () => {
    if (!jobToCancel) return;

    setCanceling(true);
    try {
      await ansibleJobsApi.cancel(jobToCancel.id);
      void refetchJobs();
      setCancelDialogOpen(false);
      setJobToCancel(null);
      toast.success('Job canceled successfully');
    } catch (err) {
      console.error('Failed to cancel job:', err);
      if (hasStatus(err, 400)) {
        void refetchJobs();
        setCancelDialogOpen(false);
        setJobToCancel(null);
      }
      toast.error(apiErrorDetail(err, 'Could not cancel job'));
    } finally {
      setCanceling(false);
    }
  };

  const handleRelaunch = async (job: AnsibleJob) => {
    if (relaunchingIds.includes(job.id)) return;
    setRelaunchingIds((ids) => [...ids, job.id]);
    try {
      const response = await ansibleJobsApi.relaunch(job.id);
      getAnsibleJobFromJsonApi(response.data);
      void refetchJobs();
      toast.success('Job relaunched successfully');
    } catch (err) {
      console.error('Failed to relaunch job:', err);
      toast.error('Failed to relaunch job', { description: relaunchRefusal(err) });
    } finally {
      setRelaunchingIds((ids) => ids.filter((id) => id !== job.id));
    }
  };

  const handleDelete = async () => {
    if (!jobToDelete) return;

    setDeleting(true);
    try {
      await ansibleJobsApi.delete(jobToDelete.id);
      void refetchJobs();
      setDeleteDialogOpen(false);
      setJobToDelete(null);
      toast.success('Job deleted successfully');
    } catch (err: unknown) {
      console.error('Failed to delete job:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to delete job');
    } finally {
      setDeleting(false);
    }
  };





  const filtersActive = searchQuery !== '' || statusFilter !== 'all' || playbookFilter !== '' || templateFilter !== '' || scheduleFilter !== '';
  const clearFilters = () => {
    setSearchQuery('');
    if (playbookFilter || templateFilter || scheduleFilter || searchParams.has('status')) {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.delete('playbook');
        next.delete('template');
        next.delete('schedule');
        next.delete('status');
        return next;
      });
    }
    setJobsPage(1);
  };
  const listState = loading
    ? 'loading'
    : loadFailed
      ? 'error'
      : jobs.length === 0 && !filtersActive
        ? 'empty'
        : 'ready';
  const header = (
    <PageHeader
      icon={Play}
      title="Ansible Jobs"
      subtitle={`View and manage Ansible job executions for ${selectedOrg}`}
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

      {/* Filters */}
      <div className="flex gap-4 flex-wrap">
        <SearchField
          className="max-w-md flex-1 max-sm:max-w-none max-sm:basis-full"
          classicInset="pl-9"
          placeholder="Search jobs..."
          aria-label="Search jobs"
          value={searchQuery}
          onChange={(e) => { setSearchQuery(e.target.value); setJobsPage(1); }}
        />
        <Select
          value={statusFilter}
          onValueChange={(value) => {
            setSearchParams((prev) => {
              const next = new URLSearchParams(prev);
              if (value === 'all') next.delete('status');
              else next.set('status', value);
              return next;
            });
            setJobsPage(1);
          }}
        >
          <SelectTrigger className="w-[180px]">
            <SelectValue placeholder="Filter by status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Statuses</SelectItem>
            <SelectItem value="pending">Pending</SelectItem>
            <SelectItem value="running">Running</SelectItem>
            <SelectItem value="successful">Successful</SelectItem>
            <SelectItem value="failed">Failed</SelectItem>
            <SelectItem value="failed-or-error">Failed or error</SelectItem>
            <SelectItem value="canceled">Canceled</SelectItem>
            <SelectItem value="error">Error</SelectItem>
          </SelectContent>
        </Select>
        {scheduleFilter && (
          <FilterChip
            label={`Schedule: ${filterScheduleName || scheduleFilter}`}
            removeLabel="Remove schedule filter"
            onRemove={clearScheduleFilter}
            className="self-center"
          />
        )}
        {templateFilter && (
          <FilterChip
            label={`Template: ${filterTemplateName || jobs.find((j) => j.job_template_id === templateFilter)?.name || templateFilter}`}
            removeLabel="Remove template filter"
            onRemove={clearTemplateFilter}
            className="self-center"
          />
        )}
        {playbookFilter && (
          <FilterChip
            label={`Playbook: ${filterPlaybookName || jobs.find((j) => j.playbook_id === playbookFilter)?.playbook_name || playbookFilter}`}
            removeLabel="Remove playbook filter"
            onRemove={clearPlaybookFilter}
            className="self-center"
          />
        )}
      </div>

      {/* Jobs Table */}
      {filteredJobs.length === 0 ? (
        <PageEmptyState
          icon={Play}
          title="No jobs found"
          description={filtersActive
            ? 'No jobs match your filters.'
            : 'Launch a playbook to create your first job.'}
          filtered={filtersActive}
          onClearFilters={clearFilters}
        />
      ) : (
        <>
        <Card className="overflow-hidden p-0">
          <RecentJobsTable
            orgName={selectedOrg}
            jobs={paginatedJobs}
            name={(job) => job.name || `Job ${job.id.slice(0, 8)}`}
            secondLine={(job) => (
              <>
                <span className="font-mono">{job.id.slice(0, 12)}</span>
                {job.playbook_name && <> · {job.playbook_name}</>}
              </>
            )}
            rowActions={(job) => (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="max-sm:h-11 max-sm:w-11" aria-label={`Job actions for ${job.name || job.id.slice(0, 8)}`}>
                    <MoreVertical className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem asChild>
                    <Link to={`/app/${selectedOrg}/ansible/jobs/${job.id}`}>
                      <Eye className="h-4 w-4 mr-2" />
                      View Details
                    </Link>
                  </DropdownMenuItem>
                  {canExecuteJobs && canRelaunchJob(job) && (job.status === 'successful' || job.status === 'failed' || job.status === 'canceled') && (
                    <DropdownMenuItem
                      onClick={() => { void handleRelaunch(job); }}
                      disabled={relaunchingIds.includes(job.id)}
                    >
                      {relaunchingIds.includes(job.id) ? (
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      ) : (
                        <RefreshCw className="h-4 w-4 mr-2" />
                      )}
                      Relaunch
                    </DropdownMenuItem>
                  )}
                  {canExecuteJobs && (job.status === 'pending' || job.status === 'running') && (
                    <DropdownMenuItem
                      className="text-destructive"
                      onClick={() => {
                        setJobToCancel(job);
                        setCancelDialogOpen(true);
                      }}
                    >
                      <XCircle className="h-4 w-4 mr-2" />
                      Cancel
                    </DropdownMenuItem>
                  )}
                  {canExecuteJobs && job.status !== 'pending' && job.status !== 'running' && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="text-destructive focus:text-destructive"
                        onClick={() => {
                          setJobToDelete(job);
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
            )}
          />
        </Card>
        <Pager page={currentJobsPage} totalPages={jobsTotalPages} onPageChange={setJobsPage} />
        </>
      )}

      {/* Cancel Confirmation Dialog */}
      <Dialog open={cancelDialogOpen} onOpenChange={setCancelDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel Job</DialogTitle>
            <DialogDescription>
              Are you sure you want to cancel this job? This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelDialogOpen(false)}>
              Keep Running
            </Button>
            <Button variant="destructive" onClick={() => { void handleCancel(); }} disabled={canceling}>
              {canceling && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Cancel Job
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Job</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete this job? This action cannot be undone. All job events and output will be permanently deleted.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => {
              setDeleteDialogOpen(false);
              setJobToDelete(null);
            }}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => { void handleDelete(); }} disabled={deleting}>
              {deleting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Delete Job
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
