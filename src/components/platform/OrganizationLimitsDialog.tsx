// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminOrganizationsApi, platformSettingsApi, type AdminOrganization, type AdminOrganizationLimits } from '@/api/client';
import { PageDialogContent } from '@/components/layout/Page';
import { Button } from '@/components/ui/button';
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldError } from '@/components/ui/field';
import { GradientButton } from '@/components/ui/gradient-button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { cacheLimitText, formatBytes, parseGiB, parseRegistryStorageLimit } from '@/lib/runPlacement';
import { toast } from '@/lib/toast';
import { isNotFound } from './notFound';

const GIB = 1024 ** 3;

function formatGiB(bytes: number) {
  return String(Math.round((bytes / GIB) * 1000) / 1000);
}

function HostedCounts({ name }: { name: string }) {
  const counts = useQuery({
    queryKey: ['adminHostedCapacity', name],
    queryFn: () => adminOrganizationsApi.hostedCapacity(name),
    retry: false,
  });
  if (counts.isPending) {
    return <Skeleton role="status" aria-label="Loading hosted capacity" className="h-14 w-full" />;
  }
  if (isNotFound(counts.error)) return <p className="text-sm text-muted-foreground">No hosted work yet</p>;
  if (counts.isError) {
    return (
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Could not load hosted capacity.</p>
        <Button type="button" variant="outline" size="sm" onClick={() => { void counts.refetch(); }}>Retry</Button>
      </div>
    );
  }
  return (
    <dl className="grid grid-cols-3 gap-3 rounded-xl border p-3 text-sm">
      {[
        { label: 'In flight', value: counts.data.in_flight },
        { label: 'Queued', value: counts.data.queued },
        { label: 'Launchers online', value: counts.data.launchers_online },
      ].map(({ label, value }) => (
        <div key={label}>
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-semibold tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function OrganizationLimitsDialog({ organization, onClose }: { organization: AdminOrganization; onClose: () => void }) {
  const client = useQueryClient();
  const name = organization.name;
  const showHostedSettings = organization.hosted_placement_group !== undefined;
  const showQuota = organization.storage_quota !== undefined;
  const showLimits = showHostedSettings || showQuota;
  const storedQuota = organization.storage_quota;
  const smallQuota = storedQuota != null && storedQuota > 0 && storedQuota < 0.001 * GIB;
  const initialQuota = storedQuota == null || smallQuota ? '' : String(storedQuota / GIB);
  const [quotaEdit, setQuotaEdit] = useState<string>();
  const storedRegistry = organization.registry_storage_limit ?? 0;
  const storedCache = organization.cache_size_limit ?? 0;
  const smallCache = storedCache > 0 && storedCache < 0.001 * GIB;
  const initialRegistry = storedRegistry > 0 ? String(storedRegistry / GIB) : '';
  const initialCache = storedCache > 0 && !smallCache ? cacheLimitText(storedCache) : '';
  const initialJobs = String(organization.hosted_max_concurrent_jobs ?? '');
  const initialGroup = organization.hosted_placement_group ?? '';

  const [registryText, setRegistryText] = useState(initialRegistry);
  const [cacheEdit, setCacheEdit] = useState<string>();
  const [jobs, setJobs] = useState(initialJobs);
  const [group, setGroup] = useState(initialGroup);
  const { data: platform } = useQuery({
    queryKey: ['platformSettings'],
    queryFn: () => platformSettingsApi.get(),
    enabled: showLimits,
  });
  const deployment = platform?.deployment;
  const deploymentQuota = deployment?.storage_quota;
  const quotaPlaceholder = deploymentQuota === undefined ? undefined
    : deploymentQuota === 0 ? 'No default quota'
    : deploymentQuota < 0.001 * GIB ? formatBytes(deploymentQuota) : formatGiB(deploymentQuota);

  const registry = registryText !== initialRegistry ? parseRegistryStorageLimit(registryText) : undefined;
  const cache = cacheEdit !== undefined && (smallCache || cacheEdit !== initialCache)
    ? parseRegistryStorageLimit(cacheEdit) : undefined;
  const jobsValue = jobs.trim() === '' ? null : Number(jobs);
  const jobsError = jobsValue !== null && (!Number.isSafeInteger(jobsValue) || jobsValue < 0)
    ? 'Enter a whole number of zero or more.' : undefined;
  const quotaText = quotaEdit ?? initialQuota;
  const quotaChanged = showQuota && quotaEdit !== undefined && (smallQuota || quotaEdit !== initialQuota);
  const quota = quotaChanged && quotaText.trim() !== '' ? parseGiB(quotaText) : undefined;
  const quotaError = quota?.error ?? (quota?.bytes !== undefined && !Number.isSafeInteger(quota.bytes)
    ? 'Enter a smaller size.' : quota?.bytes === 0 && Number(quotaText) !== 0 ? 'Enter at least one byte or enter 0 for no quota.' : undefined);
  const changes: AdminOrganizationLimits = {};
  if (quotaChanged && !quotaError) {
    const value = quota?.bytes ?? null;
    if (value !== organization.storage_quota) changes.storageQuota = value;
  }
  if (registry?.bytes !== undefined && registry.bytes !== storedRegistry) changes.registryStorageLimit = registry.bytes;
  if (showHostedSettings) {
    if (jobs !== initialJobs) changes.hostedMaxConcurrentJobs = jobsValue;
    if (group !== initialGroup) changes.hostedPlacementGroup = group;
    if (cache?.bytes !== undefined) changes.cacheSizeLimit = cache.bytes;
  }

  const save = useMutation({
    mutationFn: (limits: AdminOrganizationLimits) => adminOrganizationsApi.update(name, limits),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['platform-organizations'] }),
        client.invalidateQueries({ queryKey: ['orgSettings', name] }),
        client.invalidateQueries({ queryKey: ['organization', name] }),
        client.invalidateQueries({ queryKey: ['registry-storage', name] }),
        client.invalidateQueries({ queryKey: ['organization-storage', name] }),
        client.invalidateQueries({ queryKey: ['hostedCapacity', name] }),
        client.invalidateQueries({ queryKey: ['adminHostedCapacity', name] }),
      ]);
      onClose();
      toast.success(showLimits ? 'Organization limits saved' : 'Registry storage limit saved');
    },
  });
  const canSave = !registry?.error && !cache?.error && !quotaError && !jobsError && Object.keys(changes).length > 0 && !save.isPending;

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !save.isPending) onClose(); }}>
      <PageDialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <form className="space-y-4" onSubmit={(event) => {
          event.preventDefault();
          if (canSave) save.mutate(changes);
        }}>
          <DialogHeader>
            <DialogTitle>{showLimits ? 'Limits' : 'Registry storage limit'} for {name}</DialogTitle>
            <DialogDescription>
              {showQuota
                ? 'Manage the storage quota and other limits for this organization.'
                : showHostedSettings
                ? 'Manage hosted capacity, cache and registry storage for this organization.'
                : 'Set how much storage this organization can use for registry files.'}
            </DialogDescription>
          </DialogHeader>
          <Field
            label={showLimits ? 'Registry storage limit (GiB)' : 'Storage limit (GiB)'}
            hint="Leave empty to use the deployment default."
            error={registry?.error ?? (!showLimits ? save.error?.message : undefined)}
          >
            <Input
              inputMode="decimal"
              value={registryText}
              onChange={(event) => { setRegistryText(event.target.value); save.reset(); }}
              disabled={save.isPending}
            />
          </Field>
          {showQuota && (
            <>
              <Field
                label="Storage quota (GiB)"
                hint={smallQuota && quotaEdit === undefined
                  ? `Current quota is ${storedQuota.toLocaleString()} ${storedQuota === 1 ? 'byte' : 'bytes'}.`
                  : 'Leave empty for the deployment default. Enter 0 for no quota.'}
                error={quotaError}
              >
                <Input
                  inputMode="decimal"
                  value={quotaText}
                  placeholder={quotaPlaceholder}
                  onChange={(event) => { setQuotaEdit(event.target.value); save.reset(); }}
                  disabled={save.isPending}
                />
              </Field>
              {smallQuota && quotaEdit === undefined && (
                <Button type="button" variant="outline" size="sm" disabled={save.isPending} onClick={() => { setQuotaEdit(''); save.reset(); }}>
                  Use default storage quota
                </Button>
              )}
            </>
          )}
          {showHostedSettings && (
            <>
              <section className="space-y-3">
                <h3 className="font-semibold">Hosted capacity</h3>
                <HostedCounts name={name} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Concurrent job limit" hint="Leave empty for the deployment default. Enter 0 for unlimited." error={jobsError}>
                    <Input
                      type="number" min={0} step={1} value={jobs}
                      placeholder={deployment && String(deployment.hosted_default_max_concurrent_jobs)}
                      onChange={(event) => { setJobs(event.target.value); save.reset(); }}
                      disabled={save.isPending}
                    />
                  </Field>
                  <Field label="Placement group">
                    <Input value={group} onChange={(event) => { setGroup(event.target.value); save.reset(); }} disabled={save.isPending} />
                  </Field>
                </div>
              </section>
              <Field
                label="Cache size limit (GiB)"
                hint={smallCache && cacheEdit === undefined
                  ? `Current limit is ${storedCache.toLocaleString()} ${storedCache === 1 ? 'byte' : 'bytes'}.`
                  : 'Leave empty to use the deployment default.'}
                error={cache?.error}
              >
                <Input
                  inputMode="decimal"
                  value={cacheEdit ?? initialCache}
                  placeholder={deployment && formatGiB(deployment.cache_size_limit)}
                  onChange={(event) => { setCacheEdit(event.target.value); save.reset(); }}
                  disabled={save.isPending}
                />
              </Field>
              {smallCache && cacheEdit === undefined && (
                <Button type="button" variant="outline" size="sm" disabled={save.isPending} onClick={() => { setCacheEdit(''); save.reset(); }}>
                  Use deployment default
                </Button>
              )}
            </>
          )}
          {showLimits && save.error && <FieldError>{save.error.message}</FieldError>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>Cancel</Button>
            <GradientButton ramp="app" type="submit" className="w-auto" disabled={!canSave}>
              {showLimits ? 'Save limits' : 'Save storage limit'}
            </GradientButton>
          </DialogFooter>
        </form>
      </PageDialogContent>
    </Dialog>
  );
}
