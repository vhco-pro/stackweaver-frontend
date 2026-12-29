// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { useMountEffect } from '@/hooks/useMountEffect';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useHref, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Activity, GitBranch, Plus, Trash2, CheckCircle2, ExternalLink, AlertCircle, RefreshCw, MoreHorizontal } from 'lucide-react';
import { getVcsProviderIcon, getVcsProviderLabel, getVcsManageUrl } from '@/lib/vcs';
import { Button } from '@/components/ui/button';
import { Surface } from '@/components/ui/surface';
import { GradientButton } from '@/components/ui/gradient-button';
import { Page, PageDialogContent } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Field, FieldHint } from '@/components/ui/field';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { VCSConnectionScopeDialog } from '@/components/vcs/VCSConnectionScopeDialog';
import { GitConnectionDialog, type GitConnectionAction } from '@/components/vcs/GitConnectionDialog';
import { ConnectionHealthBadge, ConnectionHealthDialog } from '@/components/vcs/ConnectionHealth';
import { organizationsApi, vcsConnectionsApi, type Organization, type VCSCompletion, type VCSConnection, type VCSReattachOutcome } from '@/api/client';
import { usePermissions } from '@/hooks/usePermissions';
import { Switch } from '@/components/ui/switch';
import { toast } from '@/lib/toast';
import { Loader2 } from 'lucide-react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { dangerOutline } from '@/lib/surfaces';

const reattachLabels: Record<string, string> = {
  workspaces: 'Workspaces',
  ansible_playbooks: 'Playbooks',
  ansible_inventories: 'Inventories',
  modules: 'Modules',
  git_credentials: 'Git credentials',
};

function ReattachSummary({ outcome, pending }: { outcome?: VCSReattachOutcome; pending?: boolean }) {
  if (pending) return <p className="text-sm text-muted-foreground">Reattaching resources…</p>;
  if (!outcome) return null;
  const counts = Object.values(outcome.counts);
  const attached = counts.reduce((total, count) => total + count.attached, 0);
  const detached = counts.reduce((total, count) => total + count['not-attached'], 0);
  return (
    <details className="text-sm text-muted-foreground">
      <summary className="min-h-11 cursor-pointer content-center sm:min-h-8">Last attach: {attached} attached, {detached} still detached</summary>
      <time dateTime={outcome.at}>{new Date(outcome.at).toLocaleString()}</time>
      <ul className="space-y-1">
        {Object.entries(outcome.counts).map(([kind, count]) => (
          <li key={kind}>{reattachLabels[kind] ?? kind}: {count.attached} attached, {count['not-attached']} still detached</li>
        ))}
      </ul>
    </details>
  );
}

