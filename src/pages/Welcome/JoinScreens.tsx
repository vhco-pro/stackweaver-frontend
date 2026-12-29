// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The two screens for joining an organization. They are the same whatever presentation a person has.

import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AskForInvitation, Invitations, InvitationsFailed, StepTitle, TextButton, WelcomeFrame } from './parts';
import type { Welcome } from './useWelcome';

const COLUMN = 'mx-auto w-full max-w-xl justify-center space-y-7 px-4 pb-16 pt-2 sm:px-8';

/** An invitation waits: one button joins. */
export function InvitationScreen({ welcome }: { welcome: Welcome }) {
  const { invitations, hello, canCreate } = welcome;
  const several = invitations.length > 1;
  return (
    <WelcomeFrame email={welcome.email} className={COLUMN}>
      <StepTitle sub={several ? 'Pick where you want to go first. The others keep waiting.' : 'Join and you are in.'}>
        {several ? `You have ${invitations.length} invitations${hello}` : `You are invited${hello}`}
      </StepTitle>
      <Invitations welcome={welcome} focus />
      {canCreate && (
        <p className="text-sm text-muted-foreground">
          Not what you came for? <TextButton onClick={welcome.startCreating}>Create your own organization</TextButton>
        </p>
      )}
    </WelcomeFrame>
  );
}

/** No invitation: whom to ask, and what to send them. */
export function AskScreen({ welcome }: { welcome: Welcome }) {
  return (
    <WelcomeFrame email={welcome.email} className={COLUMN}>
      <StepTitle focus sub="You need an invitation to an organization. A colleague who manages one can send it. If there is none yet, ask the administrator of this Stackweaver.">
        {`Almost there${welcome.hello}`}
      </StepTitle>
      <InvitationsFailed welcome={welcome} />
      <AskForInvitation welcome={welcome} />
      {welcome.canCreate && (
        <Button variant="ghost" onClick={welcome.stopAsking}><ArrowLeft className="mr-2 size-4" aria-hidden /> Back</Button>
      )}
    </WelcomeFrame>
  );
}
