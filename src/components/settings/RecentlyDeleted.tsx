// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ellipsis } from 'lucide-react';
import { deletedResourcesApi, type DeletedResource, type DeletedResourceType } from '@/api/client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Field } from '@/components/ui/field';
import { GradientButton } from '@/components/ui/gradient-button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { isNotFound, retryUnlessNotFound } from '@/components/platform/notFound';
import { WELCOME_QUERY_KEY } from '@/hooks/useWelcomeState';
import type { Refusal } from '@/lib/attributeRefusal';
import { formatBytes } from '@/lib/runPlacement';
import { cn } from '@/lib/utils';
import { toast } from '@/lib/toast';

const kinds = {
  'deleted-workspaces': 'Workspace',
  'deleted-projects': 'Project',
  'deleted-organizations': 'Organization',
} satisfies Record<DeletedResourceType, string>;

interface Selection {
  row: DeletedResource;
  action: 'restore' | 'purge';
}

function RecoveryDialog({ selection, onClose, onChanged }: {
  selection: Selection;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const { row, action } = selection;
  const { name, project } = row.attributes;
  const purging = action === 'purge';
  const [submittedName, setSubmittedName] = useState('');
  const [workspaceNames, setWorkspaceNames] = useState<Record<string, string>>({});
  const [conflicts, setConflicts] = useState<{ id: string; detail: string }[]>([]);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError(undefined);
    try {
      if (purging) {
        await deletedResourcesApi.purge(row.type, row.id);
      } else {
        const rename = submittedName.trim();
        await deletedResourcesApi.restore(row.type, row.id,
          row.type === 'deleted-organizations' ? undefined : {
            ...(rename && rename !== name ? { name: rename } : {}),
            ...(Object.keys(workspaceNames).length ? { 'workspace-names': workspaceNames } : {}),
          });
      }
      onClose();
      toast.success(purging ? 'Resource purged' : 'Resource restored');
      await onChanged();
    } catch (err: unknown) {
      const prefix = '/data/attributes/workspace-names/';
      const details: Refusal[] = err instanceof Error
        ? (err as Error & { refusals?: Refusal[] }).refusals ?? []
        : [];
      if (row.type === 'deleted-projects' && err instanceof Error && (err as Error & { status?: number }).status === 409) {
        const names = details.flatMap(({ pointer, detail }) =>
          pointer?.startsWith(prefix) ? [{ id: pointer.slice(prefix.length), detail }] : [],
        );
        if (names.length) {
          setConflicts(names);
          return;
        }
      }
      setError(err instanceof Error ? err.message : 'Could not complete the recovery operation.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{purging ? 'Purge' : 'Restore'} {name}</DialogTitle>
          <DialogDescription>
            {purging ? 'This permanently removes the retained data.' : project
              ? `This workspace returns to ${project} and stays locked until you review it.`
              : 'Restored workspaces stay locked and affected schedules stay disabled until you review them.'}
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(event) => {
          event.preventDefault();
          if (!busy && (!purging || submittedName === name)) void submit();
        }}>
          {purging || row.type !== 'deleted-organizations' ? (
            <Field label={purging ? 'Type the resource name' : 'New name (optional)'} htmlFor="recovery-name">
              <Input id="recovery-name" autoComplete="off" disabled={busy} value={submittedName}
                placeholder={purging ? undefined : name} onChange={(event) => { setSubmittedName(event.target.value); }} />
            </Field>
          ) : null}
          {conflicts.map((conflict) => (
            <Field key={conflict.id} label={conflict.detail} htmlFor={`recovery-${conflict.id}`}>
              <Input id={`recovery-${conflict.id}`} disabled={busy} required value={workspaceNames[conflict.id] ?? ''}
                onChange={(event) => { setWorkspaceNames({ ...workspaceNames, [conflict.id]: event.target.value }); }} />
            </Field>
          ))}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
            {purging ? (
              <Button type="submit" variant="destructive" disabled={busy || submittedName !== name}>
                Purge permanently
              </Button>
            ) : (
              <GradientButton type="submit" ramp="app" className="w-auto" disabled={busy}>Restore</GradientButton>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function dateLabel(date: string) {
  return new Date(date).toLocaleString();
}

// The name and the actions stay in sight while the inventory between them scrolls, so nobody
// chooses Restore or Purge for a row they cannot read.
const pinnedName = 'sticky left-0 z-10 min-w-28 bg-card sm:min-w-48';
const pinnedActions = 'sticky right-0 z-10 bg-card';

function InventoryTable({ rows, canPurge, onSelect }: {
  rows: DeletedResource[];
  canPurge: boolean;
  onSelect: (selection: Selection) => void;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b text-muted-foreground">
          <tr>
            {['Name', 'Type', 'Project', 'Deleted', 'Deleted by', 'Purge after', 'Workspaces', 'State versions', 'Current serial',
              'State size', 'Runs', 'Configurations'].map((column) => (
              <th key={column} scope="col" className={cn('px-3 py-2', column === 'Name' && pinnedName)}>{column}</th>
            ))}
            <th scope="col" className={pinnedActions}><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((row) => {
            const attrs = row.attributes;
            return (
              <tr key={`${row.type}/${row.id}`}>
                <th scope="row" className={cn('px-3 py-2 font-medium wrap-anywhere', pinnedName)}>{attrs.name}</th>
                {[
                  kinds[row.type], attrs.project, dateLabel(attrs['deleted-at']), attrs['deleted-by'] ?? 'Unknown user',
                  dateLabel(attrs['purge-after']), attrs['workspace-count'], attrs['state-version-count'],
                  attrs['current-state-serial'], formatBytes(attrs['state-bytes']), attrs['run-count'], attrs['configuration-version-count'],
                ].map((value, index) => <td key={index} className="px-3 py-2">{value ?? ''}</td>)}
                <td className={cn('px-1 py-2', pinnedActions)}>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button type="button" variant="ghost" size="icon" aria-label={`Actions for ${attrs.name}`}>
                        <Ellipsis className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => { onSelect({ row, action: 'restore' }); }}>Restore</DropdownMenuItem>
                      {canPurge && <DropdownMenuItem onSelect={() => { onSelect({ row, action: 'purge' }); }}>Purge</DropdownMenuItem>}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function RecentlyDeleted({ orgName, canManageProjects = false, canManageWorkspaces = false, canPurge }: {
  orgName: string;
  canManageProjects?: boolean;
  canManageWorkspaces?: boolean;
  canPurge: boolean;
}) {
  const cache = useQueryClient();
  const [selection, setSelection] = useState<Selection | null>(null);
  const projects = useQuery({
    queryKey: ['deleted-resources', orgName, 'deleted-projects'],
    queryFn: () => deletedResourcesApi.list('deleted-projects', orgName),
    enabled: canManageProjects,
  });
  const workspaces = useQuery({
    queryKey: ['deleted-resources', orgName, 'deleted-workspaces'],
    queryFn: () => deletedResourcesApi.list('deleted-workspaces', orgName),
    enabled: canManageWorkspaces,
  });

  const rows = [...(workspaces.data ?? []), ...(projects.data ?? [])];
  const pending = (canManageWorkspaces && workspaces.isPending) || (canManageProjects && projects.isPending);
  const hasError = projects.isError || workspaces.isError;

  return (
    <Card>
      <CardHeader><CardTitle>Recently deleted</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {hasError && (
          <div className="flex items-center gap-2">
            <p role="alert" className="text-sm text-muted-foreground">Could not load all deleted resources.</p>
            <Button variant="outline" onClick={() => {
              if (projects.isError) void projects.refetch();
              if (workspaces.isError) void workspaces.refetch();
            }}>Retry</Button>
          </div>
        )}
        {pending && <Skeleton aria-label="Loading deleted resources" className="h-10 w-full" />}
        {!rows.length && !pending && !hasError && <p className="text-sm text-muted-foreground">Nothing has been deleted recently.</p>}
        {!!rows.length && <InventoryTable rows={rows} canPurge={canPurge} onSelect={setSelection} />}
      </CardContent>
      {selection && <RecoveryDialog selection={selection} onClose={() => { setSelection(null); }} onChanged={async () => {
        await Promise.all([
          cache.invalidateQueries({ queryKey: ['deleted-resources', orgName] }),
          cache.invalidateQueries({ queryKey: ['projects', orgName] }),
          // A restored first project becomes the default, which the Projects page reads from here.
          cache.invalidateQueries({ queryKey: ['orgSettings', orgName] }),
          cache.invalidateQueries({ queryKey: ['workspaces', orgName] }),
          cache.invalidateQueries({ queryKey: ['workspace-detail', orgName] }),
        ]);
      }} />}
    </Card>
  );
}

export function RecentlyDeletedOrganizations({ onChanged }: { onChanged?: () => Promise<void> }) {
  const cache = useQueryClient();
  const [selection, setSelection] = useState<Selection | null>(null);
  const organizations = useQuery({
    queryKey: ['deleted-organizations'],
    queryFn: () => deletedResourcesApi.list('deleted-organizations'),
    retry: retryUnlessNotFound,
  });
  // This route is also the capability probe for a caller who has no live organizations.
  if (isNotFound(organizations.error) || (!organizations.isError && !organizations.data?.length)) return null;

  return (
    <Card>
      <CardHeader><CardTitle>Recently deleted</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {organizations.isError && (
          <div className="flex items-center gap-2">
            <p role="alert" className="text-sm text-muted-foreground">Could not load deleted organizations.</p>
            <Button variant="outline" onClick={() => { void organizations.refetch(); }}>Retry</Button>
          </div>
        )}
        {!!organizations.data?.length && <InventoryTable rows={organizations.data} canPurge onSelect={setSelection} />}
      </CardContent>
      {selection && <RecoveryDialog selection={selection} onClose={() => { setSelection(null); }} onChanged={async () => {
        // Whether the dashboard is the welcome page depends on it, so its next visit asks again.
        cache.removeQueries({ queryKey: WELCOME_QUERY_KEY });
        await Promise.all([
          cache.invalidateQueries({ queryKey: ['deleted-organizations'] }),
          cache.invalidateQueries({ queryKey: ['organizations'] }),
          cache.invalidateQueries({ queryKey: ['platform-organizations'] }),
          onChanged?.(),
        ]);
      }} />}
    </Card>
  );
}
