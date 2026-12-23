// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { AlertCircle, Loader2, RefreshCw } from 'lucide-react';
import { toast } from '@/lib/toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Surface } from '@/components/ui/surface';
import { workspaceSshKeyApi } from '@/api/gitCredentials';
import { useCanManageGitCredentials, useGitCredentials } from '@/hooks/useGitCredentials';
import { GIT_CREDENTIAL_SCOPE_LABELS, gitCredentialKindLabel, gitCredentialScopes } from '@/lib/gitCredentials';
import { glassDivider } from '@/lib/surfaces';
import { cn } from '@/lib/utils';

/** The select value for "no SSH key". */
const NO_KEY = '__none__';

interface WorkspaceGitCredentialsProps {
  orgName: string;
  workspace: { id: string; project_id: string; ssh_key_id?: string | null };
  /** Called after the SSH key assignment changed, so the page can read the workspace again. */
  onSshKeyChange?: () => void;
}

/**
 * The Git credentials that reach a workspace, each with the scope that grants it, and the
 * workspace's SSH key (the TFE `ssh-key` relationship). Rendered only when the organization payload
 * carries `can-manage-git-credentials`; an older API does not send it, and the panel stays hidden.
 */
export function WorkspaceGitCredentials({ orgName, workspace, onSshKeyChange }: WorkspaceGitCredentialsProps) {
  const { allowed } = useCanManageGitCredentials(orgName);
  const { data: credentials = [], isLoading, isError, refetch } = useGitCredentials(orgName, allowed);
  // The key the last assignment saved, until the page reads the workspace again.
  const [savedKey, setSavedKey] = useState<{ value: string | null } | null>(null);

  const assign = useMutation({
    mutationFn: (sshKeyId: string | null) => workspaceSshKeyApi.assign(workspace.id, sshKeyId),
    onSuccess: (_data, sshKeyId) => {
      setSavedKey({ value: sshKeyId });
      toast.success(sshKeyId ? 'SSH key assigned' : 'SSH key removed');
      onSshKeyChange?.();
    },
    onError: (e: unknown) => {
      toast.error(e instanceof Error && e.message ? e.message : 'Failed to change the SSH key');
    },
  });

  if (!allowed) return null;

  const sshKeyId = assign.isPending
    ? assign.variables
    : savedKey ? savedKey.value : workspace.ssh_key_id ?? null;
  const ws = { ...workspace, ssh_key_id: sshKeyId };
  const effective = credentials
    .map(cred => ({ cred, scopes: gitCredentialScopes(cred, ws) }))
    .filter(e => e.scopes.length > 0);
  const sshKeys = credentials.filter(c => c.kind === 'ssh-key');

  return (
    <section className="space-y-4" aria-labelledby="workspace-git-credentials-heading">
      <div>
        <h3 id="workspace-git-credentials-heading" className="text-lg font-semibold">Git credentials</h3>
        <p className="text-sm text-muted-foreground mt-1">
          Credentials this workspace&apos;s runs use to fetch modules from private Git repositories.{' '}
          <Link className="underline underline-offset-2" to={`/app/${orgName}/settings/git-credentials`}>Manage Git credentials</Link>
        </p>
      </div>

      {isLoading ? (
        <div className="space-y-2" data-testid="workspace-git-credentials-loading">
          <Skeleton className="h-10 rounded-xl" />
          <Skeleton className="h-10 rounded-xl" />
        </div>
      ) : isError ? (
        <Surface variant="glass" className="p-4 flex items-center justify-between gap-3">
          <span className="flex items-center gap-2 text-sm text-red-700 dark:text-red-400">
            <AlertCircle className="h-4 w-4" aria-hidden="true" /> Could not load the Git credentials.
          </span>
          <Button variant="outline" size="sm" onClick={() => { void refetch(); }}>
            <RefreshCw className="h-4 w-4 mr-1" aria-hidden="true" /> Retry
          </Button>
        </Surface>
      ) : (
        <Surface variant="glass" className="p-4 space-y-4">
          {effective.length === 0 ? (
            <p className="text-sm text-muted-foreground">No Git credential reaches this workspace.</p>
          ) : (
            <ul aria-label="Git credentials for this workspace" className={cn('divide-y', glassDivider)}>
              {effective.map(({ cred, scopes }) => (
                <li key={cred.id} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <span className="font-medium">{cred.name}</span>
                    <span className="ml-2 text-xs text-muted-foreground">
                      {gitCredentialKindLabel(cred.kind)}
                      {cred.host ? <> - <span className="font-mono">{cred.host}{cred.path_prefix ? `/${cred.path_prefix}` : ''}</span></> : null}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {scopes.map(scope => (
                      <Badge key={scope} variant="secondary" className="text-xs">{GIT_CREDENTIAL_SCOPE_LABELS[scope]}</Badge>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}

          <Field
            label="SSH key"
            htmlFor="workspace-ssh-key"
            hint="The SSH key this workspace's runs use for SSH module sources, as in Terraform Enterprise."
            hintSize="sm"
            className="max-w-sm"
          >
            <div className="flex items-center gap-2">
              <Select
                value={sshKeyId ?? NO_KEY}
                onValueChange={v => { assign.mutate(v === NO_KEY ? null : v); }}
                disabled={assign.isPending}
              >
                <SelectTrigger id="workspace-ssh-key" aria-label="SSH key" aria-describedby="workspace-ssh-key-hint"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_KEY}>None</SelectItem>
                  {sshKeys.map(k => <SelectItem key={k.id} value={k.id}>{k.name}</SelectItem>)}
                </SelectContent>
              </Select>
              {assign.isPending && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden="true" />}
            </div>
          </Field>
        </Surface>
      )}
    </section>
  );
}
