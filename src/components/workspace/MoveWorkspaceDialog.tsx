// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useId, useState, type ReactNode } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { projectsApi, workspacesApi, type MovePair, type WorkspaceProjectMovePreview } from '@/api/client';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { GradientButton } from '@/components/ui/gradient-button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Surface } from '@/components/ui/surface';

interface Props {
  orgName: string;
  workspaceId: string;
  projectId: string;
  onOpenChange: (open: boolean) => void;
  onMoved: () => void;
  onWorkspaceChanged: () => void;
}

const settingLabels: Record<string, string> = {
  'execution-target': 'Execution target',
  'engine-version': 'OpenTofu version',
  'provider-lock-mode': 'Provider lock mode',
  'run-timeout': 'Run timeout',
  'run-image': 'Run image',
  'identity-binding': 'Identity binding',
};

function names(items: string[]): string {
  return items.length ? items.join(', ') : 'None';
}

function levels(items: Record<string, string | number>): string {
  return names(Object.entries(items).map(([name, value]) => `${name} = ${value}`));
}

function settingValue(setting: WorkspaceProjectMovePreview['settings'][number], side: 'before' | 'after'): string {
  const { level, value, name } = setting[side];
  if (value === null || value === '') return setting.name === 'engine-version' ? 'No enabled version matches' : 'None';
  const display = typeof value === 'object'
    ? [value.mode, name ?? value['pool-id']].filter(Boolean).join(' / ')
    : setting.name === 'run-timeout' ? `${value} seconds` : name ?? String(value);
  return level ? `${display} (${level})` : display;
}

function Comparison({ label, before, after }: { label: string } & MovePair<string>) {
  return (
    <div>
      <dt className="font-medium">{label}</dt>
      <dd className="grid gap-1 break-words text-muted-foreground sm:grid-cols-2 sm:gap-3">
        <span><span className="text-foreground">Before</span> {before || 'None'}</span>
        <span><span className="text-foreground">After</span> {after || 'None'}</span>
      </dd>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Surface as="section" variant="plain" className="space-y-2 p-3 text-sm">
      <h3 className="font-semibold">{title}</h3>
      {children}
    </Surface>
  );
}

function GainsAndLosses({ label, change }: { label: string; change: { lost: string[]; gained: string[] } }) {
  return (
    <div>
      <dt className="font-medium">{label}</dt>
      <dd className="text-muted-foreground">Lost {names(change.lost)}</dd>
      <dd className="text-muted-foreground">Gained {names(change.gained)}</dd>
    </div>
  );
}

function Consequences({ preview }: { preview: WorkspaceProjectMovePreview }) {
  return (
    <>
      {preview.blockers.length > 0 && (
        <Surface as="section" variant="notice" tone="amber" className="space-y-2 p-3 text-sm">
          <h3 className="font-semibold">Move blocked</h3>
          <ul className="list-disc space-y-1 pl-5">
            {preview.blockers.map(blocker => <li key={blocker.code}>{blocker.detail}</li>)}
          </ul>
        </Surface>
      )}
      <Section title="Access">
        <dl className="space-y-2">
          {preview.teams.map(team => <Comparison key={team.name} label={team.name} before={levels(team.before)} after={levels(team.after)} />)}
          <Comparison label="Project API keys by access level" before={levels(preview['project-keys'].before)} after={levels(preview['project-keys'].after)} />
        </dl>
      </Section>
      <Section title="Variables">
        <dl className="space-y-2">
          <GainsAndLosses label="Variable sets" change={preview['variable-sets']} />
          <div>
            <dt className="font-medium">Direct attachments removed</dt>
            <dd className="text-muted-foreground">{names(preview['detached-variable-sets'])}</dd>
          </div>
          <div>
            <dt className="font-medium">Changed variable keys</dt>
            <dd className="text-muted-foreground">
              {names(preview.variables.map(variable => `${variable.key} (${variable.category}${variable.sensitive ? ', sensitive' : ''})`))}
            </dd>
          </div>
        </dl>
      </Section>
      <Section title="Git credentials">
        <dl className="space-y-2">
          <GainsAndLosses label="Credentials offered to runs" change={preview['git-credentials']} />
          {preview['git-credential-routes'].map(({ protocol, host, path, before, after }) => {
            const route = `${protocol}://${host}/${path}`;
            return <Comparison key={route} label={route} before={before} after={after} />;
          })}
        </dl>
      </Section>
      <Section title="Effective settings">
        <dl className="space-y-2">
          {preview.settings.map(setting => (
            <Comparison key={setting.name} label={settingLabels[setting.name] ?? setting.name}
              before={settingValue(setting, 'before')} after={settingValue(setting, 'after')} />
          ))}
        </dl>
      </Section>
      <Section title="Workload identity">
        <dl className="space-y-2">
          <Comparison label="Subject prefix" {...preview.identity['subject-prefix']} />
          {Object.entries(preview.identity['project-claims']).map(([claim, pair]) => <Comparison key={claim} label={claim} {...pair} />)}
          {Object.entries(preview.identity['platform-variables']).map(([key, pair]) => <Comparison key={key} label={key} {...pair} />)}
        </dl>
      </Section>
      <Section title="Run triggers kept">
        <p>Inbound <span className="text-muted-foreground">{names(preview['inbound-triggers'])}</span></p>
        <p>Outbound <span className="text-muted-foreground">{names(preview['outbound-triggers'])}</span></p>
      </Section>
      <Section title="Tags and notifications">
        <dl className="space-y-2">
          <GainsAndLosses label="Inherited tags" change={preview.tags} />
          <GainsAndLosses label="Project notifications" change={preview.notifications} />
          <GainsAndLosses label="Change request recipient teams" change={preview['change-request-recipients']} />
        </dl>
      </Section>
    </>
  );
}

