// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ansibleInventorySyncsApi } from '@/api/ansible';
import { shortSha } from '@/components/ansible/playbook-detail/model';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { QueueReasonNotice } from '@/components/runners/PlacementRecord';
import { placementFromAttributes } from '@/lib/placement';
import { SyncStatusBadge } from '@/components/ansible/SyncStatusBadge';
import { CodeBlock } from '@/components/code/CodeBlock';
import { CaptureContentDetails } from '@/components/vcs/CaptureContentDetails';
import { captureContentOf } from '@/lib/captureContent';
import { FileText, Loader2, RefreshCw } from 'lucide-react';
import { countNoun } from '@/pages/Ansible/run-viewer/status';

interface SyncRun {
  id: string;
  status: string;
  triggeredBy: string;
  /** The commit an applied file sync brought; empty for any other sync. */
  commit: string;
  hostsDiscovered: number;
  groupsDiscovered: number;
  sourceName?: string;
  imagePull?: string;
  startedAt?: string;
  finishedAt?: string;
  createdAt: string;
}

interface InventorySyncsCardProps {
  inventoryId: string;
}

function formatDuration(startedAt?: string, finishedAt?: string): string {
  if (!startedAt || !finishedAt) return '-';
  const ms = new Date(finishedAt).getTime() - new Date(startedAt).getTime();
  if (ms < 0) return '-';
  if (ms < 1000) return '<1s';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${s % 60}s`;
}

/**
 * Sync run history for an inventory (AWX's inventory update jobs): every
 * dynamic source sync and VCS file sync with status, trigger, host counts and
 * captured output. Polls while a run is active.
 */
export function InventorySyncsCard({ inventoryId }: InventorySyncsCardProps) {
  const [selectedSyncId, setSelectedSyncId] = useState<string | null>(null);

  const { data: history, isLoading } = useQuery({
    queryKey: ['inventorySyncs', inventoryId],
    queryFn: async () => {
      const res = await ansibleInventorySyncsApi.list(inventoryId);
      const syncs = res.data.map((r): SyncRun => ({
        id: r.id,
        status: (r.attributes?.status as string) || '',
        triggeredBy: (r.attributes?.['triggered-by'] as string) || 'manual',
        commit: (r.attributes?.commit as string | undefined) ?? '',
        hostsDiscovered: (r.attributes?.['hosts-discovered'] as number) || 0,
        groupsDiscovered: (r.attributes?.['groups-discovered'] as number) || 0,
        sourceName: r.attributes?.['source-name'] as string | undefined,
        imagePull: placementFromAttributes(r.attributes)?.image_pull,
        startedAt: r.attributes?.['started-at'] as string | undefined,
        finishedAt: r.attributes?.['finished-at'] as string | undefined,
        createdAt: (r.attributes?.['created-at'] as string) || '',
      }));
      return { syncs, waits: res.meta?.['image-pull-waits'] ?? [] };
    },
    enabled: !!inventoryId,
    // Fast poll while a run is active; slow poll otherwise so runs started
    // elsewhere (Rebuild button, schedules, pre-launch syncs) appear without
    // a manual refresh. The list endpoint is light (output omitted).
    refetchInterval: (query) => {
      const current = query.state.data;
      return current && (current.waits.length > 0 || current.syncs.some((sync) => sync.status === 'running'))
        ? 3000
        : 10000;
    },
  });
  const syncs = history?.syncs ?? [];
  const waits = [...new Set(history?.waits)];

  const { data: selectedSync, isLoading: outputLoading } = useQuery({
    queryKey: ['inventorySync', selectedSyncId],
    queryFn: async () => {
      const res = await ansibleInventorySyncsApi.get(selectedSyncId!);
      return {
        output: (res.data.attributes?.output as string) || '',
        error: (res.data.attributes?.error as string) || '',
        status: (res.data.attributes?.status as string) || '',
        content: captureContentOf(res.data.attributes),
        placement: placementFromAttributes(res.data.attributes),
      };
    },
    enabled: !!selectedSyncId,
    refetchInterval: (query) => (query.state.data?.status === 'running' ? 2000 : false),
  });

  return (
    <Card>
      <CardContent className="p-0">
        {waits.length > 0 && (
          <div className="space-y-2 border-b px-4 py-3" role="status">
            {waits.map((wait) => (
              <p key={wait} className="text-sm text-muted-foreground wrap-anywhere">{wait}</p>
            ))}
          </div>
        )}
        {isLoading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading sync history...
          </div>
        ) : syncs.length === 0 ? (
          <div className="flex flex-col items-center gap-2 p-10 text-center text-muted-foreground">
            <RefreshCw className="h-8 w-8 opacity-40" />
            <p className="text-sm">No syncs recorded yet. Run a sync from the Sources tab or the sync button above.</p>
          </div>
        ) : (
          <div className="divide-y">
            {syncs.map((sync) => (
              <div key={sync.id}>
                <button
                  type="button"
                  data-testid={`inventory-sync-${sync.id}`}
                  className="flex w-full flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4 px-4 py-3 text-left text-sm hover:bg-muted/50"
                  onClick={() => { setSelectedSyncId(sync.id); }}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <SyncStatusBadge status={sync.status} />
                    <span className="truncate font-medium">{sync.sourceName || 'Inventory file'}</span>
                    <Badge variant="secondary" className="shrink-0">{sync.triggeredBy}</Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground sm:shrink-0 sm:flex-nowrap">
                    {sync.commit && <span className="font-mono text-xs" title={sync.commit}>{shortSha(sync.commit)}</span>}
                    <span>{sync.hostsDiscovered} {countNoun(sync.hostsDiscovered, 'host')}</span>
                    <span>{formatDuration(sync.startedAt, sync.finishedAt)}</span>
                    <span>{sync.createdAt ? new Date(sync.createdAt).toLocaleString() : ''}</span>
                    <FileText className="h-4 w-4" />
                  </div>
                </button>
                {sync.imagePull && (
                  <p className="px-4 pb-3 text-sm text-muted-foreground wrap-anywhere">{sync.imagePull}</p>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>

      <Dialog open={!!selectedSyncId} onOpenChange={(open) => { if (!open) setSelectedSyncId(null); }}>
        <DialogContent className="max-w-3xl max-h-[85dvh] flex flex-col">
          <DialogHeader>
            <DialogTitle>Sync output</DialogTitle>
            <DialogDescription>Captured ansible-inventory output of this sync run.</DialogDescription>
          </DialogHeader>
          {outputLoading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading output...
            </div>
          ) : (
            <>
            {selectedSync?.status === 'running' && <QueueReasonNotice placement={selectedSync.placement} />}
            {selectedSync?.content && (
              <div className="max-h-40 shrink-0 overflow-auto">
                <CaptureContentDetails content={selectedSync.content} />
              </div>
            )}
            <CodeBlock
              language="ansible-inventory"
              label="Sync output"
              maxHeight="55dvh"
              code={
                (selectedSync?.output || (selectedSync?.status === 'running' ? 'Sync is running - waiting for output…' : 'No output captured.')) +
                (selectedSync?.error ? `\n\nError: ${selectedSync.error}` : '')
              }
            />
            </>
          )}
          <div className="flex justify-end">
            <Button variant="outline" onClick={() => { setSelectedSyncId(null); }}>Close</Button>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
