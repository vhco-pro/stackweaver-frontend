// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { History, Loader2, MoreVertical, Play, Settings2, Trash2 } from 'lucide-react';
import { ansibleWorkflowsApi, isWorkflowRunQueued } from '@/api/ansible';
import { EditWorkflowDialog, LaunchWorkflowDialog } from '@/components/ansible/WorkflowDialogs';
import { WorkflowRunsDialog } from '@/components/ansible/WorkflowRunsDialog';
import { setDraft, useDraft } from '@/components/ansible/workflow-editor/drafts';
import { readGraph } from '@/components/ansible/workflow-editor/graph';
import { pageOpened } from '@/components/ansible/workflow-editor/notices';
import { readWorkflow } from '@/components/ansible/workflow-editor/readWorkflow';
import { workflowKey } from '@/components/ansible/workflow-editor/save';
import { WorkflowSteps } from '@/components/ansible/workflow-editor/WorkflowSteps';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { ReadError } from '@/components/layout/ReadError';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { GradientButton } from '@/components/ui/gradient-button';
import { Skeleton } from '@/components/ui/skeleton';
import { useMountEffect } from '@/hooks/useMountEffect';
import { toast } from '@/lib/toast';
import type { JsonApiResource } from '@/utils/jsonapi';

export default function WorkflowDetail() {
  const { orgName = '', workflowId = '' } = useParams<{ orgName: string; workflowId: string }>();
  return <WorkflowPage key={`${orgName}/${workflowId}`} orgName={orgName} workflowId={workflowId} />;
}

function WorkflowPage({ orgName, workflowId }: { orgName: string; workflowId: string }) {
  const navigate = useNavigate();
  const queries = useQueryClient();
  const list = `/app/${orgName}/ansible/workflows`;
  const query = useQuery({
    queryKey: workflowKey(workflowId),
    enabled: !!workflowId,
    queryFn: async () => (await ansibleWorkflowsApi.get(workflowId)).data,
  });
  const workflow = useMemo(() => query.data && readWorkflow(query.data), [query.data]);
  const stored = useMemo(() => query.data && readGraph(query.data), [query.data]);
  const draft = useDraft(workflowId);

  const [dialog, setDialog] = useState<'settings' | 'launch' | 'runs' | 'delete' | 'discard'>();
  const [runId, setRunId] = useState<string>();
  const [busy, setBusy] = useState(false);
  const close = () => { setDialog(undefined); };

  useMountEffect(() => pageOpened(workflowId, () => { void navigate(`${list}/${workflowId}`); }));

  const launched = (run: JsonApiResource) => {
    if (isWorkflowRunQueued(run)) toast.info('The workflow is queued', { description: 'It starts when the run in progress ends.' });
    else toast.success('The workflow was launched');
    void queries.invalidateQueries({ queryKey: ['workflowRuns', workflowId] });
    setRunId(run.id);
    setDialog('runs');
  };
  const launch = async () => {
    if (workflow?.ask_variables_on_launch) {
      setDialog('launch');
      return;
    }
    setBusy(true);
    try {
      launched((await ansibleWorkflowsApi.launch(workflowId)).data);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'The workflow could not be launched');
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    setBusy(true);
    try {
      await ansibleWorkflowsApi.delete(workflowId);
      setDraft(workflowId, undefined);
      void queries.invalidateQueries({ queryKey: ['workflows'] });
      toast.success('Workflow deleted');
      void navigate(list);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'The workflow could not be deleted');
      close();
    } finally {
      setBusy(false);
    }
  };

  const backTo = { to: list, label: 'Back to workflows' };
  if (!workflow || !stored) {
    return (
      <Page>
        <PageHeader backTo={backTo} title={query.isError ? 'Workflow' : <Skeleton className="h-9 w-64" />} />
        {query.isError ? (
          <Card>
            <ReadError
              message={query.error instanceof Error ? query.error.message : 'The workflow could not be loaded.'}
              retry={() => { void query.refetch(); }}
              fetching={query.isFetching}
            />
            {draft && !draft.saving && (
              <div className="flex flex-wrap items-center gap-3 px-6 pb-6">
                <p className="text-sm">There are changes to this workflow that are not saved.</p>
                <Button variant="outline" className="max-sm:h-11" onClick={() => { setDialog('discard'); }}>Discard the changes</Button>
              </div>
            )}
          </Card>
        ) : <Skeleton className="h-64 rounded-2xl" />}
        <ConfirmDialog
          open={dialog === 'discard'}
          onOpenChange={(open) => { if (!open) close(); }}
          title="Discard the changes?"
          description="What you changed in this workflow is dropped. This cannot be undone."
          confirmLabel="Discard"
          variant="destructive"
          onConfirm={() => { setDraft(workflowId, undefined); close(); }}
        />
      </Page>
    );
  }

  const noSteps = stored.graph.steps.length === 0;
  return (
    <Page>
      <PageHeader
        backTo={backTo}
        title={workflow.name}
        subtitle={workflow.description ? <p className="line-clamp-2">{workflow.description}</p> : undefined}
        actionPlacement="start"
        action={stored.canLaunch ? (
          <GradientButton
            ramp="app"
            className="w-auto px-4 py-2"
            disabled={busy || !!draft || noSteps}
            title={draft ? 'Save or discard the changes first' : noSteps ? 'The workflow has no steps' : undefined}
            onClick={() => { void launch(); }}
          >
            {busy ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Play className="mr-2 size-4" />}
            Launch
          </GradientButton>
        ) : undefined}
        actions={
          <>
            <Button variant="outline" className="max-sm:h-11" onClick={() => { setRunId(undefined); setDialog('runs'); }}>
              <History className="size-4" />
              Runs
            </Button>
            {stored.canUpdate && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="max-sm:size-11" aria-label="More actions"><MoreVertical className="size-4" /></Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => { setDialog('settings'); }}><Settings2 className="mr-2 size-4" />Settings</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="text-destructive" onSelect={() => { setDialog('delete'); }}><Trash2 className="mr-2 size-4" />Delete</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </>
        }
      />
      <WorkflowSteps workflowId={workflowId} orgName={orgName} workflowLimit={workflow.limit} stored={stored} />

      <EditWorkflowDialog
        workflow={workflow}
        open={dialog === 'settings'}
        onOpenChange={(open) => { if (!open) close(); }}
        onDone={() => {
          close();
          void query.refetch();
          void queries.invalidateQueries({ queryKey: ['workflows'] });
          toast.success('Workflow updated');
        }}
      />
      <LaunchWorkflowDialog workflow={workflow} open={dialog === 'launch'} onOpenChange={(open) => { if (!open) close(); }} onDone={launched} />
      {dialog === 'runs' && (
        <WorkflowRunsDialog
          open
          onOpenChange={(open) => { if (!open) close(); }}
          initialRunId={runId}
          workflowId={workflowId}
          workflowName={workflow.name}
          orgName={orgName}
          canExecute={stored.canLaunch}
        />
      )}
      <ConfirmDialog
        open={dialog === 'delete'}
        onOpenChange={(open) => { if (!open) close(); }}
        title={`Delete ${workflow.name}?`}
        description="Its steps, links and schedules are deleted with it. This cannot be undone."
        confirmLabel="Delete"
        variant="destructive"
        loading={busy}
        onConfirm={remove}
      />
    </Page>
  );
}
