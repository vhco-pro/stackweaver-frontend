// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { vcsConnectionsApi } from '@/api/client';
import { PageDialogContent } from '@/components/layout/Page';
import { Button } from '@/components/ui/button';
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { GradientButton } from '@/components/ui/gradient-button';
import { VcsConnectionOption } from '@/components/vcs/VcsConnectionOption';
import { useMountEffect } from '@/hooks/useMountEffect';
import { apiErrorDetail } from '@/lib/apiError';
import type { GitHubInstallationChoices } from '@/lib/vcs';

export default function GitHubInstallationChooser({ choices, onClose }: { choices: GitHubInstallationChoices; onClose: () => void }) {
  const { organization, installations, state, installUrl, unchecked } = choices;
  const [chosen, setChosen] = useState(installations.length === 1 ? installations[0]?.id : undefined);
  const [connecting, setConnecting] = useState(false);
  const [failure, setFailure] = useState<string>();

  // A page the browser restores from its cache after Back comes with the list and the busy
  // buttons it was left with.
  useMountEffect(() => {
    const restored = (event: PageTransitionEvent) => { if (event.persisted) onClose(); };
    window.addEventListener('pageshow', restored);
    return () => { window.removeEventListener('pageshow', restored); };
  });

  const leave = (url: string) => {
    // Past the router, so the dialog stays up until the browser has left.
    window.history.replaceState({ ...(window.history.state as object | null), usr: null }, '');
    window.location.assign(url);
  };

  const connect = async (installationId: string) => {
    setConnecting(true);
    setFailure(undefined);
    try {
      leave(await vcsConnectionsApi.authorizeGitHubInstallation(organization, installationId, state));
    } catch (error: unknown) {
      setConnecting(false);
      setFailure(apiErrorDetail(error, 'The connection could not be continued. Try again.'));
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <PageDialogContent>
        <DialogHeader>
          <DialogTitle>Connect GitHub</DialogTitle>
          <DialogDescription>
            {installations.length > 0
              ? `Choose the GitHub account to connect to ${organization}. These have the GitHub App and you administer them.`
              : `No GitHub account with the App can be offered for ${organization}.`}
          </DialogDescription>
        </DialogHeader>
        {installations.length > 0 && (
          <div role="group" aria-label="GitHub accounts" className="max-h-[50vh] space-y-2 overflow-y-auto p-1">
            {installations.map((installation) => (
              <VcsConnectionOption
                key={installation.id}
                connection={{ id: installation.id, provider: 'github', account_name: installation.name, account_type: installation.type, installation_id: installation.id }}
                selected={chosen === installation.id}
                disabled={connecting}
                onToggle={() => { setChosen(installation.id); }}
              />
            ))}
          </div>
        )}
        {unchecked > 0 && (
          <p className="text-sm text-muted-foreground">
            {unchecked} {unchecked === 1 ? 'installation' : 'installations'} could not be checked and {unchecked === 1 ? 'is' : 'are'} not listed,
            because GitHub did not let the app read your role. An organization owner can approve the app&apos;s Members: Read-only
            permission. If the organization uses SAML single sign-on, sign in to it at GitHub first.
          </p>
        )}
        {failure && <p role="alert" className="text-sm text-destructive">{failure}</p>}
        <DialogFooter className="gap-2">
          <Button variant="outline" disabled={connecting} onClick={() => { leave(installUrl); }}>
            Install on another account
          </Button>
          {installations.length > 0 && (
            <GradientButton ramp="app" className="w-auto" disabled={!chosen || connecting} onClick={() => { if (chosen) void connect(chosen); }}>
              {connecting && <Loader2 className="size-4 animate-spin" aria-hidden />}
              Connect
            </GradientButton>
          )}
        </DialogFooter>
      </PageDialogContent>
    </Dialog>
  );
}
