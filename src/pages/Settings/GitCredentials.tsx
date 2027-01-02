// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { WorkspacePicker } from '@/components/workspaces/WorkspacePicker';
import { useWorkspaceChoices } from '@/components/workspaces/useWorkspaceChoices';
import { useId, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ChevronDown, FolderKey, Loader2, Plus, RefreshCw, Settings2, Trash2 } from 'lucide-react';
import { toast } from '@/lib/toast';
import { Page, PageDialogContent } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Field, FieldHint } from '@/components/ui/field';
import { GradientButton } from '@/components/ui/gradient-button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PickerBox, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Surface } from '@/components/ui/surface';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { VcsConnectionLoadError } from '@/components/vcs/VcsConnectionLoadError';
import { projectsApi, vcsConnectionsApi, workspacesApi } from '@/api/client';
import { gitCredentialsApi, type GitCredential, type GitCredentialInput, type GitCredentialKind } from '@/api/gitCredentials';
import { useCanManageGitCredentials, useGitCredentials } from '@/hooks/useGitCredentials';
import {
  GIT_CREDENTIAL_KINDS,
  gitCredentialKindLabel,
  isGitHubAppConnection,
} from '@/lib/gitCredentials';
import { cn } from '@/lib/utils';
import { dangerGhostIcon } from '@/lib/surfaces';

interface FormState {
  name: string;
  kind: GitCredentialKind;
  host: string;
  pathPrefix: string;
  username: string;
  token: string;
  privateKey: string;
  knownHosts: string;
  vcsConnectionId: string;
  global: boolean;
  workspaceIds: string[];
  projectIds: string[];
  /** On edit: the stored secret is being replaced, so its field is shown. */
  replaceSecret: boolean;
}

const EMPTY_FORM: FormState = {
  name: '',
  kind: 'https-token',
  host: '',
  pathPrefix: '',
  username: 'git',
  token: '',
  privateKey: '',
  knownHosts: '',
  vcsConnectionId: '',
  global: false,
  workspaceIds: [],
  projectIds: [],
  replaceSecret: false,
};

/** The form of an existing credential. Its secret is never read back, so the field starts empty. */
function formFrom(cred: GitCredential): FormState {
  return {
    name: cred.name,
    kind: cred.kind,
    host: cred.host,
    pathPrefix: cred.path_prefix,
    username: cred.username,
    token: '',
    privateKey: '',
    knownHosts: cred.known_hosts,
    vcsConnectionId: cred.vcs_connection_id ?? '',
    global: cred.global,
    workspaceIds: cred.workspace_ids,
    projectIds: cred.project_ids,
    replaceSecret: false,
  };
}

/** The attributes the form sends for its kind; a secret only when one was entered. */
function inputFrom(form: FormState): GitCredentialInput {
  const input: GitCredentialInput = {
    name: form.name.trim(),
    path_prefix: form.pathPrefix.trim(),
    global: form.global,
  };
  if (form.kind === 'https-token') {
    input.host = form.host.trim();
    input.username = form.username.trim();
    if (form.token.trim() !== '') input.token = form.token.trim();
  } else if (form.kind === 'ssh-key') {
    input.host = form.host.trim();
    input.known_hosts = form.knownHosts.trim();
    if (form.privateKey.trim() !== '') input.private_key = form.privateKey;
  } else {
    input.vcs_connection_id = form.vcsConnectionId || null;
  }
  return input;
}

function errorText(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}

const KIND_BADGE: Record<GitCredentialKind, string> = {
  'https-token': 'bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/20',
  'ssh-key': 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20',
  'github-app': 'bg-purple-500/10 text-purple-700 dark:text-purple-400 border-purple-500/20',
};

interface Choice {
  id: string;
  name: string;
}

function sameGrants(current: string[], original: string[]): boolean {
  const originalIds = new Set(original);
  return current.length === original.length && current.every(id => originalIds.has(id));
}

