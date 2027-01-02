// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

/**
 * What the playbook detail page says about a playbook's source and health, kept apart from the
 * markup so each case of the design's table can be tested on its own.
 *
 * Every API field the page reads beyond the base playbook, job and template resources is
 * optional: an older API leaves it `undefined`, and the page then hides what it feeds.
 */

import type { AnsibleJob, AnsibleJobTemplate, AnsiblePlaybook, AnsibleSchedule, AnsibleTemplateRun } from '@/api/ansible';
import type { CaptureContent } from '@/lib/captureContent';

/** A run outcome the page draws: a job's or a template run's status, folded to five. */
export type RunOutcome = 'running' | 'successful' | 'failed' | 'canceled' | 'pending';

export function outcomeOf(status: string): RunOutcome {
  switch (status) {
    case 'running':
      return 'running';
    case 'pending':
    case 'waiting':
      return 'pending';
    case 'successful':
      return 'successful';
    case 'failed':
    case 'error':
      return 'failed';
    default:
      return 'canceled';
  }
}

/** Fresh mode updates from Git at launch, within its cache timeout; anything else reuses the published snapshot. */
export function isFreshMode(playbook: AnsiblePlaybook): boolean {
  return playbook.source_mode === 'fresh';
}

/**
 * Whether a published snapshot exists that was captured from the playbook's current source. With
 * the API's `snapshot-current` this is exact; an older API without it is read as current whenever
 * a snapshot exists, which is the cached-mode wording without the currency case.
 */
export function hasCurrentSnapshot(playbook: AnsiblePlaybook): boolean {
  if (playbook.snapshot_current !== undefined) return playbook.snapshot_current;
  return !!playbook.cached_commit;
}

/**
 * When jobs that do not run a stored commit as it is get the latest version. The cache timeout counts only
 * while the API would reuse the snapshot: it is of the playbook's source, and the last sync succeeded. what names the sync whose age counts.
 */
export function updateAtStart(playbook: AnsiblePlaybook, what = 'this'): string {
  const timeout = isFreshMode(playbook) && hasCurrentSnapshot(playbook) && playbook.last_sync_status === 'successful' ? playbook.update_cache_timeout : 0;
  return timeout ? `update from Git at start when ${what} is older than ${timeout} second${timeout === 1 ? '' : 's'}` : 'update from Git at start';
}

export type SourceState = 'current' | 'ahead' | 'rewound' | 'diverged' | 'unknown' | 'not-applicable';

export interface SourceStatus {
  branch: string;
  snapshot_commit: string;
  head_commit: string;
  ahead_by: number;
  behind_by: number;
  state: SourceState;
  reason?: string;
  checked_at?: string;
  /** The submodules and Git LFS pointers of the published snapshot, null when there are none. */
  content?: CaptureContent | null;
  /** The published snapshot was captured from a tag with the configured branch name. */
  from_tag?: boolean;
}

export type BannerCase =
  | { kind: 'syncing' }
  | { kind: 'snapshot-missing'; detail: string }
  | { kind: 'failed-current' }
  | { kind: 'failed-no-snapshot' }
  | { kind: 'failed-fresh' }
  | { kind: 'ahead'; aheadBy: number }
  | { kind: 'history-changed' };

/** The sync banner of the design's table, or null when nothing is wrong. */
export function bannerCase(playbook: AnsiblePlaybook, syncing: boolean, source?: SourceStatus | null): BannerCase | null {
  if (syncing) return { kind: 'syncing' };
  if (playbook.last_sync_status === 'failed') {
    if (isFreshMode(playbook)) return { kind: 'failed-fresh' };
    return hasCurrentSnapshot(playbook) ? { kind: 'failed-current' } : { kind: 'failed-no-snapshot' };
  }
  if (source?.state === 'ahead') return { kind: 'ahead', aheadBy: source.ahead_by };
  if (source?.state === 'rewound' || source?.state === 'diverged') return { kind: 'history-changed' };
  return null;
}

export type RunText =
  | { kind: 'runs-this' }
  | { kind: 'synced-before-change' }
  | { kind: 'fresh' }
  | null;

/** The run text of the source card's commit line; null hides the commit line. */
export function commitRunText(playbook: AnsiblePlaybook): RunText {
  if (!playbook.cached_commit) return null;
  if (isFreshMode(playbook)) return { kind: 'fresh' };
  return hasCurrentSnapshot(playbook) ? { kind: 'runs-this' } : { kind: 'synced-before-change' };
}

/** A template's run history on the page: the API's runs, or null when the caller may not read them. */
export interface TemplateRunView {
  id: string;
  outcome: RunOutcome;
  created_at: string;
}

/**
 * A template's recent runs, newest first. With the API's `recent-runs` they are its runs (a sliced
 * launch is one run), `null` when the caller may not read the template's jobs. Without it they come
 * from the loaded jobs, one per job.
 */
