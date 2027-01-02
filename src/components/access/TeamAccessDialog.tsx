// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  projectAccessDefaults, teamProjectAccessApi, teamWorkspaceAccessApi, workspaceAccessDefaults,
  type EffectiveTeamAccess, type ProjectAccessLevel, type TeamAccessScope, type WorkspaceAccessLevel,
} from '@/api/client';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FieldError } from '@/components/ui/field';
import { GradientButton } from '@/components/ui/gradient-button';
import { RadioGroup, RadioOption } from '@/components/ui/radio-group';
import accessLevels from '@/lib/teamAccessLevels.json';
import { rampVars, useRamp } from '@/lib/ramps';
import { TeamPicker } from './TeamPicker';
import { accessLevelLabel, storedPermissionLabel } from './teamAccessLabels';

const fieldLabels: Record<string, string> = {
  runs: 'Runs',
  variables: 'Variables',
  'state-versions': 'State versions',
  'sentinel-mocks': 'Sentinel mocks',
  'workspace-locking': 'Workspace locking',
  locking: 'Workspace locking',
  'run-tasks': 'Run tasks',
  settings: 'Project settings',
  teams: 'Teams',
  'variable-sets': 'Variable sets',
  create: 'Create workspaces',
  move: 'Move workspaces',
  delete: 'Delete workspaces',
};
const groupLabels = {
  permissions: 'Workspace permissions',
  'project-access': 'Project permissions',
  'workspace-access': 'Workspace permissions',
};

function permissionLabel(value: PermissionValue) {
  if (typeof value === 'boolean') return value ? 'Allowed' : 'None';
  return accessLevelLabel(value.replaceAll('-', ' '));
}

type PermissionValue = string | boolean;
type PermissionGroup = Record<string, PermissionValue>;
type PermissionChanges = Partial<Record<keyof typeof groupLabels, PermissionGroup>>;

