// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Check, ChevronRight, Copy, PlayCircle } from 'lucide-react';
import { runsApi, type Run } from '@/api/client';
import { useMountEffect } from '@/hooks/useMountEffect';
import { metaChipActionClass, metaChipClass } from '@/lib/metaChip';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { ErrorDisplay } from './ErrorDisplay';
import { OutputViewer } from './OutputViewer';
import { ProtectedPlanViewer } from './ProtectedPlanViewer';
import { RunSourceDisplay } from './RunSourceDisplay';
import { StatusBadge } from './StatusBadge';

interface RunCardProps {
  run: Run;
  formatTimeAgo: (date: Date) => string;
  getRunStatusBadge: (run: Run) => ReactNode;
  orgName: string;
  workspaceName: string;
  /** The address of the list the card is in, which the run page links back to. */
  listSearch: string;
}

export function RunCard({ run, formatTimeAgo, getRunStatusBadge, orgName, workspaceName, listSearch }: RunCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const copyReset = useRef<number | undefined>(undefined);
  useMountEffect(() => () => window.clearTimeout(copyReset.current));

  const { data: plan } = useQuery({
    queryKey: ['workspace-run-plan', run.id],
    queryFn: () => runsApi.getPlanDocument(run.id),
    enabled: expanded && !!run.plan_output,
    gcTime: 0,
  });

  const position = run.status === 'pending' ? run['position-in-queue'] ?? 0 : 0;
  const operationLabel = run.operation === 'plan-and-apply' ? 'Plan and Apply' :
    run.operation === 'plan-only' ? 'Plan Only' :
    run.operation === 'destroy' ? 'Destroy' :
    run.operation;

  const copyRunId = async () => {
    window.clearTimeout(copyReset.current);
    try {
      await navigator.clipboard.writeText(run.id);
      setCopied(true);
      toast.success('Run ID copied to clipboard');
      copyReset.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
      toast.error('Failed to copy run ID');
    }
  };

  return (
    <article aria-label={`Run ${run.id}`} className="@container/run-card border rounded-lg overflow-hidden hover:bg-muted/30 transition-colors">
      <div className="relative isolate grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 p-4 @min-[411px]/run-card:grid-cols-[auto_minmax(0,1fr)_auto] @min-[411px]/run-card:items-center">
        <div className="h-8 w-8 rounded-full bg-gradient-to-br from-purple-500/20 via-indigo-500/20 to-purple-500/20 border border-purple-500/30 flex items-center justify-center">
          <PlayCircle className="h-4 w-4 text-purple-600 dark:text-purple-400" />
        </div>
        <div className="min-w-0">
          {/* Stretch the detail link across the header; the source and copy controls stay independent. */}
          <Link
            to={`/app/${orgName}/workspaces/${workspaceName}/runs/${run.id}`}
            state={{ runList: listSearch }}
            aria-label={`${operationLabel} ${run.id}`}
            className="font-semibold after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
          >
            {operationLabel}
          </Link>
          <div className="mt-1 flex min-w-0 flex-wrap items-center gap-2 @min-[461px]/run-card:flex-nowrap">
            <RunSourceDisplay
              run={run}
              className="min-w-0 max-w-full [&>button]:relative [&>button]:z-10"
            />
            <span
              aria-hidden="true"
              className="hidden h-4 shrink-0 border-l border-border @min-[461px]/run-card:[&:not(:first-child)]:block"
            />
            <button
              type="button"
              onClick={() => { void copyRunId(); }}
              title={`Copy run ID ${run.id}`}
              aria-label={`Copy run ID ${run.id}`}
              className={cn(metaChipClass, metaChipActionClass, 'relative z-10 rounded-[10px] gap-2 font-mono font-normal pointer-coarse:min-h-11')}
            >
              <span className="min-w-0 truncate">{run.id}</span>
              {copied ? (
                <Check className="h-3.5 w-3.5 shrink-0 text-green-600 dark:text-green-400" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
        <div className="col-start-2 flex flex-wrap items-center gap-2 @min-[411px]/run-card:col-start-3 @min-[411px]/run-card:flex-col @min-[411px]/run-card:items-end">
          {position > 0
            ? <StatusBadge status="pending" variant="outline" label={`Queued (${position})`} />
            : getRunStatusBadge(run)}
          <span className="text-xs text-muted-foreground whitespace-nowrap">{formatTimeAgo(new Date(run.created_at))}</span>
        </div>
      </div>
      {run.plan_output && (
        <div className="border-t">
          <button
            onClick={() => { setExpanded(!expanded); }}
            className="w-full px-4 py-2 text-sm text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors flex items-center justify-between"
            type="button"
            aria-expanded={expanded}
          >
            <span>Plan Output</span>
            <ChevronRight className={cn('h-4 w-4', expanded && 'rotate-90')} />
          </button>
          {expanded && (
            <div className="px-4 pb-4">
              {plan?.protectedPlan ? (
                <ProtectedPlanViewer runId={run.id} summary={plan.output} canReadValues={plan.canReadValues} />
              ) : <OutputViewer
                data={run.plan_output}
                showJsonViewer={false}
                title="OpenTofu Plan"
              />}
            </div>
          )}
        </div>
      )}
      {run.error_message && (
        <div className="border-t">
          <ErrorDisplay logs={run.error_message} title="Error" className="border-0 rounded-none bg-transparent" />
        </div>
      )}
    </article>
  );
}
