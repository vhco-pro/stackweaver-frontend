// Copyright (c) 2025 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useState } from 'react';
import { useMountEffect } from '@/hooks/useMountEffect';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { GitBranch, Plus, Trash2, CheckCircle2, ExternalLink, AlertCircle, RefreshCw } from 'lucide-react';
import { getVcsProviderIcon, getVcsProviderLabel, getVcsManageUrl } from '@/lib/vcs';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { Page, PageDialogContent } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { organizationsApi, vcsConnectionsApi, type Organization, type VCSConnection } from '@/api/client';
import { usePermissions } from '@/hooks/usePermissions';
import { Switch } from '@/components/ui/switch';
import { toast } from 'sonner';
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

export default function VCSConnections() {
  const { orgName } = useParams<{ orgName: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [connectionToDelete, setConnectionToDelete] = useState<VCSConnection | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [adoDialogOpen, setAdoDialogOpen] = useState(false);
  const [adoOrg, setAdoOrg] = useState('');
  const [adoConnecting, setAdoConnecting] = useState(false);

  const { data: connections = [], isLoading: loading, isError: loadFailed, refetch: refetchConnections } = useQuery({
    queryKey: ['vcsConnections', orgName],
    queryFn: async () => {
      const conns = await vcsConnectionsApi.list(orgName!);
      const arr = Array.isArray(conns) ? conns : [];
      return Array.from(new Map(arr.map(conn => [conn.id, conn])).values());
    },
    enabled: !!orgName,
  });

  // The organization setting that lets a stored credential reach agent pools (#1113, D2). It shares
  // the Organization settings page's query, so both pages show the saved value.
  const queryClient = useQueryClient();
  const { data: org, isLoading: orgLoading, isError: orgLoadFailed, refetch: refetchOrg } = useQuery({
    queryKey: ['orgSettings', orgName],
    queryFn: async (): Promise<Organization> => organizationsApi.get(orgName!),
    enabled: !!orgName,
  });
  // The API lets only a member who may manage the organization (the owners team, or a team that
  // manages membership) change an organization setting, and the effective permissions say the same.
  const { permissions, loading: permissionsLoading } = usePermissions(orgName);
  const canManageOrganization = permissions?.['org:manage-membership'] ?? false;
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
      const redirectUrl = `${window.location.origin}/app/${orgName}/settings/vcs-connections`;
      const installUrl = await vcsConnectionsApi.initiateInstallationWithRedirect(orgName, redirectUrl);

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
      void refetchConnections();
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
          <div className={cn(
            'group relative overflow-hidden rounded-xl border-2 p-6',
            'bg-gradient-to-br from-white/90 via-white/75 to-white/60 dark:from-black/10 dark:via-black/5 dark:to-transparent',
            'backdrop-blur-md border-gray-300 dark:border-white/10',
            'transition-all duration-300',
            'hover:border-blue-500/50 hover:shadow-lg hover:shadow-blue-500/10',
            'cursor-pointer'
          )}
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
            <Button variant="outline" className="w-full">
              <Plus className="h-4 w-4 mr-2" />
              {connections.some(c => c.provider === 'github') ? 'Add GitHub account' : 'Connect GitHub'}
            </Button>
          </div>

          {/* Azure DevOps */}
          <div className={cn(
            'group relative overflow-hidden rounded-xl border-2 p-6',
            'bg-gradient-to-br from-white/90 via-white/75 to-white/60 dark:from-black/10 dark:via-black/5 dark:to-transparent',
            'backdrop-blur-md border-gray-300 dark:border-white/10',
            'transition-all duration-300',
            'hover:border-blue-500/50 hover:shadow-lg hover:shadow-blue-500/10',
            'cursor-pointer'
          )}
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
            <Button variant="outline" className="w-full">
              <Plus className="h-4 w-4 mr-2" />
              {connections.some(c => c.provider === 'azure_devops') ? 'Add Azure DevOps organization' : 'Connect Azure DevOps'}
            </Button>
          </div>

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
                <TableHead>Status</TableHead>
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
                  <TableCell>
                    <Badge variant="default" className="bg-green-500">
                      <CheckCircle2 className="h-3 w-3 mr-1" />
                      Connected
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-2">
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
                      <Button
                        variant="outline"
                        size="sm"
                        className={dangerOutline}
                        onClick={() => {
                          setConnectionToDelete(conn);
                          setDeleteDialogOpen(true);
                        }}
                      >
                        <Trash2 className="h-4 w-4 mr-2" />
                        Disconnect
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      {/* Organization setting: stored credentials on agent pools */}
      <div className="border rounded-lg p-6">
        <h2 className="text-xl font-semibold">Organization</h2>
        <div className="mt-4 flex items-start justify-between gap-6">
          <div className="space-y-1">
            <Label htmlFor="allow-stored-vcs-credentials" className="font-medium">
              Allow stored VCS credentials on agent pools
            </Label>
            <p className="text-sm text-muted-foreground">
              A stored credential (from a GitHub token, GitLab, Bitbucket or Azure DevOps connection) then reaches
              the agent pools that run this organization&apos;s file syncs. GitHub App connections always give file
              syncs a read-only token for one repository.
            </p>
            {!permissionsLoading && !canManageOrganization && (
              <p className="text-sm text-amber-700 dark:text-amber-300">
                Only members who may manage the organization can change this setting.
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
                disabled={orgLoading || !org || !canManageOrganization || storedCredentials.isPending}
                onCheckedChange={(value) => { storedCredentials.mutate(value); }}
              />
            </div>
          )}
        </div>
      </div>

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
            <div className="space-y-2">
              <Label htmlFor="ado-org">Azure DevOps Organization Name</Label>
              <Input
                id="ado-org"
                placeholder="e.g. mycompany"
                value={adoOrg}
                onChange={(e) => setAdoOrg(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { void handleConnectAzureDevOps(); } }}
                autoFocus
              />
              <p className="text-xs text-muted-foreground">
                The organization name from your Azure DevOps URL: dev.azure.com/<strong>{adoOrg || 'mycompany'}</strong>
              </p>
            </div>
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

