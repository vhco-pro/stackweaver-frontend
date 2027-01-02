// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive } from 'lucide-react';
import { organizationsApi, platformSettingsApi } from '@/api/client';
import { CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FieldHint, FieldError } from '@/components/ui/field';
import { GradientButton } from '@/components/ui/gradient-button';
import { Surface } from '@/components/ui/surface';
import { cacheLimitText, formatBytes, parseGiB } from '@/lib/runPlacement';
import { toast } from '@/lib/toast';

export function CacheSizeLimitField({ value, onChange, deploymentLimit, error, disabled }: {
  value: string;
  onChange: (value: string) => void;
  deploymentLimit?: number;
  error?: string;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor="org-cache-size-limit">Cache size limit (GiB)</Label>
      <Input
        id="org-cache-size-limit"
        type="number"
        min={0}
        aria-invalid={!!error}
        aria-describedby={error ? 'org-cache-size-limit-error' : 'org-cache-size-limit-hint'}
        step="any"
        inputMode="decimal"
        value={value}
        disabled={disabled}
        onChange={(event) => { onChange(event.target.value); }}
        placeholder={deploymentLimit === undefined ? 'Platform default' : `Platform default: ${formatBytes(deploymentLimit)}`}
      />
      <FieldHint id="org-cache-size-limit-hint" size="sm">
        The saved limit applies when cache cleanup is enabled. Cleanup removes the oldest entries first.
        {deploymentLimit ? ` Above ${formatBytes(deploymentLimit)}, only a platform administrator can set it.` : ''}
      </FieldHint>
      {error && <FieldError id="org-cache-size-limit-error" size="sm" data-testid="org-cache-size-limit-error">{error}</FieldError>}
    </div>
  );
}

export function OrgCacheStorage({ orgName, effectiveLimit, storedLimit, canEdit }: {
  orgName: string;
  effectiveLimit: number | null;
  storedLimit?: number;
  canEdit: boolean;
}) {
  const client = useQueryClient();
  const [draft, setDraft] = useState<string>();
  const initial = cacheLimitText(storedLimit);
  const value = draft ?? initial;
  const parsed = parseGiB(value);
  const { data: platform } = useQuery({
    queryKey: ['platformSettings'],
    queryFn: () => platformSettingsApi.get(),
    enabled: canEdit,
  });
  const save = useMutation({
    mutationFn: (bytes: number) => organizationsApi.update(orgName, {
      data: { type: 'organizations', attributes: { 'cache-size-limit': bytes } },
    }),
    onSuccess: async (org) => {
      client.setQueryData(['orgSettings', orgName], org);
      setDraft(undefined);
      await Promise.all([
        client.invalidateQueries({ queryKey: ['organization-storage', orgName] }),
        client.invalidateQueries({ queryKey: ['organization', orgName] }),
        client.invalidateQueries({ queryKey: ['effectiveSettings'] }),
      ]);
      toast.success('Cache size limit saved');
    },
  });
  const bytes = parsed.bytes;
  const canSave = bytes !== undefined && bytes !== (storedLimit ?? 0) && !save.isPending;

  return (
    <Surface variant="glass" role="region" aria-labelledby="cache-storage-heading">
      <CardHeader>
        <CardTitle id="cache-storage-heading" className="flex items-center gap-2">
          <Archive className="h-5 w-5" />
          Cache Storage
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {effectiveLimit === null ? (
          <p className="text-sm text-muted-foreground">Cache cleanup is off.</p>
        ) : effectiveLimit === 0 ? (
          <p className="text-sm text-muted-foreground">Cleanup empties the cache while the organization is over quota.</p>
        ) : (
          <dl>
            <dt className="text-sm text-muted-foreground">Effective limit</dt>
            <dd className="tabular-nums">{formatBytes(effectiveLimit)}</dd>
          </dl>
        )}
        {canEdit && (
          <form className="space-y-4" onSubmit={(event) => {
            event.preventDefault();
            if (canSave) save.mutate(bytes);
          }} noValidate>
            <CacheSizeLimitField value={value}
              onChange={(text) => { setDraft(text); save.reset(); }}
              deploymentLimit={platform?.deployment.cache_size_limit}
              error={parsed.error ?? save.error?.message}
              disabled={save.isPending} />
            <div className="flex justify-end">
              <GradientButton ramp="app" type="submit" className="w-full sm:w-auto" disabled={!canSave}>Save cache limit</GradientButton>
            </div>
          </form>
        )}
      </CardContent>
    </Surface>
  );
}
