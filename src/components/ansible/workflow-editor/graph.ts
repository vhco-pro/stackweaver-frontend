// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The steps and links of a workflow as the page edits them: functions from one graph to the next,
// without a page. A step that did not change stays the same object.

import type { WorkflowEdgeCondition } from '@/api/ansible';
import type { JsonApiResource } from '@/utils/jsonapi';
import { shownVariables, storedVariables } from './variables';

export interface Step {
  /** The id of a stored step, or the local one of a new step. */
  key: string;
  stored: boolean;
  type: string;
  name: string;
  templateId?: string;
  /** The template's name as the API gives it, also to someone who may not open the template. */
  templateName?: string;
  sourceId?: string;
  sourceDeleted?: boolean;
  inventoryId?: string;
  credentialId?: string;
  /** A JSON object as text, empty for none. */
  variables: string;
  limit: string;
  tags: string;
  skipTags: string;
  verbosity: number;
  /** Whether every link to the step has to apply, and not just one. */
  waitsForAll: boolean;
  approvalTimeout: number;
  approvalMessage: string;
  /** What was read, for the members this page does not know. */
  raw?: Pick<JsonApiResource, 'attributes' | 'relationships'>;
}

export interface Link {
  from: string;
  to: string;
  when: WorkflowEdgeCondition;
}

export interface Graph {
  steps: Step[];
  links: Link[];
}

export interface StoredGraph {
  graph: Graph;
  /** Undefined from an API that cannot save a whole graph. */
  revision?: string;
  canUpdate: boolean;
  canLaunch: boolean;
}

const relatedId = (resource: JsonApiResource, name: string) => {
  const data = resource.relationships?.[name]?.data;
  return data && !Array.isArray(data) ? data.id : undefined;
};

function readStep(resource: JsonApiResource): Step {
  const attrs = resource.attributes ?? {};
  const text = (name: string) => (typeof attrs[name] === 'string' ? attrs[name] : '');
  const number = (name: string) => (typeof attrs[name] === 'number' ? attrs[name] : 0);
  return {
    key: resource.id,
    stored: true,
    type: text('node-type'),
    name: text('identifier'),
    templateId: relatedId(resource, 'job-template'),
    templateName: text('job-template-name') || undefined,
    sourceId: relatedId(resource, 'inventory-source'),
    sourceDeleted: attrs['inventory-source-deleted'] === true,
    inventoryId: relatedId(resource, 'inventory'),
    credentialId: relatedId(resource, 'credential'),
    variables: shownVariables(text('extra-vars')),
    limit: text('limit'),
    tags: text('tags'),
    skipTags: text('skip-tags'),
    verbosity: number('verbosity'),
    waitsForAll: attrs['all-parents-must-converge'] === true,
    approvalTimeout: number('approval-timeout'),
    approvalMessage: text('approval-message'),
    raw: { attributes: resource.attributes, relationships: resource.relationships },
  };
}

/** The steps and links of a workflow as `GET /ansible/workflows/:id` returns them. */
export function readGraph(workflow: JsonApiResource): StoredGraph {
  const attrs = workflow.attributes ?? {};
  const list = (name: string) => {
    const data = workflow.relationships?.[name]?.data;
    return Array.isArray(data) ? (data as JsonApiResource[]) : [];
  };
  const permissions = (attrs.permissions ?? {}) as Record<string, unknown>;
  const links: Link[] = [];
  for (const edge of list('edges')) {
    const link = {
      from: relatedId(edge, 'source-node') ?? '',
      to: relatedId(edge, 'target-node') ?? '',
      when: ((edge.attributes as Record<string, unknown> | undefined)?.condition || 'on_success') as WorkflowEdgeCondition,
    };
    if (!links.some((other) => sameLink(other, link))) links.push(link);
  }
  return {
    graph: { steps: list('nodes').map(readStep), links },
    revision: typeof attrs['graph-revision'] === 'string' ? attrs['graph-revision'] : undefined,
    canUpdate: permissions['can-update'] === true,
    canLaunch: permissions['can-launch'] === true,
  };
}

/** Variables nobody changed go back exactly as they were read. */
function variablesToSave(step: Step): string {
  const stored: unknown = step.raw?.attributes?.['extra-vars'];
  return typeof stored === 'string' && shownVariables(stored) === step.variables ? stored : storedVariables(step.variables);
}

