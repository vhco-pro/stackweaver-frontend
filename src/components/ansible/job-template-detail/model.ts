// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/** What the job template page derives from its reads (#1312). */

import type { AnsibleJob, AnsibleJobTemplate, AnsiblePlaybook, AnsibleSchedule, AnsibleTemplateRun } from '@/api/ansible';
import type { SettingLevel } from '@/api/runPlacement';
import { hasCurrentSnapshot, isFreshMode, outcomeOf } from '@/components/ansible/playbook-detail/model';

/** What a launch runs from the playbook: the synced commit, or a fresh capture of the branch. */
export function launchRuns(playbook: AnsiblePlaybook): { kind: 'commit'; commit: string } | { kind: 'capture' } {
  if (!isFreshMode(playbook) && hasCurrentSnapshot(playbook) && playbook.cached_commit) {
    return { kind: 'commit', commit: playbook.cached_commit };
  }
  return { kind: 'capture' };
}

export type TemplateBannerCase =
  | { kind: 'disabled' }
  | { kind: 'sync-failed-current'; commit: string }
  | { kind: 'sync-failed-no-snapshot' }
  | { kind: 'sync-failed-fresh' };

/** The banner, shown only for a disabled template or a playbook whose last sync failed. */
export function templateBanner(template: AnsibleJobTemplate, playbook: AnsiblePlaybook | null): TemplateBannerCase | null {
  if (!template.enabled) return { kind: 'disabled' };
  if (playbook?.last_sync_status !== 'failed') return null;
  if (isFreshMode(playbook)) return { kind: 'sync-failed-fresh' };
  const runs = launchRuns(playbook);
  return runs.kind === 'commit' ? { kind: 'sync-failed-current', commit: runs.commit } : { kind: 'sync-failed-no-snapshot' };
}

/** "from the project" or "from the organization" for an inherited setting; null when the template sets it. */
export function inheritedFrom(level: SettingLevel | null | undefined): string | null {
  switch (level) {
    case 'project':
      return 'from the project';
    case 'organization':
      return 'from the organization';
    case 'deployment':
      return 'platform default';
    default:
      return null;
  }
}

/** A timeout in seconds as the lab writes it: "1h", "1h 30m", "45m", or "No timeout" for 0. */
export function formatTimeout(seconds: number | undefined | null): string {
  if (!seconds) return 'No timeout';
  const minutes = Math.round(seconds / 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  return `${m}m`;
}

export type NextRun =
  | { kind: 'next'; schedule: AnsibleSchedule }
  | { kind: 'template-disabled' }
  | { kind: 'not-scheduled' }
  | { kind: 'not-available' };

/**
 * The Next scheduled tile: the earliest next run among the template's enabled schedules, read from
 * every page. An API that ignores the filter returns other templates' rows too, so they are dropped.
 */
export function nextRun(template: AnsibleJobTemplate, schedules: AnsibleSchedule[] | null): NextRun {
  if (schedules === null) return { kind: 'not-available' };
  if (!template.enabled) return { kind: 'template-disabled' };
  let best: AnsibleSchedule | null = null;
  for (const s of schedules) {
    if (s.job_template_id !== template.id || s.status !== 'enabled' || !s.next_run_at) continue;
    if (Date.parse(s.next_run_at) <= Date.now()) continue;
    if (!best || Date.parse(s.next_run_at) < Date.parse(best.next_run_at ?? '')) best = s;
  }
  return best ? { kind: 'next', schedule: best } : { kind: 'not-scheduled' };
}

/** The template's runs, newest first; null when the caller may not read its jobs. */
export function templateRuns(template: AnsibleJobTemplate): AnsibleTemplateRun[] | null {
  if (template.recent_runs === null) return null;
  return template.recent_runs ?? [];
}

/** Whether the newest run failed: the Recent jobs tab's red icon. A failed slice fails its run. */
export function newestRunFailed(runs: AnsibleTemplateRun[] | null): boolean {
  return !!runs?.[0] && outcomeOf(runs[0].status) === 'failed';
}

/** The ten newest jobs, newest first. */
export function newestJobs(jobs: AnsibleJob[], n = 10): AnsibleJob[] {
  return [...jobs].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, n);
}

/** A verbosity level as the lab writes it: "0", "1 (-v)", "3 (-vvv)". */
export function verbosityText(level: number | undefined | null): string {
  const n = level ?? 0;
  return n > 0 ? `${n} (-${'v'.repeat(n)})` : '0';
}
