// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

/** The job template page's Settings and Schedules sections, as the design lab lists them. */

import type { ReactNode } from 'react';
import { CalendarClock, Users } from 'lucide-react';
import type { TeamAccess } from '@/components/ansible/templateQueries';
import { pillBase, pillPlain } from '@/components/ansible/playbook-detail/pillStyle';
import { Link } from 'react-router-dom';
import type { AnsibleSchedule } from '@/api/ansible';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { formatWhen } from '@/components/ansible/playbook-detail/model';
import { foot, head, table, td, th } from '@/components/ansible/playbook-detail/tableStyle';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Card } from '@/components/ui/card';
import { describeRecurrence } from '@/lib/schedules/recurrence';
import { cn } from '@/lib/utils';
import { textScale } from '@/lib/controlStyles';

/** Every execution setting as label and value. */
export function SettingsSection({ rows, children }: { rows: [string, ReactNode][]; children?: ReactNode }) {
  return (
    <div className="space-y-4">
      <Card className="overflow-hidden p-0" data-testid="settings-section">
        <Table className={table}>
          <TableHeader className={head}>
            <TableRow>
              <TableHead className={th}>Setting</TableHead>
              <TableHead className={th}>Value</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(([k, v]) => (
              <TableRow key={k} className="max-sm:grid max-sm:grid-cols-1 max-sm:gap-0.5 max-sm:px-4 max-sm:py-2.5">
                <TableCell className={cn(td, 'w-[38%]')}>{k}</TableCell>
                <TableCell className={cn(td, 'font-mono [overflow-wrap:anywhere]', textScale.mono)}>
                  {v === '' || v === null || v === undefined ? <span className="font-sans text-muted-foreground">none</span> : v}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <div className={foot}>Change these in Edit. A launch can override the limit, tags, skip tags and extra vars.</div>
      </Card>
      {children}
    </div>
  );
}

/** The template's schedules: name, cadence, time zone and next run or why there is none. */
export function SchedulesSection({
  orgName,
  schedules,
  templateEnabled,
}: {
  orgName: string;
  /** Null when the schedule read was refused. */
  schedules: AnsibleSchedule[] | null;
  templateEnabled: boolean;
}) {
  if (schedules === null) {
    return <PageEmptyState icon={CalendarClock} title="Schedules not available" description="You cannot read this organization's schedules." />;
  }
  if (schedules.length === 0) {
    return <PageEmptyState icon={CalendarClock} title="No schedules" description="Add a schedule to launch this template on a cadence." />;
  }
  return (
    <Card className="overflow-hidden p-0">
      <ul data-testid="schedules-section">
        {schedules.map((s) => {
          const on = s.status === 'enabled';
          return (
            <li key={s.id} className="flex min-h-[52px] items-center gap-2.5 border-t border-slate-200 px-[18px] py-2.5 first:border-t-0 dark:border-white/8 max-sm:flex-wrap max-sm:px-4">
              <span aria-hidden="true" className={cn('h-2 w-2 shrink-0 rounded-full', on ? 'bg-emerald-500' : 'bg-slate-400')} />
              <div className="min-w-0 flex-1">
                <Link
                  to={`/app/${orgName}/ansible/schedules/${s.id}`}
                  className={cn("font-semibold underline-offset-2 [overflow-wrap:anywhere] hover:underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center", textScale.control)}
                >
                  {s.name}
                </Link>
                <div className={cn("flex flex-wrap items-center gap-1.5 text-muted-foreground", textScale.meta)}>
                  <span>{describeRecurrence(s.cron)}</span>
                  <span>·</span>
                  <span>{s.timezone}</span>
                </div>
              </div>
              <span className={cn("whitespace-nowrap text-muted-foreground", textScale.meta)}>
                {!on ? 'disabled' : !templateEnabled ? 'paused with the template' : s.next_run_at ? `next ${formatWhen(s.next_run_at)}` : 'no upcoming run'}
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** The teams that may use the template and the strongest grant each holds. */
function accessRole(a: TeamAccess): string {
  if (a.write && a.execute) return 'Admin';
  if (a.write) return 'Edit';
  if (a.execute) return 'Execute';
  return 'Read';
}

export function AccessSection({ access, projectLink }: { access: TeamAccess[] | undefined; projectLink?: string }) {
  if (access === undefined) return null;
  const direction = (
    <>Manage access in the project's {projectLink
      ? <Link className="underline underline-offset-2 max-sm:inline-flex max-sm:min-h-11 max-sm:items-center" to={projectLink}>Team access</Link>
      : 'Team access'} section.</>
  );
  if (access.length === 0) {
    return <PageEmptyState icon={Users} title="No team access" description={direction} />;
  }
  return (
    <Card className="overflow-hidden p-0">
      <ul data-testid="access-section">
        {access.map((a) => (
          <li key={a.teamName} className="flex min-h-[52px] items-center gap-2.5 border-t border-slate-200 px-[18px] py-2.5 first:border-t-0 dark:border-white/8 max-sm:px-4">
            <div className="min-w-0 flex-1">
              <div className={cn("font-semibold [overflow-wrap:anywhere]", textScale.control)}>{a.teamName}</div>
              <div className={cn("text-muted-foreground", textScale.meta)}>team</div>
            </div>
            <span className={cn(pillBase, pillPlain)}>{accessRole(a)}</span>
          </li>
        ))}
      </ul>
      <div className={foot}>{direction}</div>
    </Card>
  );
}
