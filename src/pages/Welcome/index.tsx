// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { ComponentType } from 'react';
import { MotionConfig } from 'motion/react';
import type { WelcomeState, WelcomeVariant } from '@/api/welcome';
import { Button } from '@/components/ui/button';
import { Combined } from './Combined';
import { AskScreen, InvitationScreen } from './JoinScreens';
import { OneAtATime } from './OneAtATime';
import { InlineError, WelcomeFrame, WelcomeSkeleton } from './parts';
import { TakesShape } from './TakesShape';
import { useWelcome, type Welcome as WelcomeFlow } from './useWelcome';

const PRESENTATIONS: Record<WelcomeVariant, ComponentType<{ welcome: WelcomeFlow }>> = {
  'one-at-a-time': OneAtATime,
  'takes-shape': TakesShape,
  combined: Combined,
};

/**
 * The page a signed-in person without an organization sees instead of the dashboard. The API decides
 * which of the three presentations they get; joining looks the same in all of them.
 */
export default function Welcome({ state }: { state: WelcomeState }) {
  const welcome = useWelcome(state);
  return <MotionConfig reducedMotion="user"><Screens welcome={welcome} /></MotionConfig>;
}

function Screens({ welcome }: { welcome: WelcomeFlow }) {
  if (!welcome.loading && welcome.screen === 'invited') return <InvitationScreen welcome={welcome} />;
  if (!welcome.loading && welcome.screen === 'ask') return <AskScreen welcome={welcome} />;
  if (!welcome.loading && welcome.variant) {
    const Presentation = PRESENTATIONS[welcome.variant];
    return <Presentation welcome={welcome} />;
  }
  return (
    <WelcomeFrame email={welcome.email}>
      {welcome.startFailed ? (
        <div className="m-auto flex flex-col items-center gap-4 px-4">
          <InlineError>The page could not be loaded.</InlineError>
          <Button variant="outline" onClick={welcome.retryStart}>Try again</Button>
        </div>
      ) : <WelcomeSkeleton />}
    </WelcomeFrame>
  );
}