/** The request that stores the graph over the version that was read. */
export function saveDocument(workflowId: string, revision: string, graph: Graph) {
  const keyOf = (key: string) => ({
    type: 'ansible-workflow-nodes',
    ...(graph.steps.find((step) => step.key === key)?.stored ? { id: key } : { lid: key }),
  });
  const named = (type: string, id?: string) => (id ? { data: { type, id } } : { data: null });
  return {
    data: {
      type: 'ansible-workflows',
      id: workflowId,
      attributes: { 'graph-revision': revision },
      relationships: {
        nodes: {
          data: graph.steps.map((step) => ({
            ...keyOf(step.key),
            attributes: {
              ...step.raw?.attributes,
              'node-type': step.type,
              identifier: step.name,
              'extra-vars': variablesToSave(step),
              limit: step.limit,
              tags: step.tags,
              'skip-tags': step.skipTags,
              // Nothing for a new step: the job template's own one.
              verbosity: step.verbosity || (step.stored ? 0 : undefined),
              'all-parents-must-converge': step.waitsForAll,
              'approval-timeout': step.approvalTimeout,
              'approval-message': step.approvalMessage,
            },
            relationships: {
              ...step.raw?.relationships,
              'job-template': named('ansible-job-templates', step.templateId),
              'inventory-source': named('inventory-sources', step.sourceId),
              inventory: named('ansible-inventories', step.inventoryId),
              credential: named('ansible-credentials', step.credentialId),
            },
          })),
        },
        edges: {
          data: graph.links.map((link) => ({
            type: 'ansible-workflow-edges',
            attributes: { condition: link.when },
            relationships: { 'source-node': { data: keyOf(link.from) }, 'target-node': { data: keyOf(link.to) } },
          })),
        },
      },
    },
  };
}

export const sameLink = (a: Link, b: Link) => a.from === b.from && a.to === b.to && a.when === b.when;
/** Links from or to a step that is not in the graph. */
export const strayLinks = ({ steps, links }: Graph) => {
  const there = new Set(steps.map((step) => step.key));
  return links.filter((link) => !there.has(link.from) || !there.has(link.to));
};
export const linksTo = (graph: Graph, key: string) => graph.links.filter((link) => link.to === key);

let made = 0;
/** A new step of a type, with nothing set. */
export function newStep(type: string, name = ''): Step {
  made += 1;
  return {
    key: `new-${made}`, stored: false, type, name, variables: '', limit: '', tags: '', skipTags: '', verbosity: 0,
    waitsForAll: false, approvalTimeout: 0, approvalMessage: '',
  };
}

/** The name, or the name with the first number that makes it the only one of the graph. */
export function freeName(graph: Graph, name: string, except?: string): string {
  const taken = new Set(graph.steps.filter((step) => step.key !== except).map((step) => step.name));
  let free = name;
  for (let n = 2; taken.has(free); n += 1) free = `${name} ${n}`;
  return free;
}

/** Adds a step, after another one when that succeeds, or at the start of the workflow. */
export function addStep(graph: Graph, step: Step, after?: string): Graph {
  return {
    steps: [...graph.steps, step],
    links: after === undefined ? graph.links : [...graph.links, { from: after, to: step.key, when: 'on_success' }],
  };
}

/** Puts a step into a link: it starts as the link said, and the step behind it follows on its success. */
export function insertStep(graph: Graph, step: Step, link: Link): Graph {
  return {
    steps: [...graph.steps, step],
    links: graph.links.flatMap((other) => (sameLink(other, link)
      ? [{ ...link, to: step.key }, { from: step.key, to: link.to, when: 'on_success' as const }]
      : [other])),
  };
}

export function changeStep(graph: Graph, key: string, change: Partial<Step>): Graph {
  return { ...graph, steps: graph.steps.map((step) => (step.key === key ? { ...step, ...change } : step)) };
}

/** Replaces the links to one step. Equal ones are kept once. */
export function setLinksTo(graph: Graph, key: string, links: Omit<Link, 'to'>[]): Graph {
  const own: Link[] = [];
  for (const { from, when } of links) if (!own.some((link) => sameLink(link, { from, to: key, when }))) own.push({ from, to: key, when });
  return { ...graph, links: [...graph.links.filter((link) => link.to !== key), ...own] };
}

