// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Loader2 } from 'lucide-react';
import { OrganizationNameField } from '@/components/organizations/OrganizationNameField';
import { GradientButton } from '@/components/ui/gradient-button';
import { Surface } from '@/components/ui/surface';
import { EASE, gitReason } from './model';
import { OrganizationPicture, OrganizationStrip } from './OrganizationPicture';
import { BackToInvitations, FirstActions, GitProviders, InlineError, InvitationsFailed, InvitePeople, JoinInstead, StepTitle, ToolCards, WelcomeFrame } from './parts';
import type { Welcome } from './useWelcome';

/** One screen replacing another: a short rise in, a shorter fade out. */
function Screen({ id, children, className }: { id: string; children: ReactNode; className?: string }) {
  return (
    <motion.div key={id} data-screen={id} className={className}
      initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.12 } }}
      transition={{ duration: 0.28, ease: EASE }}>
      {children}
    </motion.div>
  );
}

/** Combined: one short form beside the picture, then the first action with the rest below it. */
export function Combined({ welcome }: { welcome: Welcome }) {
  const { invitations, name, organization, picture, tools, creatingNow } = welcome;
  return (
    <WelcomeFrame email={welcome.email}>
      <div className="mx-auto grid w-full max-w-6xl flex-1 grid-cols-[minmax(0,1fr)] items-center gap-x-16 gap-y-6 max-lg:content-start px-4 pb-12 pt-2 sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,460px)]">
        <OrganizationStrip state={picture} className="pt-2 lg:hidden" />
        <AnimatePresence mode="wait" initial={false}>
          {organization ? (
            <Screen key="ready" id="ready" className="space-y-6">
              <StepTitle focus sub="Start right away. The two things below help, and both can wait.">
                <span className="line-clamp-3">{organization} is ready</span>
              </StepTitle>
              <FirstActions welcome={welcome} />
              <Surface as="section" variant="glass" aria-labelledby="welcome-git" className="space-y-3.5 p-4 sm:p-5">
                <div>
                  <h2 id="welcome-git" className="font-semibold">Connect Git</h2>
                  <p className="text-sm text-muted-foreground">{gitReason(tools)}</p>
                </div>
                <GitProviders welcome={welcome} />
              </Surface>
              <Surface as="section" variant="glass" aria-labelledby="welcome-people" className="space-y-3.5 p-4 sm:p-5">
                <h2 id="welcome-people" className="font-semibold">Invite people</h2>
                <InvitePeople welcome={welcome} />
              </Surface>
            </Screen>
          ) : (
            <Screen key="create" id="create">
              <form className="space-y-7" onSubmit={(event) => { event.preventDefault(); if (name.canSubmit) welcome.create(); }}>
                <StepTitle sub="Name your organization and you are ready to go.">{`Welcome${welcome.hello}`}</StepTitle>
                <InvitationsFailed welcome={welcome} />
                <OrganizationNameField organization={name} size="lg" autoFocus />
                <ToolCards tools={tools} disabled={creatingNow} onChange={welcome.setTools} />
                <div className="space-y-3">
                  <InlineError>{welcome.createError}</InlineError>
                  <div className="flex flex-wrap items-center gap-3">
                    <GradientButton ramp="app" type="submit" disabled={!name.canSubmit || creatingNow} className="w-auto px-6 max-sm:w-full">
                      {creatingNow && <Loader2 className="mr-2 size-4 animate-spin" aria-hidden />}
                      {creatingNow ? 'Creating' : welcome.createError ? 'Try again' : 'Create organization'}
                    </GradientButton>
                    <BackToInvitations welcome={welcome} />
                  </div>
                </div>
                {invitations.length === 0 && <JoinInstead welcome={welcome} />}
              </form>
            </Screen>
          )}
        </AnimatePresence>
        <OrganizationPicture state={picture} className="mx-auto max-lg:hidden" />
      </div>
    </WelcomeFrame>
  );
}
