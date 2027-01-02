// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { QueryClient } from '@tanstack/react-query';
import { ansibleWorkflowsApi } from '@/api/ansible';
import { toast } from '@/lib/toast';
import { draftOf, readRefusals, setDraft, type Draft, type Mark } from './drafts';
import { readGraph, rebase, saveDocument, type Graph } from './graph';
import { noticeUnsaved } from './notices';
import { missing } from './settings';
import { storedVariables } from './variables';

export const workflowKey = (workflowId: string) => ['workflow', workflowId];

/** What has to be filled in or corrected before the graph can be sent. */
function incomplete(graph: Graph): Mark[] {
  return graph.steps.flatMap((step) => {
    const at = missing(graph, step);
    try {
      storedVariables(step.variables);
    } catch (err: unknown) {
      at['extra-vars'] = err instanceof Error ? err.message : 'These variables cannot be read.';
    }
    return Object.entries(at).map(([field, text]) => ({ step: step.key, field, text }));
  });
}

/** Stores the draft. What is refused stays in it, with the refusals at their steps. */
export async function saveDraft(workflowId: string, queries: QueryClient) {
  const draft = draftOf(workflowId);
  if (!draft || draft.saving) return;
  const { stored, graph } = draft;
  const marks = incomplete(graph);
  if (marks.length) {
    setDraft(workflowId, { stored, graph, marks, summary: 'Some steps are not complete.' });
    return;
  }
  setDraft(workflowId, { stored, graph, marks: [], saving: true });
  const key = workflowKey(workflowId);
  try {
    const { data } = await ansibleWorkflowsApi.replaceGraph(workflowId, saveDocument(workflowId, stored.revision ?? '', graph));
    queries.setQueryData(key, data);
    setDraft(workflowId, undefined);
    toast.success('Workflow saved');
  } catch (err: unknown) {
    let next: Draft = { stored, graph, ...readRefusals(err, graph) };
    if ((err as { status?: number }).status === 409) {
      const read = await ansibleWorkflowsApi.get(workflowId).catch(() => undefined);
      const now = read && readGraph(read.data);
      if (read) queries.setQueryData(key, read.data);
      // The same revision was refused for another reason, which the answer says.
      if (now && now.revision !== stored.revision) next = { stored, graph, marks: [], conflict: now };
    }
    setDraft(workflowId, next);
    noticeUnsaved(workflowId);
  }
}

/** Stores the draft over the version somebody else stored. */
export function saveOverConflict(workflowId: string, queries: QueryClient) {
  const draft = draftOf(workflowId);
  if (!draft?.conflict) return Promise.resolve();
  setDraft(workflowId, { stored: draft.conflict, graph: rebase(draft.graph, draft.conflict.graph), marks: [] });
  return saveDraft(workflowId, queries);
}