/** Every step that a chain of links leads to from this one, itself included. */
export function stepsBehind(graph: Graph, key: string): Set<string> {
  const next = new Map<string, string[]>();
  for (const link of graph.links) next.set(link.from, [...(next.get(link.from) ?? []), link.to]);
  const seen = new Set([key]);
  for (const at of seen) for (const to of next.get(at) ?? []) seen.add(to);
  return seen;
}

/** Whether the step waits for both the success and the failure of one step, which never happens. */
export function neverStarts(graph: Graph, step: Step): boolean {
  if (!step.waitsForAll) return false;
  const links = linksTo(graph, step.key);
  return links.some((a) => a.when === 'on_success' && links.some((b) => b.from === a.from && b.when === 'on_failure'));
}

export interface Removal {
  graph: Graph;
  /** Links that were not there before. */
  added: Link[];
  /** Steps that would start with the workflow after this, and did not before. */
  starting: Step[];
  /** Steps whose choice between any and all cannot be kept, with the choice the result has now. */
  choices: Step[];
}

/**
 * Removes a step and links each step behind it to each one before it. The link keeps the condition the
 * removed step started under, but what followed on a failure follows on a failure again.
 */
export function removeStep(graph: Graph, key: string): Removal {
  const removed = graph.steps.find((step) => step.key === key);
  const before = linksTo(graph, key);
  const rest = graph.links.filter((link) => link.from !== key && link.to !== key);
  const added: Link[] = [];
  const starting = new Set<string>();
  const choices = new Map<string, boolean>();
  const waits = new Map<string, boolean>();
  for (const follower of new Set(graph.links.filter((link) => link.from === key).map((link) => link.to))) {
    const step = graph.steps.find((other) => other.key === follower);
    if (!step || !removed) continue;
    const others = rest.filter((link) => link.to === follower);
    for (const { when } of graph.links.filter((link) => link.from === key && link.to === follower)) {
      for (const parent of before) {
        const link: Link = { from: parent.from, to: follower, when: when === 'on_failure' ? 'on_failure' : parent.when };
        if (![...rest, ...added].some((other) => sameLink(other, link))) added.push(link);
      }
    }
    if (before.length === 0) {
      if (others.length === 0) starting.add(follower);
      continue;
    }
    if (others.length === 0) waits.set(follower, removed.waitsForAll);
    else if (before.length > 1 && removed.waitsForAll !== step.waitsForAll) choices.set(follower, true);
  }
  let steps = graph.steps.filter((step) => step.key !== key).map((step) => {
    const all = choices.get(step.key) ?? waits.get(step.key) ?? step.waitsForAll;
    return all === step.waitsForAll ? step : { ...step, waitsForAll: all };
  });
  const links = [...rest, ...added];
  // A success and a failure of one step that both have to apply never do.
  const behind = new Set(added.map((link) => link.to));
  steps = steps.map((step) => {
    if (!behind.has(step.key) || !neverStarts({ steps, links }, step)) return step;
    choices.set(step.key, false);
    return { ...step, waitsForAll: false };
  });
  return {
    graph: { steps, links },
    added,
    starting: steps.filter((step) => starting.has(step.key)),
    choices: steps.filter((step) => choices.has(step.key)),
  };
}

// One for all names: localeCompare makes a new one for each pair, which a large workflow shows.
const NAMES = new Intl.Collator(undefined, { numeric: true });

/** The steps in the order they run, and by name where that leaves a choice. */
export function inRunOrder(graph: Graph): Step[] {
  const byKey = new Map(graph.steps.map((step) => [step.key, step]));
  const waiting = new Map(graph.steps.map((step) => [step.key, 0]));
  const next = new Map<string, string[]>();
  for (const { from, to } of graph.links) {
    if (!byKey.has(from) || !byKey.has(to)) continue;
    waiting.set(to, (waiting.get(to) ?? 0) + 1);
    next.set(from, [...(next.get(from) ?? []), to]);
  }
  // A step without any link stands behind the chain of the others.
  const linked = new Set(graph.links.flatMap(({ from, to }) => [from, to]));
  const loose = (step: Step) => (linked.size && !linked.has(step.key) ? 1 : 0);
  const byName = (a: Step, b: Step) => NAMES.compare(a.name, b.name) || NAMES.compare(a.key, b.key);
  const ordered: Step[] = [];
  let ready = graph.steps.filter((step) => waiting.get(step.key) === 0 && !loose(step)).sort(byName);
  while (ready.length) {
    ordered.push(...ready);
    const freed: Step[] = [];
    for (const step of ready) {
      for (const to of next.get(step.key) ?? []) {
        const left = (waiting.get(to) ?? 0) - 1;
        waiting.set(to, left);
        if (left === 0) freed.push(byKey.get(to)!);
      }
    }
    ready = freed.sort(byName);
  }
  // A stored circle has no order, and its steps are still shown.
  const placed = new Set(ordered);
  return [...ordered, ...graph.steps.filter((step) => !placed.has(step)).sort((a, b) => loose(a) - loose(b) || byName(a, b))];
}

