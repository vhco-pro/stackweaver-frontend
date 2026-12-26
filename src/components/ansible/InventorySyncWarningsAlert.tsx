// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useId } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { AnsibleJobInventorySyncWarning } from '@/api/ansible';

function formatDateTime(value: string): string {
  return new Date(value).toLocaleString();
}

interface InventorySyncWarningsAlertProps {
  warnings: AnsibleJobInventorySyncWarning[];
  /** The job failed without running, because its inventory requires a successful refresh. */
  didNotRun?: boolean;
}

/** What was not refreshed and why, for a job that never used the inventory's hosts. */
function NotRefreshed({ warning }: { warning: AnsibleJobInventorySyncWarning }) {
  const reason = warning.error.replace(/\.$/, '');
  switch (warning.kind) {
    case 'inventory_file':
      return <>The inventory&apos;s repository file was not refreshed: {reason}.</>;
    case 'constructed_rebuild':
      return <>The constructed inventory was not rebuilt: {reason}.</>;
    default:
      return <>The source <span className="font-medium">{warning.source_name}</span> was not refreshed: {reason}.</>;
  }
}

/** What was not refreshed and why, and which hosts the job ran on. */
function RanOnStoredHosts({ warning }: { warning: AnsibleJobInventorySyncWarning }) {
  const reason = warning.error.replace(/\.$/, '');
  switch (warning.kind) {
    case 'inventory_file':
      return (
        <>
          The inventory&apos;s repository file was not refreshed before this job: {reason}. The job ran on the hosts the
          inventory held.
        </>
      );
    case 'constructed_rebuild':
      return <>The constructed inventory was not rebuilt before this job: {reason}. The job ran on the hosts it held.</>;
    default:
      return (
        <>
          Source <span className="font-medium">{warning.source_name}</span> did not refresh this job&apos;s inventory at{' '}
          {formatDateTime(warning.failed_at)}: {reason}.{' '}
          {warning.last_successful_sync_at
            ? `The job used the hosts of its last successful sync, at ${formatDateTime(warning.last_successful_sync_at)}.`
            : 'The source has never synced successfully, so the job ran without hosts from it.'}
        </>
      );
  }
}

/**
 * The job page's notice for a job whose inventory was not refreshed: one line per source, for a
 * constructed inventory's rebuild and for the inventory's own repository file, which names no
 * repository or path because a job's readers are not the inventory's. A job that ran says on which
 * hosts; one its inventory stopped says that it did not run. Styled as the page's other banners;
 * renders nothing when there is nothing to say.
 */
export function InventorySyncWarningsAlert({ warnings, didNotRun = false }: InventorySyncWarningsAlertProps) {
  const Line = didNotRun ? NotRefreshed : RanOnStoredHosts;
  const titleId = useId();
  if (warnings.length === 0) return null;
  return (
    <div
      role="alert"
      aria-labelledby={titleId}
      className="flex items-start gap-2 rounded-lg border border-yellow-500/30 bg-yellow-500/5 px-4 py-3 text-yellow-800 dark:text-yellow-400"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="flex-1 space-y-1 text-sm">
        <p id={titleId} className="font-medium">
          {didNotRun
            ? 'This job did not run. Its inventory requires a successful refresh:'
            : 'This job ran on inventory that was not refreshed'}
        </p>
        <ul className="space-y-1 opacity-90">
          {warnings.map((w) => (
            <li key={`${w.kind}:${w.source_id}`}>
              <Line warning={w} />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
