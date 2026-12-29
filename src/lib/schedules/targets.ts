// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// What each schedule runs, by name and link (the Schedules spec, Pages): the job template, the
// inventory source and its inventory, the playbook, the workflow or the VCS inventory. The target
// pages own their facts; the schedule pages only name and link them.

import { useQueries, useQuery } from '@tanstack/react-query';
import {
  ansibleInventoriesApi,
  ansibleInventorySourcesApi,
  ansibleJobTemplatesApi,
  ansiblePlaybooksApi,
  ansibleWorkflowsApi,
  type AnsibleSchedule,
  type ScheduleRunKind,
  type ScheduleType,
} from '@/api/ansible';
import { hasLaunchPrompts, launchPromptsOf, type TemplateLaunchPrompts } from '@/components/ansible/launch-prompts';
import { fetchAllPages } from '@/lib/pagination';
import {
  getAnsibleInventoryFromJsonApi,
  getAnsibleInventorySourceFromJsonApi,
  getAnsibleJobTemplateFromJsonApi,
  getAnsiblePlaybookFromJsonApi,
} from '@/utils/ansible-jsonapi';

export interface ScheduleTarget {
  /** The target's name; for an inventory source "<inventory> / <source>". */
  name: string;
  /** The page that owns the target. */
  href?: string;
  /** Whether the target is switched off (a disabled template or source): the schedule starts nothing. */
  disabled: boolean;
  /** The target no longer exists. */
  missing: boolean;
}

/** How each type is named in the pages. */
export const SCHEDULE_TYPE_LABEL: Record<ScheduleType, string> = {
  job_template: 'Job template',
  inventory_source: 'Inventory source sync',
  playbook_sync: 'Playbook sync',
  workflow: 'Workflow',
  inventory_sync: 'VCS inventory sync',
};

/** The id of the thing a schedule runs. */
export function targetIdOf(schedule: AnsibleSchedule): string | undefined {
  switch (schedule.type) {
    case 'job_template':
      return schedule.job_template_id;
    case 'inventory_source':
      return schedule.inventory_source_id;
    case 'playbook_sync':
      return schedule.playbook_id;
    case 'workflow':
      return schedule.workflow_id;
    case 'inventory_sync':
      return schedule.inventory_id;
  }
}

export interface TargetCatalogue {
  /** prompts is unset when the API does not report launch prompts; such an API takes every launch value (#1118). */
  templates: { id: string; name: string; enabled: boolean; prompts?: TemplateLaunchPrompts }[];
  playbooks: { id: string; name: string }[];
  workflows: { id: string; name: string }[];
  /** syncSchedulable is unset when the API does not report it; such an API offers every VCS inventory (#1333). */
  inventories: { id: string; name: string; type: string; syncSchedulable?: boolean }[];
}

/** The organization's possible targets, for naming schedules and for the editor's pickers. */
export function useTargetCatalogue(orgName: string) {
  return useQuery({
    queryKey: ['schedule-targets', orgName],
    enabled: !!orgName,
    staleTime: 60_000,
    queryFn: async (): Promise<TargetCatalogue> => {
      const [templates, playbooks, workflows, inventories] = await Promise.all([
        fetchAllPages((page, pageSize) => ansibleJobTemplatesApi.listByOrganization(orgName, { page, pageSize })),
        fetchAllPages((page, pageSize) => ansiblePlaybooksApi.listByOrganization(orgName, { page, pageSize })),
        fetchAllPages((page, pageSize) => ansibleWorkflowsApi.list(orgName, { page, pageSize })),
        fetchAllPages((page, pageSize) => ansibleInventoriesApi.list(orgName, { page, pageSize })),
      ]);
      return {
        templates: templates.items.map(getAnsibleJobTemplateFromJsonApi).map((t) => ({
          id: t.id, name: t.name, enabled: t.enabled !== false, prompts: hasLaunchPrompts(t) ? launchPromptsOf(t) : undefined,
        })),
        playbooks: playbooks.items.map(getAnsiblePlaybookFromJsonApi).map((p) => ({ id: p.id, name: p.name })),
        workflows: workflows.items.map((w) => ({ id: w.id, name: typeof w.attributes?.name === 'string' ? w.attributes.name : '' })),
        inventories: inventories.items.map(getAnsibleInventoryFromJsonApi).map((i) => ({ id: i.id, name: i.name, type: i.type, syncSchedulable: i.sync_schedulable })),
      };
    },
  });
}

