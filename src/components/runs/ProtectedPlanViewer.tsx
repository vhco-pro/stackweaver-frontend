// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { ChevronRight, Loader2 } from 'lucide-react';
import { runsApi } from '@/api/client';
import { Button } from '@/components/ui/button';
import { CodeBlock } from '@/components/code/CodeBlock';
import { planValueJson, presentPlanValues } from './planValues';

type SummaryChange = { actions: string[]; importing?: unknown };
type ResourceRow = { address: string; previous_address?: string; resource_index: number; change: SummaryChange };
type PlanRow =
  | { kind: 'resource'; key: string; name: string; movedFrom?: string; actions: string; resourceIndex: number }
  | { kind: 'output'; key: string; name: string; actions: string };

// The summary hides string keys, so a move between two of them can show the same address twice.
function resourceActions({ previous_address: movedFrom, change }: ResourceRow): string {
  const actions = change.actions.join(' → ');
  const changes = change.actions.some(action => action !== 'no-op');
  if (change.importing) return changes ? `import, ${actions}` : 'import';
  return changes || movedFrom === undefined ? actions : 'move';
}

function visiblePlanRows(summary: Record<string, unknown>): PlanRow[] {
  const resources = (summary.resource_changes ?? []) as ResourceRow[];
  const outputs = (summary.output_changes ?? {}) as Record<string, SummaryChange>;
  return [
    ...resources.map((resource): PlanRow => ({
      kind: 'resource',
      key: `resource-${resource.resource_index}`,
      name: resource.address,
      movedFrom: resource.previous_address,
      actions: resourceActions(resource),
      resourceIndex: resource.resource_index,
    })),
    ...Object.entries(outputs).map(([name, output]): PlanRow => ({
      kind: 'output', key: `output-${name}`, name, actions: output.actions.join(' → '),
    })),
  ];
}

interface ProtectedPlanViewerProps {
  runId: string;
  summary: Record<string, unknown>;
  canReadValues: boolean;
  refreshDriftCount?: number;
  confirmable?: boolean;
}

export function ProtectedPlanViewer({ runId, summary, canReadValues, refreshDriftCount = 0, confirmable = false }: ProtectedPlanViewerProps) {
  const rows = visiblePlanRows(summary);
  const [detail, setDetail] = useState<{ key: string; values?: string; error?: string } | null>(null);

  const openDetails = async (row: PlanRow) => {
    if (detail?.key === row.key) {
      setDetail(null);
      return;
    }
    setDetail({ key: row.key });
    try {
      const raw = await runsApi.getPrivatePlan(runId);
      const record = row.kind === 'resource'
        ? (raw.resource_changes as Array<{ change?: Record<string, unknown> }> | undefined)?.[row.resourceIndex]?.change
        : (raw.output_changes as Record<string, Record<string, unknown>> | undefined)?.[row.name];
      const [before, after] = presentPlanValues(record?.before ?? null, record?.after ?? null, {
        afterUnknown: record?.after_unknown,
        beforeSensitive: record?.before_sensitive,
        afterSensitive: record?.after_sensitive,
      });
      setDetail(current => current?.key === row.key ? {
        key: row.key,
        values: planValueJson({ before, after }),
      } : current);
    } catch (error) {
      const denied = (error as { status?: number })?.status === 403;
      setDetail(current => current?.key === row.key ? {
        key: row.key, error: denied ? 'Full-state access is required to view these values.' : 'Could not load plan values.',
      } : current);
    }
  };

  return (
    <section aria-label="OpenTofu plan" className="space-y-3">
      {confirmable && refreshDriftCount > 0 && (
        <p className="text-sm text-muted-foreground">
          Applying updates the state for {refreshDriftCount} drifted {refreshDriftCount === 1 ? 'resource' : 'resources'}.
        </p>
      )}
      {rows.length ? (
        <ul className="divide-y rounded-lg border">
          {rows.map(row => {
            const open = canReadValues && detail?.key === row.key;
            return (
              <li key={row.key} className="space-y-2 px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <code className="break-all text-sm">{row.name}</code>
                    <p className="text-sm text-muted-foreground">{row.actions}</p>
                    {row.kind === 'resource' && row.movedFrom !== undefined && (
                      <p className="break-all text-xs text-muted-foreground">Moved from <span className="font-mono">{row.movedFrom}</span></p>
                    )}
                  </div>
                  {canReadValues && (
                    <Button variant="ghost" size="sm" onClick={() => { void openDetails(row); }} aria-expanded={open}>
                      <ChevronRight className={open ? 'rotate-90' : ''} aria-hidden="true" />
                      Values
                    </Button>
                  )}
                </div>
                {open && detail.values && <CodeBlock code={detail.values} language="json" label={`Values for ${row.name}`} />}
                {open && detail.error && <p className="text-sm text-destructive" role="status">{detail.error}</p>}
                {open && !detail.values && !detail.error && <Loader2 className="size-4 animate-spin" role="status" aria-label="Loading values" />}
              </li>
            );
          })}
        </ul>
      ) : refreshDriftCount === 0 ? <p className="text-sm text-muted-foreground">No resource or output changes.</p> : null}
    </section>
  );
}
