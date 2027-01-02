// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AlertCircle, AlertTriangle, CheckCircle2, Gauge, HelpCircle, RefreshCw, type LucideIcon } from 'lucide-react';
import { vcsConnectionsApi, type VCSConnection, type VCSConnectionHealth, type VCSPollState } from '@/api/client';
import { PageDialogContent } from '@/components/layout/Page';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Pager } from '@/components/ui/pager';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { getVcsProviderLabel, gitTrustErrors, vcsComparisonReason } from '@/lib/vcs';
import { cn } from '@/lib/utils';

interface StatusView {
  label: string;
  icon: LucideIcon;
  badge: string;
  explanation: string;
}

const good = 'bg-green-500/10 text-green-700 dark:text-green-400 border-green-500/20';
const warning = 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20';
const bad = 'bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/20';
const HEALTH_REFRESH_INTERVAL = 15_000;

const UNKNOWN: StatusView = {
  label: 'No health data yet', icon: HelpCircle, badge: 'text-muted-foreground',
  explanation: 'Stackweaver has not recorded provider health data for this connection.',
};

const STATUSES: Partial<Record<string, StatusView>> = {
  healthy: { label: 'Healthy', icon: CheckCircle2, badge: good, explanation: 'The provider answers this connection.' },
  degraded: {
    label: 'Degraded', icon: AlertTriangle, badge: warning,
    explanation: 'The last call to the provider failed, or few requests are left in its limit.',
  },
  exhausted: {
    label: 'Rate limited', icon: Gauge, badge: bad,
    explanation: 'The provider refuses more requests until its limit resets.',
  },
  failing: {
    label: 'Failing', icon: AlertCircle, badge: bad,
    explanation: 'The provider refuses the credential, or calls keep failing. Reconnect the account if the credential was refused.',
  },
};

const ERRORS: Partial<Record<string, string>> = {
  auth: 'The provider refused the credential',
  rate_limited: 'The provider refused the request because of its rate limit',
  not_found: 'The repository or branch was not found',
  server: 'The provider answered with a server error',
  network: 'The provider could not be reached',
  ...gitTrustErrors,
};

function explainError(errorClass: string): string {
  const message = ERRORS[errorClass];
  return message ? message.charAt(0).toUpperCase() + message.slice(1) : 'The call failed';
}
const showTime = (value: string) => new Date(value).toLocaleString();

/** How a connection's provider calls go, in one word. */
export function ConnectionHealthBadge({ status }: { status: string }) {
  const { label, icon: Icon, badge } = STATUSES[status] ?? UNKNOWN;
  return (
    <Badge variant="outline" className={cn('whitespace-nowrap', badge)} data-testid="connection-health">
      <Icon className="mr-1 h-3 w-3" aria-hidden="true" />
      {label}
    </Badge>
  );
}

/** The rate budget, last calls, webhooks and polls of a connection, and the branches followed through it. */
export function ConnectionHealthDialog({ connection, onClose }: { connection: VCSConnection | null; onClose: () => void }) {
  return (
    <Dialog open={!!connection} onOpenChange={(open) => { if (!open) onClose(); }}>
      <PageDialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Connection health</DialogTitle>
          <DialogDescription>
            {connection && `${getVcsProviderLabel(connection.provider)} - ${connection.account_name}`}
          </DialogDescription>
        </DialogHeader>
        {connection && (
          <div className="min-w-0 space-y-6">
            <HealthSummary connection={connection} />
            <PollStates connectionId={connection.id} />
          </div>
        )}
      </PageDialogContent>
    </Dialog>
  );
}

function LoadError({ children, onRetry, refresh = false }: { children: ReactNode; onRetry: () => void; refresh?: boolean }) {
  return (
    <div role={refresh ? 'status' : 'alert'} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/5 px-4 py-3 text-sm text-red-700 dark:text-red-400">
      <span className="flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden="true" /> {children}</span>
      <Button variant="outline" size="sm" onClick={onRetry}>
        <RefreshCw className="mr-1 h-4 w-4" aria-hidden="true" /> Retry
      </Button>
    </div>
  );
}