/** The inventory sources the schedules name, one read each; there is no organization-wide list. */
function useScheduleSources(schedules: AnsibleSchedule[]) {
  const ids = [...new Set(schedules.filter((s) => s.type === 'inventory_source' && s.inventory_source_id).map((s) => s.inventory_source_id!))];
  return useQueries({
    queries: ids.map((id) => ({
      queryKey: ['inventory-source', id],
      staleTime: 60_000,
      queryFn: async () => getAnsibleInventorySourceFromJsonApi((await ansibleInventorySourcesApi.get(id)).data),
    })),
  });
}

/** The page of one run of a workflow: its run history, opened on that run. */
export function workflowRunHref(orgName: string, workflowId: string, runId: string): string {
  return `/app/${orgName}/ansible/workflows?workflow=${workflowId}&run=${runId}`;
}

/**
 * The page of a run a schedule started: the job's output or the workflow's run. Undefined for a sync,
 * whose target's own page lists it, and for a run of a deleted workflow.
 */
export function scheduleRunHref(orgName: string, schedule: AnsibleSchedule, run: { kind: ScheduleRunKind; id: string }): string | undefined {
  if (run.kind === 'job') return `/app/${orgName}/ansible/jobs/${run.id}`;
  if (run.kind === 'workflow' && schedule.workflow_id) return workflowRunHref(orgName, schedule.workflow_id, run.id);
  return undefined;
}

/** Resolves each schedule's target. Unknown while loading: the name is empty and nothing is missing. */
export function useScheduleTargets(orgName: string, schedules: AnsibleSchedule[]) {
  const catalogue = useTargetCatalogue(orgName);
  const sources = useScheduleSources(schedules);
  const loaded = !!catalogue.data;
  const sourceById = new Map(sources.flatMap((q) => (q.data ? [[q.data.id, q.data] as const] : [])));

  const targetOf = (schedule: AnsibleSchedule): ScheduleTarget => {
    const c = catalogue.data;
    const id = targetIdOf(schedule);
    const base = `/app/${orgName}/ansible`;
    if (!id) return { name: '', disabled: false, missing: loaded };
    switch (schedule.type) {
      case 'job_template': {
        const t = c?.templates.find((x) => x.id === id);
        return { name: t?.name ?? '', href: `${base}/job-templates/${id}`, disabled: t ? !t.enabled : false, missing: loaded && !t };
      }
      case 'playbook_sync': {
        const p = c?.playbooks.find((x) => x.id === id);
        return { name: p?.name ?? '', href: `${base}/playbooks/${id}`, disabled: false, missing: loaded && !p };
      }
      case 'workflow': {
        const w = c?.workflows.find((x) => x.id === id);
        return { name: w?.name ?? '', href: `${base}/workflows`, disabled: false, missing: loaded && !w };
      }
      case 'inventory_sync': {
        const i = c?.inventories.find((x) => x.id === id);
        return { name: i?.name ?? '', href: `${base}/inventories/${id}`, disabled: false, missing: loaded && !i };
      }
      case 'inventory_source': {
        const s = sourceById.get(id);
        const inv = s && c?.inventories.find((x) => x.id === s.inventory_id);
        const name = s ? (inv ? `${inv.name} / ${s.name}` : s.name) : '';
        return { name, href: s ? `${base}/inventories/${s.inventory_id}` : undefined, disabled: s ? !s.enabled : false, missing: false };
      }
    }
  };

  return { targetOf, catalogue: catalogue.data, loading: catalogue.isLoading };
}
