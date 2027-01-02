// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { AnsibleJobTemplate, PlaybookSourceMode } from '@/api/ansible';
import { ExactNumber, parseExactNumbers } from '@/utils/ansible-jsonapi';

export function launchOptionLengthError(label: string, value: string): string | undefined {
  return [...value].length > 500 ? `${label} must be at most 500 characters.` : undefined;
}

/** Which of its launch values a job template prompts for (#1118). */
export interface TemplateLaunchPrompts {
  ask_variables_on_launch: boolean;
  ask_limit_on_launch: boolean;
  ask_tags_on_launch: boolean;
  ask_skip_tags_on_launch: boolean;
  /** Undefined against an API whose launches take no playbook source, so no write sends it there. */
  ask_source_mode_on_launch?: boolean;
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

/** The element id of the sentence about the playbook source prompt, in the dialog with this id prefix. */
export const sourcePromptHintId = (idPrefix: string) => `${idPrefix}_source_prompt_hint`;

/** What the job template list's `meta.supports` names when the API has the prompts. */
const LAUNCH_PROMPTS_SUPPORT = 'launch-prompts';
const LAUNCH_SOURCE_MODE_SUPPORT = 'launch-source-mode';

/**
 * Whether the API that answered a job template list has the prompts. The list says so itself, so it
 * holds for an organization without a template. An earlier API sends no `supports`.
 */
export function listSupportsLaunchPrompts(meta: { supports?: string[] } | undefined): boolean {
  return meta?.supports?.includes(LAUNCH_PROMPTS_SUPPORT) ?? false;
}

/** Whether that API also lets a launch set the playbook source of its job (#725). */
export function listSupportsLaunchSourceMode(meta: { supports?: string[] } | undefined): boolean {
  return meta?.supports?.includes(LAUNCH_SOURCE_MODE_SUPPORT) ?? false;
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
    ask_source_mode_on_launch: template.ask_source_mode_on_launch,
  };
}

/** The playbook sources by the names the pages give them. */
export const SOURCE_MODE_NAMES: Record<PlaybookSourceMode, string> = {
  cached: 'Cached snapshot',
  fresh: 'Fresh from remote',
};

/** The launch dialog's choice of a playbook source: the playbook's own setting, or a mode for this one job. */
export type LaunchSource = 'playbook' | PlaybookSourceMode;

/**
 * What the one job of a launch runs with that choice, for a playbook with this setting of its own. The
 * inherited choice names no mode, because the playbook can change before the launch.
 */
export function launchSourceHint(choice: LaunchSource, own: PlaybookSourceMode): string {
  if (choice === 'playbook') return "This job runs with the playbook's own source setting at the time of the launch.";
  if (choice === 'cached') return "This job runs the playbook's current snapshot. Without one it updates from Git first.";
  const fresh = 'This job updates from Git first, or joins an update that is already in progress.';
  return own === 'cached'
    ? `${fresh} When the update succeeds and no newer one replaced it, it becomes the snapshot that later cached jobs run.`
    : fresh;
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
    parsed = parseExactNumbers(text);
  } catch {
    throw new Error('Invalid JSON in extra variables');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed) || parsed instanceof ExactNumber) {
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
