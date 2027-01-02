// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Unsaved changes to workflows, kept in the memory of this tab and never in the browser's storage:
// a step's variables may be sensitive.

import { useSyncExternalStore } from 'react';
import type { Refusal } from '@/lib/attributeRefusal';
import { differences, linksTo, sameLink, type Graph, type StoredGraph } from './graph';

/** What was refused about one step, at the field it is about. */
export interface Mark {
  step: string;
  field: string;
  text: string;
}

export interface Draft {
  /** The version the person started from. */
  stored: StoredGraph;
  graph: Graph;
  marks: Mark[];
  /** What was refused and is about no step. */
  summary?: string;
  saving?: boolean;
  /** The version somebody else stored meanwhile. */
  conflict?: StoredGraph;
}

const drafts = new Map<string, Draft>();
const listeners = new Set<() => void>();

const askBeforeLeaving = (event: BeforeUnloadEvent) => { event.preventDefault(); };

export const draftOf = (workflowId: string) => drafts.get(workflowId);

export function setDraft(workflowId: string, draft: Draft | undefined) {
  if (draft) drafts.set(workflowId, draft);
  else drafts.delete(workflowId);
  // Adding the same listener twice adds it once.
  if (drafts.size) window.addEventListener('beforeunload', askBeforeLeaving);
  else window.removeEventListener('beforeunload', askBeforeLeaving);
  for (const listener of listeners) listener();
}

/** Changes the graph. A step that changed loses its marks, and a graph equal to the stored one is no draft. */
export function editDraft(workflowId: string, stored: StoredGraph, graph: Graph) {
  const draft = drafts.get(workflowId) ?? { stored, graph: stored.graph, marks: [] };
  if (draft.saving) return;
  const unchanged = ({ step }: Mark) => {
    const [before, after] = [linksTo(draft.graph, step), linksTo(graph, step)];
    return draft.graph.steps.find(({ key }) => key === step) === graph.steps.find(({ key }) => key === step)
      && before.length === after.length && before.every((link) => after.some((other) => sameLink(link, other)));
  };
  setDraft(workflowId, differences(draft.stored.graph, graph).length
    ? { stored: draft.stored, graph, marks: draft.marks.filter(unchanged), summary: draft.summary }
    : undefined);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const useDraft = (workflowId: string) => useSyncExternalStore(subscribe, () => drafts.get(workflowId));

/** Puts each refusal of a save at the step it is about: a pointer names it by its place in the request. */
export function readRefusals(error: unknown, graph: Graph): Pick<Draft, 'marks' | 'summary'> {
  const message = error instanceof Error ? error.message : 'The workflow was not saved.';
  const sent = error instanceof Error ? (error as Error & { refusals?: Refusal[] }).refusals : undefined;
  const marks: Mark[] = [];
  const rest: string[] = [];
  for (const { detail, pointer = '' } of sent?.length ? sent : [{ detail: message }]) {
    const [, list, place, field] = /^\/data\/relationships\/(nodes|edges)\/data\/(\d+)(?:\/(?:attributes|relationships)\/([^/]+))?/.exec(pointer) ?? [];
    const step = list === 'nodes' ? graph.steps[Number(place)]?.key : list === 'edges' ? graph.links[Number(place)]?.to : undefined;
    if (step && graph.steps.some(({ key }) => key === step)) marks.push({ step, field: list === 'edges' ? 'links' : field ?? '', text: detail });
    else rest.push(detail);
  }
  return { marks, summary: rest.join(' ') || undefined };
}
