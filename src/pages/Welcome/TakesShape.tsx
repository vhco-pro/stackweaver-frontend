// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { ReactNode } from 'react';
import { motion, useReducedMotionConfig } from 'motion/react';
import { Check, Loader2 } from 'lucide-react';
import { OrganizationNameField } from '@/components/organizations/OrganizationNameField';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { cn } from '@/lib/utils';
import { EASE, gitReason, TOOLS } from './model';
import { OrganizationPicture, OrganizationStrip } from './OrganizationPicture';
import { BackToInvitations, FirstActions, GitProviders, InlineError, InvitationsFailed, InvitePeople, JoinInstead, StepTitle, ToolCards, WelcomeFrame } from './parts';
import type { Welcome } from './useWelcome';

type Question = Welcome['step'];
const ORDER: Question[] = ['name', 'tools', 'git', 'people'];

/** One row of the list: a number, a title, and either its question, its answer or nothing yet. */
function Row({ step, current, title, answer, onChange, last, children }: {
  step: Question; current: Question; title: string; answer?: ReactNode; onChange?: () => void; last?: boolean; children: ReactNode;
}) {
  // With reduced motion a row is at its new place at once, without a frame at the old one.
  const still = useReducedMotionConfig();
  const index = ORDER.indexOf(step);
  const open = step === current;
  const done = index < ORDER.indexOf(current);
  return (
    <motion.li layout={still ? false : 'position'} transition={{ duration: 0.3, ease: EASE }} aria-current={open ? 'step' : undefined} className="relative flex gap-4 pb-7">
      {!last && <span aria-hidden className={cn('absolute bottom-0 left-4 top-9 w-px -translate-x-1/2', done ? 'bg-indigo-500' : 'bg-slate-300 dark:bg-white/12')} />}
      <span aria-hidden className={cn(
        'grid size-8 shrink-0 place-items-center rounded-full border text-sm font-semibold transition-[background-color,border-color,color] duration-200',
        done ? 'border-indigo-600 bg-indigo-600 text-white' : open ? 'border-indigo-500 text-indigo-700 dark:text-indigo-300' : 'border-slate-300 text-muted-foreground dark:border-white/15',
      )}>
        {done ? <Check className="size-4" /> : index + 1}
      </span>
      <div className="min-w-0 flex-1 pt-1">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className={cn('font-semibold', !open && !done && 'text-muted-foreground')}>{title}</h2>
          {done && onChange && <Button type="button" variant="link" className="h-auto p-0 text-violet-700 underline max-sm:h-auto dark:text-violet-400" onClick={onChange}>Change</Button>}
        </div>
        {done && answer && <p className="mt-0.5 text-sm text-muted-foreground [overflow-wrap:anywhere]">{answer}</p>}
        {open && (
          <motion.div data-screen={step} initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: EASE }} className="mt-4 space-y-5">
            {children}
          </motion.div>
        )}
      </div>
    </motion.li>
  );
}

/** Takes shape: every step in view on the left, the organization being built on the right. */
export function TakesShape({ welcome }: { welcome: Welcome }) {
  const { step, name, tools, picture, organization, creatingNow, invitations } = welcome;
  return (
    <WelcomeFrame email={welcome.email}>
      <div className="grid flex-1 grid-cols-[minmax(0,1fr)] lg:grid-cols-2">
        <div className="mx-auto w-full max-w-xl px-4 pb-12 pt-4 sm:px-8 lg:pt-10">
          <OrganizationStrip state={picture} className="mb-7 lg:hidden" />
          <StepTitle className="mb-9" sub="Set up your organization and watch it take shape.">{`Welcome${welcome.hello}`}</StepTitle>
          <div className="mb-7 empty:hidden"><InvitationsFailed welcome={welcome} /></div>
          <ol>
            <Row step="name" current={step} title="Name your organization" answer={organization ?? name.name}
              onChange={organization ? undefined : () => { welcome.goTo('name'); }}>
              <form className="space-y-5" onSubmit={(event) => { event.preventDefault(); if (name.canSubmit) welcome.goTo('tools'); }}>
                <OrganizationNameField organization={name} size="lg" autoFocus />
                <div className="flex flex-wrap items-center gap-3">
                  <GradientButton ramp="app" type="submit" disabled={!name.canSubmit} className="w-auto px-6">Continue</GradientButton>
                  <BackToInvitations welcome={welcome} />
                </div>
              </form>
              {invitations.length === 0 && <JoinInstead welcome={welcome} />}
            </Row>
            <Row step="tools" current={step} title="Choose what you start with" answer={TOOLS.filter(({ value }) => tools.includes(value)).map(({ label }) => label).join(' and ')}>
              <ToolCards quiet tools={tools} disabled={creatingNow} onChange={welcome.setTools} />
              <InlineError>{welcome.createError ?? (name.state.kind === 'problem' ? name.state.message : undefined)}</InlineError>
              <GradientButton ramp="app" autoFocus disabled={creatingNow || !name.canSubmit} className="w-auto px-6" onClick={() => { welcome.create(); }}>
                {creatingNow && <Loader2 className="mr-2 size-4 animate-spin" aria-hidden />}
                {creatingNow ? 'Creating' : 'Create organization'}
              </GradientButton>
            </Row>
            <Row step="git" current={step} title="Connect Git" answer={picture.git.length ? picture.git.join(', ') : 'Skipped for now'} onChange={() => { welcome.saveStep('git'); }}>
              <p className="text-sm text-muted-foreground">{gitReason(tools)}</p>
              <GitProviders welcome={welcome} />
              <GradientButton ramp="app" className="w-auto px-6" onClick={() => { welcome.saveStep('people'); }}>{picture.git.length ? 'Continue' : 'Skip for now'}</GradientButton>
            </Row>
            <Row step="people" current={step} title="Invite people" last>
              <InvitePeople welcome={welcome} autoFocus />
              <FirstActions welcome={welcome} />
            </Row>
          </ol>
        </div>
        <div className="relative hidden items-start justify-center border-l border-gray-200 bg-white/40 px-10 pt-16 dark:border-white/5 dark:bg-white/[0.02] lg:flex">
          <OrganizationPicture state={picture} className="sticky top-10" />
        </div>
      </div>
    </WelcomeFrame>
  );
}