export function templateRuns(
  template: AnsibleJobTemplate,
  jobs: AnsibleJob[],
): { runs: TemplateRunView[] | null; fromApi: boolean } {
  if (template.recent_runs !== undefined) {
    if (template.recent_runs === null) return { runs: null, fromApi: true };
    return { runs: template.recent_runs.map(runView), fromApi: true };
  }
  const runs = jobs
    .filter((j) => j.job_template_id === template.id)
    .sort(byNewest)
    .map((j) => ({ id: j.id, outcome: outcomeOf(j.status), created_at: j.created_at }));
  return { runs, fromApi: false };
}

function runView(run: AnsibleTemplateRun): TemplateRunView {
  return { id: run.id, outcome: outcomeOf(run.status), created_at: run.created_at };
}

function byNewest(a: { created_at: string }, b: { created_at: string }): number {
  return Date.parse(b.created_at) - Date.parse(a.created_at);
}

/** True while any template's newest run failed: the Recent jobs red icon. Dismissal never hides it. */
export function anyTemplateNewestFailed(templates: AnsibleJobTemplate[], jobs: AnsibleJob[]): boolean {
  return templates.some((t) => templateRuns(t, jobs).runs?.[0]?.outcome === 'failed');
}

/** The earliest upcoming run of an enabled job-template schedule of these templates. */
export function nextScheduled(
  templates: AnsibleJobTemplate[],
  schedules: AnsibleSchedule[],
): { schedule: AnsibleSchedule; template: AnsibleJobTemplate } | null {
  const byId = new Map(templates.map((t) => [t.id, t]));
  let best: { schedule: AnsibleSchedule; template: AnsibleJobTemplate } | null = null;
  for (const s of schedules) {
    if (s.status !== 'enabled' || !s.next_run_at || !s.job_template_id) continue;
    const template = byId.get(s.job_template_id);
    if (!template) continue;
    if (!best || Date.parse(s.next_run_at) < Date.parse(best.schedule.next_run_at ?? '')) best = { schedule: s, template };
  }
  return best;
}

/** The earliest upcoming run of one template, for its row in Used by. */
export function templateNextRun(template: AnsibleJobTemplate, schedules: AnsibleSchedule[]): AnsibleSchedule | null {
  return nextScheduled([template], schedules)?.schedule ?? null;
}

/** The job the Running-now tile names: a running or pending job, else the newest. */
export function headlineJob(jobs: AnsibleJob[]): { job: AnsibleJob; running: boolean } | null {
  const sorted = [...jobs].sort(byNewest);
  const running = sorted.find((j) => j.status === 'running' || j.status === 'pending');
  if (running) return { job: running, running: true };
  return sorted[0] ? { job: sorted[0], running: false } : null;
}

/** The newest failed job among the loaded jobs: the latest-failure notice. */
export function latestFailedJob(jobs: AnsibleJob[]): AnsibleJob | null {
  return [...jobs].sort(byNewest).find((j) => outcomeOf(j.status) === 'failed') ?? null;
}

export function shortSha(sha: string | undefined | null): string {
  return (sha ?? '').slice(0, 7);
}

/** Bytes as a short size: 12.4 KB. */
export function formatBytes(n: number | undefined | null): string {
  if (n === undefined || n === null) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatRelativeTime(dateString: string | undefined | null): string {
  if (!dateString) return '';
  const date = new Date(dateString);
  const diffMs = Date.now() - date.getTime();
  const future = diffMs < 0;
  const secs = Math.floor(Math.abs(diffMs) / 1000);
  const mins = Math.floor(secs / 60);
  const hours = Math.floor(mins / 60);
  const days = Math.floor(hours / 24);
  const say = (n: number, unit: string) => {
    const s = `${n} ${unit}${n === 1 ? '' : 's'}`;
    return future ? `in ${s}` : `${s} ago`;
  };
  if (secs < 60) return future ? 'in under a minute' : 'just now';
  if (mins < 60) return say(mins, 'minute');
  if (hours < 24) return say(hours, 'hour');
  if (days < 30) return say(days, 'day');
  return date.toLocaleDateString();
}

/**
 * An upcoming or past moment as the design lab writes it: "Today, 23:30", "Tomorrow, 06:00" or
 * "Tue 16 Dec, 03:00", in the browser's time zone.
 */
export function formatWhen(iso: string | undefined | null, now: Date = new Date()): string {
  if (!iso) return '';
  const at = new Date(iso);
  const time = at.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((day(at) - day(now)) / 86_400_000);
  if (diff === 0) return `Today, ${time}`;
  if (diff === 1) return `Tomorrow, ${time}`;
  const date = at.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
  return `${date}, ${time}`;
}

/** A calendar date as the lab writes it: "14 Sep 2026". */
export function formatDate(iso: string | undefined | null): string {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatDuration(startedAt?: string, finishedAt?: string): string {
  if (!startedAt) return '';
  const end = finishedAt ? Date.parse(finishedAt) : Date.now();
  const seconds = Math.max(0, Math.floor((end - Date.parse(startedAt)) / 1000));
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (hours > 0) return `${hours}h ${minutes % 60}m`;
  if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
  return `${seconds}s`;
}
