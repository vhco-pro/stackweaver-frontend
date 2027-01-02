// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { GitBranch, ListPlus, Loader2, MoreVertical, Pencil, Plus, Trash2 } from 'lucide-react';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { table, td, tdRight, th, head, row, tsub } from '@/components/ansible/playbook-detail/tableStyle';
import { Button } from '@/components/ui/button';
import { Callout } from '@/components/ui/callout';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { FieldError } from '@/components/ui/field';
import { GradientButton } from '@/components/ui/gradient-button';
import { Surface } from '@/components/ui/surface';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { ConflictDialog, RemoveStepDialog } from './EditorDialogs';
import { draftOf, editDraft, setDraft, useDraft } from './drafts';
import { addStep, changedSteps, differences, inRunOrder, insertStep, newStep, removeStep, startWords, strayLinks, type Graph, type Link, type Removal, type Step, type StoredGraph } from './graph';
import { useSourceNames, useTemplates } from './lookups';
import { saveDraft, saveOverConflict } from './save';
import { stepType } from './settings';
import { StepPanel } from './StepPanel';
import { WorkflowPicture } from './WorkflowPicture';

const PICTURE_CLOSED = 'workflow-picture-closed';

interface WorkflowStepsProps {
  workflowId: string;
  orgName: string;
  workflowLimit?: string;
  stored: StoredGraph;
}

/** On a phone a notice is as wide as the page, so it stands above the bar and not over its buttons. */
function raiseNotices(bar: HTMLElement | null) {
  if (!bar) return undefined;
  const root = document.documentElement.style;
  const observer = new ResizeObserver(() => { root.setProperty('--save-bar', `${bar.offsetHeight + 8}px`); });
  observer.observe(bar);
  return () => {
    observer.disconnect();
    root.removeProperty('--save-bar');
  };
}

