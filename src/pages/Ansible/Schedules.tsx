// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

/**
 * The Schedules list, as the Schedules lab draws it (docs/internal/design/prototypes/schedules-lab,
 * decision record docs/internal/design/schedules-decisions.md): each row reads as a sentence, with
 * its target, its recurrence in words and zone, today's runs on a lane, the next run in local time,
 * the last status and an enable switch. Run times come from the scheduler (upcoming runs); every
 * API addition is detected at runtime, so the page works against an API without it.
 */

import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CalendarClock, CheckCircle2, Clock, Copy, MoreHorizontal, Pencil, Play, Plus, Sun, Trash2, X } from 'lucide-react';
import { toast } from '@/lib/toast';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useAuth } from '@/contexts/AuthContext';
import { usePermissions } from '@/hooks/usePermissions';
import { ansibleSchedulesApi, type AnsibleSchedule, type ScheduleFailure, type ScheduleType } from '@/api/ansible';
import { getAnsibleScheduleFromJsonApi } from '@/utils/ansible-jsonapi';
import { fetchAllPages } from '@/lib/pagination';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { SearchField } from '@/components/ui/search-field';
import { Switch } from '@/components/ui/switch';
import { ToggleChips } from '@/components/ui/toggle-chips';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { RunPill } from '@/components/ansible/playbook-detail/RunStatus';
import { pillBase, pillTone } from '@/components/ansible/playbook-detail/pillStyle';
import { th as labTh, td as labTd } from '@/components/ansible/playbook-detail/tableStyle';
import { useFailureDismissal } from '@/components/ansible/playbook-detail/failureDismissal';
import { ScheduleLane } from '@/components/ansible/schedules/ScheduleLane';
import { FailureActions, LastStatus, NextRun, TargetLine, ZoneChip } from '@/components/ansible/schedules/ScheduleBits';
import { areRunsWithheld, isLaunchRefused, latestFailureOf, MISSING_RUN_TEXT, missingRunOf, nextRunOf, recentRunTotal, scheduleRefreshInterval } from '@/lib/schedules/status';
import { useNow } from '@/hooks/useNow';
import { describeRecurrence } from '@/lib/schedules/recurrence';
import { invalidateScheduleQueries } from '@/lib/schedules/queries';
import { fetchSchedulesUpcoming, hasRecentRuns, scheduleListCapabilities, type ClockChange, type Upcoming } from '@/lib/schedules/api';
import { scheduleRunHref, useScheduleTargets } from '@/lib/schedules/targets';
import { clockChangeDay, clockChangeSentence, distance, longDay, showClock, zonedParts } from '@/lib/schedules/time';
import { textScale } from '@/lib/controlStyles';
import { cn } from '@/lib/utils';
import { countNoun } from '@/pages/Ansible/run-viewer/status';

type TypeChip = 'all' | 'job_template' | 'inventory' | 'playbook_sync' | 'workflow';

const CHIP_TYPES: Record<Exclude<TypeChip, 'all'>, ScheduleType[]> = {
  job_template: ['job_template'],
  inventory: ['inventory_source', 'inventory_sync'],
  playbook_sync: ['playbook_sync'],
  workflow: ['workflow'],
};

const tileKey = cn('flex items-center gap-1.5 font-semibold text-muted-foreground', textScale.meta);
const tileValue = cn('flex flex-wrap items-center gap-[7px] font-[650]', textScale.value);
const tileSub = cn('text-muted-foreground', textScale.meta);

// The lab's table, with this branch's type scale; below xl each row stacks as the lab's phone grid,
// so no width hides a column: name with the switch and menu, the recurrence, next and last side by side, then the lane.
const thCls = cn(labTh, 'px-2', textScale.meta);
const tdCls = cn(labTd, 'px-2 max-xl:p-0 max-xl:first:pl-0 max-xl:last:pr-0', textScale.control);
const rowCls = cn(
  'max-xl:grid max-xl:grid-cols-[minmax(0,1fr)_auto_auto] max-xl:gap-x-1 max-xl:gap-y-1 max-xl:px-3.5 max-xl:py-2.5',
  "max-xl:[grid-template-areas:'name_sw_act'_'rec_rec_rec'_'next_last_last'_'lane_lane_lane']",
  // On a phone the name has the card's full width, and the next run and last status half of it each.
  'max-sm:grid-cols-[calc(50%-0.25rem)_minmax(0,1fr)_auto_auto] max-sm:gap-y-2',
  "max-sm:[grid-template-areas:'name_name_name_name'_'rec_rec_sw_act'_'next_last_last_last'_'lane_lane_lane_lane']",
);

