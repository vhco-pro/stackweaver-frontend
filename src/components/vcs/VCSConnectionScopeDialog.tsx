// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { projectsApi, vcsConnectionsApi, type VCSConnection } from '@/api/client';
import { PageDialogContent } from '@/components/layout/Page';
import { GradientButton } from '@/components/ui/gradient-button';
import { Button } from '@/components/ui/button';
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';

const usageLabels: Record<string, [string, string]> = {
  workspaces: ['workspace', 'workspaces'],
  'ansible-playbooks': ['playbook', 'playbooks'],
  'ansible-inventories': ['inventory', 'inventories'],
  modules: ['registry module', 'registry modules'],
  'git-credentials': ['Git credential', 'Git credentials'],
};

function usageLink(organization: string, item: { kind: string; id: string; name: string; provider?: unknown }) {
  const org = `/app/${encodeURIComponent(organization)}`;
  switch (item.kind) {
    case 'workspaces': return `${org}/workspaces/${encodeURIComponent(item.name)}`;
    case 'ansible-playbooks': return `${org}/ansible/playbooks/${encodeURIComponent(item.id)}`;
    case 'ansible-inventories': return `${org}/ansible/inventories/${encodeURIComponent(item.id)}`;
    case 'modules': return typeof item.provider === 'string'
      ? `${org}/registry/modules/${encodeURIComponent(item.name)}/${encodeURIComponent(item.provider)}`
      : `${org}/registry`;
    case 'git-credentials': return `${org}/settings/git-credentials`;
  }
}

function ScopeConflict({ error, organization }: { error: unknown; organization: string }) {
  if (!(error instanceof Error)) return null;
  const meta = 'status' in error && error.status === 409 && 'meta' in error ? error.meta : null;
  const counts = meta && typeof meta === 'object' && 'counts' in meta && meta.counts && typeof meta.counts === 'object'
    ? Object.entries(meta.counts).filter((entry): entry is [string, number] =>
      Object.hasOwn(usageLabels, entry[0]) && typeof entry[1] === 'number')
    : [];
  const retainedCounts: Record<string, unknown> = meta && typeof meta === 'object' && 'retained-counts' in meta &&
    meta['retained-counts'] && typeof meta['retained-counts'] === 'object' ? Object.fromEntries(Object.entries(meta['retained-counts'])) : {};
  const hasRetainedUsers = counts.some(([kind]) => typeof retainedCounts[kind] === 'number' && retainedCounts[kind] > 0);
  const users: unknown[] = meta && typeof meta === 'object' && 'users' in meta && Array.isArray(meta.users) ? meta.users : [];
  return (
    <div role="alert" className="space-y-2 rounded-md border border-destructive/30 p-3 text-sm">
      <p>{error.message}</p>
      {counts.length > 0 && (
        <ul className="list-disc ps-5">
          {counts.map(([kind, count]) => {
            const retained = retainedCounts[kind];
            return (
              <li key={kind}>
                {count} {usageLabels[kind][count === 1 ? 0 : 1]}
                {typeof retained === 'number' && retained > 0 && ` (${retained} affected by deletion)`}
              </li>
            );
          })}
        </ul>
      )}
      {hasRetainedUsers && <p>Review Recently deleted in Organization Settings.</p>}
      {users.length > 0 && (
        <ul className="space-y-2">
          {users.map(item => {
            if (!item || typeof item !== 'object' || !('id' in item) || typeof item.id !== 'string'
              || !('kind' in item) || typeof item.kind !== 'string' || !('name' in item) || typeof item.name !== 'string') return null;
            const to = usageLink(organization, {
              id: item.id, kind: item.kind, name: item.name, provider: 'provider' in item ? item.provider : undefined,
            });
            return to ? <li key={item.id}><Link to={to} className="underline underline-offset-2">{item.name}</Link></li> : null;
          })}
        </ul>
      )}
    </div>
  );
}

export function VCSConnectionScopeDialog({
  connection, organization, onClose,
}: {
  connection: VCSConnection;
  organization: string;
  onClose: () => void;
}) {
  const [organizationScoped, setOrganizationScoped] = useState(connection['organization-scoped'] === true);
  const [projectIds, setProjectIds] = useState(connection.allowedProjectIds ?? []);
  const picker = useRef<HTMLButtonElement>(null);
  const projects = useQuery({ queryKey: ['allProjects', organization], queryFn: () => projectsApi.listAll(organization) });
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: () => vcsConnectionsApi.updateScope(connection.id, organizationScoped, projectIds),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['vcsConnections', organization] }),
        queryClient.invalidateQueries({ queryKey: ['vcsConnectionsSettings', organization] }),
      ]);
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={open => { if (!open && !save.isPending) onClose(); }}>
      <PageDialogContent>
        <DialogHeader>
          <DialogTitle>Limit {connection.account_name} to projects</DialogTitle>
          <DialogDescription>Choose which projects can use this VCS connection.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <Switch id="vcs-organization-scope" checked={organizationScoped} onCheckedChange={setOrganizationScoped} disabled={save.isPending} />
            <Label htmlFor="vcs-organization-scope">Whole organization</Label>
          </div>
          <div className="space-y-2">
            <Label htmlFor="vcs-allowed-projects">Allowed projects</Label>
            {projects.isError ? (
              <div role="alert" className="flex items-center justify-between gap-2 text-sm">
                <span>Could not load projects.</span>
                <Button type="button" variant="outline" onClick={() => { void projects.refetch(); }}>Retry</Button>
              </div>
            ) : (
              <Select value="" disabled={projects.isPending || save.isPending} onValueChange={id => {
                if (!id) return;
                setProjectIds(ids => [...ids, id]);
                setOrganizationScoped(false);
              }}>
                <SelectTrigger ref={picker} id="vcs-allowed-projects">
                  <SelectValue placeholder={projects.isPending ? 'Loading projects' : 'Add project'} />
                </SelectTrigger>
                <SelectContent emptyMessage="No projects available">
                  {projects.data?.filter(project => !projectIds.includes(project.id)).map(project => (
                    <SelectItem key={project.id} value={project.id}>{project.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <div className="flex flex-wrap gap-1">
              {projectIds.map(id => {
                const name = projects.data?.find(project => project.id === id)?.name ?? id;
                return (
                  <Button key={id} type="button" variant="outline" size="sm" disabled={save.isPending}
                    aria-label={`Remove allowed project ${name}`}
                    onClick={() => {
                      picker.current?.focus();
                      setProjectIds(ids => ids.filter(projectId => projectId !== id));
                    }}
                  >
                    {name} <span aria-hidden="true">×</span>
                  </Button>
                );
              })}
            </div>
          </div>
          <ScopeConflict error={save.error} organization={organization} />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <GradientButton ramp="app" type="button" onClick={() => save.mutate()} disabled={save.isPending}>Save scope</GradientButton>
        </DialogFooter>
      </PageDialogContent>
    </Dialog>
  );
}
