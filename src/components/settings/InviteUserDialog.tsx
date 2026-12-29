// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { PageDialogContent } from '@/components/layout/Page';
import { Button } from '@/components/ui/button';
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { GradientButton } from '@/components/ui/gradient-button';
import { Input } from '@/components/ui/input';
import { useInviteUser } from '@/hooks/useInviteUser';

/**
 * The address of the person to invite, as every place that invites somebody asks for it. A form that
 * is only this field passes its button as `action`, which then stands beside the input.
 */
export function InviteEmailField({ value, onChange, autoFocus, action }: {
  value: string; onChange: (email: string) => void; autoFocus?: boolean; action?: ReactNode;
}) {
  return (
    <Field label="Email" htmlFor="email" hint="Use the email address the person signs in with.">
      <div className="flex gap-2">
        <Input
          id="email"
          type="email"
          placeholder="user@example.com"
          value={value}
          autoFocus={autoFocus}
          aria-describedby="email-hint"
          onChange={(e) => onChange(e.target.value)}
        />
        {action}
      </div>
    </Field>
  );
}

interface Props {
  organization: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Runs after the invitation exists, to load the members again. */
  onInvited: () => Promise<unknown>;
}

/** Invites one person to the organization. */
export function InviteUserDialog({ organization, open, onOpenChange, onInvited }: Props) {
  const { email, setEmail, saving, invite } = useInviteUser(organization, async () => {
    onOpenChange(false);
    await onInvited();
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <PageDialogContent>
        <DialogHeader>
          <DialogTitle>Invite User</DialogTitle>
          <DialogDescription>
            Invite someone to join the organization using their email address.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-4">
          <InviteEmailField value={email} onChange={setEmail} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <GradientButton
            ramp="app"
            className="w-auto px-4 py-2"
            onClick={() => { void invite(); }}
            disabled={saving || !email.trim()}
          >
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Inviting...
              </>
            ) : (
              'Invite User'
            )}
          </GradientButton>
        </DialogFooter>
      </PageDialogContent>
    </Dialog>
  );
}