export const CONDITION_WORDS: Record<string, string> = { on_success: 'succeeds', on_failure: 'fails', always: 'ends' };
const UNNAMED = 'a step without a name';
export const nameOf = (graph: Graph, key: string) => graph.steps.find((step) => step.key === key)?.name || UNNAMED;

/** When a step starts, in words. */
export function startWords(graph: Graph, step: Step): string {
  const links = linksTo(graph, step.key);
  if (!links.length) return 'Starts with the workflow';
  const parts = links.map((link) => `${nameOf(graph, link.from)} ${CONDITION_WORDS[link.when] ?? link.when}`);
  if (parts.length === 1) return `After ${parts[0]}`;
  const list = `After ${parts.slice(0, -1).join(', ')} ${step.waitsForAll ? 'and' : 'or'} ${parts[parts.length - 1]}`;
  return step.waitsForAll ? `${list}, when all of them apply` : list;
}

export interface Difference {
  kind: 'added' | 'changed' | 'removed';
  /** The step it is about: for a link the one that starts by it. */
  step: string;
  text: string;
}

const FIELD_WORDS: [keyof Step, string][] = [
  ['type', 'type'], ['name', 'name'], ['templateId', 'job template'], ['sourceId', 'inventory source'], ['inventoryId', 'inventory'],
  ['credentialId', 'credential'], ['variables', 'variables'], ['limit', 'limit'], ['tags', 'tags'], ['skipTags', 'skip tags'],
  ['verbosity', 'verbosity'], ['waitsForAll', 'any or all'], ['approvalTimeout', 'time limit'], ['approvalMessage', 'text'],
];

/** What changed from one graph to another, by name. */
export function differences(from: Graph, to: Graph): Difference[] {
  const out: Difference[] = [];
  const before = new Map(from.steps.map((step) => [step.key, step]));
  const after = new Set(to.steps.map((step) => step.key));
  for (const step of to.steps) {
    const old = before.get(step.key);
    if (!old) {
      out.push({ kind: 'added', step: step.key, text: `Step ${step.name || UNNAMED}` });
      continue;
    }
    const fields = FIELD_WORDS.filter(([field]) => (old[field] ?? '') !== (step[field] ?? '')).map(([, word]) => word);
    if (fields.length) out.push({ kind: 'changed', step: step.key, text: `Step ${old.name || UNNAMED}: ${fields.join(', ')}` });
  }
  for (const step of from.steps) if (!after.has(step.key)) out.push({ kind: 'removed', step: step.key, text: `Step ${step.name || UNNAMED}` });
  const words = (graph: Graph, link: Link) => `${nameOf(graph, link.to)} after ${nameOf(graph, link.from)} ${CONDITION_WORDS[link.when] ?? link.when}`;
  for (const link of to.links) if (!from.links.some((other) => sameLink(other, link))) out.push({ kind: 'added', step: link.to, text: words(to, link) });
  for (const link of from.links) if (!to.links.some((other) => sameLink(other, link))) out.push({ kind: 'removed', step: link.to, text: words(from, link) });
  return out;
}

/** How many steps were added, changed, removed or start differently. */
export const changedSteps = (from: Graph, to: Graph) => new Set(differences(from, to).map(({ step }) => step)).size;

/** The graph to store over another version: a step that is no longer stored becomes a new one. */
export function rebase(graph: Graph, stored: Graph): Graph {
  const there = new Set(stored.steps.map((step) => step.key));
  const keys = new Map<string, string>();
  const steps = graph.steps.map((step) => {
    if (!step.stored || there.has(step.key)) return step;
    const key = newStep(step.type).key;
    keys.set(step.key, key);
    return { ...step, key, stored: false };
  });
  const moved = (key: string) => keys.get(key) ?? key;
  return { steps, links: graph.links.map((link) => ({ ...link, from: moved(link.from), to: moved(link.to) })) };
}
