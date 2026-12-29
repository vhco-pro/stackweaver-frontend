// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { CircleAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import type { RepositoryIdentity } from '@/api/client';

interface RepositoryStatusNoticeProps {
  status?: RepositoryIdentity['vcs_status'];
  account?: string;
  organization: string;
  onChooseRepository: () => void;
}

export function RepositoryStatusNotice({ status, account, organization, onChooseRepository }: RepositoryStatusNoticeProps) {
  if (!status || status === 'connected') return null;

  const detached = status === 'detached';
  const confirm = status === 'confirm-repository';
  const message = detached
    ? `The VCS connection${account ? ` for ${account}` : ''} was removed. Reconnecting the same verified account can restore access, or you can choose another connection.`
    : confirm
      ? 'Confirm which repository to use by choosing it again.'
      : 'Repository not found. Check the connection’s repository access or choose another repository.';

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm">
      <CircleAlert aria-hidden="true" className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
      <p className="min-w-0 flex-1 basis-64">{message}</p>
      {(detached || status === 'repository-not-found') && (
        <Button asChild size="sm" variant="outline">
          <Link to={`/app/${encodeURIComponent(organization)}/settings/vcs-connections`}>VCS connections</Link>
        </Button>
      )}
      <Button type="button" size="sm" variant="outline" onClick={onChooseRepository}>
        {confirm ? 'Confirm repository' : 'Choose repository'}
      </Button>
    </div>
  );
}

export function RepositoryRename({ configured, current }: { configured?: string; current?: string }) {
  if (!configured || !current || configured === current) return null;
  return <span className="break-all text-xs text-muted-foreground">Renamed from {configured}</span>;
}
