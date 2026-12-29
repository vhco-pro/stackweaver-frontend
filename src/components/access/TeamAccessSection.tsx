// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useId, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Ellipsis, Plus, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { accountApi, teamAccessApi, teamProjectAccessApi, teamsApi, teamWorkspaceAccessApi, type EffectiveTeamAccess, type TeamAccessScope } from '@/api/client';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { ReadError } from '@/components/layout/ReadError';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { GradientButton } from '@/components/ui/gradient-button';
import { Skeleton } from '@/components/ui/skeleton';
import { Surface } from '@/components/ui/surface';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ACCOUNT_DETAILS_QUERY_KEY } from '@/hooks/usePlatformAdmin';
import { TeamAccessDialog } from './TeamAccessDialog';
import { accessLevelLabel, storedPermissionLabel } from './teamAccessLabels';

function accessSummary(grant: EffectiveTeamAccess) {
  if (grant.source === 'organization') {
    if (grant['team-name'] === 'owners') return 'Owners';
    return Object.entries(grant['organization-access'] ?? {})
      .filter(([flag, enabled]) => enabled && /^(manage|read)-(projects|workspaces)$/.test(flag))
      .map(([flag]) => accessLevelLabel(flag.replaceAll('-', ' ')))
      .join(', ');
  }
  if (grant.access === 'custom') {
    const projectAccess = grant['project-access'];
    const permissions = grant.permissions ?? grant['workspace-access'];
    const runs = permissions?.runs === 'apply' || permissions?.runs === 'plan' ? storedPermissionLabel('runs', permissions.runs) : permissions?.runs;
    const variables = permissions?.variables === 'write' ? storedPermissionLabel('variables', permissions.variables) : permissions?.variables;
    const locking = grant.permissions?.['workspace-locking'] ?? grant['workspace-access']?.locking;
    return [
      projectAccess?.teams === 'manage' ? `Teams ${storedPermissionLabel('teams', projectAccess.teams)}` : null,
      projectAccess ? `Variable sets: ${projectAccess['variable-sets']}` : null,
      permissions ? `Runs: ${runs}, variables: ${variables}, state versions: ${permissions['state-versions']}, locking: ${locking ? 'allowed' : 'none'}, run tasks: ${permissions['run-tasks'] ? 'allowed' : 'none'}` : null,
    ].filter(Boolean).join('. ');
  }
  return '';
}