export function TeamAccessDialog({ scope, id, org, grant, excludedIds, onClose, onRefresh, onCloseAutoFocus }: {
  scope: TeamAccessScope;
  id: string;
  org: string;
  grant?: EffectiveTeamAccess;
  excludedIds: string[];
  onClose: (message?: string) => void;
  onRefresh: (includeTarget: boolean) => Promise<void>;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const ramp = useRamp();
  const [team, setTeam] = useState<{ id: string; name: string }>();
  const [level, setLevel] = useState<string>(grant ? grant.access ?? '' : 'read');
  const [changes, setChanges] = useState<PermissionChanges>({});
  const definition = accessLevels[scope];
  // The checked-in entries file supplies the API's level values.
  const access = definition.levels.find(entry => entry.value === level)?.value as WorkspaceAccessLevel | ProjectAccessLevel | undefined;
  const stored: Record<keyof typeof groupLabels, PermissionGroup> = {
    permissions: { ...workspaceAccessDefaults, ...grant?.permissions },
    'project-access': { ...projectAccessDefaults['project-access'], ...grant?.['project-access'] },
    'workspace-access': { ...projectAccessDefaults['workspace-access'], ...grant?.['workspace-access'] },
  };
  if (grant?.access === 'custom') {
    const group = scope === 'workspaces' ? 'permissions' : 'workspace-access';
    stored[group].runs = grant[group]?.runs ?? '';
  }
  const transitioning = access === 'custom' && grant?.access !== 'custom';
  const save = useMutation({
    mutationFn: async () => {
      if (!access) return;
      const custom = access === 'custom' ? changes : {};
      if (scope === 'workspaces' && access !== 'maintain') {
        if (grant?.['grant-id']) {
          const values = transitioning ? { ...workspaceAccessDefaults, ...custom.permissions } : custom.permissions;
          await teamWorkspaceAccessApi.update(grant['grant-id'], access === grant.access ? undefined : access, values);
        } else if (team) {
          await teamWorkspaceAccessApi.create(team.id, id, access, custom.permissions);
        }
      } else if (scope === 'projects' && access !== 'plan') {
        const projectChanges = {
          'project-access': transitioning ? { ...projectAccessDefaults['project-access'], ...custom['project-access'] } : custom['project-access'],
          'workspace-access': transitioning ? { ...projectAccessDefaults['workspace-access'], ...custom['workspace-access'] } : custom['workspace-access'],
        };
        if (grant?.['grant-id']) {
          await teamProjectAccessApi.update(grant['grant-id'], access === grant.access ? undefined : access, projectChanges);
        } else if (team) {
          await teamProjectAccessApi.create(team.id, id, access, projectChanges);
        }
      }
    },
    onSuccess: async () => {
      await onRefresh(true);
      onClose();
    },
    onError: async error => {
      if ('status' in error && error.status === 404) {
        onClose(error.message);
        await onRefresh(true);
      } else if ('status' in error && (error.status === 409 || (!grant && error.status === 422))) {
        // A workspace answers 422 when somebody else gave the team access first.
        await onRefresh(false);
      }
    },
  });
  const changed = !grant || access !== grant.access || (access === 'custom' && Object.values(changes).some(group => Object.keys(group).length > 0));

  return (
    <Dialog open onOpenChange={open => { if (!open && !save.isPending) onClose(); }}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] gap-3 p-4 sm:p-6"
        style={rampVars(ramp)}
        onCloseAutoFocus={onCloseAutoFocus}
        hideCloseButton={save.isPending}
      >
        <DialogHeader>
          <DialogTitle>{grant ? 'Edit team access' : 'Add team access'}</DialogTitle>
          <DialogDescription>Choose an access level for {grant?.['team-name'] ?? `a team on this ${scope === 'workspaces' ? 'workspace' : 'project'}`}.</DialogDescription>
        </DialogHeader>
        <div className="space-y-5 overflow-y-auto p-1">
          {!grant && <TeamPicker org={org} excludedIds={excludedIds} selected={team} onSelect={setTeam} disabled={save.isPending} />}
          <div className="space-y-2">
            <h4 className="font-medium">Access level</h4>
            <RadioGroup aria-label="Access level" value={level} onValueChange={setLevel} disabled={save.isPending}>
              {definition.levels.map(entry => (
                <RadioOption key={entry.value} value={entry.value} label={accessLevelLabel(entry.value)} description={entry.description} />
              ))}
            </RadioGroup>
          </div>
          {access === 'custom' && (Object.keys(definition.custom) as (keyof typeof groupLabels)[]).map(group => {
            const fields: Record<string, readonly { value: PermissionValue; description: string }[]> =
              group === 'permissions' ? accessLevels.workspaces.custom.permissions : accessLevels.projects.custom[group];
            const defaults: PermissionGroup = group === 'permissions' ? { ...workspaceAccessDefaults } : { ...projectAccessDefaults[group] };
            return (
              <fieldset key={group} className="space-y-3 rounded-lg border p-3">
                <legend className="px-1 font-medium">{groupLabels[group]}</legend>
                {Object.entries(fields).map(([field, entries]) => {
                  const value = changes[group]?.[field] ?? stored[group][field];
                  return (
                    <div className="space-y-1" key={field}>
                      <h5 className="text-sm font-medium">{fieldLabels[field]}</h5>
                      {!entries.some(entry => entry.value === value) && (
                        <p className="text-sm text-muted-foreground">{field === 'runs' && value === '' ? 'No runs access' : storedPermissionLabel(field, value)}</p>
                      )}
                      <RadioGroup aria-label={fieldLabels[field]} value={String(value)} disabled={save.isPending} onValueChange={selected => {
                        const entry = entries.find(option => String(option.value) === selected);
                        if (!entry) return;
                        const updated = { ...changes[group] };
                        if (entry.value === stored[group][field]) delete updated[field];
                        else updated[field] = entry.value;
                        setChanges({ ...changes, [group]: updated });
                      }}>
                        {entries.map(entry => (
                          <RadioOption key={String(entry.value)} value={String(entry.value)} label={permissionLabel(entry.value)} description={entry.description} />
                        ))}
                      </RadioGroup>
                    </div>
                  );
                })}
                {Object.entries(stored[group]).filter(([field, value]) => !(field in fields) && value !== defaults[field]).map(([field, value]) => (
                  <p key={field} className="text-sm text-muted-foreground">{fieldLabels[field]} {storedPermissionLabel(field, value)}</p>
                ))}
              </fieldset>
            );
          })}
        </div>
        <div className="space-y-2">
          {save.error && <FieldError>{save.error.message}</FieldError>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={save.isPending} onClick={() => { onClose(); }}>Cancel</Button>
            <GradientButton ramp="app" type="button" className="w-auto" disabled={save.isPending || !access || !changed || (!team && !grant)} onClick={() => { save.mutate(); }}>
              {save.isPending ? 'Saving' : 'Save'}
            </GradientButton>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
