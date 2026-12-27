// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { platformSettingsApi, workspacesApi, type ProviderLockMode } from '@/api/client';
import type { EffectiveSetting } from '@/api/runPlacement';
import { ProviderLockSelect } from '@/components/settings/RunPlacementFields';
import { toast } from '@/lib/toast';

export function WorkspaceProviderLock({ orgName, workspaceName, mode, effective, onUpdated }: {
  orgName: string;
  workspaceName: string;
  mode?: ProviderLockMode;
  effective?: EffectiveSetting<string>;
  onUpdated: () => void;
}) {
  const client = useQueryClient();
  const { data: platform } = useQuery({ queryKey: ['platformSettings'], queryFn: () => platformSettingsApi.get() });
  const save = useMutation({
    mutationFn: (value: ProviderLockMode) => workspacesApi.update(orgName, workspaceName, { 'provider-lock-mode': value }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['effectiveSettings', 'workspace'] });
      onUpdated();
    },
    onError: (err: unknown) => { toast.error(err instanceof Error ? err.message : 'Updating the provider lock file setting'); },
  });
  if (!platform?.deployment?.provider_lock_mode_default) return null;
  return <ProviderLockSelect level="workspace" value={mode ?? 'inherit'} effective={effective} onChange={save.mutate} disabled={save.isPending} />;
}
