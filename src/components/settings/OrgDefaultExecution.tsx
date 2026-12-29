// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { organizationsApi, type AgentPool, type Organization } from '@/api/client';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { Label } from '@/components/ui/label';
import { ReadError } from '@/components/layout/ReadError';
import { FieldHint } from '@/components/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Cpu, Loader2 } from 'lucide-react';
import { Surface } from '@/components/ui/surface';
import { toast } from '@/lib/toast';

type Mode = 'remote' | 'agent' | 'local';
type Settings = { mode: Mode; poolId: string | null };

function executionSettings(org?: Organization): Settings {
  return { mode: org?.default_execution_mode ?? 'remote', poolId: org?.default_agent_pool_id ?? null };
}

function settingsDiffer(a: Settings, b: Settings) {
  return a.mode !== b.mode || a.poolId !== b.poolId;
}

const SETTINGS_CHANGED = 'Default execution settings changed while you were editing. Discard this draft to edit the current settings.';

const MODES: { value: Mode; label: string; hint: string }[] = [
  { value: 'remote', label: 'Remote', hint: 'Runs execute on Stackweaver-managed infrastructure.' },
  { value: 'agent', label: 'Agent', hint: 'Runs are dispatched to an agent pool you host.' },
  { value: 'local', label: 'Local', hint: 'Runs execute wherever the CLI is invoked.' },
];

/**
 * OrgDefaultExecution edits the organization's default workspace execution settings
 * (tfe_organization_default_settings). These sit at the top of TFE's inheritance chain: a run resolves
 * workspace -> project -> organization, so this applies to every workspace whose project has not
 * overwritten its settings and which has not set its own.
 *
 * It lives on the Agent Pools page because choosing the pool that workspaces default to belongs beside
 * the pools themselves; TFE keeps it under organization settings, but we have no general-settings page
 * and this needs no new one.
 */
export function OrgDefaultExecution({ orgName, pools }: { orgName: string; pools: AgentPool[] }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<{ original: Settings; values: Settings } | null>(null);

  const organizationKey = ['organization', orgName];
  const { data: org, isLoading, isFetching, isError, fetchStatus, refetch } = useQuery({
    queryKey: organizationKey,
    queryFn: () => organizationsApi.get(orgName),
    enabled: !!orgName,
  });

  const saved = executionSettings(org);
  const current = draft?.values ?? saved;
  const edit = (values: Settings) => {
    setDraft((previous) => {
      const original = previous?.original ?? saved;
      return settingsDiffer(values, original) ? { original, values } : null;
    });
  };

  const save = useMutation({
    mutationFn: () => {
      const read = queryClient.getQueryState<Organization>(organizationKey);
      if (read?.status !== 'success' || read.fetchStatus !== 'idle' || !read.data) {
        throw new Error('Load the current default execution settings before saving');
      }
      if (!draft || settingsDiffer(draft.original, executionSettings(read.data))) {
        throw new Error(SETTINGS_CHANGED);
      }
      return organizationsApi.updateDefaultSettings(orgName, draft.values.mode, draft.values.poolId);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: organizationKey });
      void queryClient.invalidateQueries({ queryKey: ['effectiveSettings'] });
      void queryClient.invalidateQueries({ queryKey: ['ansibleLaunchPools'] });
      setDraft(null);
      toast.success('Default execution settings saved');
    },
    onError: (e: unknown) => { toast.error(e instanceof Error ? e.message : 'Failed to save default execution settings'); },
  });

  // The server rejects agent mode without a pool, so do not offer to send it.
  const needsPool = current.mode === 'agent' && !current.poolId;
  const changed = draft !== null;
  const settingsChanged = draft !== null && settingsDiffer(draft.original, saved);

  return (
    <Surface variant="glass" className="p-6 space-y-4">
      <div className="flex items-center gap-2">
        <Cpu className="h-5 w-5 text-teal-500" />
        <div>
          <h3 className="text-lg font-semibold">Default execution</h3>
          <p className="text-sm text-muted-foreground">
            Applies to every workspace that has not set its own execution mode, and whose project has not
            overridden it.
          </p>
        </div>
      </div>

      {isLoading ? (
        <div className="flex items-center gap-2 text-muted-foreground text-sm">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading…
        </div>
      ) : isError || !org ? (
        <ReadError message="Could not load the default execution settings" fetching={isFetching} retry={() => { void refetch(); }} />
      ) : settingsChanged ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 p-3 text-sm text-destructive">
          <span>{SETTINGS_CHANGED}</span>
          <Button type="button" variant="outline" size="sm" onClick={() => { setDraft(null); }}>Discard draft</Button>
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="orgdefaultexecution-execution-mode">Execution mode</Label>
              <Select
                value={current.mode}
                onValueChange={(v) => {
                  const mode = v as Mode;
                  // Leaving agent mode drops the pool, mirroring the server.
                  edit({ mode, poolId: mode === 'agent' ? current.poolId : null });
                }}
              >
                <SelectTrigger id="orgdefaultexecution-execution-mode"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {MODES.map(m => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
                </SelectContent>
              </Select>
              <FieldHint size="sm">{MODES.find(m => m.value === current.mode)?.hint}</FieldHint>
            </div>

            {current.mode === 'agent' && (
              <div className="space-y-2">
                <Label htmlFor="orgdefaultexecution-default-agent-pool">Default agent pool</Label>
                <Select
                  value={current.poolId ?? ''}
                  onValueChange={(v) => { edit({ mode: current.mode, poolId: v }); }}
                >
                  <SelectTrigger id="orgdefaultexecution-default-agent-pool"><SelectValue placeholder="Select an agent pool" /></SelectTrigger>
                  <SelectContent>
                    {pools.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                  </SelectContent>
                </Select>
                {pools.length === 0 && (
                  <FieldHint size="sm">Create an agent pool below first.</FieldHint>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2">
            {changed && (
              <Button variant="ghost" size="sm" onClick={() => { setDraft(null); }}>Cancel</Button>
            )}
            <GradientButton
              ramp="app" emphasis="secondary"
              size="sm"
              className="w-auto gap-1.5"
              disabled={!changed || needsPool || fetchStatus !== 'idle' || save.isPending}
              onClick={() => { save.mutate(); }}
            >
              {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              {needsPool ? 'Select a pool' : 'Save'}
            </GradientButton>
          </div>
        </>
      )}
    </Surface>
  );
}