function typeChipFrom(requested: string | null): TypeChip {
  return requested !== null && Object.hasOwn(CHIP_TYPES, requested) ? (requested as TypeChip) : 'all';
}

export default function Schedules() {
  const { orgName } = useParams<{ orgName: string }>();
  const { currentOrg } = useOrganization();
  const selectedOrg = orgName || currentOrg?.name || '';
  const navigate = useNavigate();
  const { session } = useAuth();
  const { canManageAnsible } = usePermissions(selectedOrg);

  const list = useQuery({
    queryKey: ['schedules', selectedOrg],
    enabled: !!selectedOrg,
    queryFn: async () => {
      let meta: Record<string, unknown> | undefined;
      const res = await fetchAllPages(
        (page, pageSize) => ansibleSchedulesApi.list(selectedOrg, { page, pageSize }),
        (m) => { meta ??= m as Record<string, unknown> | undefined; },
      );
      return { schedules: res.items.map(getAnsibleScheduleFromJsonApi), capabilities: scheduleListCapabilities(meta) };
    },
    refetchInterval: (query) => scheduleRefreshInterval(query.state.data?.schedules ?? []),
  });
  const schedules = useMemo(() => list.data?.schedules ?? [], [list.data]);
  const { targetOf } = useScheduleTargets(selectedOrg, schedules);

  // The scheduler's runs for the rest of today, for the enabled schedules, 100 per request.
  const enabledIds = schedules.filter((s) => s.status === 'enabled').map((s) => s.id).sort();
  const upcomingQuery = useQuery({
    queryKey: ['schedules-upcoming', selectedOrg, enabledIds],
    enabled: enabledIds.length > 0,
    queryFn: () => fetchSchedulesUpcoming(selectedOrg, enabledIds, undefined),
    refetchInterval: 60_000,
  });
  const upcoming: Record<string, Upcoming> | null | undefined = upcomingQuery.data;

  // Search, type and Enabled only live in the URL (`?q=web&type=job_template&enabled=true`), so a
  // link or a reload keeps them.
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get('q') ?? '';
  const [search, setSearchText] = useState(query);
  // Another link to this page changes the address while the page stays. What is typed can only differ
  // from its own address by the spaces around it.
  const [shownQuery, setShownQuery] = useState(query);
  if (query !== shownQuery) {
    setShownQuery(query);
    if (query !== search.trim()) setSearchText(query);
  }
  const typeChip = typeChipFrom(searchParams.get('type'));
  const enabledOnly = searchParams.get('enabled') === 'true';
  const setUrlFilters = (filters: Record<string, string>) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      for (const [name, value] of Object.entries(filters)) {
        if (value) next.set(name, value);
        else next.delete(name);
      }
      return next;
    }, { replace: true });
  };
  const setSearch = (text: string) => {
    setSearchText(text);
    setUrlFilters({ q: text.trim() });
  };
  const setTypeChip = (chip: TypeChip) => { setUrlFilters({ type: chip === 'all' ? '' : chip }); };
  const setEnabledOnly = (on: boolean) => { setUrlFilters({ enabled: on ? 'true' : '' }); };
  const clearFilters = () => {
    setSearchText('');
    setUrlFilters({ q: '', type: '', enabled: '' });
  };
  const [pendingDelete, setPendingDelete] = useState<AnsibleSchedule | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [busyIds, setBusyIds] = useState<string[]>([]);
  const [dismissed, dismiss] = useFailureDismissal(session?.user.id ?? 'anonymous', `schedules:${selectedOrg}`);

  const queryClient = useQueryClient();
  const refresh = (id: string) => { invalidateScheduleQueries(queryClient, selectedOrg, id); };

  const toggle = async (s: AnsibleSchedule) => {
    if (busyIds.includes(s.id)) return;
    setBusyIds((ids) => [...ids, s.id]);
    try {
      await (s.status === 'enabled' ? ansibleSchedulesApi.disable(s.id) : ansibleSchedulesApi.enable(s.id));
      toast.success(s.status === 'enabled' ? `${s.name} disabled` : `${s.name} enabled`);
      refresh(s.id);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to change the schedule');
    } finally {
      setBusyIds((ids) => ids.filter((id) => id !== s.id));
    }
  };

  const runNow = async (s: AnsibleSchedule) => {
    if (busyIds.includes(s.id)) return;
    setBusyIds((ids) => [...ids, s.id]);
    try {
      const ran = getAnsibleScheduleFromJsonApi((await ansibleSchedulesApi.runNow(s.id)).data);
      if (ran.last_run_status === 'failed') toast.error(ran.last_run_error || `${s.name} ran and failed`);
      else toast.success(`${s.name} started`);
      refresh(s.id);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to run the schedule');
      refresh(s.id); // the schedule records a refused launch as its last run
    } finally {
      setBusyIds((ids) => ids.filter((id) => id !== s.id));
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    try {
      await ansibleSchedulesApi.delete(pendingDelete.id);
      toast.success(`${pendingDelete.name} deleted`);
      refresh(pendingDelete.id);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete the schedule');
    }
  };

  const now = useNow(true, 30_000);
  // The last 24 hours leave out the schedules whose runs the API withholds, and say how many.
  const withheldCount = schedules.filter(areRunsWithheld).length;
  const servesRecent = schedules.length > withheldCount && schedules.every((s) => hasRecentRuns(s) || areRunsWithheld(s));

  // Search and type chips filter in the browser.
  const matches = (s: AnsibleSchedule) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return [s.name, s.description ?? '', targetOf(s).name, describeRecurrence(s.cron)].some((t) => t.toLowerCase().includes(q));
  };
  const inChip = (s: AnsibleSchedule, chip: TypeChip) => chip === 'all' || CHIP_TYPES[chip].includes(s.type);
  const inStatus = (s: AnsibleSchedule) => !enabledOnly || s.status === 'enabled';
  const shown = schedules.filter((s) => matches(s) && inChip(s, typeChip) && inStatus(s));
  // The type counts follow Enabled only; the Enabled only count follows the chosen type.
  const count = (chip: TypeChip) => schedules.filter((s) => inChip(s, chip) && inStatus(s)).length;
  const enabledCount = schedules.filter((s) => inChip(s, typeChip) && s.status === 'enabled').length;
  const chips: { value: TypeChip; label: string; count: number }[] = [
    { value: 'all', label: 'All', count: count('all') },
    { value: 'job_template', label: 'Job templates', count: count('job_template') },
    { value: 'inventory', label: 'Inventory syncs', count: count('inventory') },
    { value: 'playbook_sync', label: 'Playbook syncs', count: count('playbook_sync') },
    ...(count('workflow') > 0 ? [{ value: 'workflow' as const, label: 'Workflows', count: count('workflow') }] : []),
  ];

  // Tiles. Next run: the earliest next run among the enabled schedules.
  const runnable = schedules.filter((s) => s.status === 'enabled' && !targetOf(s).disabled);
  const nexts = runnable
    .map((s) => ({ s, n: nextRunOf(s, upcoming?.[s.id], now, { bounded: true }) }))
    .filter((x): x is { s: AnsibleSchedule; n: NonNullable<ReturnType<typeof nextRunOf>> } => x.n !== null)
    .sort((a, b) => Date.parse(a.n.at) - Date.parse(b.n.at));
  const soon = nexts.filter((x) => x.n.at === nexts[0]?.n.at);
  // Without one, nothing is scheduled only when each of them has ended. An answer that is not there
  // goes before one that is empty for the next 24 hours.
  const missingRuns = runnable.map((s) => missingRunOf(s, upcomingQuery, now)).filter((m) => m !== 'ended');
  const missingRun = missingRuns.find((m) => m !== 'quiet') ?? missingRuns[0];

  const totals = schedules.reduce(
    (t, s) => {
      const c = s.recent_run_counts;
      if (!c) return t;
      return {
        all: t.all + recentRunTotal(c),
        ok: t.ok + c.successful,
        failed: t.failed + c.failed,
        open: t.open + c.pending + c.running,
        running: t.running + c.running,
        canceled: t.canceled + c.canceled,
      };
    },
    { all: 0, ok: 0, failed: 0, open: 0, running: 0, canceled: 0 },
  );

  // Clock changes of the listed zones, from the scheduler's answer.
  const zoneChanges = new Map<string, ClockChange[]>();
  for (const s of schedules) {
    const u = upcoming?.[s.id];
    if (u && !zoneChanges.has(u.timezone)) zoneChanges.set(u.timezone, u.clockChanges);
  }
  // The zones of the rows shown, for the Today header and the footer.
  const zones = [...new Set(shown.map((s) => s.timezone))];
  const todayChange = [...zoneChanges.entries()]
    .map(([zone, changes]) => ({ zone, change: changes.find((c) => clockChangeDay(c) === zonedParts(now, zone).day) }))
    .find((x) => x.change);
  const nextChange = [...zoneChanges.entries()]
    .flatMap(([zone, changes]) => changes.filter((c) => Date.parse(c.at) > now).map((change) => ({ zone, change })))
    .sort((a, b) => Date.parse(a.change.at) - Date.parse(b.change.at))[0];
  const adjusted = nextChange
    ? schedules.filter((s) => upcoming?.[s.id]?.timezone === nextChange.zone && upcoming[s.id].runs.some((r) => r.adjustment)).length
    : 0;

  // The newest failure across schedules, or a refused launch when newer.
  const failure = schedules
    .flatMap((s) => {
      const out: { s: AnsibleSchedule; id: string; at: string; refused: boolean; run?: ScheduleFailure }[] = [];
      const latest = latestFailureOf(s);
      if (latest) out.push({ s, id: latest.id, at: latest.createdAt, refused: false, run: latest });
      if (isLaunchRefused(s) && s.last_run_at) out.push({ s, id: `refused-${s.id}-${s.last_run_at}`, at: s.last_run_at, refused: true });
      return out;
    })
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
  const failureHref = failure?.run && scheduleRunHref(selectedOrg, failure.s, failure.run);
  const showFailure = failure && dismissed !== failure.id;

  const createAction = canManageAnsible ? (
    <GradientButton ramp="app" onClick={() => { void navigate(`/app/${selectedOrg}/ansible/schedules/new`); }} className="w-auto px-4 py-2">
      <Plus className="mr-2 h-4 w-4" />
      New schedule
    </GradientButton>
  ) : undefined;
  const listState = list.isLoading ? 'loading' : list.isError ? 'error' : schedules.length === 0 ? 'empty' : 'ready';

  return (
    <Page>
      <PageHeader
        icon={CalendarClock}
        title="Schedules"
        subtitle="When job templates, inventory syncs and playbook syncs run. Times are shown in each schedule's own time zone."
        action={createAction}
        listState={listState}
      />

      {listState === 'loading' && (
        <div className="space-y-3" aria-busy="true" aria-label="Loading schedules">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            {[0, 1, 2].map((i) => <Skeleton key={i} className="h-[86px] rounded-xl" />)}
          </div>
          <Skeleton className="h-80 rounded-xl" />
        </div>
      )}

      {listState === 'error' && (
        <PageEmptyState
          icon={CalendarClock}
          title="Schedules could not be loaded"
          description="The list did not load. Try again."
          action={<Button variant="outline" onClick={() => { void list.refetch(); }}>Retry</Button>}
        />
      )}

      {listState === 'empty' && (
        <PageEmptyState
          icon={CalendarClock}
          title="No schedules yet"
          description="A schedule runs a job template, an inventory sync, a playbook sync or a workflow on a recurrence, in its own time zone."
          action={createAction}
        />
      )}

      {listState === 'ready' && (
        <div className="space-y-4">
          {todayChange?.change && (
            <div role="note" className="flex items-start gap-3 rounded-[14px] border border-blue-500/30 bg-blue-500/[0.07] px-3.5 py-3">
              <Sun aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" />
              <div className="min-w-0">
                <div className="font-[650]">
                  Clocks go {todayChange.change.kind === 'skipped' ? 'forward' : 'back'}{' '}
                  {Date.parse(todayChange.change.at) > now ? 'tonight' : 'today'} in {todayChange.zone}
                </div>
                <div className={cn('mt-0.5 text-slate-700 dark:text-slate-300', textScale.control)}>
                  {clockChangeSentence(todayChange.change)} Every schedule keeps its local run times.{' '}
                  {todayChange.change.kind === 'skipped'
                    ? `A run between ${showClock(todayChange.change.localFrom)} and ${showClock(todayChange.change.localTo)} starts at ${showClock(todayChange.change.localTo)} instead.`
                    : `A run between ${showClock(todayChange.change.localFrom)} and ${showClock(todayChange.change.localTo)} starts once, in the first of the two hours.`}
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3 max-sm:gap-0" data-testid="schedule-tiles">
            <Card className="flex flex-col items-start gap-1.5 px-[15px] py-[13px]">
              <span className={tileKey}><Clock aria-hidden="true" className="h-3.5 w-3.5" />Next run</span>
              {soon[0] ? (
                <>
                  <span className={tileValue}>
                    {soon[0].n.day ? `${soon[0].n.day} ` : ''}{soon[0].n.time}
                    <span className={cn('font-semibold text-muted-foreground', textScale.label)}>{soon[0].n.abbreviation}</span>
                  </span>
                  <span className={tileSub}>
                    {distance(soon[0].n.at, now)} · {soon[0].s.name}{soon.length > 1 ? ` and ${soon.length - 1} more` : ''}
                  </span>
                </>
              ) : (
                <span className={cn(tileValue, 'font-normal text-muted-foreground')}>{missingRun ? MISSING_RUN_TEXT[missingRun] : 'Nothing scheduled'}</span>
              )}
            </Card>
            {servesRecent && (
              <Card className="flex flex-col items-start gap-1.5 px-[15px] py-[13px]">
                <span className={tileKey}><CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />Last 24 hours</span>
                <span className={tileValue}>
                  {totals.all === 0 ? (
                    <span className="font-normal text-muted-foreground">No runs</span>
                  ) : totals.failed > 0 ? (
                    <RunPill outcome="failed" className="[&>svg]:h-3.5" />
                  ) : totals.ok === totals.all ? (
                    <span className={cn(pillBase, pillTone.ok)}>
                      <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />
                      All successful
                    </span>
                  ) : totals.open > 0 ? (
                    <RunPill outcome={totals.running > 0 ? 'running' : 'pending'} className="[&>svg]:h-3.5" />
                  ) : (
                    <RunPill outcome="canceled" className="[&>svg]:h-3.5" />
                  )}
                  {totals.failed > 0 ? (
                    <span className={cn('font-[550]', textScale.control)}>{totals.failed} failed</span>
                  ) : totals.ok !== totals.all && totals.open > 0 ? (
                    <span className={cn('font-[550]', textScale.control)}>{totals.open} in progress</span>
                  ) : totals.ok !== totals.all ? (
                    <span className={cn('font-[550]', textScale.control)}>{totals.canceled} canceled</span>
                  ) : null}
                </span>
                <span className={tileSub}>
                  {totals.ok} of {totals.all} {countNoun(totals.all, 'run')} successful
                  {withheldCount > 0 ? ` · Partial: ${withheldCount} schedule${withheldCount === 1 ? '' : 's'} not included` : ''}
                </span>
              </Card>
            )}
            {nextChange && (
              <Card className="flex flex-col items-start gap-1.5 px-[15px] py-[13px]">
                <span className={tileKey}><Sun aria-hidden="true" className="h-3.5 w-3.5" />Clock change</span>
                <span className={tileValue}>
                  {longDay(clockChangeDay(nextChange.change)).replace(/ \d{4}$/, '')}, {showClock(nextChange.change.localFrom)} to {showClock(nextChange.change.localTo)}
                </span>
                <span className={tileSub}>
                  {nextChange.change.abbreviationBefore} to {nextChange.change.abbreviationAfter}
                  {adjusted > 0 ? ` · ${adjusted} schedule${adjusted === 1 ? '' : 's'} with a run it moves` : ''}
                </span>
              </Card>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
            <SearchField
              aria-label="Search schedules"
              placeholder="Search schedules or targets"
              value={search}
              onChange={(e) => { setSearch(e.target.value); }}
              className="max-w-md flex-[1_1_260px]"
            />
            <ToggleChips
              aria-label="Schedule type"
              options={chips.map((c) => ({ value: c.value, label: c.label, count: c.count }))}
              value={typeChip}
              onValueChange={setTypeChip}
            />
            <ToggleChips
              multiple
              aria-label="Status"
              options={[{ value: 'enabled' as const, label: 'Enabled only', count: enabledCount }]}
              value={enabledOnly ? ['enabled'] : []}
              onValueChange={(v) => { setEnabledOnly(v.includes('enabled')); }}
            />
          </div>

          {showFailure && failure && (
            <div
              role="status"
              aria-label="Latest failure"
              data-testid="schedule-latest-failure"
              className="flex items-center gap-2.5 rounded-xl border border-red-500/30 bg-red-500/[0.06] py-2 pl-3.5 pr-2"
            >
              <X aria-hidden="true" className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
              <div className={cn('flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-0.5', textScale.control)}>
                <span className="font-[650]">
                  {failure.refused ? 'Launch refused' : 'Latest failure'}{' '}
                  <Link to={`/app/${selectedOrg}/ansible/schedules/${failure.s.id}`} className="hover:underline underline-offset-2">{failure.s.name}</Link>
                </span>
                <span className="text-muted-foreground">
                  {failure.run && failureHref ? (
                    <>{failure.run.kind === 'job' ? 'job' : 'run'} <Link to={failureHref} className={cn('font-mono hover:underline', textScale.mono)}>{failure.id.slice(0, 12)}</Link> · </>
                  ) : null}
                  {distance(failure.at, now)}
                </span>
                {failure.refused && failure.s.last_run_error && <span className="text-slate-700 dark:text-slate-300">{failure.s.last_run_error}</span>}
              </div>
              <FailureActions failure={failure.run} href={failureHref} onDismiss={() => { dismiss(failure.id); }} />
            </div>
          )}

          <Card className="overflow-x-auto p-0">
            {shown.length === 0 ? (
              <PageEmptyState
                icon={CalendarClock}
                title="No schedules match"
                description="Clear the search, choose another type or show disabled schedules too."
                filtered
                onClearFilters={clearFilters}
              />
            ) : (
              <Table>
                <TableHeader className="max-xl:hidden">
                  <TableRow>
                    <TableHead className={thCls}>Schedule and target</TableHead>
                    <TableHead className={thCls}>Runs</TableHead>
                    <TableHead className={thCls}>Today{zones.length === 1 ? `, ${zones[0]}` : ''}</TableHead>
                    <TableHead className={thCls}>Next</TableHead>
                    <TableHead className={thCls}>Last status</TableHead>
                    <TableHead className={thCls}>Enabled</TableHead>
                    <TableHead className={thCls}><span className="sr-only">Actions</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.map((s) => {
                    const target = targetOf(s);
                    const u = upcoming?.[s.id];
                    const off = s.status === 'disabled' || target.disabled;
                    return (
                      <TableRow key={s.id} data-disabled={s.status === 'disabled' || undefined} className={cn(rowCls, s.status === 'disabled' && '[&>td]:opacity-55')}>
                        <TableCell className={cn(tdCls, 'min-w-0 max-xl:[grid-area:name]')}>
                          {/* A bounded column: long names truncate, and the full text stays in the title and the link's name. */}
                          <div className="max-w-[12rem] 2xl:max-w-[15rem] max-xl:max-w-none">
                            <Link to={`/app/${selectedOrg}/ansible/schedules/${s.id}`} title={s.name} className={cn('block truncate font-semibold hover:underline underline-offset-2 max-sm:flex max-sm:min-h-11 max-sm:items-center', textScale.control)}>
                              <span className="max-sm:truncate">{s.name}</span>
                            </Link>
                            <TargetLine type={s.type} target={target} className="flex max-w-full" />
                          </div>
                        </TableCell>
                        <TableCell className={cn(tdCls, 'max-xl:[grid-area:rec]')}>
                          <span className="block max-w-[12rem] min-[1400px]:max-w-[18.5rem] max-xl:max-w-none">{describeRecurrence(s.cron)}</span>
                          <div className="mt-[3px]"><ZoneChip timezone={s.timezone} /></div>
                        </TableCell>
                        <TableCell className={cn(tdCls, 'w-[140px] min-w-[140px] max-xl:w-auto max-xl:pt-1.5 max-xl:[grid-area:lane]')}>
                          <ScheduleLane
                            name={s.name}
                            timezone={s.timezone}
                            recentRuns={s.recent_runs}
                            upcoming={u}
                            off={off}
                            truncated={s.recent_runs_truncated ? 'recent' : u?.truncated ? 'upcoming' : null}
                            now={now}
                          />
                        </TableCell>
                        <TableCell className={cn(tdCls, 'max-xl:[grid-area:next]')}><NextRun schedule={s} target={target} upcoming={upcomingQuery} now={now} /></TableCell>
                        <TableCell className={cn(tdCls, 'max-xl:[grid-area:last]')}><LastStatus schedule={s} now={now} /></TableCell>
                        <TableCell className={cn(tdCls, 'max-xl:[grid-area:sw]')}>
                          <label className="inline-flex items-center gap-2 max-sm:min-h-11 max-sm:min-w-11 max-sm:justify-center">
                            <Switch
                              checked={s.status === 'enabled'}
                              disabled={!canManageAnsible || busyIds.includes(s.id)}
                              onCheckedChange={() => { void toggle(s); }}
                              aria-label={`${s.status === 'enabled' ? 'Disable' : 'Enable'} ${s.name}`}
                            />
                            <span className={cn('text-muted-foreground sr-only 2xl:not-sr-only', textScale.bodySm)}>{s.status === 'enabled' ? 'Enabled' : 'Disabled'}</span>
                          </label>
                        </TableCell>
                        <TableCell className={cn(tdCls, 'text-right max-xl:[grid-area:act]')}>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon" aria-label={`Actions for ${s.name}`}>
                                <MoreHorizontal className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem disabled={!canManageAnsible || off || busyIds.includes(s.id)} onClick={() => { void runNow(s); }}>
                                <Play className="mr-2 h-4 w-4" />Run now
                              </DropdownMenuItem>
                              <DropdownMenuItem disabled={!canManageAnsible} onClick={() => { void navigate(`/app/${selectedOrg}/ansible/schedules/${s.id}/edit`); }}>
                                <Pencil className="mr-2 h-4 w-4" />Edit
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                // An older API returns a workflow schedule without its workflow, so a copy would have no target.
                                disabled={!canManageAnsible || (s.type === 'workflow' && !s.workflow_id)}
                                onClick={() => { void navigate(`/app/${selectedOrg}/ansible/schedules/new?duplicate=${s.id}`); }}
                              >
                                <Copy className="mr-2 h-4 w-4" />Duplicate
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                disabled={!canManageAnsible}
                                className="text-red-600 dark:text-red-400"
                                onClick={() => { setPendingDelete(s); setConfirmingDelete(true); }}
                              >
                                <Trash2 className="mr-2 h-4 w-4" />Delete
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
            <div className={cn('border-t border-slate-200 px-[18px] py-2.5 text-muted-foreground dark:border-white/10', textScale.meta)}>
              {shown.length} schedule{shown.length === 1 ? '' : 's'}
              {zones.length === 1 ? ` · all in ${zones[0]}` : ` · ${zones.length} time zones`}
            </div>
          </Card>
        </div>
      )}

      <ConfirmDialog
        open={confirmingDelete}
        onOpenChange={setConfirmingDelete}
        title={`Delete schedule "${pendingDelete?.name ?? ''}"?`}
        description={`"${pendingDelete?.name ?? ''}" will be removed and will no longer run. This action cannot be undone.`}
        confirmLabel="Delete schedule"
        variant="destructive"
        onConfirm={confirmDelete}
      />
    </Page>
  );
}
