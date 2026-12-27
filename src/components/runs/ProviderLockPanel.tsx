// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useQuery } from '@tanstack/react-query';
import { Package } from 'lucide-react';
import { platformSettingsApi, runsApi, type ProviderLockPhase } from '@/api/client';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { metaChipClass } from '@/lib/metaChip';

function Phase({ name, report }: { name: string; report: ProviderLockPhase | null }) {
  if (!report) return null;
  const coverage = report.covered === null
    ? 'Provider lock coverage is unknown.'
    : report.covered
      ? 'Covered by the committed lock file'
      : 'The committed lock file did not cover every provider.';
  return (
    <section className="min-w-0 space-y-2">
      <h3 className="font-medium">{name}</h3>
      <p className="text-sm text-muted-foreground">
        {coverage}
      </p>
      {report.providers.length > 0 && <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead><tr><th className="pr-3">Provider</th><th className="pr-3">Version</th><th>Configured source</th></tr></thead>
          <tbody>{report.providers.map(provider => (
            <tr key={provider['source-address']} className="border-t">
              <td className="py-2 pr-3 [overflow-wrap:anywhere]">
                {provider['source-address']}
                {report.covered !== null && !provider['in-committed-lock'] && <p className="text-amber-700 dark:text-amber-300">Not in the committed lock file</p>}
                {!provider.installed && <p className="text-muted-foreground">Not installed</p>}
                {!!provider.hashes?.length && <details>
                  <summary className="cursor-pointer">Hashes</summary>
                  {provider.hashes.map(hash => <code className="block break-all" key={hash}>{hash}</code>)}
                </details>}
              </td>
              <td className="pr-3">{provider.version}</td>
              <td>{provider['configured-source']}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>}
    </section>
  );
}

export function ProviderLockPanel({ runId, status }: { runId: string; status?: string }) {
  const { data: platform } = useQuery({ queryKey: ['platformSettings'], queryFn: () => platformSettingsApi.get() });
  const enabled = !!platform?.deployment?.provider_lock_mode_default;
  const report = useQuery({
    queryKey: ['providerLock', runId, status],
    queryFn: () => runsApi.getProviderLock(runId),
    enabled,
    retry: false,
  });
  if (!enabled) return null;
  return (
    <Dialog>
      <DialogTrigger className={cn(metaChipClass, 'max-sm:min-h-11')}><Package className="size-4" />Providers</DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Providers</DialogTitle>
          <DialogDescription>Provider versions and sources reported by the launcher.</DialogDescription>
        </DialogHeader>
        {report.isPending ? <p role="status">Loading providers</p>
          : report.isError ? <div role="alert">Could not load providers. <Button variant="outline" size="sm" onClick={() => { void report.refetch(); }}>Retry</Button></div>
          : !report.data ? <p>No provider lock record for this run.</p>
          : <>
            <p>{report.data.mode === 'readonly' ? 'Read-only' : 'Allow changes'} set by the {report.data.level === 'deployment' ? 'platform default' : report.data.level}.</p>
            <Phase name="Plan" report={report.data.plan} />
            <Phase name="Apply" report={report.data.apply} />
          </>}
      </DialogContent>
    </Dialog>
  );
}