/** The steps of a workflow as a picture and a list, and everything that changes them. */
export function WorkflowSteps({ workflowId, orgName, workflowLimit, stored }: WorkflowStepsProps) {
  const queries = useQueryClient();
  const draft = useDraft(workflowId);
  const graph = draft?.graph ?? stored.graph;
  const canUpdate = stored.canUpdate && stored.revision !== undefined;
  const canEdit = canUpdate && !draft?.saving;
  const marks = draft?.marks ?? [];
  const marked = new Set(marks.map((mark) => mark.step));
  const changes = draft ? changedSteps(draft.stored.graph, graph) : 0;
  const ordered = inRunOrder(graph);
  const strays = strayLinks(graph);

  const [pictureClosed, setPictureClosed] = useState(() => localStorage.getItem(PICTURE_CLOSED) === 'true');
  // `before` is the graph without a new step, which is taken back when nothing was filled in.
  const [open, setOpen] = useState<{ key: string; before?: Graph }>();
  const [removing, setRemoving] = useState<{ step: Step; removal: Removal }>();
  const [discarding, setDiscarding] = useState(false);

  const templates = useTemplates(orgName);
  const sourceNames = useSourceNames(graph.steps);
  const opened = open && graph.steps.find((step) => step.key === open.key);
  const change = (next: Graph) => { editDraft(workflowId, stored, next); };

  const close = () => {
    if (open?.before && opened && !opened.name && !opened.templateId && !opened.sourceId && !opened.approvalMessage) change(open.before);
    setOpen(undefined);
  };
  const add = (place: (step: Step) => Graph) => {
    const step = newStep('job_template');
    change(place(step));
    setOpen({ key: step.key, before: graph });
  };
  const addAfter = (after?: string) => { add((step) => addStep(graph, step, after)); };
  const insert = (link: Link) => { add((step) => insertStep(graph, step, link)); };

  const remove = (step: Step, next: Graph, added: Link[]) => {
    change(next);
    setRemoving(undefined);
    setOpen(undefined);
    const followers = [...new Set(added.map((link) => link.to))].flatMap((key) => next.steps.find((other) => other.key === key) ?? []);
    toast.success(`${step.name || 'The step'} was removed`, {
      description: followers.map((other) => `${other.name}: ${startWords(next, other)}.`).join(' ') || undefined,
      action: {
        label: 'Undo',
        onClick: () => {
          // Removing what was only just added leaves no draft, and the stored graph is then the result.
          const now = draftOf(workflowId)?.graph;
          if (now ? now === next : differences(stored.graph, next).length === 0) change(graph);
          else toast.info('The workflow changed after that, so the removal cannot be undone.');
        },
      },
    });
  };
  const askRemove = (step: Step) => {
    const removal = removeStep(graph, step.key);
    if (removal.starting.length || removal.choices.length) setRemoving({ step, removal });
    else remove(step, removal.graph, removal.added);
  };

  const runs = (step: Step) => {
    if (step.type === 'approval') return step.approvalMessage;
    if (step.type === 'job_template') {
      const template = templates.templateOf(step);
      return (typeof template === 'object' ? template.name : step.templateName) || (step.templateId ? 'A job template you may not view' : 'No job template');
    }
    if (step.type === 'inventory_sync') {
      if (step.sourceDeleted) return 'The inventory source was deleted';
      const name = step.sourceId ? sourceNames.get(step.sourceId) : undefined;
      return name ?? (name === null ? 'An inventory source you may not view' : step.sourceId ? '' : 'No inventory source');
    }
    return '';
  };

  const firstStep = canEdit ? (
    <GradientButton ramp="app" className="w-auto px-4 py-2" onClick={() => { addAfter(); }}>
      <Plus className="mr-2 size-4" />
      Add the first step
    </GradientButton>
  ) : undefined;

  return (
    <>
      {graph.steps.length === 0 ? (
        <PageEmptyState
          icon={GitBranch}
          title="No steps yet"
          description="A step runs a job template, syncs an inventory source or waits for an approval. Each one says after which others it starts."
          action={firstStep}
        />
      ) : (
        <>
          {!pictureClosed && <WorkflowPicture graph={graph} marked={marked} onOpen={(key) => { setOpen({ key }); }} />}
          {strays.length > 0 && (
            <Callout>
              <p>
                {strays.length === 1 ? '1 link names a step' : `${strays.length} links name steps`} that {strays.length === 1 ? 'is' : 'are'} not in this workflow.
              </p>
              {canEdit && (
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-2 max-sm:h-11"
                  onClick={() => { change({ ...graph, links: graph.links.filter((link) => !strays.includes(link)) }); }}
                >
                  {strays.length === 1 ? 'Remove the link' : 'Remove the links'}
                </Button>
              )}
            </Callout>
          )}
          <Card data-workflow-steps>
            <div className="flex flex-wrap items-center justify-between gap-2 px-[18px] py-3">
              <h2 className="font-semibold">{graph.steps.length === 1 ? '1 step' : `${graph.steps.length} steps`}</h2>
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  className="max-sm:h-11"
                  onClick={() => {
                    localStorage.setItem(PICTURE_CLOSED, String(!pictureClosed));
                    setPictureClosed(!pictureClosed);
                  }}
                >
                  {pictureClosed ? 'Show picture' : 'Hide picture'}
                </Button>
                {canUpdate && (
                  <Button variant="outline" size="sm" className="max-sm:h-11" disabled={!canEdit} onClick={() => { addAfter(); }}>
                    <Plus className="size-4" />
                    Add step
                  </Button>
                )}
              </div>
            </div>
            <Table className={table}>
              <TableHeader className={head}>
                <TableRow>
                  <TableHead className={th}>Step</TableHead>
                  <TableHead className={th}>Runs</TableHead>
                  <TableHead className={th}>Starts</TableHead>
                  {canUpdate && <TableHead className={cn(th, 'w-0')}><span className="sr-only">Actions</span></TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {ordered.map((step) => {
                  const { icon: Icon, word } = stepType(step.type);
                  const wrong = marks.filter((mark) => mark.step === step.key);
                  const broken = step.sourceDeleted || (step.type === 'job_template' && !step.templateId);
                  return (
                    <TableRow key={step.key} className={row} data-step={step.name}>
                      <TableCell className={td}>
                        <button
                          type="button"
                          className="inline-flex max-w-full items-center gap-2 rounded-sm text-left font-medium underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:min-h-11"
                          onClick={() => { setOpen({ key: step.key }); }}
                        >
                          <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                          <span className="min-w-0 break-words">{step.name || 'No name yet'}</span>
                        </button>
                        {wrong.length > 0 && <FieldError size="sm" className="mt-1">{wrong.map((mark) => mark.text).join(' ')}</FieldError>}
                      </TableCell>
                      <TableCell className={td}>
                        <p>{word}</p>
                        <p className={cn(tsub, 'line-clamp-2 break-words', broken && 'text-amber-700 dark:text-amber-300')}>{runs(step)}</p>
                      </TableCell>
                      <TableCell className={cn(td, 'break-words')}>{startWords(graph, step)}</TableCell>
                      {canUpdate && (
                        <TableCell className={cn(td, tdRight, 'text-right')}>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild disabled={!canEdit}>
                              <Button variant="ghost" size="icon" className="max-sm:size-11" aria-label={`Actions for ${step.name || 'the step without a name'}`}>
                                <MoreVertical className="size-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onSelect={() => { setOpen({ key: step.key }); }}><Pencil className="mr-2 size-4" />Edit</DropdownMenuItem>
                              <DropdownMenuItem onSelect={() => { addAfter(step.key); }}><ListPlus className="mr-2 size-4" />Add a step after this</DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem className="text-destructive" onSelect={() => { askRemove(step); }}><Trash2 className="mr-2 size-4" />Remove</DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Card>
        </>
      )}

      {/* On a phone the bar always stands at the bottom, and this keeps the end of the list clear of it. */}
      {draft && <div aria-hidden="true" className="h-(--save-bar) sm:hidden" />}
      {draft && (
        <div ref={raiseNotices} className="sticky bottom-4 z-20 max-sm:fixed max-sm:inset-x-6">
          <Surface variant="sheet" role="region" aria-label="Unsaved changes" className="flex flex-wrap items-center gap-x-5 gap-y-3 px-4 py-3">
            <div className="flex gap-2">
              <GradientButton ramp="app" className="w-auto px-4 py-2" disabled={draft.saving || !canUpdate} onClick={() => { void saveDraft(workflowId, queries); }}>
                {draft.saving && <Loader2 className="mr-2 size-4 animate-spin" />}
                Save
              </GradientButton>
              <Button variant="outline" className="max-sm:h-11" disabled={draft.saving} onClick={() => { setDiscarding(true); }}>Discard</Button>
            </div>
            <div className="min-w-0">
              <p role="status" className="font-medium">{changes === 1 ? '1 change is not saved' : `${changes} changes are not saved`}</p>
              {draft.summary && <FieldError>{draft.summary}</FieldError>}
            </div>
          </Surface>
        </div>
      )}

      {open && opened && (
        <StepPanel
          graph={graph}
          step={opened}
          marks={marks.filter((mark) => mark.step === opened.key)}
          orgName={orgName}
          templates={templates}
          sourceName={opened.sourceId ? sourceNames.get(opened.sourceId) : undefined}
          workflowLimit={workflowLimit}
          canEdit={canEdit}
          onChange={change}
          onInsert={insert}
          onRemove={() => { askRemove(opened); }}
          onClose={close}
        />
      )}
      {removing && (
        <RemoveStepDialog
          step={removing.step}
          removal={removing.removal}
          onRemove={(next) => { remove(removing.step, next, removing.removal.added); }}
          onClose={() => { setRemoving(undefined); }}
        />
      )}
      {draft?.conflict && (
        <ConflictDialog
          draft={draft}
          onLoad={() => { setDraft(workflowId, undefined); }}
          onSaveOver={() => { void saveOverConflict(workflowId, queries); }}
          onClose={() => { setDraft(workflowId, { ...draft, conflict: undefined, summary: 'Somebody else changed this workflow. Save again to choose a version.' }); }}
        />
      )}
      <ConfirmDialog
        open={discarding}
        onOpenChange={setDiscarding}
        title="Discard the changes?"
        description="The steps go back to how they are stored. This cannot be undone."
        confirmLabel="Discard"
        variant="destructive"
        onConfirm={() => { setDraft(workflowId, undefined); setDiscarding(false); }}
      />
    </>
  );
}