/** A multi-select of projects or workspaces, as the variable set scope picks them. */
function GrantPicker({ label, hint, choices, selected, onChange, emptyMessage, disabled }: {
  label: string;
  hint: string;
  choices: Choice[];
  selected: string[];
  onChange: (ids: string[]) => void;
  emptyMessage: string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <Label id={`${id}-label`} htmlFor={id}>{label}</Label>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <PickerBox id={id} aria-labelledby={`${id}-label ${id}-value`} disabled={disabled}>
            <ChevronDown className="mr-2 h-4 w-4 shrink-0" aria-hidden="true" />
            {selected.length > 0 ? (
              <span id={`${id}-value`} className="flex flex-1 flex-wrap gap-1.5">
                {selected.map(id => (
                  <Badge key={id} variant="secondary" className="text-xs">
                    {choices.find(c => c.id === id)?.name ?? id}
                  </Badge>
                ))}
              </span>
            ) : (
              <span id={`${id}-value`} className="flex-1 text-muted-foreground">Select {label.toLowerCase()}</span>
            )}
          </PickerBox>
        </DropdownMenuTrigger>
        <DropdownMenuContent aria-labelledby={`${id}-label`} emptyMessage={emptyMessage} className="w-[var(--radix-dropdown-menu-trigger-width)] max-h-[min(300px,var(--radix-dropdown-menu-content-available-height))]">
          {choices.map(choice => (
            <DropdownMenuCheckboxItem
              key={choice.id}
              checked={selected.includes(choice.id)}
              onSelect={e => { e.preventDefault(); }}
              onCheckedChange={checked => {
                onChange(checked ? [...selected, choice.id] : selected.filter(id => id !== choice.id));
              }}
            >
              {choice.name}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <FieldHint>{hint}</FieldHint>
    </div>
  );
}

/**
 * GitCredentials lists the organization's Git credentials: the credentials an OpenTofu `init` uses
 * to fetch private module sources, by host and path prefix. Each is an HTTPS token, an SSH key or a
 * GitHub App connection, and reaches every workspace, or the projects and workspaces granted it. A
 * token or private key is write-only.
 */
export default function GitCredentials() {
  const { orgName = '' } = useParams<{ orgName: string }>();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<{ mode: 'create' } | { mode: 'edit'; cred: GitCredential } | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [toDelete, setToDelete] = useState<GitCredential | null>(null);

  const permission = useCanManageGitCredentials(orgName);
  const allowed = permission.allowed;
  const { data: credentials = [], isLoading, isError, refetch } = useGitCredentials(orgName, allowed);

  const projectQuery = useQuery({
    queryKey: ['projects', orgName, 'git-credentials'],
    queryFn: async (): Promise<Choice[]> => (await projectsApi.listAll(orgName)).map(p => ({ id: p.id, name: p.name })),
    enabled: !!orgName && allowed,
  });
  const projects = projectQuery.data ?? [];
  const editing = dialog?.mode === 'edit' ? dialog.cred : null;
  const workspaceQuery = useWorkspaceChoices(orgName, '', allowed);
  const workspaceChoices = workspaceQuery.data;
  const workspaces = workspaceChoices?.pages.flatMap(page => page.data) ?? [];
  const fleet = workspaceChoices?.pages[0]?.meta['fleet-search'] === true;
  const allConnections = useQuery({
    queryKey: ['vcsConnections', orgName],
    queryFn: () => vcsConnectionsApi.list(orgName),
    enabled: !!orgName && allowed,
  });
  const connections = allConnections.data ?? [];
  const needsWorkspaceProjects = !form.global && form.workspaceIds.length > 0;
  const projectByWorkspace = new Map<string, string | undefined>(workspaces.map(workspace => [workspace.id, workspace.project_id]));
  const unresolved = fleet && needsWorkspaceProjects && form.kind === 'github-app'
    ? form.workspaceIds.filter(id => !projectByWorkspace.get(id))
    : [];
  const selectedWorkspaces = useQueries({
    queries: unresolved.map(id => ({
      queryKey: ['workspaces', orgName, 'picker-selection', id],
      queryFn: () => workspacesApi.getById(id),
      retry: false,
    })),
  });
  const unavailableWorkspaces = new Set<string>();
  for (const [index, id] of unresolved.entries()) {
    const { data, error } = selectedWorkspaces[index];
    if (editing?.workspace_ids.includes(id) && error instanceof Error && 'status' in error && error.status === 404) {
      unavailableWorkspaces.add(id);
    }
    projectByWorkspace.set(id, data?.project_id);
  }
  const workspaceProjectsError = needsWorkspaceProjects && (workspaceQuery.isError ||
    selectedWorkspaces.some((query, index) => query.isError && !unavailableWorkspaces.has(unresolved[index])));
  const waitingForWorkspaceProjects = needsWorkspaceProjects && (workspaceQuery.isPending || selectedWorkspaces.some(query => query.isPending));
  const needsProjects = !form.global && form.projectIds.length > 0;
  const projectGrantsError = needsProjects && projectQuery.isError;
  const waitingForProjects = needsProjects && projectQuery.isPending;
  // A retained grant stays selected for saving. The filter only accepts readable, live projects.
  const workspaceProjects = form.workspaceIds
    .filter(id => !unavailableWorkspaces.has(id) &&
      (fleet || !workspaceQuery.isSuccess || projectByWorkspace.has(id) || !editing?.workspace_ids.includes(id)))
    .map(id => projectByWorkspace.get(id));
  const visibleProjectGrants = form.projectIds.filter(id => projects.some(project => project.id === id));
  const grantProjects = [...new Set([...visibleProjectGrants, ...workspaceProjects.filter(id => id !== undefined)])].sort();
  const projectFilter = form.global || workspaceProjects.some(id => !id)
    ? 'none'
    : grantProjects.join(',') || undefined;
  const scopedConnections = useQuery({
    queryKey: ['vcsConnections', orgName, projectFilter],
    queryFn: () => vcsConnectionsApi.list(orgName, projectFilter),
    enabled: !!orgName && allowed && !!dialog && form.kind === 'github-app' && !!projectFilter &&
      !waitingForWorkspaceProjects && !workspaceProjectsError && !waitingForProjects && !projectGrantsError,
  });
  const offeredConnections = projectFilter ? scopedConnections : allConnections;
  const appConnections = (offeredConnections.data ?? []).filter(isGitHubAppConnection);
  const loadingAppConnections = waitingForWorkspaceProjects || waitingForProjects || offeredConnections.isLoading;
  const connectionAvailable = !workspaceProjectsError && !projectGrantsError && !loadingAppConnections &&
    offeredConnections.isSuccess && appConnections.some(c => c.id === form.vcsConnectionId);
  const workspaceGrantsChanged = !editing || !sameGrants(form.workspaceIds, editing.workspace_ids);
  const projectGrantsChanged = !editing || !sameGrants(form.projectIds, editing.project_ids);
  const globalChanged = !editing || form.global !== editing.global;
  const connectionChanged = !editing || form.vcsConnectionId !== (editing.vcs_connection_id ?? '');
  const needsConnection = connectionChanged || (form.global && globalChanged) ||
    (editing !== null && (form.workspaceIds.some(id => !editing.workspace_ids.includes(id)) ||
      form.projectIds.some(id => !editing.project_ids.includes(id))));

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['gitCredentials', orgName] });
  };

  const save = useMutation({
    mutationFn: async () => {
      const input = inputFrom(form);
      if (workspaceGrantsChanged) input.workspace_ids = form.workspaceIds;
      if (projectGrantsChanged) input.project_ids = form.projectIds;
      if (!globalChanged) delete input.global;
      if (!connectionChanged) delete input.vcs_connection_id;
      return editing
        ? gitCredentialsApi.update(editing.id, input)
        : gitCredentialsApi.create(orgName, { ...input, kind: form.kind });
    },
    onSuccess: () => {
      toast.success(dialog?.mode === 'edit' ? 'Git credential saved' : 'Git credential created');
      setDialog(null);
      invalidate();
    },
    onError: (e: unknown) => {
      toast.error(errorText(e, 'Failed to save the Git credential'));
      invalidate();
    },
  });

  const remove = useMutation({
    mutationFn: (id: string) => gitCredentialsApi.delete(id),
    onSuccess: () => {
      toast.success('Git credential deleted');
      setToDelete(null);
      invalidate();
    },
    onError: (e: unknown) => { toast.error(errorText(e, 'Failed to delete the Git credential')); },
  });

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setDialog({ mode: 'create' });
  };
  const openEdit = (cred: GitCredential) => {
    setForm(formFrom(cred));
    setDialog({ mode: 'edit', cred });
  };

  // A secret field shows on create, and on edit once the stored secret is being replaced.
  const showSecret = !editing || !editing.secret_set || form.replaceSecret;
  const secretMissing = !editing && (
    (form.kind === 'https-token' && form.token.trim() === '') ||
    (form.kind === 'ssh-key' && form.privateKey.trim() === '')
  );
  const canSave = form.name.trim() !== '' &&
    !secretMissing &&
    (form.kind !== 'https-token' || form.host.trim() !== '') &&
    (form.kind !== 'github-app' || !needsConnection || connectionAvailable) &&
    !save.isPending;

  const nameOf = (list: Choice[], id: string) => list.find(c => c.id === id)?.name ?? id;

  const addAction = (
    <GradientButton ramp="app" onClick={openCreate} className="w-auto px-4 py-2">
      <Plus className="h-4 w-4 mr-2" />
      Add credential
    </GradientButton>
  );
  const listState = !allowed
    ? 'ready'
    : isLoading ? 'loading' : isError ? 'error' : credentials.length === 0 ? 'empty' : 'ready';

  const loadError = (message: string, retry: () => void) => (
    <Surface variant="glass" className="p-6 flex items-center justify-between gap-3">
      <span className="flex items-center gap-2 text-sm text-red-700 dark:text-red-400">
        <AlertCircle className="h-4 w-4" aria-hidden="true" /> {message}
      </span>
      <Button variant="outline" size="sm" onClick={retry}>
        <RefreshCw className="h-4 w-4 mr-1" aria-hidden="true" /> Retry
      </Button>
    </Surface>
  );

  const skeleton = (
    <div className="space-y-4" data-testid="git-credentials-loading">
      {[0, 1, 2].map(i => <Skeleton key={i} className="h-28 rounded-2xl" />)}
    </div>
  );

  let body;
  if (permission.isLoading) {
    body = skeleton;
  } else if (permission.isError) {
    body = loadError('Could not load the organization.', () => { void permission.refetch(); });
  } else if (!allowed) {
    body = (
      <PageEmptyState
        icon={FolderKey}
        title="Git credentials are not available"
        description="This organization does not offer Git credentials, or you may not manage them. Owners and teams that manage VCS settings can."
      />
    );
  } else if (isLoading) {
    body = skeleton;
  } else if (isError) {
    body = loadError('Could not load the Git credentials.', () => { void refetch(); });
  } else if (credentials.length === 0) {
    body = (
      <PageEmptyState
        icon={FolderKey}
        title="No Git credentials yet"
        description="Add a token, SSH key or GitHub App connection so runs can fetch modules from private Git repositories."
        action={addAction}
      />
    );
  } else {
    body = (
      <ul className="space-y-4" aria-label="Git credentials">
        {credentials.map(cred => (
          <Surface variant="glass" as="li" key={cred.id} className="p-6" data-testid="git-credential-row">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg font-semibold">{cred.name}</h3>
                  <Badge variant="outline" className={KIND_BADGE[cred.kind]}>{gitCredentialKindLabel(cred.kind)}</Badge>
                </div>
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                  <dt className="text-muted-foreground">Host</dt>
                  <dd className="font-mono break-all">{cred.host || <span className="font-sans text-muted-foreground">Any host with a pinned key</span>}</dd>
                  <dt className="text-muted-foreground">Path prefix</dt>
                  <dd className="font-mono break-all">{cred.path_prefix || <span className="font-sans text-muted-foreground">Whole host</span>}</dd>
                  {cred.kind === 'github-app' && !allConnections.isError && (
                    <>
                      <dt className="text-muted-foreground">Connection</dt>
                      <dd>
                        {allConnections.isSuccess
                          ? connections.find(c => c.id === cred.vcs_connection_id)?.account_name ?? 'VCS connection not available'
                          : 'Loading connections'}
                      </dd>
                    </>
                  )}
                </dl>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  {cred.global ? (
                    <Badge variant="secondary">All workspaces</Badge>
                  ) : cred.project_ids.length + cred.workspace_ids.length === 0 ? (
                    <span className="text-muted-foreground">Not granted to any workspace yet</span>
                  ) : (
                    <>
                      {cred.project_ids.map(id => <Badge key={id} variant="secondary">Project {nameOf(projects, id)}</Badge>)}
                      {cred.workspace_ids.map(id => <Badge key={id} variant="secondary">Workspace {nameOf(workspaces, id)}</Badge>)}
                    </>
                  )}
                </div>
              </div>
              <div className="flex shrink-0 gap-2">
                <Button variant="outline" size="sm" onClick={() => { openEdit(cred); }}>
                  <Settings2 className="h-4 w-4 mr-1" aria-hidden="true" />
                  Edit
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className={cn(dangerGhostIcon, 'h-9 w-9')}
                  onClick={() => { setToDelete(cred); }}
                  aria-label={`Delete Git credential ${cred.name}`}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </Surface>
        ))}
      </ul>
    );
  }

  const secretLabel = form.kind === 'ssh-key' ? 'Private key' : 'Token';

  return (
    <Page ramp="integrations" className="space-y-8">
      <PageHeader
        icon={FolderKey}
        title="Git Credentials"
        subtitle="Credentials runs use to fetch OpenTofu modules from private Git repositories"
        backTo={{ to: `/app/${orgName}/settings`, label: 'Back to Settings' }}
        action={allowed ? addAction : undefined}
        listState={listState}
      />

      {allConnections.isError && credentials.some(cred => cred.kind === 'github-app') &&
        loadError('Could not load VCS connections.', () => { void allConnections.refetch(); })}
      {body}

      <Dialog open={dialog !== null} onOpenChange={open => { if (!open) setDialog(null); }}>
        <PageDialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit Git credential' : 'Add Git credential'}</DialogTitle>
            <DialogDescription>
              A run uses the most specific credential that matches a module source by host and path prefix.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={e => { e.preventDefault(); if (canSave) save.mutate(); }}
            className="space-y-4"
          >
            <Field label="Name">
              <Input
                id="git-credential-name"
                value={form.name}
                onChange={e => { setForm(f => ({ ...f, name: e.target.value })); }}
                placeholder="e.g. gitlab-modules"
              />
            </Field>
            {editing ? (
              <p className="text-sm text-muted-foreground">
                Kind: <span className="font-medium text-foreground">{gitCredentialKindLabel(editing.kind)}</span>
              </p>
            ) : (
              <Field label="Kind" htmlFor="git-credential-kind" hint={GIT_CREDENTIAL_KINDS.find(k => k.value === form.kind)?.hint} hintSize="sm">
                <Select
                  value={form.kind}
                  onValueChange={v => {
                    const kind = GIT_CREDENTIAL_KINDS.find(k => k.value === v)?.value ?? 'https-token';
                    setForm(f => ({ ...f, kind, username: kind === 'https-token' ? 'git' : '' }));
                  }}
                >
                  <SelectTrigger id="git-credential-kind" aria-label="Kind" aria-describedby="git-credential-kind-hint"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {GIT_CREDENTIAL_KINDS.map(k => <SelectItem key={k.value} value={k.value}>{k.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
            )}

            {form.kind === 'github-app' && workspaceProjectsError ? (
              <VcsConnectionLoadError message="Could not load workspaces." retry={() => {
                if (workspaceQuery.isError) void workspaceQuery.refetch();
                for (const [index, query] of selectedWorkspaces.entries()) {
                  if (query.isError && !unavailableWorkspaces.has(unresolved[index])) void query.refetch();
                }
              }} />
            ) : form.kind === 'github-app' && projectGrantsError ? (
              <VcsConnectionLoadError message="Could not load projects." retry={() => { void projectQuery.refetch(); }} />
            ) : form.kind === 'github-app' && !loadingAppConnections && offeredConnections.isError ? (
              <VcsConnectionLoadError retry={() => { void offeredConnections.refetch(); }} />
            ) : form.kind === 'github-app' ? (
              <Field
                label="GitHub App connection"
                htmlFor="git-credential-connection"
                hint="The App installation must have access to the module repositories."
                hintSize="sm"
              >
                <Select
                  value={connectionAvailable ? form.vcsConnectionId : ''}
                  disabled={loadingAppConnections}
                  onValueChange={v => { setForm(f => ({ ...f, vcsConnectionId: v })); }}
                >
                  <SelectTrigger id="git-credential-connection" aria-label="GitHub App connection" aria-describedby="git-credential-connection-hint">
                    <SelectValue placeholder={loadingAppConnections ? 'Loading connections' : offeredConnections.isSuccess && form.vcsConnectionId && !connectionAvailable ? 'VCS connection not available' : 'Select a connection'} />
                  </SelectTrigger>
                  <SelectContent>
                    {appConnections.map(c => <SelectItem key={c.id} value={c.id}>{c.account_name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
            ) : null}
            {form.kind === 'github-app' && !workspaceProjectsError && !projectGrantsError && !loadingAppConnections && offeredConnections.isSuccess && appConnections.length === 0 && (
              <p className="text-sm text-amber-700 dark:text-amber-300">
                No GitHub App connections are available for these grants.{' '}
                <Link className="underline underline-offset-2" to={`/app/${orgName}/settings/vcs-connections`}>Connect GitHub</Link> first.
              </p>
            )}
            {form.kind !== 'github-app' && (
              <Field
                label="Host"
                hint={form.kind === 'ssh-key'
                  ? 'Optional. Without a host the key serves any host whose key is pinned below or built in.'
                  : 'The Git server, without a scheme or path, such as gitlab.example.com.'}
                hintSize="sm"
              >
                <Input
                  id="git-credential-host"
                  value={form.host}
                  onChange={e => { setForm(f => ({ ...f, host: e.target.value })); }}
                  placeholder="gitlab.example.com"
                  mono
                />
              </Field>
            )}

            <Field
              label="Path prefix"
              hint={form.kind === 'github-app'
                ? 'Optional. An owner, or an owner and repository, such as acme or acme/modules.'
                : 'Optional. Limits the credential to repositories under this path, such as platform/modules.'}
              hintSize="sm"
            >
              <Input
                id="git-credential-path-prefix"
                value={form.pathPrefix}
                onChange={e => { setForm(f => ({ ...f, pathPrefix: e.target.value })); }}
                mono
              />
            </Field>

            {form.kind === 'https-token' && (
              <Field label="Username" hint="Most Git servers accept git with a token." hintSize="sm">
                <Input
                  id="git-credential-username"
                  value={form.username}
                  onChange={e => { setForm(f => ({ ...f, username: e.target.value })); }}
                />
              </Field>
            )}

            {form.kind !== 'github-app' && (
              showSecret ? (
                <Field
                  label={secretLabel}
                  hint={editing ? 'The new value replaces the stored one. It is never shown again.' : 'Stored encrypted and never shown again.'}
                  hintSize="sm"
                >
                  {form.kind === 'ssh-key' ? (
                    <Textarea
                      id="git-credential-private-key"
                      value={form.privateKey}
                      onChange={e => { setForm(f => ({ ...f, privateKey: e.target.value })); }}
                      placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
                      autoComplete="off"
                      spellCheck={false}
                      mono="sm"
                    />
                  ) : (
                    <Input
                      id="git-credential-token"
                      type="password"
                      value={form.token}
                      onChange={e => { setForm(f => ({ ...f, token: e.target.value })); }}
                      autoComplete="new-password"
                      mono
                    />
                  )}
                </Field>
              ) : (
                <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2">
                  <span className="text-sm text-muted-foreground">
                    {form.kind === 'ssh-key' ? 'A private key is set.' : 'A token is set.'}
                  </span>
                  <Button type="button" variant="outline" size="sm" onClick={() => { setForm(f => ({ ...f, replaceSecret: true })); }}>
                    Replace {secretLabel.toLowerCase()}
                  </Button>
                </div>
              )
            )}

            {form.kind === 'ssh-key' && (
              <Field
                label="Known hosts"
                hint="Optional. known_hosts lines for the host. GitHub, GitLab.com, Bitbucket and Azure DevOps keys are built in."
                hintSize="sm"
              >
                <Textarea
                  id="git-credential-known-hosts"
                  value={form.knownHosts}
                  onChange={e => { setForm(f => ({ ...f, knownHosts: e.target.value })); }}
                  spellCheck={false}
                  mono="sm"
                />
              </Field>
            )}

            <div className="space-y-4 border-t pt-4">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <Label htmlFor="git-credential-global">All workspaces in the organization</Label>
                  <FieldHint>Every workspace may use it. Otherwise only the projects and workspaces below.</FieldHint>
                </div>
                <Switch
                  id="git-credential-global"
                  aria-label="All workspaces in the organization"
                  checked={form.global}
                  onCheckedChange={v => { setForm(f => ({ ...f, global: v })); }}
                />
              </div>
              <GrantPicker
                label="Projects"
                hint="Every workspace in these projects may use it."
                choices={projects}
                selected={form.projectIds}
                onChange={ids => { setForm(f => ({ ...f, projectIds: ids })); }}
                emptyMessage="No projects"
              />
              <div className="space-y-1.5">
                {workspaceChoices?.pages[0]?.meta['fleet-search'] && (
                  <Label htmlFor="git-credential-workspaces">Workspaces</Label>
                )}
                <WorkspacePicker
                  org={orgName}
                  id="git-credential-workspaces"
                  selectedIds={form.workspaceIds}
                  onToggle={id => setForm(f => ({
                    ...f,
                    workspaceIds: f.workspaceIds.includes(id) ? f.workspaceIds.filter(item => item !== id) : [...f.workspaceIds, id],
                  }))}
                  legacy={
                    <GrantPicker
                      label="Workspaces"
                      hint="These workspaces may use it."
                      choices={workspaces}
                      selected={form.workspaceIds}
                      onChange={ids => { setForm(f => ({ ...f, workspaceIds: ids })); }}
                      emptyMessage="No workspaces"
                    />
                  }
                />
                {workspaceChoices?.pages[0]?.meta['fleet-search'] && <FieldHint>These workspaces may use it.</FieldHint>}
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => { setDialog(null); }}>Cancel</Button>
              <GradientButton ramp="app" type="submit" className="w-auto px-4 py-2" disabled={!canSave}>
                {save.isPending && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                {editing ? 'Save' : 'Create'}
              </GradientButton>
            </DialogFooter>
          </form>
        </PageDialogContent>
      </Dialog>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={open => { if (!open) setToDelete(null); }}
        title="Delete Git credential"
        description={toDelete
          ? `Delete "${toDelete.name}"? Runs that fetch modules with it fail until another credential matches, and workspaces that use it as their SSH key lose it.`
          : ''}
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={() => { if (toDelete) remove.mutate(toDelete.id); }}
        loading={remove.isPending}
      />
    </Page>
  );
}
