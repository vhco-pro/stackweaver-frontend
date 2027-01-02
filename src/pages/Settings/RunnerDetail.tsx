// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { Server, Activity, Clock, Cpu, Tag, Trash2, Edit2, Loader2, BarChart3, PauseCircle } from 'lucide-react';
import { apiErrorDetail, hasStatus } from '@/lib/apiError';
import { ReadError } from '@/components/layout/ReadError';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { Page, PageDialogContent } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { runnersApi, type Runner } from '@/api/client';
import { deleteTreatingNotFoundAsDone, editedLabels } from './runnerSelection';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { engineLabel } from '@/lib/launcherEngines';
import { dangerOutline } from '@/lib/surfaces';

export default function RunnerDetail() {
  const { orgName, runnerId } = useParams<{ orgName: string; runnerId: string }>();
  return <RunnerPage key={`${orgName}/${runnerId}`} orgName={orgName} runnerId={runnerId} />;
}

function RunnerPage({ orgName, runnerId }: { orgName?: string; runnerId?: string }) {
  const navigate = useNavigate();
  const [editingRunner, setEditingRunner] = useState<Runner | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [drainDialogOpen, setDrainDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  
  const [editForm, setEditForm] = useState({
    description: '',
    labels: '',
  });

  const queryClient = useQueryClient();
  const { data: runner = null, isLoading: loading, error: runnerError, isFetching, refetch: refetchRunner } = useQuery({
    queryKey: ['runner', runnerId],
    queryFn: () => runnersApi.get(runnerId!),
    enabled: !!runnerId,
    refetchInterval: (query) => {
      if ([401, 403, 404].some(status => hasStatus(query.state.error, status))) return false;
      const status = query.state.data?.status;
      return status === 'online' || status === 'busy' ? 10_000 : 30_000;
    },
  });

  const openEditDialog = () => {
    if (!runner) return;
    setEditForm({
      description: runner.description || '',
      labels: (runner.labels || []).join(', '),
    });
    setEditingRunner(runner);
  };

  const closeEditDialog = () => setEditingRunner(null);

  const handleSave = async () => {
    if (!runner || editingRunner?.id !== runner.id) return;
    const changes: Parameters<typeof runnersApi.update>[1] = {};
    if (editForm.description !== (editingRunner.description || '')) changes.description = editForm.description;
    const originalLabels = editingRunner.labels ?? [];
    if (editForm.labels !== originalLabels.join(', ')) {
      const labels = editForm.labels.split(',').map(label => label.trim()).filter(label => label.length > 0);
      if (labels.length !== originalLabels.length || labels.some((label, index) => label !== originalLabels[index])) {
        changes.labels = labels;
      }
    }
    if (Object.keys(changes).length === 0) {
      closeEditDialog();
      return;
    }
    try {
      setSaving(true);
      if (changes.labels) changes.labels = editedLabels((await runnersApi.get(runner.id)).labels ?? [], originalLabels, changes.labels);
      await runnersApi.update(runner.id, changes);

      toast.success('Launcher updated');
      closeEditDialog();
      void refetchRunner();
      void queryClient.invalidateQueries({ queryKey: ['runners', orgName] });
    } catch (err) {
      console.error('Failed to update launcher:', err);
      toast.error(apiErrorDetail(err, 'Could not update launcher'));
    } finally {
      setSaving(false);
    }
  };

  // Drain (#933, D11) lets existing jobs finish within the launcher's grace period.
  const drain = useMutation({
    mutationFn: () => runnersApi.drain(runnerId!),
    onSuccess: () => {
      toast.success('Drain requested');
      setDrainDialogOpen(false);
      void refetchRunner();
    },
    onError: (e: unknown) => { toast.error(e instanceof Error ? e.message : 'Failed to drain the launcher'); },
  });

  const handleDelete = async () => {
    if (!runner) return;
    
    try {
      setDeleting(true);
      await deleteTreatingNotFoundAsDone(() => runnersApi.delete(runner.id));
      await queryClient.invalidateQueries({ queryKey: ['runners', orgName] });
      toast.success('Launcher deleted');
      void navigate(`/app/${orgName}/settings/runners`);
    } catch (err) {
      console.error('Failed to delete launcher:', err);
      toast.error(apiErrorDetail(err, 'Could not delete launcher'));
    } finally {
      setDeleting(false);
      setDeleteDialogOpen(false);
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'online':
        return 'bg-green-500/10 text-green-600 dark:text-green-400 border-green-500/20';
      case 'busy':
        return 'bg-yellow-500/10 text-yellow-600 dark:text-yellow-400 border-yellow-500/20';
      case 'offline':
        return 'bg-gray-500/10 text-gray-600 dark:text-gray-400 border-gray-500/20';
      case 'error':
        return 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20';
      default:
        return 'bg-gray-500/10 text-gray-600 dark:text-gray-400 border-gray-500/20';
    }
  };

  const getTypeColor = (type: string) => {
    switch (type) {
      case 'terraform':
        return 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20';
      case 'ansible':
        return 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20';
      case 'combined':
        return 'bg-teal-500/10 text-teal-600 dark:text-teal-400 border-teal-500/20';
      default:
        return 'bg-gray-500/10 text-gray-600 dark:text-gray-400 border-gray-500/20';
    }
  };

  // Compute metrics from job history
  const metrics = useMemo(() => {
    if (!runner?.recent_jobs || runner.recent_jobs.length === 0) {
      return null;
    }

    const jobs = runner.recent_jobs;
    const completedJobs = jobs.filter(j => j.status === 'completed');
    const failedJobs = jobs.filter(j => j.status === 'failed');
    const totalJobs = jobs.length;
    
    // Calculate average duration from completed jobs with duration
    const jobsWithDuration = jobs.filter(j => j.duration_ms > 0);
    const avgDurationMs = jobsWithDuration.length > 0
      ? jobsWithDuration.reduce((sum, j) => sum + j.duration_ms, 0) / jobsWithDuration.length
      : 0;

    const endedJobs = completedJobs.length + failedJobs.length;
    const successRate = endedJobs ? Math.round((completedJobs.length / endedJobs) * 100) : null;

    return {
      totalJobs,
      completedJobs: completedJobs.length,
      failedJobs: failedJobs.length,
      avgDurationMs,
      successRate,
    };
  }, [runner?.recent_jobs]);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!runner && runnerError && !hasStatus(runnerError, 404)) {
    return <ReadError message="Could not load launcher" retry={() => { void refetchRunner(); }} fetching={isFetching} />;
  }

  if (!runner || hasStatus(runnerError, 404)) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-4">
        <Server className="h-16 w-16 text-muted-foreground/50" />
        <p className="text-muted-foreground">Launcher not found</p>
        <Link to={`/app/${orgName}/settings/runners`}>
          <Button variant="outline">Back to Launchers</Button>
        </Link>
      </div>
    );
  }

  return (
    <Page ramp="runners" className="space-y-8">
      {runnerError && (
        <ReadError message="Could not refresh launcher" retry={() => { void refetchRunner(); }} fetching={isFetching} />
      )}
      {/* Header */}
      <PageHeader
        title={runner.name}
        subtitle={
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className={cn(getStatusColor(runner.status))}>
                {runner.status}
              </Badge>
              <Badge variant="outline" className={cn(getTypeColor(runner.runner_type))}>
                {engineLabel(runner.runner_type)}
              </Badge>
              {runner.drain_requested_at && (
                <Badge variant="outline" className="bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20" data-testid="runner-draining">
                  draining
                </Badge>
              )}
            </div>
            <p>{runner.description || 'No description'}</p>
          </div>
        }
        backTo={{ to: `/app/${orgName}/settings/runners`, label: 'Back to Launchers' }}
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={openEditDialog}
            >
              <Edit2 className="h-4 w-4 mr-2 text-muted-foreground" />
              Edit
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDrainDialogOpen(true)}
              disabled={!!runner.drain_requested_at || runner.status === 'offline'}
            >
              <PauseCircle className="h-4 w-4 mr-2 text-muted-foreground" />
              Drain
            </Button>
            <Button
              variant="outline"
              size="sm"
              className={cn(dangerOutline)}
              onClick={() => setDeleteDialogOpen(true)}
            >
              <Trash2 className="h-4 w-4 mr-2" />
              Delete
            </Button>
          </>
        }
      />

      {/* Info Cards */}
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {/* System Info */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Cpu className="h-5 w-5 text-blue-500 dark:text-blue-400" />
              System Info
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex justify-between gap-4">
              <span className="shrink-0 text-muted-foreground">Hostname</span>
              <span className="min-w-0 text-right font-mono text-sm wrap-anywhere">{runner.hostname || '-'}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="shrink-0 text-muted-foreground">IP Address</span>
              <span className="min-w-0 text-right font-mono text-sm wrap-anywhere">{runner.ip_address || '-'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">OS</span>
              <span>{runner.os_type} {runner.os_version}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Launcher version</span>
              <span>{runner.agent_version || '-'}</span>
            </div>
          </CardContent>
        </Card>

        {/* Capabilities */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Activity className="h-5 w-5 text-emerald-500 dark:text-emerald-400" />
              Capabilities
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {runner.tofu_version && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">OpenTofu (pre-installed)</span>
                <span>{runner.tofu_version}</span>
              </div>
            )}
            {runner.ansible_version && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Ansible</span>
                <span>{runner.ansible_version}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-muted-foreground">Max Concurrent Jobs</span>
              <span>{runner.max_concurrent_jobs || 1}</span>
            </div>
            {runner.available_collections && runner.available_collections.length > 0 && (
              <div>
                <span className="text-muted-foreground text-sm">Collections</span>
                <div className="flex flex-wrap gap-1 mt-1">
                  {runner.available_collections.slice(0, 5).map((col, i) => (
                    <Badge key={i} variant="secondary" className="text-xs">
                      {col}
                    </Badge>
                  ))}
                  {runner.available_collections.length > 5 && (
                    <Badge variant="secondary" className="text-xs">
                      +{runner.available_collections.length - 5} more
                    </Badge>
                  )}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Status & Timing */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Clock className="h-5 w-5 text-amber-500 dark:text-amber-400" />
              Status
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Last Heartbeat</span>
              <span>
                {runner.last_heartbeat_at
                  ? new Date(runner.last_heartbeat_at).toLocaleString()
                  : 'Never'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Registered</span>
              <span>{new Date(runner.created_at).toLocaleDateString()}</span>
            </div>
            {runner.agent_pool_name && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Agent Pool</span>
                <Link
                  to={`/app/${orgName}/settings/agent-pools`}
                  className="touch-target text-primary hover:underline"
                >
                  {runner.agent_pool_name}
                </Link>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Metrics */}
        {metrics && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <BarChart3 className="h-5 w-5 text-violet-500 dark:text-violet-400" />
                Metrics
              </CardTitle>
              <CardDescription>Recent job execution statistics</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Total Jobs (Recent)</span>
                <span className="font-medium">{metrics.totalJobs}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Completed</span>
                <span className="text-green-600 dark:text-green-400 font-medium">{metrics.completedJobs}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Failed</span>
                <span className="text-red-600 dark:text-red-400 font-medium">{metrics.failedJobs}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Success Rate</span>
                <span className={cn(
                  "font-medium",
                  metrics.successRate !== null && metrics.successRate >= 80 && "text-green-600 dark:text-green-400",
                  metrics.successRate !== null && metrics.successRate >= 50 && metrics.successRate < 80 && "text-yellow-600 dark:text-yellow-400",
                  metrics.successRate !== null && metrics.successRate < 50 && "text-red-600 dark:text-red-400"
                )}>
                  {metrics.successRate === null ? 'Unavailable' : `${metrics.successRate}%`}
                </span>
              </div>
              {metrics.avgDurationMs > 0 && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Avg Duration</span>
                  <span>
                    {metrics.avgDurationMs < 60000
                      ? `${Math.round(metrics.avgDurationMs / 1000)}s`
                      : `${Math.round(metrics.avgDurationMs / 60000)}m`}
                  </span>
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      {/* Labels */}
      {runner.labels && runner.labels.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Tag className="h-5 w-5 text-sky-500 dark:text-sky-400" />
              Labels
            </CardTitle>
            <CardDescription>
              Labels can be used for job routing and organization
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {runner.labels.map((label, i) => (
                <Badge key={i} variant="outline">
                  {label}
                </Badge>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Job History */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Server className="h-5 w-5 text-cyan-500 dark:text-cyan-400" />
            Recent Jobs
          </CardTitle>
          <CardDescription>
            Jobs this launcher started
          </CardDescription>
        </CardHeader>
        <CardContent>
          {runner.recent_jobs && runner.recent_jobs.length > 0 ? (
            <div className="space-y-3">
              {runner.recent_jobs.map((job) => (
                <div
                  key={job.id}
                  className="flex items-center justify-between p-3 rounded-lg bg-muted/50"
                >
                  <div className="flex items-center gap-3">
                    <Badge
                      variant="outline"
                      className={cn(
                        job.status === 'completed' && 'bg-green-500/10 text-green-600 border-green-500/20',
                        job.status === 'failed' && 'bg-red-500/10 text-red-600 border-red-500/20',
                        job.status === 'running' && 'bg-blue-500/10 text-blue-600 border-blue-500/20',
                        job.status === 'pending' && 'bg-yellow-500/10 text-yellow-600 border-yellow-500/20'
                      )}
                    >
                      {job.status}
                    </Badge>
                    <div>
                      <p className="font-medium">{job.workspace_name || job.job_type}</p>
                      <p className="text-xs text-muted-foreground">
                        {job.job_type} - {job.job_id.slice(0, 8)}
                      </p>
                    </div>
                  </div>
                  <div className="text-right text-sm">
                    {job.started_at && (
                      <p className="text-muted-foreground">
                        {new Date(job.started_at).toLocaleString()}
                      </p>
                    )}
                    {job.duration_ms > 0 && (
                      <p className="text-xs text-muted-foreground">
                        Duration: {Math.round(job.duration_ms / 1000)}s
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-muted-foreground text-center py-8">
              No job history yet
            </p>
          )}
        </CardContent>
      </Card>

      {/* Edit Dialog */}
      <Dialog open={editingRunner?.id === runner.id} onOpenChange={closeEditDialog}>
        <PageDialogContent>
          <DialogHeader>
            <DialogTitle>Edit launcher</DialogTitle>
            <DialogDescription>
              Update the launcher description and labels
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="description">Description</Label>
              <Textarea
                id="description"
                value={editForm.description}
                onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                placeholder="Launcher description..."
              />
            </div>
            <Field label="Labels" hint="Comma-separated list of labels" hintSize="sm">
              <Input
                id="labels"
                value={editForm.labels}
                onChange={(e) => setEditForm({ ...editForm, labels: e.target.value })}
                placeholder="gpu, high-memory, production"
              />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={closeEditDialog}>
              Cancel
            </Button>
            <GradientButton ramp="app" className="w-auto px-4 py-2" onClick={() => { void handleSave(); }} disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Save
            </GradientButton>
          </DialogFooter>
        </PageDialogContent>
      </Dialog>

      {/* Drain Confirmation */}
      <Dialog open={drainDialogOpen} onOpenChange={setDrainDialogOpen}>
        <PageDialogContent>
          <DialogHeader>
            <DialogTitle>Drain launcher</DialogTitle>
            <DialogDescription>
              The launcher "{runner.name}" stops taking new jobs. It stops any jobs still running when
              the drain grace period ends, then deregisters after its jobs exit. Start the launcher again
              to bring it back.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDrainDialogOpen(false)}>
              Cancel
            </Button>
            <GradientButton ramp="app" className="w-auto px-4 py-2" onClick={() => { drain.mutate(); }} disabled={drain.isPending}>
              {drain.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Drain
            </GradientButton>
          </DialogFooter>
        </PageDialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <PageDialogContent>
          <DialogHeader>
            <DialogTitle>Delete launcher</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete the launcher "{runner.name}"? This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => { void handleDelete(); }}
              disabled={deleting}
            >
              {deleting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Delete
            </Button>
          </DialogFooter>
        </PageDialogContent>
      </Dialog>
    </Page>
  );
}
