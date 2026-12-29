// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

/** The sync banner: shown only when something about the playbook's source needs attention. */

import { AlertTriangle, CircleX, FolderGit2, Loader2, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { AnsiblePlaybook } from '@/api/ansible';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { formatRelativeTime, shortSha, type BannerCase } from './model';

const tone = {
  fail: 'border-red-600/30 bg-red-600/5 text-red-900 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-100',
  warn: 'border-amber-600/30 bg-amber-500/5 text-amber-950 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100',
  info: 'border-blue-600/25 bg-blue-500/5 text-blue-950 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-100',
};

export function SyncBanner({
  banner,
  playbook,
  orgName,
  compareUrl,
  onSync,
  syncDisabled,
}: {
  banner: BannerCase;
  playbook: AnsiblePlaybook;
  orgName: string;
  compareUrl?: string | null;
  onSync: () => void;
  syncDisabled: boolean;
}) {
  const branch = playbook.vcs_branch || 'main';
  const missing = banner.kind === 'snapshot-missing';
  const failed = banner.kind === 'failed-current' || banner.kind === 'failed-no-snapshot' || banner.kind === 'failed-fresh';
  const kind = failed ? 'fail' : banner.kind === 'syncing' ? 'info' : 'warn';
  // The repair of a missing snapshot is a sync, so its last failure belongs beside the warning.
  const syncFailed = failed || (missing && playbook.last_sync_status === 'failed');
  const Icon = failed ? CircleX : banner.kind === 'syncing' ? Loader2 : AlertTriangle;

  let title: React.ReactNode;
  switch (banner.kind) {
    case 'snapshot-missing':
      title = banner.detail;
      break;
    case 'syncing':
      title = <>Syncing from <span className="font-mono">{playbook.vcs_repository}</span>.</>;
      break;
    case 'failed-current':
      title = (
        <>
          The last sync failed. Jobs still run <span className="font-mono">{shortSha(playbook.cached_commit)}</span>, synced{' '}
          {formatRelativeTime(playbook.cached_at)}.
        </>
      );
      break;
    case 'failed-no-snapshot':
      title = 'The last sync failed. Jobs capture the branch when they launch until a sync succeeds.';
      break;
    case 'failed-fresh':
      title = 'The last sync failed.';
      break;
    case 'ahead':
      title = (
        <>
          <span className="font-mono">{branch}</span> has {banner.aheadBy} commit{banner.aheadBy === 1 ? '' : 's'} the synced copy does not.
        </>
      );
      break;
    case 'history-changed':
      title = (
        <>
          <span className="font-mono">{branch}</span> history changed since the synced copy. Sync to run its current head.
        </>
      );
      break;
  }

  return (
    <div role={failed || missing ? 'alert' : 'status'} className={cn('flex items-start gap-3 rounded-xl border px-4 py-3', tone[kind])} data-testid="sync-banner">
      <Icon aria-hidden="true" className={cn('mt-0.5 h-5 w-5 shrink-0', banner.kind === 'syncing' && 'animate-spin')} />
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-sm font-medium">{title}</p>
        {banner.kind === 'syncing' && playbook.sync_image_pull && (
          <p className="text-sm wrap-anywhere">{playbook.sync_image_pull}</p>
        )}
        {missing && syncFailed && <p className="text-sm">The last sync failed.</p>}
        {syncFailed && playbook.last_sync_error && (
          <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-words rounded-md bg-red-950/5 px-2 py-1 font-mono text-xs dark:bg-black/30">
            {playbook.last_sync_error}
          </pre>
        )}
        {banner.kind !== 'syncing' && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" className="min-h-11 sm:min-h-8" onClick={onSync} disabled={syncDisabled}>
              <RefreshCw aria-hidden="true" className="mr-2 h-4 w-4" />
              {syncFailed ? 'Retry sync' : 'Sync now'}
            </Button>
            {syncFailed && (
              <Button variant="outline" size="sm" className="min-h-11 sm:min-h-8" asChild>
                <Link to={`/app/${orgName}/settings/vcs-connections`}>
                  <FolderGit2 aria-hidden="true" className="mr-2 h-4 w-4" />
                  Open VCS connection
                </Link>
              </Button>
            )}
            {!failed && !missing && compareUrl && (
              <Button variant="outline" size="sm" className="min-h-11 sm:min-h-8" asChild>
                <a href={compareUrl} target="_blank" rel="noopener noreferrer">
                  Compare
                </a>
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
