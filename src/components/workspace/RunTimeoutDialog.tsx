// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { workspacesApi } from '@/api/client';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { GradientButton } from '@/components/ui/gradient-button';
import { Input } from '@/components/ui/input';
import { attributeRefusal } from '@/lib/attributeRefusal';
import { TIMEOUT_HINT, hoursText, parseTimeoutHours } from '@/lib/runTimeout';
import { toast } from '@/lib/toast';

interface RunTimeoutDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgName: string;
  workspaceName: string;
  /** The workspace's own timeout in seconds; 0 or unset inherits. */
  seconds: number | undefined;
  onSaved: () => void;
}

/** RunTimeoutDialog edits a workspace's own run timeout. */
export function RunTimeoutDialog({ open, onOpenChange, ...form }: RunTimeoutDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Configure Run Timeout</DialogTitle>
          <DialogDescription>
            Set the maximum duration for apply operations. Runs exceeding this timeout will be automatically cancelled.
          </DialogDescription>
        </DialogHeader>
        {/* Mounted fresh on each open, so the form starts from the saved timeout. */}
        {open && <RunTimeoutForm onOpenChange={onOpenChange} {...form} />}
      </DialogContent>
    </Dialog>
  );
}

function RunTimeoutForm({ onOpenChange, orgName, workspaceName, seconds, onSaved }: Omit<RunTimeoutDialogProps, 'open'>) {
  const [hours, setHours] = useState(hoursText(seconds));
  const timeout = parseTimeoutHours(hours);
  const changed = timeout.seconds !== parseTimeoutHours(hoursText(seconds)).seconds;
  const save = useMutation({
    mutationFn: (value: number) => workspacesApi.update(orgName, workspaceName, { 'run-timeout': value }),
    onSuccess: (_, value) => {
      onSaved();
      onOpenChange(false);
      toast.success(value ? 'Run timeout updated successfully' : 'The workspace now inherits its run timeout');
    },
    onError: (e: unknown) => {
      if (!attributeRefusal(e, 'run-timeout')) toast.error(e instanceof Error ? e.message : 'Failed to update timeout');
    },
  });

  return (
    <form
      className="space-y-4"
      onSubmit={e => {
        e.preventDefault();
        if (timeout.seconds !== undefined && changed && !save.isPending) save.mutate(timeout.seconds);
      }}
    >
      <Field label="Timeout (hours)" hint={TIMEOUT_HINT} error={timeout.error ?? attributeRefusal(save.error, 'run-timeout')}>
        <Input
          id="timeout-hours"
          inputMode="decimal"
          value={hours}
          onChange={e => { setHours(e.target.value); save.reset(); }}
          placeholder="Inherit"
        />
      </Field>
      <div className="text-sm text-muted-foreground bg-muted/50 p-3 rounded-md">
        <strong>Note:</strong> This is a StackWeaver-specific feature. TFE-compatible clients will ignore this setting.
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => { onOpenChange(false); }} disabled={save.isPending}>
          Cancel
        </Button>
        {!!seconds && (
          <Button type="button" variant="outline" onClick={() => { save.mutate(0); }} disabled={save.isPending}>
            Inherit
          </Button>
        )}
        <GradientButton ramp="app" type="submit" className="w-auto px-4 py-2" disabled={!!timeout.error || !changed || save.isPending}>
          {save.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
          {save.isPending ? 'Saving...' : 'Save'}
        </GradientButton>
      </DialogFooter>
    </form>
  );
}
