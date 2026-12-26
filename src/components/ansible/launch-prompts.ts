// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import type { AnsibleJobTemplate } from '@/api/ansible';

/** Which of its launch values a job template prompts for (#1118). */
export interface TemplateLaunchPrompts {
  ask_variables_on_launch: boolean;
  ask_limit_on_launch: boolean;
  ask_tags_on_launch: boolean;
  ask_skip_tags_on_launch: boolean;
}

/** A new template prompts for nothing. */
export const NO_LAUNCH_PROMPTS: TemplateLaunchPrompts = {
  ask_variables_on_launch: false,
  ask_limit_on_launch: false,
  ask_tags_on_launch: false,
  ask_skip_tags_on_launch: false,
};

/** The element id of the sentence that says what a prompt that is off means, in the dialog with this id prefix. */
export const launchPromptHintId = (idPrefix: string) => `${idPrefix}_launch_prompts_hint`;

/** What the job template list's `meta.supports` names when the API has the prompts. */
const LAUNCH_PROMPTS_SUPPORT = 'launch-prompts';

/**
 * Whether the API that answered a job template list has the prompts. The list says so itself, so it
 * holds for an organization without a template. An earlier API sends no `supports`.
 */
export function listSupportsLaunchPrompts(meta: { supports?: string[] } | undefined): boolean {
  return meta?.supports?.includes(LAUNCH_PROMPTS_SUPPORT) ?? false;
}

/** Whether the API that answered the template has the prompts. An earlier one takes every value on a launch. */
export function hasLaunchPrompts(template: AnsibleJobTemplate): boolean {
  return template.ask_variables_on_launch !== undefined;
}

/** The template's prompts, off for each one its read does not carry. */
export function launchPromptsOf(template: AnsibleJobTemplate): TemplateLaunchPrompts {
  return {
    ask_variables_on_launch: template.ask_variables_on_launch ?? false,
    ask_limit_on_launch: template.ask_limit_on_launch ?? false,
    ask_tags_on_launch: template.ask_tags_on_launch ?? false,
    ask_skip_tags_on_launch: template.ask_skip_tags_on_launch ?? false,
  };
}

/**
 * Whether a launch from the template list asks for values first: the template prompts for any of
 * them, job type and diff mode included. Against an API without the prompts it launches at once.
 */
export function promptsOnLaunch(template: AnsibleJobTemplate): boolean {
  return hasLaunchPrompts(template)
    && (Object.values(launchPromptsOf(template)).some(Boolean)
      || !!template.ask_job_type_on_launch
      || !!template.ask_diff_mode_on_launch);
}

/**
 * Reads the extra variables a dialog holds as text. Empty text is no variables. Throws an error
 * whose message the dialog shows when the text is not a JSON object.
 */
export function parseExtraVars(text: string): Record<string, unknown> | undefined {
  if (!text.trim()) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw new Error('Invalid JSON in extra variables');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Extra variables must be a JSON object');
  }
  return parsed as Record<string, unknown>;
}

/**
 * The variables a launch changes: those of `edited` that differ from `own`, or undefined for none.
 * The API merges what a launch sends over the variables it already has, so leaving out an equal one
 * gives the same job. It also checks what a caller who may only launch sends, equal or not.
 */
export function changedExtraVars(
  own: Record<string, unknown> | undefined,
  edited: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  const changed = Object.entries(edited ?? {}).filter(([key, value]) =>
    !own || !Object.hasOwn(own, key) || JSON.stringify(own[key]) !== JSON.stringify(value));
  return changed.length ? Object.fromEntries(changed) : undefined;
}
