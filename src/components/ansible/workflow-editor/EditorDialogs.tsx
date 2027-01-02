// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { PageDialogContent } from '@/components/layout/Page';
import { Button } from '@/components/ui/button';
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { dangerOutline } from '@/lib/surfaces';
import type { Draft } from './drafts';
import { changeStep, differences, startWords, type Graph, type Removal, type Step } from './graph';

const nameOf = (step: Step) => step.name || 'a step without a name';

/** Asks what a removal cannot decide: what starts with the workflow now, and any or all. */
export function RemoveStepDialog({ step, removal, onRemove, onClose }: { step: Step; removal: Removal; onRemove: (graph: Graph) => void; onClose: () => void }) {
  const [graph, setGraph] = useState(removal.graph);
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <PageDialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Remove {nameOf(step)}?</DialogTitle>
          <DialogDescription>The steps behind it start differently after this. Nothing is stored before you save.</DialogDescription>
        </DialogHeader>
        {removal.starting.length > 0 && (
          <div className="space-y-2 text-sm">
            <p>No step is left before these, so they start with every launch of the workflow:</p>
            <ul className="list-disc space-y-1 pl-5 font-medium">{removal.starting.map((other) => <li key={other.key}>{nameOf(other)}</li>)}</ul>
          </div>
        )}
        {removal.choices.map(({ key }) => {
          const other = graph.steps.find((now) => now.key === key)!;
          return (
            <div key={key} className="space-y-2 text-sm">
              <p><span className="font-medium">{nameOf(other)}</span> gets the steps that came before the removed one. How many of them have to apply?</p>
              <SegmentedControl
                aria-label={`How many have to apply for ${nameOf(other)}`}
                value={other.waitsForAll ? 'all' : 'any'}
                onValueChange={(value) => { setGraph(changeStep(graph, key, { waitsForAll: value === 'all' })); }}
                options={[{ value: 'all', label: 'All of them' }, { value: 'any', label: 'At least one' }]}
              />
              <p className="text-muted-foreground">{startWords(graph, other)}.</p>
            </div>
          );
        })}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="destructive" onClick={() => { onRemove(graph); }}>Remove step</Button>
        </DialogFooter>
      </PageDialogContent>
    </Dialog>
  );
}

const KINDS = [['added', 'Added'], ['changed', 'Changed'], ['removed', 'Removed']] as const;

/** Somebody else stored the workflow after this person started. Either version can be taken. */
export function ConflictDialog({ draft, onLoad, onSaveOver, onClose }: { draft: Draft; onLoad: () => void; onSaveOver: () => void; onClose: () => void }) {
  const found = draft.conflict ? differences(draft.stored.graph, draft.conflict.graph) : [];
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <PageDialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Somebody else changed this workflow</DialogTitle>
          <DialogDescription>Your changes are not stored yet. This is what changed in the stored workflow since you started:</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          {KINDS.map(([kind, word]) => {
            const lines = found.filter((difference) => difference.kind === kind);
            return lines.length > 0 && (
              <section key={kind}>
                <h3 className="font-semibold">{word}</h3>
                <ul className="list-disc space-y-1 pl-5">{lines.map(({ text }) => <li key={text} className="break-words">{text}</li>)}</ul>
              </section>
            );
          })}
          {!found.length && <p>The difference is in something this page does not show.</p>}
        </div>
        <DialogFooter className="gap-2 sm:space-x-0">
          <Button variant="outline" onClick={onClose}>Keep editing</Button>
          <Button variant="outline" onClick={onLoad}>Load the stored one</Button>
          <Button variant="outline" className={dangerOutline} onClick={onSaveOver}>Save mine over it</Button>
        </DialogFooter>
      </PageDialogContent>
    </Dialog>
  );
}
