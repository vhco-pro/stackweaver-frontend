// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Database, Loader2 } from 'lucide-react';
import { organizationsApi, storageApi, type OrganizationStorageUsage } from '@/api/client';
import { Page } from '@/components/layout/Page';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { PageHeader } from '@/components/layout/PageHeader';
import { isNotFound } from '@/components/platform/notFound';
import { OrgCacheStorage } from '@/components/settings/OrgCacheStorage';
import { OrgRegistryStorage } from '@/components/settings/OrgRegistryStorage';
import { Button } from '@/components/ui/button';
import { CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { FieldError } from '@/components/ui/field';
import { GradientButton } from '@/components/ui/gradient-button';
import { Skeleton } from '@/components/ui/skeleton';
import { Surface } from '@/components/ui/surface';
import { usePermissions } from '@/hooks/usePermissions';
import { formatBytes } from '@/lib/runPlacement';
import { storageQuery } from '@/lib/storageQueries';

const kinds = [
  ['State', 'state-bytes'],
  ['Configuration', 'configuration-bytes'],
  ['Logs', 'logs-bytes'],
  ['Artifacts', 'artifacts-bytes'],
  ['Cache', 'cache-bytes'],
  ['Registry', 'registry-bytes'],
] as const;

function StorageUsage({ usage }: { usage: OrganizationStorageUsage }) {
  const quota = usage['storage-quota'];
  const used = usage['total-bytes'];
  const measuredAt = usage['measured-at'];
  const unsized = usage['unsized-count'];
  const maxBytes = Math.max(quota ?? 0, used, 1);

  return (
    <Surface variant="glass" role="region" aria-labelledby="storage-usage-heading">
      <CardHeader>
        <CardTitle id="storage-usage-heading">Measured storage</CardTitle>
        {measuredAt && (
          <p className="text-sm text-muted-foreground">Measured <time dateTime={measuredAt}>{new Date(measuredAt).toLocaleString()}</time></p>
        )}
      </CardHeader>
      <CardContent className="space-y-5">
        <dl className="grid gap-3 sm:grid-cols-2">
          {measuredAt && (
            <div>
              <dt className="text-sm text-muted-foreground">Total used</dt>
              <dd className="text-2xl font-semibold tabular-nums">{formatBytes(used)}</dd>
            </div>
          )}
          <div>
            <dt className="text-sm text-muted-foreground">Storage quota</dt>
            <dd className="text-2xl font-semibold tabular-nums">{quota === null ? 'No quota' : formatBytes(quota)}</dd>
            {usage['storage-quota-level'] === 'deployment' && <dd className="text-sm text-muted-foreground">Deployment default</dd>}
          </div>
        </dl>
        {usage['over-quota'] ? (
          <section aria-labelledby="over-storage-quota-heading" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3">
            <h2 id="over-storage-quota-heading" className="font-semibold text-destructive">Over quota</h2>
            <p className="text-sm">Creating configuration versions and publishing to the registry are paused until the organization is below quota.</p>
            <p className="text-sm">Runs in progress finish and their state is saved.</p>
          </section>
        ) : measuredAt && quota !== null && used >= quota * 0.8 ? (
          <section aria-label="Approaching storage quota" className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-3">
            <p className="text-sm font-medium">{formatBytes(quota - used)} remaining</p>
          </section>
        ) : null}
        {measuredAt ? (
          <>
            {!usage.complete && (
              <p className="text-sm text-muted-foreground">
                This measurement is incomplete. {unsized === 1
                  ? '1 run or configuration version is waiting to be sized.'
                  : `${unsized} runs or configuration versions are waiting to be sized.`}
              </p>
            )}
            <ul className="space-y-3">
              {kinds.map(([kind, key]) => (
                <li key={key} className="space-y-1">
                  <div className="flex flex-wrap justify-between gap-x-3 text-sm">
                    <span>{kind}</span>
                    <span className="tabular-nums">{formatBytes(usage[key])}</span>
                  </div>
                  <div role="meter" aria-label={kind} aria-valuemin={0} aria-valuemax={maxBytes}
                    aria-valuenow={usage[key]} aria-valuetext={formatBytes(usage[key])}
                    className="h-2 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-[var(--sw-ring-c1)]" style={{ width: `${100 * usage[key] / maxBytes}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <PageEmptyState icon={Database} title="Storage has not been measured yet" />
        )}
      </CardContent>
    </Surface>
  );
}

function measureError(error: Error & { retryAfter?: number }) {
  if (!error.retryAfter) return error.message;
  const minutes = Math.ceil(error.retryAfter / 60);
  return `${error.message}. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
}

function OrganizationStorage({ orgName }: { orgName: string }) {
  const client = useQueryClient();
  const query = storageQuery(orgName);
  const storage = useQuery(query);
  const { isOrganizationOwner, loading } = usePermissions(orgName);
  const isOwner = isOrganizationOwner && !loading;
  const org = useQuery({
    queryKey: ['orgSettings', orgName],
    queryFn: () => organizationsApi.get(orgName),
    enabled: !!storage.data,
  });

  const measure = useMutation({
    mutationFn: () => storageApi.measure(orgName),
    onMutate: async () => { await client.cancelQueries({ queryKey: query.queryKey }); },
    onSuccess: (usage) => {
      client.setQueryData(query.queryKey, usage);
      void client.invalidateQueries({ queryKey: ['registry-storage', orgName] });
    },
  });

  if (isNotFound(storage.error)) return null;
  if (storage.isPending) {
    return <Skeleton role="status" aria-label="Loading storage" className="h-48 w-full" />;
  }

  return (
    <Page ramp="app">
      <PageHeader
        icon={Database}
        title="Storage"
        backTo={{ to: `/app/${encodeURIComponent(orgName)}/settings`, label: 'Back to Settings' }}
        action={storage.data && isOwner ? (
          <GradientButton ramp="app" onClick={() => { measure.mutate(); }} disabled={measure.isPending}>
            {measure.isPending && <Loader2 className="mr-2 size-4 motion-safe:animate-spin" aria-hidden="true" />}
            Measure now
          </GradientButton>
        ) : undefined}
      />
      {measure.error && <FieldError>{measureError(measure.error)}</FieldError>}
      {storage.data && (
        <>
          <StorageUsage usage={storage.data} />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <OrgCacheStorage orgName={orgName} effectiveLimit={storage.data['cache-size-limit']}
              storedLimit={org.data?.cache_size_limit} canEdit={!!org.data && isOwner} />
            <OrgRegistryStorage orgName={orgName} limit={org.data?.registry_storage_limit ?? 0}
              canEdit={org.data?.registry_storage_limit !== undefined && isOwner} />
          </div>
          {org.isError && isOwner && (
            <PageEmptyState icon={Database} title="Could not load editable storage limits"
              action={<Button variant="outline" onClick={() => { void org.refetch(); }}>Retry</Button>} />
          )}
        </>
      )}
      {storage.isError && (
        <PageEmptyState icon={Database} title="Could not load storage"
          action={<Button variant="outline" onClick={() => { void storage.refetch(); }}>Retry</Button>} />
      )}
    </Page>
  );
}

export default function Storage() {
  const { orgName } = useParams<{ orgName: string }>();
  return orgName ? <OrganizationStorage key={orgName} orgName={orgName} /> : null;
}
