// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// What each type of step uses, and which stored values its type or its job template does not take.

import { BadgeCheck, FileCode, HelpCircle, RefreshCw, type LucideIcon } from 'lucide-react';
import type { AnsibleJobTemplate } from '@/api/ansible';
import { hasLaunchPrompts } from '@/components/ansible/launch-prompts';
import { type Graph, type Step } from './graph';

type Setting =
  | 'templateId' | 'sourceId' | 'inventoryId' | 'credentialId' | 'variables' | 'limit' | 'tags' | 'skipTags' | 'verbosity'
  | 'approvalTimeout' | 'approvalMessage';

interface StepType {
  word: string;
  icon: LucideIcon;
  uses: readonly Setting[];
}

/** One entry for each type of step a person can build. */
export const STEP_TYPES: Record<string, StepType> = {
  job_template: {
    word: 'Job template', icon: FileCode,
    uses: ['templateId', 'inventoryId', 'credentialId', 'variables', 'limit', 'tags', 'skipTags', 'verbosity'],
  },
  inventory_sync: { word: 'Inventory sync', icon: RefreshCw, uses: ['sourceId', 'inventoryId'] },
  approval: { word: 'Approval', icon: BadgeCheck, uses: ['approvalTimeout', 'approvalMessage'] },
};

/** A type this page does not know is shown by its own word and cannot be edited. */
export const stepType = (type: string): StepType & { known: boolean } => {
  const known = Object.hasOwn(STEP_TYPES, type) ? STEP_TYPES[type] : undefined;
  return known ? { ...known, known: true } : { word: type, icon: HelpCircle, uses: [], known: false };
};

const SETTING_WORDS: Record<Setting, string> = {
  templateId: 'job template', sourceId: 'inventory source', inventoryId: 'inventory', credentialId: 'credential', variables: 'variables',
  limit: 'limit', tags: 'tags', skipTags: 'skip tags', verbosity: 'verbosity', approvalTimeout: 'time limit', approvalMessage: 'text',
};
const SETTINGS = Object.keys(SETTING_WORDS) as Setting[];

/** The change that clears a setting. */
export const cleared = (setting: Setting): Partial<Step> => {
  switch (setting) {
    case 'templateId': return { templateId: undefined, templateName: undefined };
    case 'sourceId': return { sourceId: undefined, sourceDeleted: false };
    case 'inventoryId': return { inventoryId: undefined };
    case 'credentialId': return { credentialId: undefined };
    case 'verbosity': return { verbosity: 0 };
    case 'approvalTimeout': return { approvalTimeout: 0 };
    default: return { [setting]: '' };
  }
};

/** Another type for a step: what the new one does not use is cleared, and named. */
export function changeType(step: Step, type: string): { change: Partial<Step>; cleared: string[] } {
  const unused = SETTINGS.filter((setting) => step[setting] && !stepType(type).uses.includes(setting));
  return {
    change: Object.assign({ type }, ...unused.map(cleared)) as Partial<Step>,
    cleared: unused.map((setting) => SETTING_WORDS[setting]),
  };
}

/** What is known about the template a step names. `unreadable` is one the caller may not open. */
export type TemplateState = AnsibleJobTemplate | 'unreadable' | 'loading' | undefined;

const PROMPTS = {
  variables: 'ask_variables_on_launch', limit: 'ask_limit_on_launch', tags: 'ask_tags_on_launch', skipTags: 'ask_skip_tags_on_launch',
} as const;
export type PromptedSetting = keyof typeof PROMPTS;

/** Whether the template lets a step set the value. One whose template cannot be read keeps what it has. */
export function takes(template: TemplateState, setting: PromptedSetting): boolean {
  return typeof template === 'object' && (!hasLaunchPrompts(template) || template[PROMPTS[setting]] === true);
}

export interface UnusedSetting {
  setting: Setting;
  label: string;
  /** The value, or nothing for a name this page does not look up. */
  value?: string;
  reason: string;
}

/** The stored values the step's type or template does not take, which can only be cleared. */
export function unusedSettings(step: Step, template: TemplateState): UnusedSetting[] {
  const type = stepType(step.type);
  if (!type.known) return [];
  const out: UnusedSetting[] = [];
  const add = (setting: Setting, reason: string) => {
    const value = setting === 'inventoryId' || setting === 'credentialId' || setting === 'templateId' || setting === 'sourceId' ? undefined : String(step[setting]);
    const word = SETTING_WORDS[setting];
    out.push({ setting, label: word.charAt(0).toUpperCase() + word.slice(1), value, reason });
  };
  for (const setting of SETTINGS) {
    if (step[setting] && !type.uses.includes(setting)) add(setting, `${type.word} steps do not use this.`);
  }
  if (step.type !== 'job_template' || template === undefined || template === 'loading') return out;
  const unreadable = template === 'unreadable';
  const why = (reason: string) => (unreadable ? 'You may not view this job template, so this page cannot tell whether it is used.' : reason);
  for (const setting of Object.keys(PROMPTS) as PromptedSetting[]) {
    if (step[setting] && !takes(template, setting)) add(setting, why('The job template does not ask for this.'));
  }
  if (step.inventoryId && (unreadable || step.inventoryId !== template.inventory_id)) {
    add('inventoryId', why('The job template uses another inventory, which a workflow cannot change.'));
  }
  if (step.credentialId && (unreadable || !template.credential_ids?.includes(step.credentialId))) {
    add('credentialId', why('The job template does not use this credential, and a workflow cannot add one.'));
  }
  if (step.verbosity && (unreadable || step.verbosity !== template.verbosity)) {
    add('verbosity', why('The job template has another verbosity, which a workflow cannot change.'));
  }
  return out;
}

/** The most seconds the API stores. */
const MAX_TIME_LIMIT = 2_147_483_647;

/** What has to be filled in or corrected before a save, by field. */
export function missing(graph: Graph, step: Step): Record<string, string> {
  const out: Record<string, string> = {};
  if (!stepType(step.type).known) return out;
  if (!step.name.trim()) out.identifier = 'Give the step a name.';
  else if (!step.stored && graph.steps.some((other) => other !== step && other.name === step.name)) out.identifier = 'Another step has this name.';
  if (step.type === 'job_template' && !step.templateId && !step.stored) out['job-template'] = 'Choose a job template.';
  if (step.type === 'inventory_sync' && !step.sourceId && !step.stored) out['inventory-source'] = 'Choose an inventory source.';
  if (step.approvalTimeout > MAX_TIME_LIMIT) out['approval-timeout'] = `The time limit can be at most ${MAX_TIME_LIMIT} seconds.`;
  return out;
}

/** A link that would close a circle is not offered: the step itself, and every one behind it. */
export const possibleParents = (graph: Graph, behind: Set<string>) => graph.steps.filter((step) => !behind.has(step.key));
