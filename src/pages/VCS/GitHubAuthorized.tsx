// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useRef } from 'react';
import { useMountEffect } from '@/hooks/useMountEffect';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from '@/lib/toast';
import { vcsConnectionsApi } from '@/api/client';
import { readGitHubAuthorizeState, readGitHubChooseState, type GitHubInstallationChoices } from '@/lib/vcs';

/**
 * The GitHub App's callback URL: GitHub returns here after a person authorizes the App, with a
 * code and the state the server issued. The page hands both to the server unchanged. A state that
 * names an installation connects it, only if that person administers its account at GitHub. The
 * state of a start names none: the server lists the accounts the person administers, and the page
 * they started from offers them (GitHubInstallationsDialog).
 */
export default function GitHubAuthorized() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const processedRef = useRef(false);

  useMountEffect(() => {
    if (processedRef.current) return;
    // Once per page load: React strict mode mounts twice in development, and a code is single-use.
    processedRef.current = true;
    const code = searchParams.get('code') || '';
    const state = searchParams.get('state') || '';
    const choosing = readGitHubChooseState(state);
    const completing = readGitHubAuthorizeState(state);
    const authorized = choosing ?? completing;

    if (!authorized) {
      toast.error('This GitHub authorization was not started from Stackweaver. Connect GitHub from your organization\'s VCS settings.');
      void navigate('/', { replace: true });
      return;
    }
    const { orgName } = authorized;
    const returnPath = authorized.returnPath ?? `/app/${orgName}/workspaces`;

    // GitHub returns an error instead of a code when the person declines the authorization.
    if (!code) {
      const declined = searchParams.get('error_description') || searchParams.get('error');
      toast.error(declined ? `GitHub authorization was not granted: ${declined}` : 'GitHub returned no authorization');
      void navigate(returnPath, { replace: true });
      return;
    }

    const failed = (err: unknown) => {
      console.error('Finalize GitHub connection failed:', err);
      toast.error(err instanceof Error && err.message ? err.message : 'Failed to finalize GitHub connection');
      void navigate(returnPath, { replace: true });
    };

    if (!completing) {
      void vcsConnectionsApi.listAvailableGitHubInstallations(orgName, code, state)
        .then((available) => {
          // Nothing to choose from and nothing left unsaid: install the App, as for anyone new.
          if (available.installations.length === 0 && available.unchecked === 0) {
            // Replaced, so Back from GitHub does not replay this page's spent code and state.
            window.location.replace(available.installUrl);
            return;
          }
          const githubInstallations: GitHubInstallationChoices = { organization: orgName, ...available };
          void navigate(returnPath, { replace: true, state: { githubInstallations } });
        })
        .catch(failed);
      return;
    }

    void vcsConnectionsApi.createConnectionFromInstallation(orgName, completing.installationId, code, state)
      .then((connection) => {
        const navigation = { replace: true, state: { vcsCompletion: { organization: orgName, connection } } };
        toast.success('GitHub connected successfully');
        // Reopen the workspace dialog the connection was started from, if any.
        const pendingDialog = localStorage.getItem('pendingWorkspaceDialog');
        if (pendingDialog) {
          try {
            const parsed = JSON.parse(pendingDialog) as { orgName: string };
            if (parsed.orgName === orgName) {
              void navigate(`/app/${orgName}/workspaces?openDialog=true`, navigation);
              return;
            }
          } catch (err) {
            console.error('Failed to parse pending dialog state:', err);
          }
        }
        void navigate(returnPath, navigation);
      })
      .catch(failed);
  }); // navigate and searchParams are stable from react-router

  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="text-center text-muted-foreground">Finalizing GitHub connection…</div>
    </div>
  );
}
