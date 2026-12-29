// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { vcsConnectionsApi } from '@/api/client';
import { PageDialogContent } from '@/components/layout/Page';
import { Button } from '@/components/ui/button';
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { GradientButton } from '@/components/ui/gradient-button';
import { Input } from '@/components/ui/input';
import { apiErrorDetail } from '@/lib/apiError';
import { toast } from '@/lib/toast';

interface Props {
  organization: string;
  /** The page of this app that Microsoft's sign-in comes back to. */
  returnPath: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Asks for the Azure DevOps organization, then leaves for Microsoft to authorize it. */
export function AzureDevOpsConnectDialog({ organization, returnPath, open, onOpenChange }: Props) {
  const [adoOrg, setAdoOrg] = useState('');
  const [connecting, setConnecting] = useState(false);

  const changeOpen = (next: boolean) => {
    onOpenChange(next);
    if (!next) setAdoOrg('');
  };

  const connect = async () => {
    if (!adoOrg.trim()) {
      toast.error('Please enter your Azure DevOps organization name');
      return;
    }
    setConnecting(true);
    try {
      const authUrl = await vcsConnectionsApi.initiateAzureDevOpsInstallation(organization, adoOrg.trim(), returnPath);
      if (authUrl) {
        window.location.href = authUrl;
      } else {
        toast.error('Failed to get Azure DevOps authorization URL');
        setConnecting(false);
      }
    } catch (error: unknown) {
      console.error('Failed to initiate Azure DevOps installation:', error);
      toast.error(apiErrorDetail(error, 'Failed to initiate Azure DevOps installation'));
      setConnecting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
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
              onKeyDown={(e) => { if (e.key === 'Enter') { void connect(); } }}
              autoFocus
            />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => { changeOpen(false); }}>
            Cancel
          </Button>
          <GradientButton
            ramp="app"
            className="w-auto px-4 py-2"
            onClick={() => { void connect(); }}
            disabled={connecting || !adoOrg.trim()}
          >
            {connecting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Authorize with Microsoft
          </GradientButton>
        </DialogFooter>
      </PageDialogContent>
    </Dialog>
  );
}