function QueryError({ error, retry, label }: { error: Error; retry: () => void; label: string }) {
  return (
    <Surface variant="notice" tone="red" className="space-y-2 p-3 text-sm">
      <p role="alert">{error.message}</p>
      <Button variant="outline" size="sm" onClick={retry}>{label}</Button>
    </Surface>
  );
}

function Loading({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-2">
      <Skeleton className="h-5 w-2/3" />
      <Skeleton className="h-5 w-full" />
    </div>
  );
}

export function MoveWorkspaceDialog({ orgName, workspaceId, projectId, onOpenChange, onMoved, onWorkspaceChanged }: Props) {
  const pickerId = useId();
  const [selectedProject, setSelectedProject] = useState('');
  const projects = useQuery({
    queryKey: ['administeredProjects', orgName],
    queryFn: () => projectsApi.listAdministered(orgName),
    staleTime: 0,
    retry: false,
  });
  const preview = useQuery({
    queryKey: ['workspace-project-move', workspaceId, selectedProject],
    queryFn: () => workspacesApi.previewProjectMove(workspaceId, selectedProject),
    enabled: selectedProject !== '',
    staleTime: 0,
    retry: false,
  });
  const move = useMutation({
    mutationFn: (current: WorkspaceProjectMovePreview) => workspacesApi.moveToProject(workspaceId, current),
    onSuccess: () => {
      onMoved();
      onOpenChange(false);
    },
    onError: () => {
      onWorkspaceChanged();
      void preview.refetch();
    },
  });
  const source = preview.data?.['source-project-id'] ?? projectId;
  const destinations = projects.data?.filter(project => project.id !== source) ?? [];
  const loadingProjects = projects.isPending || projects.isFetching;
  const canConfirm = preview.isSuccess && !preview.isFetching && !move.isPending &&
    preview.data['destination-project-id'] !== source && preview.data.blockers.length === 0;
  const moveError = move.error;
  const moveRefusals = moveError && 'refusals' in moveError && Array.isArray(moveError.refusals)
    ? (moveError.refusals as { detail: string }[]).map(refusal => refusal.detail)
    : moveError ? [moveError.message] : [];

  return (
    <Dialog open onOpenChange={open => { if (!move.isPending) onOpenChange(open); }}>
      <DialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] sm:max-w-2xl grid-rows-[auto_minmax(0,1fr)_auto]">
        <DialogHeader>
          <DialogTitle>Move to project</DialogTitle>
          <DialogDescription>Review the access and settings that will apply in the destination.</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 space-y-3 overflow-y-auto p-1">
          <div className="space-y-2">
            <Label htmlFor={pickerId}>Destination project</Label>
            <Select value={selectedProject === source ? '' : selectedProject} disabled={loadingProjects || move.isPending || destinations.length === 0}
              onValueChange={id => { move.reset(); setSelectedProject(id); }}>
              <SelectTrigger id={pickerId}><SelectValue placeholder="Select a project" /></SelectTrigger>
              <SelectContent>
                {projects.data?.map(project => (
                  <SelectItem key={project.id} value={project.id} disabled={project.id === source}>
                    {project.name}{project.id === source ? ' (current project)' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {loadingProjects && <Loading label="Loading projects" />}
          {!loadingProjects && projects.error && <QueryError error={projects.error} label="Retry projects" retry={() => { void projects.refetch(); }} />}
          {!loadingProjects && projects.isSuccess && destinations.length === 0 && <p className="text-sm text-muted-foreground">No other projects you administer are available.</p>}
          {moveRefusals.length > 0 && (
            <Surface variant="notice" tone="red" role="alert" className="space-y-1 p-3 text-sm">
              {moveRefusals.map(reason => <p key={reason}>{reason}</p>)}
            </Surface>
          )}
          {selectedProject && preview.isFetching && <Loading label="Loading preview" />}
          {preview.error && <QueryError error={preview.error} label="Retry preview" retry={() => { void preview.refetch(); }} />}
          {preview.isSuccess && !preview.isFetching && preview.data['destination-project-id'] !== source && <Consequences preview={preview.data} />}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={move.isPending} onClick={() => { onOpenChange(false); }}>Cancel</Button>
          <GradientButton ramp="app" className="w-auto" disabled={!canConfirm} onClick={() => { if (canConfirm) move.mutate(preview.data); }}>
            {move.isPending ? 'Moving workspace…' : 'Confirm move'}
          </GradientButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
