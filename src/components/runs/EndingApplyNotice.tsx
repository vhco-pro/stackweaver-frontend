// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ChevronDown, Clock, OctagonX } from 'lucide-react';
import { runsApi } from '@/api/client';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import type { EndingApply } from '@/lib/endingApply';
import { dangerOutline } from '@/lib/surfaces';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

const amberRow = 'rounded-xl border border-amber-500/30 bg-amber-500/10 text-sm text-amber-800 dark:text-amber-200';

const Time = ({ at }: { at: string }) => <time dateTime={at}>{new Date(at).toLocaleString()}</time>;

/** A time of today without its date. */
function Until({ at }: { at: string }) {
  const time = new Date(at);
  const today = time.toDateString() === new Date().toDateString();
  return <time dateTime={at}>{time.toLocaleString(undefined, { dateStyle: today ? undefined : 'medium', timeStyle: 'short' })}</time>;
}

/** Warns on a plan that can miss what the apply before it did. */
export function UndeliveredApplyNotice({ detail }: { detail: string }) {
  return (
    <div role="status" data-testid="undelivered-apply" className={cn('flex min-h-11 items-center gap-2 px-4 py-2', amberRow)}>
      <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1">{detail}</p>
    </div>
  );
}

/**
 * Says why a workspace is busy although its last run is over, how long that lasts at most and who can end
 * it. onForced is given on the ended run's own page, to a person who may force its cancel.
 */
export function EndingApplyNotice({ apply, runPath, onForced }: {
  apply: EndingApply;
  /** The ended run's page, when this is another page. */
  runPath?: string;
  onForced?: () => void;
}) {
  const detailsId = useId();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<string>();

  const force = async () => {
    setPending(true);
    setRefusal(undefined);
    try {
      await runsApi.forceCancel(apply.run_id);
      setConfirming(false);
      toast.success('The run was force-cancelled and the workspace is free');
      onForced?.();
    } catch (err: unknown) {
      setRefusal(err instanceof Error ? err.message : 'Failed to force-cancel the run');
    } finally {
      setPending(false);
    }
  };

  return (
    <div role="status" data-testid="ending-apply" className={amberRow}>
      <div className="flex min-h-11 items-center gap-2 px-4 py-1.5">
        <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
        <p className="min-w-0 flex-1 wrap-anywhere">
          {runPath ? <>Run <Link className="font-medium underline" to={runPath}>{apply.run_id}</Link></> : 'This run'} {apply.recovery_required ? 'ended without settling its state.' : 'may still be applying.'}
          {' '}{runPath ? 'This' : 'Its'} workspace is busy until {apply.recovery_required ? 'that state is recovered' : apply.blocked_until ? <><Until at={apply.blocked_until} /> at the latest</> : 'it has stopped'}.
        </p>
        {onForced && !apply.recovery_required && (
          <Button variant="outline" size="sm" className={cn('shrink-0', dangerOutline)} onClick={() => { setRefusal(undefined); setConfirming(true); }}>
            <OctagonX className="mr-2 h-4 w-4" />
            Force-cancel
          </Button>
        )}
        <Button
          variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label="Why this workspace is busy"
          aria-expanded={open} aria-controls={detailsId} onClick={() => { setOpen(!open); }}
        >
          <ChevronDown className={cn('h-4 w-4 transition-transform duration-200 motion-reduce:transition-none', open && 'rotate-180')} aria-hidden="true" />
        </Button>
      </div>
      <div id={detailsId} hidden={!open} className="border-t border-amber-500/20 px-4 py-3">
        {open && (
          <p>
            The run is over, but nobody has confirmed that its apply stopped
            {apply.launcher_silent_since && <>: its launcher has been silent since <Time at={apply.launcher_silent_since} /></>}.
            {apply.recovery_required ? (
              <> This installation protects its applies, so neither waiting nor a force-cancel frees the workspace. Ask the operator of this installation to recover the state.</>
            ) : (
              <>
                {' '}The workspace is free as soon as the apply reports its end.
                {' '}A workspace admin can force-cancel {runPath ? 'that run' : 'it'} sooner, once they are sure that the apply has stopped.
              </>
            )}
          </p>
        )}
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Has this apply stopped?"
        description="Force-cancel frees the workspace at once. Do this only when you are sure that the apply no longer runs, for example because its machine is off. If it still runs, the next run can change the same infrastructure at the same time, and what this apply still changes will be missing from the current state."
        confirmLabel="It has stopped, force-cancel"
        variant="destructive"
        loading={pending}
        error={refusal}
        onConfirm={force}
      />
    </div>
  );
}
