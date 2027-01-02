// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ChevronDown, Download, Loader2, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { keptStatesApi, type KeptState } from '@/api/client';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { keptStateReason } from '@/lib/keptStateReason';
import { formatBytes } from '@/lib/runPlacement';
import { dangerOutline } from '@/lib/surfaces';
import { toast } from '@/lib/toast';

const statusOf = (error: unknown) => (error as { status?: number } | null)?.status;

/** An API without the route answers 404 and a caller who may not read the state 403: neither is shown anything. */
const isHidden = (error: unknown) => statusOf(error) === 404 || statusOf(error) === 403;

/** The kept states of a workspace. refetchInterval keeps looking while one can still arrive. */
function useKeptStates(workspaceId: string | undefined, refetchInterval: number | false = false) {
  return useQuery({
    queryKey: ['kept-states', workspaceId],
    queryFn: () => keptStatesApi.list(workspaceId!),
    enabled: !!workspaceId,
    retry: false,
    refetchInterval: query => (isHidden(query.state.error) ? false : refetchInterval),
  });
}

function LoadFailure({ onRetry, pending }: { onRetry: () => void; pending: boolean }) {
  return (
    <div className="rounded-lg border p-4 text-center" role="alert">
      <p className="text-sm">Could not load kept states.</p>
      <Button variant="outline" size="sm" className="mt-2" disabled={pending} onClick={onRetry}>
        Retry kept states
      </Button>
    </div>
  );
}

function KeptStateItem({ state, workspaceId, runPath }: { state: KeptState; workspaceId: string; runPath?: string }) {
  const queryClient = useQueryClient();
  const deleteButton = useRef<HTMLButtonElement>(null);
  const [downloading, setDownloading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [refusal, setRefusal] = useState<string>();

  const download = () => {
    setDownloading(true);
    void keptStatesApi.download(state.id)
      .then(blob => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `kept-state-${state.id}.tfstate`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      })
      .catch((err: unknown) => {
        toast.error(err instanceof Error ? err.message : 'Failed to download the kept state');
      })
      .finally(() => { setDownloading(false); });
  };

  const remove = async () => {
    setDeleting(true);
    setRefusal(undefined);
    try {
      await keptStatesApi.delete(state.id);
      setConfirming(false);
      toast.success('Kept state deleted');
      await queryClient.invalidateQueries({ queryKey: ['kept-states', workspaceId] });
    } catch (err: unknown) {
      // The API gives one answer to a caller who may not delete it and for a state that is gone.
      setRefusal(statusOf(err) === 404
        ? 'You may not delete it, or it is already gone.'
        : err instanceof Error ? err.message : 'Failed to delete the kept state');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <li className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-1">
        <p className="text-sm">{keptStateReason(state.reason)}</p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {runPath && <Link to={runPath} className="touch-target font-mono hover:text-foreground hover:underline">{state.run_id}</Link>}
          <span>Attempt {state.attempt}</span>
          {state.sequence !== null && <span>Snapshot {state.sequence}</span>}
          {state.final && <span>Final state</span>}
          <span>{formatBytes(state.size)}</span>
          <span>Kept {new Date(state.kept_at).toLocaleString()}</span>
        </div>
      </div>
      <div className="flex shrink-0 gap-2">
        <Button variant="outline" size="sm" onClick={download} disabled={downloading} aria-label={`Download kept state ${state.id}`}>
          {downloading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
          Download
        </Button>
        <Button
          ref={deleteButton}
          variant="outline" size="sm" className={dangerOutline} aria-label={`Delete kept state ${state.id}`}
          onClick={() => { setRefusal(undefined); setConfirming(true); }}
        >
          <Trash2 className="mr-2 h-4 w-4" />
          Delete
        </Button>
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Delete kept state?"
        description="This can be the only record of what the apply changed. A deleted kept state cannot be brought back."
        confirmLabel="Delete kept state"
        variant="destructive"
        loading={deleting}
        error={refusal}
        onConfirm={remove}
        onCloseAutoFocus={event => {
          if (deleteButton.current?.isConnected) {
            event.preventDefault();
            deleteButton.current.focus();
          }
        }}
      />
    </li>
  );
}

/** Tells on a run's page that its apply left a state that did not become current, and offers it. */
export function KeptStateNotice({ runId, workspaceId, settled }: { runId: string; workspaceId: string; settled: boolean }) {
  // A state can arrive after its run ended, so an open page keeps looking, only less often.
  const { data, error, isFetching, refetch } = useKeptStates(workspaceId, settled ? 30_000 : 5_000);
  const states = (data ?? []).filter(state => state.run_id === runId);
  if (!data && error && !isHidden(error)) return <LoadFailure pending={isFetching} onRetry={() => { void refetch(); }} />;
  if (states.length === 0) return null;
  return (
    <section
      aria-label="Kept states" data-testid="kept-state-notice"
      className="space-y-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4"
    >
      <div className="flex items-start gap-3 text-amber-800 dark:text-amber-200">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p className="text-sm">
          This apply left a state that did not become the current state of the workspace. It is kept, so that you can compare it with the current state and bring back what is missing.
        </p>
      </div>
      <ul className="divide-y divide-amber-500/20">
        {states.map(state => <KeptStateItem key={state.id} state={state} workspaceId={workspaceId} />)}
      </ul>
    </section>
  );
}

/** Lists a workspace's kept states apart from its state versions. */
export function KeptStateList({ workspaceId, runsPath }: { workspaceId: string; runsPath: string }) {
  const { data, error, isFetching, refetch } = useKeptStates(workspaceId);
  if (!data && error && !isHidden(error)) return <LoadFailure pending={isFetching} onRetry={() => { void refetch(); }} />;
  if (!data?.length) return null;
  return (
    <section aria-label="Kept states" className="space-y-3">
      <div>
        <h2 className="text-xl font-semibold">Kept States</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          States that applies left and that did not become current. No run uses them.
        </p>
      </div>
      <ul className="divide-y rounded-lg border p-4">
        {data.map(state => <KeptStateItem key={state.id} state={state} workspaceId={workspaceId} runPath={`${runsPath}/${state.run_id}`} />)}
      </ul>
    </section>
  );
}

/** One closed row on the workspace page, so that a kept state is found without looking for it. */
export function KeptStateRow({ workspaceId, runsPath }: { workspaceId: string; runsPath: string }) {
  const { data } = useKeptStates(workspaceId, 60_000);
  if (!data?.length) return null;
  return (
    <details data-testid="kept-state-row" className="group rounded-xl border border-amber-500/30 bg-amber-500/10 text-sm">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 py-2 text-amber-800 dark:text-amber-200 [&::-webkit-details-marker]:hidden">
        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          {data.length === 1 ? 'An apply left a state that did not become current' : `Applies left ${data.length} states that did not become current`}
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
      </summary>
      <ul className="divide-y divide-amber-500/20 border-t border-amber-500/20 px-4 py-3">
        {data.map(state => <KeptStateItem key={state.id} state={state} workspaceId={workspaceId} runPath={`${runsPath}/${state.run_id}`} />)}
      </ul>
    </details>
  );
}
