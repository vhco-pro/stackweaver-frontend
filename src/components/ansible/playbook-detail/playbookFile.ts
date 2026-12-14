// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/**
 * What the playbook page reads from the playbook file itself: its plays for the Outline, and the
 * variables its plays declare for the Variables section. Parsing happens in the browser; a file that
 * does not parse as a list of plays yields no plays and no variables.
 */

import { parse } from 'yaml';
import type { AnsibleJobTemplate } from '@/api/ansible';

export interface PlayOutline {
  name: string;
  hosts: string;
  become: boolean;
  serial?: string;
  roles: string[];
  taskCount: number;
}

export interface PlaybookVariable {
  key: string;
  /** The default the file gives, or null for a prompted variable without one. */
  defaultValue: string | null;
  prompted: boolean;
  /** Templates whose extra vars set the key. */
  setBy: AnsibleJobTemplate[];
}

type Play = Record<string, unknown>;

function plays(content: string): Play[] {
  let doc: unknown;
  try {
    doc = parse(content);
  } catch {
    return [];
  }
  if (!Array.isArray(doc)) return [];
  return doc.filter((p): p is Play => typeof p === 'object' && p !== null && !Array.isArray(p) && !('import_playbook' in p));
}

function text(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** The plays of a playbook file, in order. */
export function playOutline(content: string): PlayOutline[] {
  return plays(content).map((p, i) => ({
    name: text(p.name) || `Play ${i + 1}`,
    hosts: Array.isArray(p.hosts) ? p.hosts.map(text).join(', ') : text(p.hosts),
    become: p.become === true || p.become === 'yes' || p.become === 'true',
    serial: p.serial === undefined ? undefined : text(p.serial),
    roles: list(p.roles).map((r) => (typeof r === 'object' && r !== null ? text((r as Play).role ?? (r as Play).name) : text(r))),
    taskCount: list(p.pre_tasks).length + list(p.tasks).length + list(p.post_tasks).length,
  }));
}

/**
 * The variables the file's plays declare in `vars` and `vars_prompt`, with their defaults and the
 * templates whose extra vars set each. A key declared twice keeps its first declaration.
 */
export function playbookVariables(content: string, templates: AnsibleJobTemplate[]): PlaybookVariable[] {
  const out = new Map<string, PlaybookVariable>();
  const setters = (key: string) => templates.filter((t) => t.extra_vars !== undefined && Object.hasOwn(t.extra_vars, key));
  for (const play of plays(content)) {
    const vars = play.vars;
    if (typeof vars === 'object' && vars !== null && !Array.isArray(vars)) {
      for (const [key, value] of Object.entries(vars)) {
        if (!out.has(key)) out.set(key, { key, defaultValue: text(value), prompted: false, setBy: setters(key) });
      }
    }
    for (const entry of list(play.vars_prompt)) {
      if (typeof entry !== 'object' || entry === null) continue;
      const key = text((entry as Play).name);
      if (!key || out.has(key)) continue;
      const def = (entry as Play).default;
      out.set(key, { key, defaultValue: def === undefined ? null : text(def), prompted: true, setBy: setters(key) });
    }
  }
  return [...out.values()];
}

/**
 * Prompted variables without a default that some template does not set, with those templates: a
 * job of such a template stops at the prompt.
 */
export function missingPrompts(variables: PlaybookVariable[], templates: AnsibleJobTemplate[]): { variable: PlaybookVariable; templates: AnsibleJobTemplate[] }[] {
  return variables
    .filter((v) => v.prompted && v.defaultValue === null)
    .map((variable) => ({ variable, templates: templates.filter((t) => !variable.setBy.includes(t)) }))
    .filter((m) => m.templates.length > 0);
}
