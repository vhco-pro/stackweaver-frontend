// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

/**
 * "What will Launch do", as the design lab's identity card draws it: the playbook and what a launch
 * runs from it, the inventory and its host count, the credentials and where it runs, then the launch
 * options. On a phone each cell becomes a labelled row.
 */

import type { ReactNode } from 'react';
import { Cpu, Database, FileCode2, KeyRound, SlidersHorizontal } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { AnsibleJobTemplate } from '@/api/ansible';
import { Card } from '@/components/ui/card';
import { shortSha } from '@/components/ansible/playbook-detail/model';
import { cn } from '@/lib/utils';
import { formatTimeout, verbosityText } from './model';
import { formatForks } from '@/lib/ansibleForks';
import { textScale } from '@/lib/controlStyles';

const link = 'max-w-full truncate underline-offset-2 hover:underline max-sm:inline-flex max-sm:min-h-11 max-sm:min-w-11 max-sm:items-center';
const tag = cn(
  'inline-flex items-center gap-1 rounded-md border border-slate-300/80 bg-slate-900/[0.03] px-[7px] py-px text-slate-700 dark:border-white/12 dark:bg-white/[0.04] dark:text-slate-300',
  textScale.meta,
);

function Cell({ label, icon, value, sub, testId }: { label: string; icon: ReactNode; value: ReactNode; sub?: ReactNode; testId?: string }) {
  return (
    <div
      data-testid={testId}
      className={cn(
        'min-w-0 border-slate-200 px-4 py-3 dark:border-white/8',
        'lg:border-l lg:first:border-l-0',
        'sm:max-lg:[&:nth-child(even)]:border-l sm:max-lg:[&:nth-child(n+3)]:border-t',
        'max-sm:grid max-sm:min-h-11 max-sm:grid-cols-[110px_minmax(0,1fr)] max-sm:items-center max-sm:gap-x-2.5 max-sm:border-t max-sm:px-3.5 max-sm:py-2.5 max-sm:first:border-t-0',
      )}
    >
      <div className={cn("flex items-center gap-1.5 font-semibold text-muted-foreground max-sm:row-span-2", textScale.meta)}>
        {icon}
        {label}
      </div>
      <div className="mt-1 flex min-w-0 flex-wrap items-center gap-1.5 text-sm font-semibold max-sm:mt-0">{value}</div>
      {sub && <div className={cn("mt-0.5 text-muted-foreground max-sm:col-start-2 max-sm:mt-0", textScale.meta)}>{sub}</div>}
    </div>
  );
}

export interface IdentityCardProps {
  orgName: string;
  template: AnsibleJobTemplate;
  playbook?: { id: string; name: string } | null;
  /** The synced commit a launch runs, or null when its job gets the latest version from Git. */
  runsCommit: string | null;
  /** When a job without runsCommit updates from Git. */
  updates?: string;
  inventory?: { id: string; name: string } | null;
  /** Undefined while the host count loads or when it cannot be read. */
  hostCount?: number;
  credentials?: { id: string; name: string; type: string }[];
  /** The effective pool's name, or null for hosted capacity; undefined while it loads. */
  poolName?: string | null;
  poolInherited: string | null;
  timeoutSeconds?: number;
  timeoutInherited: string | null;
}

const icon = 'h-3.5 w-3.5';

export function IdentityCard({
  orgName, template, playbook, runsCommit, updates, inventory, hostCount, credentials, poolName, poolInherited, timeoutSeconds, timeoutInherited,
}: IdentityCardProps) {
  const options: [string, ReactNode][] = [];
  // A check template's jobs run with --check and change nothing: said first, so it is never missed (#1376).
  if (template.job_type === 'check') options.push(['Job type', 'check']);
  if (template.limit) options.push(['Limit', template.limit]);
  if (template.tags) options.push(['Tags', template.tags]);
  if (template.skip_tags) options.push(['Skip tags', template.skip_tags]);
  options.push(['Verbosity', verbosityText(template.verbosity)]);
  options.push(['Forks', formatForks(template.forks)]);
  options.push(['Privilege escalation', template.become ? 'on (become)' : 'off']);
  options.push([
    'Timeout',
    <>
      {timeoutSeconds === undefined ? '' : formatTimeout(timeoutSeconds)}
      {timeoutInherited && <span className="font-sans text-muted-foreground">{timeoutInherited}</span>}
    </>,
  ]);

  return (
    <Card className="overflow-hidden p-0" data-testid="identity-card">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
        <Cell
          label="Playbook"
          icon={<FileCode2 aria-hidden="true" className={icon} />}
          value={playbook ? <Link to={`/app/${orgName}/ansible/playbooks/${playbook.id}`} className={link}>{playbook.name}</Link> : playbook === null && <span className="text-muted-foreground">None</span>}
          sub={
            runsCommit ? (
              <>jobs run <span className="font-mono">{shortSha(runsCommit)}</span></>
            ) : playbook && updates ? (
              `jobs ${updates}`
            ) : undefined
          }
        />
        <Cell
          label="Inventory"
          icon={<Database aria-hidden="true" className={icon} />}
          value={inventory ? <Link to={`/app/${orgName}/ansible/inventories/${inventory.id}`} className={link}>{inventory.name}</Link> : inventory === null && <span className="text-muted-foreground">None</span>}
          sub={hostCount === undefined ? undefined : `${hostCount} host${hostCount === 1 ? '' : 's'}`}
        />
        <Cell
          label="Credentials"
          icon={<KeyRound aria-hidden="true" className={icon} />}
          value={
            credentials?.length
              ? credentials.map((c) => <span key={c.id} className={cn(tag, 'font-normal')}>{c.name}</span>)
              : credentials && <span className="font-normal text-muted-foreground">None</span>
          }
          sub={credentials?.length ? [...new Set(credentials.map((c) => c.type))].join(', ') : undefined}
        />
        <Cell
          label="Runs on"
          icon={<Cpu aria-hidden="true" className={icon} />}
          value={
            poolName === undefined ? null : poolName === null ? (
              'Hosted capacity'
            ) : (
              <Link to={`/app/${orgName}/settings/agent-pools`} className={link}>{poolName}</Link>
            )
          }
          sub={poolName === undefined || poolName === null ? undefined : (poolInherited ?? 'agent pool')}
        />
      </div>
      <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-200 px-4 py-2.5 dark:border-white/8 max-sm:px-3.5">
        <span
          className={cn("mr-1 inline-flex items-center gap-1.5 font-semibold text-muted-foreground", textScale.meta)}
          title="What every launch of this template runs with. A launch can override the limit, tags, skip tags and extra vars. Every setting is in Settings."
        >
          <SlidersHorizontal aria-hidden="true" className={icon} />
          Launch options
        </span>
        {options.map(([k, v]) => (
          <span key={k} className={tag}>
            <span className="text-muted-foreground">{k}</span>
            <span className="inline-flex items-center gap-1 font-mono">{v}</span>
          </span>
        ))}
      </div>
    </Card>
  );
}