export function TeamAccessSection({ scope, id, org, canManage, refreshTarget }: {
  scope: TeamAccessScope;
  id: string;
  org: string;
  canManage: boolean;
  refreshTarget: () => Promise<unknown>;
}) {
  const titleId = useId();
  const directId = useId();
  const inheritedId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const selectingAction = useRef(false);
  const [dialog, setDialog] = useState<{ grant?: EffectiveTeamAccess }>();
  const [removing, setRemoving] = useState<EffectiveTeamAccess>();
  const [notice, setNotice] = useState('');
  const grants = useQuery({ queryKey: ['team-access', scope, id], queryFn: () => teamAccessApi.list(scope, id), retry: false });
  const directSource = scope === 'workspaces' ? 'workspace' : 'project';
  const direct = grants.data?.filter(grant => grant.source === directSource) ?? [];
  const inherited = grants.data?.filter(grant => grant.source !== directSource) ?? [];
  const refetch = async (includeTarget: boolean) => {
    await Promise.all([grants.refetch(), includeTarget ? refreshTarget() : undefined]);
  };
  const remove = useMutation({
    mutationFn: (id: string) => scope === 'workspaces' ? teamWorkspaceAccessApi.delete(id) : teamProjectAccessApi.delete(id),
    onSuccess: async () => {
      await refetch(true);
      setRemoving(undefined);
    },
    onError: async error => {
      if ('status' in error && error.status === 404) {
        setNotice(error.message);
        setRemoving(undefined);
        await refetch(true);
      }
    },
  });
  const manage = canManage && !grants.isError && !!grants.data;
  const orgPath = `/app/${encodeURIComponent(org)}`;

  function restoreFocus(event: Event) {
    event.preventDefault();
    const previous = returnFocus.current;
    if (previous?.isConnected && !previous.matches(':disabled')) previous.focus();
    else heading.current?.focus();
  }

  return (
    <Surface asChild className="space-y-5 p-4 sm:p-6">
      <section aria-labelledby={titleId}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold" id={titleId} ref={heading} tabIndex={-1}>Team access</h2>
          {manage && (
            <GradientButton ramp="app" emphasis="secondary" type="button" className="w-auto max-sm:min-h-11" onClick={event => {
              returnFocus.current = event.currentTarget;
              setNotice('');
              setDialog({});
            }}>
              <Plus className="h-4 w-4" aria-hidden="true" /> Add team
            </GradientButton>
          )}
        </div>
        {notice && <p className="text-sm text-destructive" role="alert">{notice}</p>}
        {grants.isError && <ReadError message="Could not load team access" retry={() => { void grants.refetch(); }} fetching={grants.isFetching} />}
        {grants.isPending && (
          <div className="space-y-2" role="status" aria-label="Loading team access">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        )}
        {!grants.isError && grants.data && (
          <>
            <section className="space-y-2" aria-labelledby={directId}>
              <h3 id={directId} className="font-semibold">Granted here</h3>
              {direct.length === 0 ? <PageEmptyState icon={Users} title="No direct team access" /> : (
                <Table aria-labelledby={directId}>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="max-sm:px-2">Team</TableHead>
                      <TableHead className="max-sm:px-2">Access level</TableHead>
                      {manage && <TableHead><span className="sr-only">Actions</span></TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {direct.map(grant => (
                      <TableRow key={grant.id}>
                        <TableCell className="min-w-24 max-sm:px-2 [overflow-wrap:anywhere]">{grant['team-name']}</TableCell>
                        <TableCell className="max-sm:px-2 break-words">
                          {grant.access ? accessLevelLabel(grant.access) : 'No access level'}
                          {accessSummary(grant) && <div className="text-muted-foreground">{accessSummary(grant)}</div>}
                        </TableCell>
                        {manage && (
                          <TableCell className="text-right">
                            {grant['grant-id'] && (
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    type="button" variant="ghost" size="icon"
                                    className="max-sm:size-11"
                                    aria-label={`Actions for ${grant['team-name']}`}
                                    onPointerDown={event => { returnFocus.current = event.currentTarget; }}
                                    onKeyDown={event => { returnFocus.current = event.currentTarget; }}
                                  >
                                    <Ellipsis className="h-4 w-4" aria-hidden="true" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" onCloseAutoFocus={event => {
                                  if (selectingAction.current) event.preventDefault();
                                  selectingAction.current = false;
                                }}>
                                  <DropdownMenuItem onSelect={() => {
                                    selectingAction.current = true;
                                    setNotice('');
                                    setDialog({ grant });
                                  }}>Edit</DropdownMenuItem>
                                  <DropdownMenuItem className="text-destructive" onSelect={() => {
                                    selectingAction.current = true;
                                    setNotice('');
                                    remove.reset();
                                    setRemoving(grant);
                                  }}>Remove</DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            )}
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </section>
            <section className="space-y-2" aria-labelledby={inheritedId}>
              <h3 id={inheritedId} className="font-semibold">Also applies</h3>
              {inherited.length === 0 ? <p className="text-sm text-muted-foreground">No grants apply from elsewhere.</p> : (
                <Table aria-labelledby={inheritedId}>
                  <TableHeader>
                    <TableRow><TableHead className="max-sm:px-2">Team</TableHead><TableHead className="max-sm:px-2">Source</TableHead><TableHead className="max-sm:px-2">Access level</TableHead></TableRow>
                  </TableHeader>
                  <TableBody>
                    {inherited.map(grant => (
                      <TableRow key={grant.id}>
                        <TableCell className="min-w-24 max-sm:px-2 [overflow-wrap:anywhere]">
                          {grant.source === 'organization' ? (
                            <Link className="underline underline-offset-2 max-sm:inline-flex max-sm:min-h-11 max-sm:items-center" to={`${orgPath}/settings/teams/${encodeURIComponent(grant['team-id'])}`}>
                              {grant['team-name']}
                            </Link>
                          ) : grant['team-name']}
                        </TableCell>
                        <TableCell className="max-sm:px-2">
                          {grant.source === 'project' && grant['project-id'] ? (
                            <Link className="underline underline-offset-2 max-sm:inline-flex max-sm:min-h-11 max-sm:items-center" to={`${orgPath}/projects/by-id/${encodeURIComponent(grant['project-id'])}#team-access`}>Project</Link>
                          ) : accessLevelLabel(grant.source)}
                        </TableCell>
                        <TableCell className="max-sm:px-2 break-words">
                          {grant.access && accessLevelLabel(grant.access)}
                          {accessSummary(grant) && <div className="text-muted-foreground">{accessSummary(grant)}</div>}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </section>
          </>
        )}
        {dialog && (
          <TeamAccessDialog
            scope={scope} id={id} org={org} grant={dialog.grant}
            excludedIds={direct.map(grant => grant['team-id'])}
            onClose={message => { setDialog(undefined); if (message) setNotice(message); }}
            onRefresh={refetch} onCloseAutoFocus={restoreFocus}
          />
        )}
        {removing?.['grant-id'] && (
          <RemoveTeamAccess
            grant={removing}
            close={() => { if (!remove.isPending) setRemoving(undefined); }}
            confirm={() => { if (removing['grant-id']) remove.mutate(removing['grant-id']); }}
            loading={remove.isPending}
            error={remove.error?.message}
            onCloseAutoFocus={restoreFocus}
          />
        )}
      </section>
    </Surface>
  );
}

function RemoveTeamAccess({ grant, close, confirm, loading, error, onCloseAutoFocus }: {
  grant: EffectiveTeamAccess;
  close: () => void;
  confirm: () => void;
  loading: boolean;
  error?: string;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const account = useQuery({
    queryKey: ACCOUNT_DETAILS_QUERY_KEY,
    queryFn: accountApi.details,
    staleTime: 60_000,
    retry: false,
  });
  const members = useQuery({
    queryKey: ['team-memberships', grant['team-id']],
    queryFn: () => teamsApi.listOrganizationMemberships(grant['team-id']),
    retry: false,
  });
  const userId = account.data?.id;
  const ownTeam = userId && members.data?.data.some(member => member.user_id === userId);
  const warning = ownTeam
    ? ' You belong to this team. Removing its grant may remove your access.'
    : !userId || !members.data ? ' If you belong to this team, removing its grant may remove your access.' : '';
  return (
    <ConfirmDialog
      open onOpenChange={close} title="Remove team access"
      description={`Remove the grant given here to ${grant['team-name']}?${warning}`}
      confirmLabel="Remove access" variant="destructive" onConfirm={confirm}
      loading={loading} error={error} onCloseAutoFocus={onCloseAutoFocus}
    />
  );
}
