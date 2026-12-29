// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { AgentPool } from '@/api/client';
import type { AnsibleLaunchPools } from '@/api/ansible';
import { namedLaunchPoolChoices, projectDefaultPoolLabel } from '@/utils/ansible-jsonapi';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { FieldHint } from '@/components/ui/field';

const HOSTED = '__hosted__';
const PROJECT_DEFAULT = '__project_default__';

interface AgentPoolSelectProps {
  id: string;
  agentPools: AgentPool[];
  /**
   * The template project's launch-pools read. Null means the endpoint answered 404.
   */
  launchPools: AnsibleLaunchPools | null | undefined;
  launchPoolsError?: string;
  retryLaunchPools?: () => void;
  unavailablePoolName?: string;
  /** The chosen pool's ID; empty runs the job template on the project default, or Hosted capacity. */
  value: string;
  onChange: (agentPoolId: string) => void;
}

/**
 * AgentPoolSelect chooses where a job template's jobs run. With the project's launch pools it
 * offers the project default, named after its pool, and the pools the project may use; otherwise
 * Hosted capacity or one of the organization's agent pools. The job template create and edit
 * dialogs share it.
 */
export function AgentPoolSelect({
  id, agentPools, launchPools, launchPoolsError, retryLaunchPools, unavailablePoolName, value, onChange,
}: AgentPoolSelectProps) {
  if (launchPools === undefined) {
    return (
      <div role="group" aria-labelledby={`${id}-label`} className="space-y-2">
        <Label id={`${id}-label`}>Agent pool (optional)</Label>
        {retryLaunchPools ? (
          <div role="alert" className="flex items-center justify-between gap-4 text-sm text-destructive">
            <span>{launchPoolsError || 'The launch pools could not be loaded.'}</span>
            <Button variant="outline" size="sm" onClick={retryLaunchPools}>Try again</Button>
          </div>
        ) : (
          <p role="status" className="text-sm text-muted-foreground">Loading launch pools</p>
        )}
      </div>
    );
  }
  if (launchPools) {
    const defaultLabel = projectDefaultPoolLabel(launchPools);
    const unavailable = value && !launchPools.pools.some((pool) => pool.id === value);
    return (
      <div className="space-y-2">
        <Label htmlFor={id}>Agent pool (optional)</Label>
        <Select value={value || PROJECT_DEFAULT} onValueChange={(v) => { onChange(v === PROJECT_DEFAULT ? '' : v); }}>
          <SelectTrigger id={id}>
            <SelectValue placeholder={defaultLabel} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={PROJECT_DEFAULT}>{defaultLabel}</SelectItem>
            {unavailable && (
              <SelectItem value={value} disabled>{unavailablePoolName || 'Selected pool'} (unavailable)</SelectItem>
            )}
            {namedLaunchPoolChoices(launchPools, value).map((pool) => (
              <SelectItem key={pool.id} value={pool.id}>{pool.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FieldHint size="sm">
          Leave the project default to follow the project&apos;s pool setting, or choose a pool the project may use.
        </FieldHint>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>Agent pool (optional)</Label>
      <Select value={value || HOSTED} onValueChange={(v) => { onChange(v === HOSTED ? '' : v); }}>
        <SelectTrigger id={id}>
          <SelectValue placeholder="Hosted capacity" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={HOSTED}>Hosted capacity</SelectItem>
          {agentPools.map((pool) => (
            <SelectItem key={pool.id} value={pool.id}>{pool.name}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      <FieldHint size="sm">
        Choose an agent pool to run on your own launchers, or leave Hosted capacity to run on the installation&apos;s hosted launchers.
      </FieldHint>
    </div>
  );
}
