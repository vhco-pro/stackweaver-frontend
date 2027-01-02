// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { Bookmark, FileText, Loader2, PlayCircle, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { offersRunCreateAttribute, type RunCreateOptions, type RunIntent, type Workspace } from '@/api/client';
import { RunOptionsFields, type RunOptionsDraft } from '@/components/runs/RunOptionsFields';

export type RunOperation = RunIntent['kind'];

/** Options selected when starting a run. */
export interface ApplyableRunOptions {
  /** Apply the plan even when it has no changes (TFE's `allow-empty-apply`). */
  allowEmptyApply: boolean;
  planOptions?: RunCreateOptions;
}

/** The workspace settings the dialog reads. */
export type CreateRunDialogWorkspace = Pick<Workspace, 'name' | 'auto_apply' | 'auto_apply_policy' | 'allow_destroy_plan' | 'vcs_repository'>;

interface CreateRunDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspace: CreateRunDialogWorkspace;
  /** True while the page is creating the run; every way forward is disabled meanwhile. */
  isCreatingRun: boolean;
  onCreateRun: (operation: RunOperation, options?: ApplyableRunOptions) => void;
  /** Whether the API honours `allow-empty-apply`; without it the option is hidden and never sent. */
  offersEmptyApply: boolean;
  runCreateMeta?: unknown;
  canWriteRunVariables?: boolean;
  /**
   * The workspace's `can-queue-apply`. False means the caller can plan but not apply: the dialog
   * offers no Destroy and no empty apply, and says the run waits for someone who can apply. An API
   * without the flag leaves it undefined and keeps the full dialog.
   */
  canQueueApply?: boolean;
}

const emptyDraft: RunOptionsDraft = { targets: '', replacements: '', refreshOnly: false, skipRefresh: false, variables: [] };

function addressLines(text: string): string[] {
  return text.split('\n').map((address) => address.trim()).filter(Boolean);
}

/**
 * "Start a new run": Plan & Apply, Plan Only, or Destroy.
 *
 * Plan & Apply and Plan Only start from their choice. An untargeted destroy removes every
 * managed resource, and on a workspace that applies runs automatically nothing
 * else stands between the click and the removal. A destroy opens a confirmation that asks
 * for the workspace's name. The confirmation is the same
 * typed-name step the delete-workspace, delete-organization and delete-inventory dialogs use.
 *
 * The dialog disables Destroy when the workspace's settings disallow it.
 *
 * "Apply even if the plan has no changes" goes with Plan & Apply and Destroy. Such an empty apply
 * always applies without a confirmation, which is how it upgrades a state version. It shows only
 * when the API says it honours the attribute and the caller may apply, because the API drops the
 * option otherwise.
 */
