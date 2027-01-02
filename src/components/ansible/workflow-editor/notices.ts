// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The notice for somebody who is not on the page of a workflow whose changes are not saved.

import { toast } from '@/lib/toast';
import { draftOf } from './drafts';

/** The workflow page that is open now, so that only really leaving it raises the notice. */
let openPage: string | undefined;
/** How to get back to each page that was opened. */
const ways = new Map<string, () => void>();

const noticeId = (workflowId: string) => `unsaved-workflow-${workflowId}`;

/** Raises the notice, unless the page is open, nothing is unsaved or a save is still running. */
export function noticeUnsaved(workflowId: string) {
  const draft = draftOf(workflowId);
  if (openPage === workflowId || !draft || draft.saving) return;
  toast.warning('The changes to the workflow are not saved', {
    id: noticeId(workflowId),
    description: 'They stay here until you close or reload this tab.',
    action: { label: 'Go back', onClick: () => { ways.get(workflowId)?.(); } },
  });
}

/** Called when the page of a workflow opens. Returns what to call when it closes. */
export function pageOpened(workflowId: string, goBack: () => void) {
  openPage = workflowId;
  ways.set(workflowId, goBack);
  toast.dismiss(noticeId(workflowId));
  return () => {
    if (openPage === workflowId) openPage = undefined;
    setTimeout(() => { noticeUnsaved(workflowId); });
  };
}
