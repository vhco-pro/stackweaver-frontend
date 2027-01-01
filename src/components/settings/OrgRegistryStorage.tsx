// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HardDrive } from 'lucide-react';
import { organizationsApi, platformSettingsApi, registryStorageApi } from '@/api/client';
import { Button } from '@/components/ui/button';
import { CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldError } from '@/components/ui/field';
import { GradientButton } from '@/components/ui/gradient-button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { formatBytes, parseRegistryStorageLimit } from '@/lib/runPlacement';
import { Surface } from '@/components/ui/surface';
import { toast } from '@/lib/toast';

export function OrgRegistryStorage({ orgName, limit, canEdit, visible = true }: {
  orgName: string;
  limit: number;
  canEdit: boolean;
  visible?: boolean;
}) {
  const client = useQueryClient();
  const [draft, setDraft] = useState<string>();
  const savedValue = limit > 0 ? String(limit / 1024 ** 3) : '';
  const value = draft ?? savedValue;
  const { bytes, error: validation } = parseRegistryStorageLimit(value);
  const show = visible || (canEdit && draft !== undefined);
  const storageKey = ['registry-storage', orgName];
  const usage = useQuery({
    queryKey: storageKey,
    queryFn: () => registryStorageApi.get(orgName),
    enabled: show,
    refetchInterval: (query) => query.state.data?.removingBytes ? 30_000 : false,
  });
  const platform = useQuery({ queryKey: ['platformSettings'], queryFn: () => platformSettingsApi.get(), enabled: show });
  const deploymentLimit = platform.data?.deployment.registry_storage_limit;

  const save = useMutation({
    mutationFn: (bytes: number) => organizationsApi.updateRegistryStorageLimit(orgName, bytes),
    onSuccess: async (org) => {
      client.setQueryData(['orgSettings', orgName], org);
      setDraft(undefined);
      await Promise.all([
        client.invalidateQueries({ queryKey: storageKey }),
        client.invalidateQueries({ queryKey: ['organization-storage', orgName] }),
        client.invalidateQueries({ queryKey: ['organization', orgName] }),
      ]);
      toast.success('Registry storage limit saved');
    },
  });
  const error = validation ?? (save.error ? save.error.message : undefined);

  if (!show) return null;

  return (
    <Surface variant="glass" role="region" aria-labelledby="registry-storage-heading">
      <CardHeader>
        <CardTitle id="registry-storage-heading" className="flex items-center gap-2">
          <HardDrive className="h-5 w-5" />
          Registry Storage
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {usage.isError ? (
          <div className="flex flex-wrap items-center gap-3">
            <FieldError>{usage.error.message}</FieldError>
            <Button variant="outline" onClick={() => { void usage.refetch(); }}>Retry</Button>
          </div>
        ) : usage.data ? (
          <dl className="grid gap-3 sm:grid-cols-2">
            <div>
              <dt className="text-sm text-muted-foreground">Used space</dt>
              <dd>{formatBytes(usage.data.usedBytes)}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">Effective limit</dt>
              <dd>{formatBytes(usage.data.limitBytes)} ({usage.data.limitLevel === 'deployment' ? 'deployment default' : 'organization'})</dd>
            </div>
          </dl>
        ) : (
          <div role="status" aria-label="Loading registry storage" className="space-y-2">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-4 w-52" />
          </div>
        )}
        {canEdit && (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (bytes !== undefined && bytes !== limit && !save.isPending) {
                save.mutate(bytes);
              }
            }}
          >
            <Field
              label="Storage limit (GiB)"
              hint="Leave empty to use the deployment default."
              error={error}
            >
              <Input
                inputMode="decimal"
                value={value}
                onChange={(event) => {
                  const next = event.target.value;
                  setDraft(next === savedValue ? undefined : next);
                  save.reset();
                }}
                placeholder={deploymentLimit === undefined ? 'Deployment default' : formatBytes(deploymentLimit)}
                disabled={save.isPending}
              />
            </Field>
            <div className="flex justify-end">
              <GradientButton
                ramp="app"
                type="submit"
                className="w-auto"
                disabled={bytes === undefined || bytes === limit || save.isPending}
              >
                Save storage limit
              </GradientButton>
            </div>
          </form>
        )}
      </CardContent>
    </Surface>
  );
}
