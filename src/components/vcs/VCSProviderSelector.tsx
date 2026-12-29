// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { GitBranch, CheckCircle2, Plus, ExternalLink } from 'lucide-react';
import { getVcsProviderIcon } from '@/lib/vcs';

function AzureDevOpsIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" xmlns="http://www.w3.org/2000/svg">
      <path d="M0 10.204L2.753 6.678l8.094-3.29V.78l6.986 5.124L2.789 8.985v7.67L0 10.204zm24 3.098l-3 3.294-8.094 3.29v2.614L5.906 17.38l13.044-2.182V7.529L24 13.302z" />
    </svg>
  );
}
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/field';
import { cn } from '@/lib/utils';
import { vcsConnectionsApi } from '@/api/client';
import { toast } from '@/lib/toast';
import { Loader2 } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';

interface VCSProviderSelectorProps {
  orgName: string;
  projectFilter?: string;
  selectedConnectionId?: string;
  onConnectionSelect: (connectionId: string | null) => void;
  showConfigureOption?: boolean;
}

export function VCSProviderSelector({
  orgName,
  projectFilter,
  selectedConnectionId,
  onConnectionSelect,
  showConfigureOption = true,
}: VCSProviderSelectorProps) {
  const navigate = useNavigate();
  const { pathname, search, hash } = useLocation();
  const returnPath = pathname + search + hash;
  const [adoOrg, setAdoOrg] = useState('');
  const [adoConnecting, setAdoConnecting] = useState(false);
  const [showAdoInput, setShowAdoInput] = useState(false);

  const { data: connections = [], isLoading: loading } = useQuery({
    queryKey: ['vcsConnections', orgName, projectFilter],
    queryFn: async () => {
      const conns = await vcsConnectionsApi.list(orgName, projectFilter);
      return conns || [];
    },
  });

  const handleConnectGitHub = async () => {
    try {
      const redirectUrl = window.location.href;
      const installUrl = await vcsConnectionsApi.initiateInstallationWithRedirect(orgName, redirectUrl, returnPath);

      if (installUrl) {
        window.location.href = installUrl;
      } else {
        toast.error('Failed to get GitHub App installation URL');
      }
    } catch (error: unknown) {
      console.error('Failed to initiate GitHub App installation:', error);
      const message = error instanceof Error ? error.message : 'Failed to initiate GitHub App installation';
      toast.error(message);
    }
  };

  const handleConnectAzureDevOps = async () => {
    // Enter in the field and the button share this: a second press while one is in flight does nothing.
    if (adoConnecting) return;
    if (!adoOrg.trim()) {
      toast.error('Please enter your Azure DevOps organization name');
      return;
    }
    setAdoConnecting(true);
    try {
      const authUrl = await vcsConnectionsApi.initiateAzureDevOpsInstallation(orgName, adoOrg.trim(), returnPath);
      if (authUrl) {
        window.location.href = authUrl;
      } else {
        toast.error('Failed to get Azure DevOps authorization URL');
        setAdoConnecting(false);
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to initiate Azure DevOps installation';
      toast.error(message);
      setAdoConnecting(false);
    }
  };

  const handleConfigure = () => {
    void navigate(`/app/${orgName}/settings/vcs-connections`);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const githubConnections = connections.filter(c => c.provider === 'github');
  const adoConnections = connections.filter(c => c.provider === 'azure_devops');
  const hasGitHubConnection = githubConnections.length > 0;
  const hasADOConnection = adoConnections.length > 0;

  const selectGitHub = () => {
    if (hasGitHubConnection && githubConnections.length === 1) {
      onConnectionSelect(githubConnections[0].id);
    } else if (hasGitHubConnection) {
      // If multiple, let user select from dropdown
      onConnectionSelect(selectedConnectionId === githubConnections[0].id ? null : githubConnections[0].id);
    }
  };
  const selectAzureDevOps = () => {
    if (hasADOConnection && adoConnections.length === 1) {
      onConnectionSelect(adoConnections[0].id);
    } else if (hasADOConnection) {
      onConnectionSelect(selectedConnectionId === adoConnections[0].id ? null : adoConnections[0].id);
    } else {
      setShowAdoInput(!showAdoInput);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-medium mb-2">Connect to a version control provider</h3>
        <p className="text-xs text-muted-foreground mb-4">
          Choose the version control provider that hosts your configuration.
        </p>
      </div>

      {connections.filter(conn => conn.provider === 'git').map(conn => (
        <Button key={conn.id} type="button" variant={selectedConnectionId === conn.id ? 'secondary' : 'outline'}
          aria-pressed={selectedConnectionId === conn.id} onClick={() => onConnectionSelect(conn.id)} className="w-full justify-start">
          {getVcsProviderIcon('git')} Generic Git - {conn.account_name}
        </Button>
      ))}

      {/* GitHub Option */}
      <div
        className={cn(
          'group relative overflow-hidden rounded-xl border-2 p-4 cursor-pointer transition-colors duration-150',
          selectedConnectionId && githubConnections.some(c => c.id === selectedConnectionId)
            ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/20'
            : 'border-gray-200 dark:border-white/10 hover:border-blue-300 dark:hover:border-blue-500/30',
          'bg-white dark:bg-white/5'
        )}
        // a11y: pointer shortcut for select-github
        onClick={hasGitHubConnection ? selectGitHub : undefined}
      >
        <OptionHeader
          data-a11y-control="select-github"
          onPress={hasGitHubConnection ? selectGitHub : undefined}
          pressed={Boolean(selectedConnectionId && githubConnections.some(c => c.id === selectedConnectionId))}
        >
          <span className="flex items-start gap-3 flex-1">
            <span className={cn(
              'flex h-10 w-10 items-center justify-center rounded-lg mt-0.5',
              'bg-gradient-to-br from-gray-800 to-gray-900'
            )}>
              {getVcsProviderIcon('github', 'h-5 w-5 text-white')}
            </span>
            <span className="flex-1">
              <span className="flex items-center gap-2 mb-1">
                <span className="font-semibold text-sm">GitHub</span>
                {hasGitHubConnection && (
                  <CheckCircle2 className="h-4 w-4 text-green-500" />
                )}
              </span>
              <span className="block text-xs text-muted-foreground mb-2">
                GitHub App
              </span>
              {hasGitHubConnection && githubConnections.length > 0 && (
                <span className="block text-xs text-muted-foreground">
                  Connected: {githubConnections[0].account_name} ({githubConnections[0].account_type})
                </span>
              )}
            </span>
          </span>
          {selectedConnectionId && githubConnections.some(c => c.id === selectedConnectionId) && (
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-500 text-white">
              <CheckCircle2 className="h-3 w-3" />
            </span>
          )}
        </OptionHeader>
        {!hasGitHubConnection && (
          <div className="mt-3 pt-3 border-t border-gray-200 dark:border-white/10">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={(e) => {
                e.stopPropagation();
                void handleConnectGitHub();
              }}
              className="w-full"
            >
              <Plus className="h-3 w-3 mr-2" />
              Connect GitHub
            </Button>
          </div>
        )}
      </div>

      {/* Azure DevOps Option */}
      <div
        className={cn(
          'group relative overflow-hidden rounded-xl border-2 p-4 cursor-pointer transition-colors duration-150',
          selectedConnectionId && adoConnections.some(c => c.id === selectedConnectionId)
            ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/20'
            : 'border-gray-200 dark:border-white/10 hover:border-blue-300 dark:hover:border-blue-500/30',
          'bg-white dark:bg-white/5'
        )}
        // a11y: pointer shortcut for select-ado
        onClick={selectAzureDevOps}
      >
        <OptionHeader
          data-a11y-control="select-ado"
          onPress={selectAzureDevOps}
          pressed={hasADOConnection ? Boolean(selectedConnectionId && adoConnections.some(c => c.id === selectedConnectionId)) : undefined}
          expanded={hasADOConnection ? undefined : showAdoInput}
        >
          <span className="flex items-start gap-3 flex-1">
            <span className={cn(
              'flex h-10 w-10 items-center justify-center rounded-lg mt-0.5',
              'bg-gradient-to-br from-blue-600 to-blue-800'
            )}>
              <AzureDevOpsIcon className="h-5 w-5 text-white" />
            </span>
            <span className="flex-1">
              <span className="flex items-center gap-2 mb-1">
                <span className="font-semibold text-sm">Azure DevOps</span>
                {hasADOConnection && (
                  <CheckCircle2 className="h-4 w-4 text-green-500" />
                )}
              </span>
              <span className="block text-xs text-muted-foreground mb-2">
                OAuth2 via Microsoft Entra
              </span>
              {hasADOConnection && adoConnections.length > 0 && (
                <span className="block text-xs text-muted-foreground">
                  Connected: {adoConnections[0].account_name} ({adoConnections[0].account_type})
                </span>
              )}
            </span>
          </span>
          {selectedConnectionId && adoConnections.some(c => c.id === selectedConnectionId) && (
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-500 text-white">
              <CheckCircle2 className="h-3 w-3" />
            </span>
          )}
        </OptionHeader>
        {!hasADOConnection && showAdoInput && (
          <div className="mt-3 pt-3 border-t border-gray-200 dark:border-white/10 space-y-2" onClick={e => e.stopPropagation()}>
            <Field size="sm" label="Azure DevOps Organization Name">
              <Input
                id="ado-org-selector"
                placeholder="e.g. mycompany"
                value={adoOrg}
                onChange={(e) => setAdoOrg(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  // The selector sits inside a create form: Enter connects Azure DevOps, never submits the form.
                  e.preventDefault();
                  void handleConnectAzureDevOps();
                }}
                size="sm"
                autoFocus
              />
            </Field>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => { void handleConnectAzureDevOps(); }}
              disabled={adoConnecting || !adoOrg.trim()}
              className="w-full"
            >
              {adoConnecting ? <Loader2 className="h-3 w-3 mr-2 animate-spin" /> : <Plus className="h-3 w-3 mr-2" />}
              Authorize with Microsoft
            </Button>
          </div>
        )}
        {!hasADOConnection && !showAdoInput && (
          <div className="mt-3 pt-3 border-t border-gray-200 dark:border-white/10">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={(e) => {
                e.stopPropagation();
                setShowAdoInput(true);
              }}
              className="w-full"
            >
              <Plus className="h-3 w-3 mr-2" />
              Connect Azure DevOps
            </Button>
          </div>
        )}
      </div>

      {/* GitLab (Coming Soon) */}
      <div className={cn(
        'group relative overflow-hidden rounded-xl border-2 p-4',
        'border-gray-200 dark:border-white/5',
        'bg-white/50 dark:bg-white/2',
        'opacity-60 cursor-not-allowed'
      )}>
        <div className="flex items-start justify-between">
          <div className="flex items-start gap-3 flex-1">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg mt-0.5 bg-gradient-to-br from-orange-500 to-red-500">
              <GitBranch className="h-5 w-5 text-white" />
            </div>
            <div className="flex-1">
              <div className="flex items-center gap-2 mb-1">
                <h4 className="font-semibold text-sm">GitLab</h4>
              </div>
              <p className="text-xs text-muted-foreground">
                Coming Soon
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Configure Link */}
      {showConfigureOption && (
        <div className="pt-2 border-t border-gray-200 dark:border-white/10">
          <button
            type="button"
            onClick={() => { handleConfigure(); }}
            className="text-xs text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 max-sm:min-h-11"
          >
            <ExternalLink className="h-3 w-3" />
            Connect to a different VCS
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * A provider card's header: a button when pressing the card does something, so a keyboard reaches
 * the same action a click on the card takes, and plain content when it does not.
 */
function OptionHeader({
  onPress, pressed, expanded, children, 'data-a11y-control': shortcut,
}: {
  onPress?: () => void;
  pressed?: boolean;
  expanded?: boolean;
  children: ReactNode;
  'data-a11y-control': string;
}) {
  const layout = 'flex w-full items-start justify-between text-left';
  if (!onPress) return <div className={layout}>{children}</div>;
  return (
    <button
      type="button"
      data-a11y-control={shortcut}
      aria-pressed={pressed}
      aria-expanded={expanded}
      onClick={(e) => {
        e.stopPropagation();
        onPress();
      }}
      className={cn(layout, 'rounded-lg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2')}
    >
      {children}
    </button>
  );
}