function HealthSummary({ connection }: { connection: VCSConnection }) {
  const { data: health, isError, refetch } = useQuery({
    queryKey: ['vcsConnectionHealth', connection.id],
    queryFn: () => vcsConnectionsApi.getHealth(connection.id),
    refetchInterval: HEALTH_REFRESH_INTERVAL,
  });
  if (isError && !health) {
    return <LoadError onRetry={() => { void refetch(); }}>Could not load the connection&apos;s health.</LoadError>;
  }
  if (!health) {
    return (
      <div className="space-y-3" aria-busy="true" aria-label="Loading the connection's health">
        <Skeleton className="h-6 w-2/3" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }
  const errorClass = health['last-error-class'];
  const errorStatus = health['last-error-status'];
  const errorAt = health['last-error-at'];
  const supportsWebhooks = connection.capabilities?.includes('webhooks') ?? false;
  return (
    <div className="space-y-5">
      {isError && (
        <LoadError refresh onRetry={() => { void refetch(); }}>Could not refresh the connection&apos;s health.</LoadError>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <ConnectionHealthBadge status={health.status} />
        <p className="text-sm text-muted-foreground">{(STATUSES[health.status] ?? UNKNOWN).explanation}</p>
      </div>
      <RateBudget health={health} />
      <dl className="grid grid-cols-1 gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
        <Fact label="Last successful call" time={health['last-success-at']} />
        <Fact label="Last webhook" time={health['last-webhook-at']} />
        <Fact label="Last poll" time={health['last-poll-at']} />
        <Fact label="Repositories polled">{health['polling-enabled'] ? health['poll-target-count'] : 'None'}</Fact>
        {errorClass && (
          <div className="sm:col-span-2">
            <Fact label="Last error">
              {explainError(errorClass)}
              {errorStatus !== null && ` (HTTP ${errorStatus})`}
              {errorAt && `, ${showTime(errorAt)}`}
            </Fact>
          </div>
        )}
      </dl>
      {!health['polling-enabled'] && (
        <p className="text-sm text-muted-foreground">
          Polling is turned off for this installation. {supportsWebhooks
            ? 'Changes arrive through webhooks only.'
            : 'Automatic change detection requires polling for this connection.'}
        </p>
      )}
    </div>
  );
}

function Fact({ label, time, children }: { label: string; time?: string | null; children?: ReactNode }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 font-medium">{children ?? (time ? showTime(time) : 'None yet')}</dd>
    </div>
  );
}

function RateBudget({ health }: { health: VCSConnectionHealth }) {
  const limit = health['rate-limit'];
  const remaining = health['rate-remaining'];
  const resetAt = health['rate-reset-at'];
  if (!limit || remaining === null) {
    return <p className="text-sm text-muted-foreground">The provider has not reported a request limit.</p>;
  }
  const share = Math.min(100, Math.max(0, (remaining / limit) * 100));
  const text = `${remaining.toLocaleString()} of ${limit.toLocaleString()}`;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm">
        <span className="font-medium">Provider requests left</span>
        <span className="tabular-nums text-muted-foreground">
          {text}{resetAt && `, resets ${showTime(resetAt)}`}
        </span>
      </div>
      <div
        role="meter"
        aria-label="Provider requests left"
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={remaining}
        aria-valuetext={text}
        className="h-2 overflow-hidden rounded-full bg-gray-200 dark:bg-white/10"
      >
        <div
          className={cn('h-full rounded-full', share > 10 ? 'bg-green-500' : share > 0 ? 'bg-amber-500' : 'bg-red-500')}
          style={{ width: `${share}%` }}
        />
      </div>
    </div>
  );
}

function PollStates({ connectionId }: { connectionId: string }) {
  const [page, setPage] = useState(1);
  const { data, isError, isSuccess, isPlaceholderData, fetchStatus, refetch } = useQuery({
    queryKey: ['vcsPollStates', connectionId, page],
    queryFn: () => vcsConnectionsApi.listPollStates(connectionId, page),
    refetchInterval: HEALTH_REFRESH_INTERVAL,
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
  // A page that shrank away can exist again. Read the selected page before using its cached total.
  if (isSuccess && !isPlaceholderData && fetchStatus === 'idle' && page > data.totalPages) {
    setPage(data.totalPages);
  }
  const hasComparison = data?.states.some(state => !!state['comparison-status']) ?? false;
  return (
    <section className="space-y-3">
      <h3 className="font-semibold">Followed branches</h3>
      {isError && data && (
        <LoadError refresh onRetry={() => { void refetch(); }}>Could not refresh the followed branches.</LoadError>
      )}
      {isError && !data ? (
        <LoadError onRetry={() => { void refetch(); }}>Could not load the followed branches.</LoadError>
      ) : !data || (isPlaceholderData && data.states.length === 0) ? (
        <div className="space-y-2" aria-busy="true" aria-label="Loading the followed branches">
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
        </div>
      ) : page === 1 && data.states.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No branch is followed yet. Link a workspace, playbook or inventory to a repository of this connection.
        </p>
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Repository</TableHead>
                <TableHead>Branch</TableHead>
                <TableHead>Commit</TableHead>
                <TableHead>Found by</TableHead>
                <TableHead>Last seen</TableHead>
                {hasComparison && <TableHead>Last comparison</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.states.map((state) => <PollStateRow key={state.id} state={state} hasComparison={hasComparison} />)}
            </TableBody>
          </Table>
          <Pager page={page} totalPages={data.totalPages} onPageChange={setPage} />
        </>
      )}
    </section>
  );
}

const FOUND_BY: Partial<Record<string, string>> = { poll: 'Poll', webhook: 'Webhook' };

function PollStateRow({ state, hasComparison }: { state: VCSPollState; hasComparison: boolean }) {
  const errorClass = state['consecutive-failures'] > 0 ? state['last-error-class'] : null;
  return (
    <TableRow>
      <TableCell>
        <span className="font-mono text-sm">{state.repository}</span>
        {errorClass && (
          <p className="mt-1 text-xs text-red-700 dark:text-red-400">
            {errorClass === 'server' ? 'The poll could not finish' : explainError(errorClass)}. Next try {showTime(state['next-poll-at'])}.
          </p>
        )}
      </TableCell>
      <TableCell className="font-mono text-sm">{state.branch}</TableCell>
      <TableCell className="font-mono text-sm" title={state.commit ?? undefined}>{state.commit?.slice(0, 7) ?? '-'}</TableCell>
      <TableCell className="text-sm">{(state['advanced-by'] && FOUND_BY[state['advanced-by']]) ?? '-'}</TableCell>
      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
        {state['observed-at'] ? showTime(state['observed-at']) : 'Not seen yet'}
      </TableCell>
      {hasComparison && <ComparisonCell state={state} />}
    </TableRow>
  );
}

function ComparisonCell({ state }: { state: VCSPollState }) {
  const status = state['comparison-status'];
  if (!status) return <TableCell className="text-sm text-muted-foreground">None yet</TableCell>;
  const result = state['comparison-result'];
  const label = status === 'pending' ? 'Comparing' : status === 'void' ? 'Branch deleted' :
    result === 'not_needed' ? 'Not needed' : result === 'unknown' ? 'Files unavailable' :
      status === 'decided' ? 'Dispatch pending' : 'Dispatched';
  const base = state['comparison-base'];
  const head = state['comparison-head'];
  const owed = state['comparison-owed'] ?? 0;
  return (
    <TableCell className="min-w-32 text-sm">
      <div className="font-medium">{label}</div>
      {(base || head) && <div className="whitespace-nowrap font-mono text-xs">
        {base && <span title={base}>{base.slice(0, 7)}</span>}
        {base && head && ' to '}
        {head && <span title={head}>{head.slice(0, 7)}</span>}
      </div>}
      {state['comparison-reason'] && status !== 'void' && <p className="text-xs text-muted-foreground">{vcsComparisonReason(state['comparison-reason'])}</p>}
      {owed > 0 && <p className="text-xs text-muted-foreground">{owed} pending {owed === 1 ? 'resource' : 'resources'}</p>}
      {state['comparison-finish-error'] && <p className="text-xs text-muted-foreground">{state['comparison-finish-error']}</p>}
    </TableCell>
  );
}