export default function VCSConnections() {
  const { orgName } = useParams<{ orgName: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const redirect = (location.state as { vcsCompletion?: { organization: string; connection: VCSCompletion } } | null)?.vcsCompletion;
  const completed = redirect?.organization === orgName ? redirect?.connection : undefined;
  const { pathname, search, hash } = location;
  const settingsHref = useHref(`/app/${orgName}/settings/vcs-connections`);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [connectionToDelete, setConnectionToDelete] = useState<VCSConnection | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [scopeOf, setScopeOf] = useState<VCSConnection | null>(null);
  const [healthOf, setHealthOf] = useState<VCSConnection | null>(null);
  const [adoDialogOpen, setAdoDialogOpen] = useState(false);
  const [adoOrg, setAdoOrg] = useState('');
  const [adoConnecting, setAdoConnecting] = useState(false);

  const [gitDialog, setGitDialog] = useState<{ action: GitConnectionAction; connection?: VCSConnection }>();
  const { data: available, isLoading: loading, isError: loadFailed, refetch: refetchConnections } = useQuery({
    queryKey: ['vcsConnectionsSettings', orgName],
    queryFn: () => vcsConnectionsApi.listWithSupport(orgName!, undefined, true),
    refetchInterval: query => query.state.data?.connections.some(conn => conn['reattach-pending']) ? 15_000 : false,
    enabled: !!orgName,
  });
  const connections = Array.from(new Map((available?.connections ?? []).map(conn => [conn.id, conn])).values());
  const supportsGit = available?.supportedProviders.includes('git') ?? false;
  function refreshConnections() {
    void refetchConnections();
    void queryClient.invalidateQueries({ queryKey: ['vcsConnections', orgName] });
  }

  // The organization setting that lets a stored credential reach agent pools (#1113, D2). It shares
  // the Organization settings page's query, so both pages show the saved value.
  const queryClient = useQueryClient();
  const { data: org, isLoading: orgLoading, isError: orgLoadFailed, refetch: refetchOrg } = useQuery({
    queryKey: ['orgSettings', orgName],
    queryFn: async (): Promise<Organization> => organizationsApi.get(orgName!),
    enabled: !!orgName,
  });
  // The API lets only an owner change an organization setting.
  const { isOrganizationOwner, permissions, loading: permissionsLoading } = usePermissions(orgName);
  const storedCredentials = useMutation({
    mutationFn: (allow: boolean) => organizationsApi.update(orgName!, {
      data: { type: 'organizations', attributes: { 'allow-stored-vcs-credentials-on-agent-pools': allow } },
    }),
    onSuccess: (saved) => {
      queryClient.setQueryData(['orgSettings', orgName], saved);
      void queryClient.invalidateQueries({ queryKey: ['orgSettings', orgName] });
      void queryClient.invalidateQueries({ queryKey: ['organizations'] });
    },
    onError: (error: unknown) => {
      toast.error(error instanceof Error ? error.message : 'Failed to save the organization setting');
    },
  });
  const showsScope = connections.some(conn => conn['organization-scoped'] !== undefined);
  const allowStoredCredentials = storedCredentials.isPending
    ? storedCredentials.variables
    : org?.allow_stored_vcs_credentials_on_agent_pools ?? false;

  // GitHub returns an installation to the App's Setup URL page, which carries it on to the App's
  // authorization. An installation id that arrives here instead is forwarded there unchanged.
  useMountEffect(() => {
    if (searchParams.get('installation_id')) {
      void navigate(`/vcs/github/installed?${searchParams.toString()}`, { replace: true });
    }
  });

  const handleConnectGitHub = async () => {
    if (!orgName) {
      toast.error('Please select an organization');
      return;
    }

    try {
      const redirectUrl = window.location.origin + settingsHref;
      const installUrl = await vcsConnectionsApi.initiateInstallationWithRedirect(orgName, redirectUrl, pathname + search + hash);

      if (installUrl) {
        window.location.href = installUrl;
      } else {
        toast.error('Failed to get GitHub App installation URL');
      }
    } catch (error: unknown) {
      console.error('Failed to initiate GitHub App installation:', error);
      const errorMessage = error && typeof error === 'object' && 'message' in error
        ? String((error).message)
        : 'Failed to initiate GitHub App installation';
      toast.error(errorMessage);
    }
  };

  const handleDelete = async () => {
    if (!connectionToDelete) return;

    setDeleting(true);
    try {
      await vcsConnectionsApi.delete(connectionToDelete.id);
      toast.success('VCS connection deleted successfully');
      setDeleteDialogOpen(false);
      setConnectionToDelete(null);
      refreshConnections();
    } catch (error: unknown) {
      console.error('Failed to delete VCS connection:', error);
      // Handle v2 error format: { errors: [{ detail: "...", ... }] }
      let errorMessage = 'Failed to delete VCS connection';
      if (error && typeof error === 'object') {
        const err = error as { response?: { data?: { errors?: Array<{ detail?: string }> } }; message?: string };
        errorMessage = err.response?.data?.errors?.[0]?.detail || err.message || errorMessage;
      }
      toast.error(errorMessage);
    } finally {
      setDeleting(false);
    }
  };

  const handleConnectAzureDevOps = async () => {
    if (!orgName || !adoOrg.trim()) {
      toast.error('Please enter your Azure DevOps organization name');
      return;
    }
    setAdoConnecting(true);
    try {
      const returnPath = `/app/${orgName}/settings/vcs-connections`;
      const authUrl = await vcsConnectionsApi.initiateAzureDevOpsInstallation(orgName, adoOrg.trim(), returnPath);
      if (authUrl) {
        window.location.href = authUrl;
      } else {
        toast.error('Failed to get Azure DevOps authorization URL');
        setAdoConnecting(false);
      }
    } catch (error: unknown) {
      console.error('Failed to initiate Azure DevOps installation:', error);
      const errorMessage = error && typeof error === 'object' && 'message' in error
        ? String((error).message)
        : 'Failed to initiate Azure DevOps installation';
      toast.error(errorMessage);
      setAdoConnecting(false);
    }
  };


  return (
    <Page ramp="integrations" className="space-y-8 p-8">
      <PageHeader
        icon={GitBranch}
        title="VCS Connections"
        subtitle="Connect version control providers to enable repository access for workspaces and modules"
        backTo={{ to: orgName ? `/app/${orgName}/settings` : '/settings', label: 'Back to Settings' }}
        listState={loading ? 'loading' : loadFailed ? 'error' : connections.length === 0 ? 'empty' : 'ready'}
      />

      {/* Connect New Provider */}
      <div className="border rounded-lg p-6">
        <h2 className="text-xl font-semibold mb-4">Connect a Version Control Provider</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* GitHub */}
          <Surface
            variant="tile"
            interactive="glow-border"
            className="group relative overflow-hidden p-6 cursor-pointer"
            // a11y: pointer shortcut for connect-github
            onClick={() => { void handleConnectGitHub(); }}
          >
            <div className="flex items-start justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-gray-800 to-gray-900">
                  {getVcsProviderIcon('github', 'h-6 w-6 text-white')}
                </div>
                <div>
                  <h3 className="font-semibold text-lg">GitHub</h3>
                  <p className="text-sm text-muted-foreground">GitHub App</p>
                </div>
              </div>
              <CheckCircle2 className={cn(
                'h-5 w-5 transition-opacity',
                connections.some(c => c.provider === 'github') ? 'text-green-500 opacity-100' : 'opacity-0'
              )} />
            </div>
            <p className="text-sm text-muted-foreground mb-4">
              Connect your GitHub account using GitHub App for secure, self-service repository access.
            </p>
            <Button
              data-a11y-control="connect-github"
              variant="outline"
              className="w-full"
              onClick={(e) => {
                e.stopPropagation();
                void handleConnectGitHub();
              }}
            >
              <Plus className="h-4 w-4 mr-2" />
              {connections.some(c => c.provider === 'github') ? 'Add GitHub account' : 'Connect GitHub'}
            </Button>
          </Surface>

          {/* Azure DevOps */}
          <Surface
            variant="tile"
            interactive="glow-border"
            className="group relative overflow-hidden p-6 cursor-pointer"
            // a11y: pointer shortcut for connect-ado
            onClick={() => setAdoDialogOpen(true)}
          >
            <div className="flex items-start justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-blue-800">
                  {getVcsProviderIcon('azure_devops', 'h-6 w-6 text-white')}
                </div>
                <div>
                  <h3 className="font-semibold text-lg">Azure DevOps</h3>
                  <p className="text-sm text-muted-foreground">OAuth2 via Microsoft Entra</p>
                </div>
              </div>
              <CheckCircle2 className={cn(
                'h-5 w-5 transition-opacity',
                connections.some(c => c.provider === 'azure_devops') ? 'text-green-500 opacity-100' : 'opacity-0'
              )} />
            </div>
            <p className="text-sm text-muted-foreground mb-4">
              Connect your Azure DevOps organization for secure repository access to workspaces and Ansible resources.
            </p>
            <Button
              data-a11y-control="connect-ado"
              variant="outline"
              className="w-full"
              onClick={(e) => {
                e.stopPropagation();
                setAdoDialogOpen(true);
              }}
            >
              <Plus className="h-4 w-4 mr-2" />
              {connections.some(c => c.provider === 'azure_devops') ? 'Add Azure DevOps organization' : 'Connect Azure DevOps'}
            </Button>
          </Surface>

          {supportsGit && (
            <Surface variant="tile" className="p-6" interactive="glow-border">
              <div className="mb-4 flex items-center gap-3">
                <div className="flex size-12 items-center justify-center rounded-xl bg-muted">
                  {getVcsProviderIcon('git', 'size-6')}
                </div>
                <div>
                  <h3 className="text-lg font-semibold">Generic Git</h3>
                  <p className="text-sm text-muted-foreground">HTTPS or SSH</p>
                </div>
              </div>
              <Button variant="outline" className="w-full" onClick={() => setGitDialog({ action: 'connect' })}>
                <Plus className="mr-2 size-4" /> Connect Generic Git
              </Button>
            </Surface>
          )}

          {/* GitLab (Coming Soon) */}
          <div className={cn(
            'group relative overflow-hidden rounded-xl border-2 p-6',
            'bg-gradient-to-br from-white/5 via-white/2 to-transparent',
            'dark:from-black/5 dark:via-black/2',
            'backdrop-blur-md border-gray-200 dark:border-white/5',
            'opacity-60 cursor-not-allowed'
          )}>
            <div className="flex items-start justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-red-500">
                  {getVcsProviderIcon('gitlab', 'h-6 w-6 text-white')}
                </div>
                <div>
                  <h3 className="font-semibold text-lg">GitLab</h3>
                  <p className="text-sm text-muted-foreground">Coming Soon</p>
                </div>
              </div>
            </div>
            <p className="text-sm text-muted-foreground mb-4">
              GitLab integration will be available in a future release.
            </p>
            <Button variant="outline" className="w-full" disabled>
              Coming Soon
            </Button>
          </div>
        </div>
      </div>

      {/* Existing Connections */}
      <div className="border rounded-lg">
        <div className="p-6 border-b">
          <h2 className="text-xl font-semibold">Connected Providers</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Manage your connected version control providers
          </p>
        </div>
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <div className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading connections...
            </div>
          </div>
        ) : connections.length === 0 ? (
          // The card sits inside the "Connected Providers" box, which already has a border.
          <PageEmptyState
            icon={GitBranch}
            title="No VCS Connections"
            description="Connect a version control provider to get started"
            className="border-0"
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Provider</TableHead>
                <TableHead>Account</TableHead>
                <TableHead>Type</TableHead>
                {showsScope && <TableHead>Scope</TableHead>}
                <TableHead>Status</TableHead>
                <TableHead>Resources</TableHead>
                <TableHead>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {connections.map((conn) => (
                <TableRow key={conn.id}>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      {getVcsProviderIcon(conn.provider, 'h-5 w-5')}
                      <span className="font-medium">{getVcsProviderLabel(conn.provider)}</span>
                    </div>
                  </TableCell>
                  <TableCell>{conn.account_name}</TableCell>
                  <TableCell>
                    <Badge variant="outline" className="capitalize">
                      {conn.account_type}
                    </Badge>
                  </TableCell>
                  {showsScope && (
                    <TableCell>
                      {conn['organization-scoped'] === true && 'Whole organization'}
                      {conn['organization-scoped'] === false && (
                        conn.allowedProjectCount === 1 ? '1 project' : `${conn.allowedProjectCount ?? 0} projects`
                      )}
                    </TableCell>
                  )}
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-2">
                      {conn.provider === 'git' && !conn['verified-at'] ? (
                        <Badge variant="outline" className="text-muted-foreground">Not verified</Badge>
                      ) : (
                        <Badge variant="default" className="bg-green-500">
                          <CheckCircle2 className="h-3 w-3 mr-1" aria-hidden="true" />
                          Connected
                        </Badge>
                      )}
                      {conn['health-status'] && <ConnectionHealthBadge status={conn['health-status']} />}
                    </div>
                  </TableCell>
                  <TableCell>
                    {conn['resource-count'] !== undefined && <span className="tabular-nums">{conn['resource-count']}</span>}
                    <ReattachSummary
                      outcome={conn['last-reattach'] ?? (completed?.id === conn.id ? completed.attributes['last-reattach'] : undefined)}
                      pending={conn['reattach-pending'] ?? (completed?.id === conn.id && !conn['last-reattach'] && completed.attributes['reattach-pending'])}
                    />
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-2">
                      {conn['health-status'] && (
                        <Button
                          variant="outline"
                          size="sm"
                          aria-label={`Health of ${conn.account_name}`}
                          onClick={() => { setHealthOf(conn); }}
                        >
                          <Activity className="h-4 w-4 mr-2" />
                          Health
                        </Button>
                      )}
                      {(() => {
                        // Only an App connection has an installation to configure on GitHub.
                        const manageUrl = getVcsManageUrl(conn.provider, conn.installation_id ?? '', conn.account_name, conn.account_type);
                        return manageUrl ? (
                          <Button asChild variant="outline" size="sm">
                            <a href={manageUrl} target="_blank" rel="noopener noreferrer">
                              <ExternalLink className="h-4 w-4 mr-2" />
                              Configure on GitHub
                            </a>
                          </Button>
                        ) : null;
                      })()}
                      {(conn.provider === 'git' || (conn['organization-scoped'] !== undefined && permissions?.['org:manage-vcs-settings'])) && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" aria-label={`Actions for ${conn.account_name}`}>
                              <MoreHorizontal className="size-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {conn['organization-scoped'] !== undefined && permissions?.['org:manage-vcs-settings'] && (
                              <DropdownMenuItem onSelect={() => setScopeOf(conn)}>Limit to projects</DropdownMenuItem>
                            )}
                            {conn.provider === 'git' && (
                              <>
                                <DropdownMenuItem onSelect={() => setGitDialog({ action: 'test', connection: conn })}>Test connection</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => setGitDialog({ action: 'replace', connection: conn })}>Replace credential</DropdownMenuItem>
                                {conn['public-key'] && <DropdownMenuItem onSelect={() => setGitDialog({ action: 'show-key', connection: conn })}>Show public key</DropdownMenuItem>}
                                {conn['pending-public-key'] && <DropdownMenuItem onSelect={() => setGitDialog({ action: 'activate', connection: conn })}>Activate SSH key</DropdownMenuItem>}
                                <DropdownMenuItem onSelect={() => { setConnectionToDelete(conn); setDeleteDialogOpen(true); }}>Disconnect</DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                      {conn.provider !== 'git' && (
                        <Button variant="outline" size="sm" className={dangerOutline}
                          onClick={() => { setConnectionToDelete(conn); setDeleteDialogOpen(true); }}>
                          <Trash2 className="mr-2 size-4" /> Disconnect
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      {scopeOf && orgName && (
        <VCSConnectionScopeDialog connection={scopeOf} organization={orgName} onClose={() => setScopeOf(null)} />
      )}

      {/* Organization setting: stored credentials on agent pools */}
      <div className="border rounded-lg p-6">
        <h2 className="text-xl font-semibold">Organization</h2>
        <div className="mt-4 flex items-start justify-between gap-6">
          <div className="space-y-1">
            <Label htmlFor="allow-stored-vcs-credentials">
              Allow stored VCS credentials on agent pools
            </Label>
            <FieldHint>
              A stored credential (from a GitHub token, GitLab, Bitbucket, Azure DevOps or Generic Git connection) then reaches
              the agent pools that run this organization&apos;s file syncs. GitHub App connections always give file
              syncs a read-only token for one repository.
            </FieldHint>
            {!permissionsLoading && !isOrganizationOwner && (
              <p className="text-sm text-amber-700 dark:text-amber-300">
                Only organization owners can change this setting.
              </p>
            )}
          </div>
          {/* A failed read, also of a cached value, shows no switch: a stale value is never offered as the saved one. */}
          {orgLoadFailed ? (
            <div className="flex items-center gap-3 rounded-xl border border-red-500/30 bg-red-500/5 px-4 py-3 text-sm text-red-700 dark:text-red-400">
              <span className="flex items-center gap-2"><AlertCircle className="h-4 w-4" /> Could not load the organization setting.</span>
              <Button variant="outline" size="sm" onClick={() => { void refetchOrg(); }}>
                <RefreshCw className="h-4 w-4 mr-1" /> Retry
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              {storedCredentials.isPending && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
              <Switch
                id="allow-stored-vcs-credentials"
                aria-label="Allow stored VCS credentials on agent pools"
                checked={allowStoredCredentials}
                disabled={orgLoading || !org || !isOrganizationOwner || storedCredentials.isPending}
                onCheckedChange={(value) => { storedCredentials.mutate(value); }}
              />
            </div>
          )}
        </div>
      </div>

      <ConnectionHealthDialog connection={healthOf} onClose={() => { setHealthOf(null); }} />

      {/* Azure DevOps Connect Dialog */}
      <Dialog open={adoDialogOpen} onOpenChange={(open) => { setAdoDialogOpen(open); if (!open) setAdoOrg(''); }}>
        <PageDialogContent>
          <DialogHeader>
            <DialogTitle>Connect Azure DevOps</DialogTitle>
            <DialogDescription>
              Enter your Azure DevOps organization name to start the OAuth2 authorization flow. You will be redirected to Microsoft to authenticate.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <Field
              label="Azure DevOps Organization Name"
              hint={<>The organization name from your Azure DevOps URL: dev.azure.com/<strong>{adoOrg || 'mycompany'}</strong></>}
              hintSize="sm"
            >
              <Input
                id="ado-org"
                placeholder="e.g. mycompany"
                value={adoOrg}
                onChange={(e) => setAdoOrg(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { void handleConnectAzureDevOps(); } }}
                autoFocus
              />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setAdoDialogOpen(false); setAdoOrg(''); }}>
              Cancel
            </Button>
            <GradientButton
              ramp="app"
              className="w-auto px-4 py-2"
              onClick={() => { void handleConnectAzureDevOps(); }}
              disabled={adoConnecting || !adoOrg.trim()}
            >
              {adoConnecting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Authorize with Microsoft
            </GradientButton>
          </DialogFooter>
        </PageDialogContent>
      </Dialog>

      {gitDialog && orgName && (
        <GitConnectionDialog key={`${orgName}/${gitDialog.connection?.id ?? 'new'}/${gitDialog.action}`}
          organization={orgName} connection={gitDialog.connection} action={gitDialog.action}
          onClose={() => setGitDialog(undefined)} onChange={refreshConnections} />
      )}

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <PageDialogContent>
          <DialogHeader>
            <DialogTitle>Disconnect VCS Connection</DialogTitle>
            <DialogDescription>
              Disconnect {connectionToDelete ? getVcsProviderLabel(connectionToDelete.provider) : ''} - {connectionToDelete?.account_name}?
              Workspaces, modules, playbooks and inventories that use this connection lose access to its
              repositories. Other connections stay as they are.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteDialogOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => { void handleDelete(); }} disabled={deleting}>
              {deleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Disconnect
            </Button>
          </DialogFooter>
        </PageDialogContent>
      </Dialog>
    </Page>
  );
}

