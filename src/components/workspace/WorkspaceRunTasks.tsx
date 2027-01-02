// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { runTasksApi, type TaskStageName, type TaskEnforcementLevel, type WorkspaceRunTask } from '@/api/client';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Zap, Plus, Loader2, Trash2, ShieldAlert, Info } from 'lucide-react';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { dangerGhostIcon } from '@/lib/surfaces';

const ALL_STAGES: TaskStageName[] = ['pre_plan', 'post_plan', 'pre_apply', 'post_apply'];
const STAGE_LABELS: Record<TaskStageName, string> = {
  pre_plan: 'Pre-plan',
  post_plan: 'Post-plan',
  pre_apply: 'Pre-apply',
  post_apply: 'Post-apply',
};

/**
 * WorkspaceRunTasks is the workspace detail tab that attaches org run tasks to this workspace
 * (tfe_workspace_run_task): pick a task defined under Settings -> Run Tasks, choose the stages it
 * gates and whether a failure blocks the run (mandatory) or is informational (advisory).
 */
export function WorkspaceRunTasks({ workspaceId, orgName }: { workspaceId: string; orgName: string }) {
  const queryClient = useQueryClient();
  const [attachOpen, setAttachOpen] = useState(false);
  const [taskId, setTaskId] = useState('');
  const [enforcement, setEnforcement] = useState<TaskEnforcementLevel>('advisory');
  const [stages, setStages] = useState<TaskStageName[]>(['post_plan']);
  const [detaching, setDetaching] = useState<WorkspaceRunTask | null>(null);
  const [accessTask, setAccessTask] = useState<string | null>(null);

  const { data: attachments = [], isLoading, error, refetch } = useQuery({
    queryKey: ['workspaceRunTasks', workspaceId],
    queryFn: () => runTasksApi.listForWorkspace(workspaceId),
    enabled: !!workspaceId,
  });
  const { data: orgTasks = [], isError: orgTasksError, refetch: refetchOrgTasks } = useQuery({
    queryKey: ['runTasks', orgName],
    queryFn: () => runTasksApi.listAll(orgName),
    enabled: !!orgName,
  });
  const taskNames = new Map(orgTasks.map(t => [t.id, t.name]));
  const attachable = orgTasks.filter(t => !attachments.some(a => a.task_id === t.id));
  const inherited = attachable.filter(t => t.enabled && t.global_enabled);
  // Detaching a task that applies to the whole organization only removes this workspace's own settings for it.
  const detachedGlobal = orgTasks.find(t => t.id === detaching?.task_id && t.enabled && t.global_enabled);
  const planAccessKey = ['workspace-task-plan-access', workspaceId, accessTask];
  const planAccess = useQuery({
    queryKey: planAccessKey,
    queryFn: () => runTasksApi.getPlanAccess(workspaceId, accessTask!),
    enabled: !!accessTask,
    retry: false,
  });
  const savePlanAccess = useMutation({
    mutationFn: async ({ task, allow, inherited }: { task: string; allow: boolean; inherited: boolean }) => {
      if (allow) await runTasksApi.allowPlanAccess(workspaceId, task, inherited);
      else await runTasksApi.revokePlanAccess(workspaceId, task, inherited);
    },
    onSettled: (_result, _error, { task }) => {
      void queryClient.invalidateQueries({ queryKey: ['workspace-task-plan-access', workspaceId, task] });
    },
    onError: (e: unknown) => { toast.error(e instanceof Error ? e.message : 'Failed to update plan access'); },
  });

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ['workspaceRunTasks', workspaceId] });

  const attachMutation = useMutation({
    mutationFn: () => runTasksApi.attach(workspaceId, { task_id: taskId, enforcement_level: enforcement, stages }),
    onSuccess: () => {
      invalidate();
      setAttachOpen(false);
      toast.success('Run task attached');
    },
    onError: (e: unknown) => { toast.error(e instanceof Error ? e.message : 'Failed to attach run task'); },
  });

  const detachMutation = useMutation({
    mutationFn: (a: WorkspaceRunTask) => runTasksApi.detach(workspaceId, a.id),
    onSuccess: () => {
      invalidate();
      setDetaching(null);
      toast.success('Run task detached');
    },
    onError: (e: unknown) => { toast.error(e instanceof Error ? e.message : 'Failed to detach run task'); },
  });

  const toggleStage = (stage: TaskStageName) => {
    setStages(prev => {
      const next = prev.includes(stage) ? prev.filter(s => s !== stage) : [...prev, stage];
      return ALL_STAGES.filter(s => next.includes(s));
    });
  };

  const openAttach = () => {
    setTaskId(attachable[0]?.id ?? '');
    setEnforcement('advisory');
    setStages(['post_plan']);
    setAttachOpen(true);
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (error) {
    return (
      <div className="rounded-2xl border border-red-500/30 bg-red-500/5 p-8 text-center">
        <p className="text-red-500 mb-4">Failed to load run tasks</p>
        <Button variant="outline" onClick={() => { void refetch(); }}>Retry</Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-lg font-semibold">Run tasks</h3>
          <p className="text-sm text-muted-foreground">
            External checks that run at stage boundaries of this workspace's runs.
          </p>
        </div>
        <GradientButton ramp="app" emphasis="secondary" size="sm" className="w-auto gap-1.5" onClick={openAttach} disabled={attachable.length === 0}>
          <Plus className="h-4 w-4" />
          Attach task
        </GradientButton>
      </div>

      {orgTasksError && (
        <div role="alert" className="flex items-center justify-between gap-3 text-sm text-destructive">
          <span>Could not load organization run tasks</span>
          <Button variant="outline" size="sm" onClick={() => { void refetchOrgTasks(); }}>Retry</Button>
        </div>
      )}

      {attachments.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-300 dark:border-white/10 p-8 text-center text-muted-foreground">
          <Zap className="h-12 w-12 mx-auto mb-4 opacity-50" />
          <p>No run tasks attached.</p>
          <p className="text-sm mt-1">
            Define tasks under{' '}
            <Link to={`/app/${orgName}/settings/run-tasks`} className="underline underline-offset-2">
              Settings → Run Tasks
            </Link>
            , then attach them here.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {attachments.map(a => (
            <div key={a.id} className="rounded-xl border border-white/10 bg-white/5 dark:bg-black/10 p-4 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-medium">{taskNames.get(a.task_id) ?? a.task_id}</span>
                  {a.enforcement_level === 'mandatory' ? (
                    <Badge className="bg-red-500/10 text-red-600 dark:text-red-400 border-0">
                      <ShieldAlert className="h-3 w-3 mr-1" />
                      Mandatory
                    </Badge>
                  ) : (
                    <Badge className="bg-blue-500/10 text-blue-600 dark:text-blue-400 border-0">
                      <Info className="h-3 w-3 mr-1" />
                      Advisory
                    </Badge>
                  )}
                </div>
                <p className="text-sm text-muted-foreground mt-1">
                  Stages: {a.stages.map(s => STAGE_LABELS[s]).join(', ')}
                </p>
                <Button variant="link" className="px-0" onClick={() => { setAccessTask(a.task_id); }}>
                  Plan access
                </Button>
              </div>
              <Button
                variant="ghost" size="icon" aria-label={`Detach ${taskNames.get(a.task_id) ?? a.task_id}`}
                className={cn(dangerGhostIcon, 'shrink-0')}
                onClick={() => { setDetaching(a); }}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </div>
      )}
      {inherited.length > 0 && (
        <section aria-label="Inherited run tasks" className="space-y-2">
          <h4 className="font-medium">Inherited run tasks</h4>
          <ul className="divide-y rounded-lg border">
            {inherited.map(task => (
              <li key={task.id} className="flex items-center justify-between gap-3 px-4 py-2">
                <span>{task.name}</span>
                <Button variant="ghost" size="sm" onClick={() => { setAccessTask(task.id); }}>Plan access</Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <Dialog open={!!accessTask} onOpenChange={open => { if (!open) setAccessTask(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Plan access for {accessTask ? taskNames.get(accessTask) ?? 'run task' : 'run task'}</DialogTitle>
            <DialogDescription>Full plan access shares resource and output values with the task’s configured endpoint.</DialogDescription>
          </DialogHeader>
          {planAccess.data && (
            <p className="text-sm" role="status">
              {planAccess.data.inherited ? 'Inherited task' : 'Workspace attachment'} · {planAccess.data.full ? 'Full access approved' : 'Approval required'}
            </p>
          )}
          {planAccess.isError && <p className="text-sm text-muted-foreground">Plan access settings are unavailable for this task.</p>}
          {planAccess.data && (
            <DialogFooter>
              <GradientButton
                ramp="app"
                disabled={savePlanAccess.isPending}
                onClick={() => {
                  if (accessTask && planAccess.data) {
                    savePlanAccess.mutate({ task: accessTask, allow: !planAccess.data.full, inherited: planAccess.data.inherited });
                  }
                }}
              >
                {planAccess.data.full ? 'Revoke full access' : 'Approve full access'}
              </GradientButton>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={attachOpen} onOpenChange={setAttachOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Attach run task</DialogTitle>
            <DialogDescription>
              The task's service is called at each selected stage; a mandatory failure blocks the run
              until overridden.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="workspaceruntasks-task">Task</Label>
              <Select value={taskId} onValueChange={setTaskId}>
                <SelectTrigger id="workspaceruntasks-task"><SelectValue placeholder="Pick a run task" /></SelectTrigger>
                <SelectContent>
                  {attachable.map(t => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label id="run-task-stages-label">Stages</Label>
              <div role="group" aria-labelledby="run-task-stages-label" className="flex flex-wrap gap-2">
                {ALL_STAGES.map(stage => (
                  <Button
                    key={stage} type="button" size="sm"
                    variant={stages.includes(stage) ? 'default' : 'outline'}
                    aria-pressed={stages.includes(stage)}
                    onClick={() => { toggleStage(stage); }}
                  >
                    {STAGE_LABELS[stage]}
                  </Button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="workspaceruntasks-enforcement">Enforcement</Label>
              <Select value={enforcement} onValueChange={v => { setEnforcement(v as TaskEnforcementLevel); }}>
                <SelectTrigger id="workspaceruntasks-enforcement"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="advisory">Advisory (never blocks the run)</SelectItem>
                  <SelectItem value="mandatory">Mandatory (failure blocks, can be overridden)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => { setAttachOpen(false); }}>Cancel</Button>
            <GradientButton
              ramp="app"
              className="w-auto px-4 py-2"
              disabled={taskId === '' || stages.length === 0 || attachMutation.isPending}
              onClick={() => { attachMutation.mutate(); }}
            >
              {attachMutation.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Attach
            </GradientButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={detaching !== null} onOpenChange={open => { if (!open) setDetaching(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Detach run task</DialogTitle>
            <DialogDescription>
              {detachedGlobal ? (
                <>
                  The organization's setting for "{detachedGlobal.name}" replaces this workspace's settings. New runs
                  get the task at {detachedGlobal.global_stages.map(s => STAGE_LABELS[s]).join(', ')}
                  {detachedGlobal.global_enforcement_level && `, ${detachedGlobal.global_enforcement_level}`}.
                </>
              ) : (
                <>"{detaching ? (taskNames.get(detaching.task_id) ?? detaching.task_id) : ''}" will stop gating new runs of this workspace.</>
              )}{' '}
              In-flight runs are unaffected.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => { setDetaching(null); }}>Cancel</Button>
            <Button
              variant="destructive" disabled={detachMutation.isPending}
              onClick={() => { if (detaching) detachMutation.mutate(detaching); }}
            >
              {detachMutation.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Detach
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