export function CreateRunDialog({
  open,
  onOpenChange,
  workspace,
  isCreatingRun,
  onCreateRun,
  offersEmptyApply,
  runCreateMeta,
  canWriteRunVariables,
  canQueueApply,
}: CreateRunDialogProps) {
  const planOnlyCaller = canQueueApply === false;
  const [confirmingDestroy, setConfirmingDestroy] = useState(false);
  const [confirmName, setConfirmName] = useState('');
  const [allowEmptyApply, setAllowEmptyApply] = useState(false);
  const [draft, setDraft] = useState(emptyDraft);

  // Reset whenever the dialog closes, by whatever route: Escape, the overlay, the close button,
  // or the page closing it after the run was created (which sends no event through here). This
  // is React's adjust-state-while-rendering pattern, so a reopened dialog always starts on the
  // three choices with nothing typed, and no effect is needed.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (!open) {
      setConfirmingDestroy(false);
      setConfirmName('');
      setAllowEmptyApply(false);
      setDraft(emptyDraft);
    }
  }

  const destroyAllowed = workspace.allow_destroy_plan !== false;
  const offersSavedPlan = !workspace.vcs_repository && offersRunCreateAttribute(runCreateMeta, 'save-plan');
  const offered = {
    targets: offersRunCreateAttribute(runCreateMeta, 'target-addrs'),
    replacements: offersRunCreateAttribute(runCreateMeta, 'replace-addrs'),
    refreshOnly: offersRunCreateAttribute(runCreateMeta, 'refresh-only'),
    skipRefresh: offersRunCreateAttribute(runCreateMeta, 'refresh'),
    variables: canWriteRunVariables === true && offersRunCreateAttribute(runCreateMeta, 'variables'),
  };
  const targets = offered.targets ? addressLines(draft.targets) : [];
  const replacements = offered.replacements ? addressLines(draft.replacements) : [];
  const refreshOnly = offered.refreshOnly && draft.refreshOnly;
  const skipRefresh = offered.skipRefresh && draft.skipRefresh && !refreshOnly;
  const variables = offered.variables ? draft.variables.map(({ key, value }) => ({ key: key.trim(), value })) : [];
  const incompleteVariable = variables.some(({ key, value }) => !key || !value.trim());
  const destroyOptionsConflict = refreshOnly || replacements.length > 0;
  const showOptions = Object.values(offered).some(Boolean);

  const queueRun = (operation: RunOperation) => {
    const planOptions: RunCreateOptions = {};
    if (targets.length > 0) planOptions['target-addrs'] = targets;
    if (replacements.length > 0) planOptions['replace-addrs'] = replacements;
    if (refreshOnly) planOptions['refresh-only'] = true;
    if (skipRefresh) planOptions.refresh = false;
    if (variables.length > 0) planOptions.variables = variables;

    const hasPlanOptions = Object.keys(planOptions).length > 0;
    if (operation === 'plan-only' && !hasPlanOptions) {
      onCreateRun(operation);
      return;
    }
    onCreateRun(operation, {
      allowEmptyApply: (operation === 'plan-and-apply' || operation === 'destroy') && offersEmptyApply && !planOnlyCaller && allowEmptyApply,
      ...(hasPlanOptions && { planOptions }),
    });
  };

  const nameMatches = confirmName === workspace.name;
  const narrowPolicy = workspace.auto_apply_policy === 'creates-only' || workspace.auto_apply_policy === 'creates-and-updates';
  let planAndApplyDescription = planOnlyCaller
    ? 'Someone with Apply permission must confirm the plan'
    : 'Plan changes, then confirm to apply';
  if (!planOnlyCaller && workspace.auto_apply) {
    planAndApplyDescription = narrowPolicy
      ? 'Plans that meet the workspace policy can apply automatically'
      : 'Changes can apply automatically after planning';
  } else if (!planOnlyCaller && offersEmptyApply && allowEmptyApply) {
    planAndApplyDescription = 'Confirm plans with changes. Empty plans apply automatically';
  }
  let destroyDescription = 'The destroy will plan first and wait for your confirmation before it removes anything.';
  if (workspace.auto_apply) {
    destroyDescription = narrowPolicy
      ? 'The workspace policy holds plans that destroy resources for confirmation.'
      : targets.length > 0
        ? 'This workspace applies runs automatically. The targeted destroy will apply as soon as its plan finishes.'
        : 'This workspace applies runs automatically, so the destroy will remove all managed resources as soon as its plan finishes.';
  }

  const backToChoices = () => {
    setConfirmingDestroy(false);
    setConfirmName('');
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        {confirmingDestroy && !planOnlyCaller ? (
          <>
            <DialogHeader>
              <DialogTitle>Start a new run</DialogTitle>
              <DialogDescription>
                Type <strong>{workspace.name}</strong> to confirm.
                <br /><br />
                <span>{destroyDescription}</span>
                {offersEmptyApply && allowEmptyApply && (
                  <span> If nothing is left to destroy, the run still applies without a confirmation and writes a new state version.</span>
                )}
              </DialogDescription>
            </DialogHeader>
            <div className="py-2">
              <Input
                aria-label="Workspace name"
                placeholder={workspace.name}
                value={confirmName}
                onChange={(e) => { setConfirmName(e.target.value); }}
                autoFocus
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={backToChoices} disabled={isCreatingRun}>
                Back
              </Button>
              <Button
                variant="destructive"
                onClick={() => { queueRun('destroy'); }}
                disabled={isCreatingRun || !destroyAllowed || !nameMatches || incompleteVariable || destroyOptionsConflict}
              >
                {isCreatingRun && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Queue destroy run
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Start a new run</DialogTitle>
              <DialogDescription>
                Select the run type for this workspace.
                {planOnlyCaller && <span className="block">This run waits for someone who can apply runs.</span>}
              </DialogDescription>
            </DialogHeader>
            {showOptions && (
              <RunOptionsFields draft={draft} offered={offered} disabled={isCreatingRun} onChange={setDraft} />
            )}
            <div className="grid gap-3 py-4">
              <Button
                className="w-full h-auto min-h-11 max-sm:h-auto py-3 px-4 justify-start text-left whitespace-normal"
                variant="default"
                onClick={() => { queueRun('plan-and-apply'); }}
                disabled={isCreatingRun || incompleteVariable}
              >
                <PlayCircle className="mr-3 h-5 w-5 shrink-0" />
                <div className="flex flex-col gap-0.5">
                  <span className="font-medium">Plan & Apply</span>
                  <span className="text-xs opacity-80 font-normal">{planAndApplyDescription}</span>
                </div>
              </Button>
              <Button
                className="w-full h-auto min-h-11 max-sm:h-auto py-3 px-4 justify-start text-left whitespace-normal"
                variant="outline"
                onClick={() => { queueRun('plan-only'); }}
                disabled={isCreatingRun || incompleteVariable}
              >
                <FileText className="mr-3 h-5 w-5 shrink-0" />
                <div className="flex flex-col gap-0.5">
                  <span className="font-medium">Plan Only</span>
                  <span className="text-xs text-muted-foreground font-normal">Preview changes without applying</span>
                </div>
              </Button>
              {offersSavedPlan && (
                <Button
                  className="w-full h-auto min-h-11 max-sm:h-auto py-3 px-4 justify-start text-left whitespace-normal"
                  variant="outline"
                  onClick={() => { queueRun('save-plan'); }}
                  disabled={isCreatingRun || incompleteVariable}
                >
                  <Bookmark className="mr-3 h-5 w-5 shrink-0" />
                  <div className="flex flex-col gap-0.5">
                    <span className="font-medium">Save the plan for later</span>
                    <span className="text-xs text-muted-foreground font-normal">Plan now and keep the workspace free until {planOnlyCaller ? 'someone with Apply permission confirms' : 'you confirm'}</span>
                  </div>
                </Button>
              )}
              {/* Not allowed is a standing state with a reason to read, not a moment of being busy:
                  it is shown as a muted outline at full opacity, because the default disabled
                  dimming would halve the contrast of the one sentence that explains it. */}
              {!planOnlyCaller && (
              <Button
                className={cn(
                  'w-full h-auto min-h-11 max-sm:h-auto py-3 px-4 justify-start text-left whitespace-normal',
                  !destroyAllowed && 'text-muted-foreground disabled:opacity-100',
                )}
                variant={destroyAllowed ? 'destructive' : 'outline'}
                onClick={() => { setConfirmingDestroy(true); }}
                disabled={isCreatingRun || !destroyAllowed || incompleteVariable || destroyOptionsConflict}
              >
                <Trash2 className="mr-3 h-5 w-5 shrink-0" />
                <div className="flex flex-col gap-0.5">
                  <span className="font-medium">Destroy</span>
                  <span className={cn('text-xs font-normal', destroyAllowed && 'opacity-80')}>
                    {destroyAllowed
                      ? destroyOptionsConflict
                        ? 'Clear Refresh only and Replace addresses to queue a destroy.'
                        : targets.length > 0 ? 'Destroy the selected targets' : 'Remove all managed resources'
                      : 'Destroy plans are not allowed on this workspace. Turn on Allow destroy plans under Edit to queue one.'}
                  </span>
                </div>
              </Button>
              )}
              {offersEmptyApply && !planOnlyCaller && (
              <div className="flex items-start gap-2 pt-1">
                <Checkbox
                  id="allow-empty-apply"
                  checked={allowEmptyApply}
                  onCheckedChange={(checked) => { setAllowEmptyApply(checked === true); }}
                  disabled={isCreatingRun}
                  aria-describedby="allow-empty-apply-description"
                  className="mt-0.5"
                />
                <div className="grid gap-0.5">
                  <Label variant="choice" htmlFor="allow-empty-apply">
                    Apply even if the plan has no changes
                  </Label>
                  <p id="allow-empty-apply-description" className="text-xs text-muted-foreground">
                    For Plan &amp; Apply and Destroy. An empty plan then applies without a confirmation, which upgrades the state version.
                  </p>
                </div>
              </div>
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
