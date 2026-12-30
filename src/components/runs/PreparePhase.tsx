// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useQuery } from '@tanstack/react-query';
import { preparationApi, type Preparation } from '@/api/client';
import { PhaseBox } from '@/components/runs/PhaseBox';
import { TerminalOutput } from '@/components/runs/TerminalOutput';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ToolName } from '@/components/workspace/WorkspacePreparation';
import { usePreparation } from '@/hooks/usePreparation';

// A preparation whose run ended first did not finish, whatever its record still says.
function phaseOf(p: Preparation, runSettled: boolean) {
  if (p.status === 'completed') return { title: 'Prepared', status: 'completed' } as const;
  if (p.status === 'failed') return { title: 'Prepare failed', status: 'failed' } as const;
  if (p.status === 'canceled' || runSettled) return { title: 'Prepare cancelled', status: 'cancelled' } as const;
  if (p.status === 'running') return { title: 'Preparing', status: 'running' } as const;
  return { title: 'Prepare', status: 'pending' } as const;
}

function seconds(p: Preparation): string {
  if (!p.startedAt || !p.finishedAt) return '';
  return `${Math.round((Date.parse(p.finishedAt) - Date.parse(p.startedAt)) / 1000)} s`;
}

/** The Prepare phase before the plan: the tool's command, its log and why it failed. */
export function PreparePhase({ preparationId, runSettled }: { preparationId: string; runSettled: boolean }) {
  const preparation = usePreparation(preparationId, runSettled);
  const p = preparation.data;
  if (preparation.error && !p) {
    return (
      <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 px-4 text-sm">
        <span className="text-destructive">{preparation.error.message}</span>
        <Button variant="outline" size="sm" onClick={() => { void preparation.refetch(); }}>Try again</Button>
      </div>
    );
  }
  if (!p) {
    return <div role="status" aria-label="Loading the preparation" className="mb-4 px-4"><Skeleton className="h-10 w-full" /></div>;
  }
  const { title, status } = phaseOf(p, runSettled);
  const took = seconds(p);
  return (
    <PhaseBox
      // A new status opens or closes the box again.
      key={status}
      phase="planning"
      title={title}
      status={status}
      defaultExpanded={status !== 'completed'}
      headerActions={(
        <span className="flex max-w-[clamp(6rem,calc(100vw-14rem),9rem)] items-center gap-1.5 text-xs text-muted-foreground sm:max-w-none">
          <ToolName id={p.tool} />
          {took && <span className="shrink-0 whitespace-nowrap">· {took}</span>}
        </span>
      )}
    >
      <PrepareContent preparation={p} live={status === 'running'} />
    </PhaseBox>
  );
}

function PrepareContent({ preparation: p, live }: { preparation: Preparation; live: boolean }) {
  const failureMessage = p.status === 'failed' && p.errorMessage;
  const output = useQuery({
    queryKey: ['preparation-output', p.id, p.status],
    queryFn: () => preparationApi.output(p.id),
    enabled: !p.outputWithheld,
    refetchInterval: live ? 2000 : false,
  });
  return (
    <div className="space-y-3">
      {p.status === 'failed' && (
        <p role="alert" className="text-sm">
          {failureMessage && `${failureMessage.replace(/\.$/, '')}. `}No plan ran, and nothing changed.
        </p>
      )}
      {p.outputWithheld ? (
        !failureMessage && <p className="text-sm text-muted-foreground">Preparation output is available to readers with full state access.</p>
      ) : output.error ? (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="text-destructive">{output.error.message}</span>
          <Button variant="outline" size="sm" onClick={() => { void output.refetch(); }}>Try again</Button>
        </div>
      ) : output.data === undefined ? (
        <Skeleton className="h-24 w-full" />
      ) : output.data ? (
        <TerminalOutput content={output.data} isStreaming={live} />
      ) : (
        <p className="text-sm text-muted-foreground">{live || p.status === 'pending' ? 'No output yet.' : 'The command wrote no output.'}</p>
      )}
      {p.command && (
        <p className="text-xs text-muted-foreground">
          Ran <code className="wrap-anywhere">{p.command}</code>
          {p.image && <> in <code className="wrap-anywhere">{p.image}</code></>}, without cloud access, variables or state.
        </p>
      )}
    </div>
  );
}
