// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, ArrowRight, Building2, ChevronRight, GitBranch, Loader2, Mail, Sparkles, UsersRound, Wrench } from 'lucide-react';
import type { WelcomeTool } from '@/api/welcome';
import { OrganizationNameField } from '@/components/organizations/OrganizationNameField';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { Surface } from '@/components/ui/surface';
import { cn } from '@/lib/utils';
import { EASE, gitReason, TOOLS } from './model';
import { FirstActions, GitProviders, InlineError, InvitationsFailed, InvitePeople, StepTitle, ToolIcon, WelcomeFrame } from './parts';
import type { Welcome } from './useWelcome';

type Card = 'welcome' | 'name' | 'tools' | 'git' | 'people';
const NUMBERED: Card[] = ['name', 'tools', 'git', 'people'];
const SHORT: Record<Card, string> = { welcome: '', name: 'Name', tools: 'Start with', git: 'Git', people: 'People' };

/** A soft field behind the card: two lights in the app's ramp and a fine dot grid that fades out. */
function Backdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 -top-24 overflow-hidden">
      <div className="absolute inset-0 text-indigo-950/12 [background-image:radial-gradient(currentColor_1px,transparent_1px)] [background-size:22px_22px] [mask-image:radial-gradient(ellipse_60%_60%_at_50%_45%,black,transparent)] dark:text-white/14" />
      <div className="absolute left-1/2 top-1/3 size-[620px] -translate-x-[80%] -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,rgb(139_92_246/0.22),transparent)]" />
      <div className="absolute left-1/2 top-1/2 size-[680px] -translate-x-[15%] -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,rgb(59_130_246/0.20),transparent)]" />
    </div>
  );
}

function CardIcon({ children }: { children: ReactNode }) {
  return (
    <span aria-hidden className="mx-auto mb-5 grid size-14 place-items-center rounded-2xl border border-indigo-500/25 bg-gradient-to-br from-violet-500/15 to-blue-500/15 text-indigo-600 dark:text-indigo-300 [&_svg]:size-6">
      {children}
    </span>
  );
}

/** A whole-card choice that moves on by itself. */
function ChoiceCard({ icon, title, text, onClick, busy, disabled, className }: {
  icon: ReactNode; title: string; text: string; onClick: () => void; busy?: boolean; disabled?: boolean; className?: string;
}) {
  return (
    <Surface asChild variant="tile" interactive="border">
      <button type="button" disabled={disabled} onClick={onClick}
        className={cn('flex w-full items-center gap-4 p-4 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-default disabled:opacity-60 dark:focus-visible:outline-blue-400 sm:p-5', className)}>
        <span aria-hidden className="flex w-12 shrink-0 justify-center gap-1 text-2xl text-indigo-600 dark:text-indigo-300 [&_svg]:size-6">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{title}</span>
          <span className="block text-sm text-muted-foreground">{text}</span>
        </span>
        {busy ? <Loader2 className="size-5 shrink-0 animate-spin text-muted-foreground" aria-hidden /> : <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />}
      </button>
    </Surface>
  );
}

/** One at a time: a glass card on a soft field, with one large question per screen. */
export function OneAtATime({ welcome }: { welcome: Welcome }) {
  const { tools, step, creatingNow } = welcome;
  const [back, setBack] = useState(false);
  const [chosen, setChosen] = useState<WelcomeTool[]>();
  const card: Card = welcome.organization || welcome.creating ? step : 'welcome';
  const number = NUMBERED.indexOf(card);

  /** Moves on, or back, which only changes the side the next card comes from. */
  const go = (move: () => void, backwards = false) => {
    setBack(backwards);
    move();
  };
  const choose = (next: WelcomeTool[]) => {
    setChosen(next);
    go(() => { welcome.create(next); });
  };

  return (
    <WelcomeFrame email={welcome.email} className="relative">
      <Backdrop />
      <div className="relative m-auto w-full max-w-[600px] px-4 pb-16 pt-4">
        <Surface variant="glass" className="overflow-hidden p-5 sm:p-9">
          {number >= 0 && (
            <div className="mb-8">
              <div className="mb-2 flex justify-between text-sm">
                <span className="text-muted-foreground">Step {number + 1} of 4</span>
                <span className="font-medium">{SHORT[card]}</span>
              </div>
              <div role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={4} aria-valuenow={number + 1} className="h-1.5 overflow-hidden rounded-full bg-slate-900/10 dark:bg-white/10">
                <motion.div className="h-full origin-left rounded-full bg-gradient-to-r from-violet-500 via-indigo-500 to-blue-500"
                  initial={false} animate={{ scaleX: (number + 1) / 4 }} transition={{ duration: 0.4, ease: EASE }} />
              </div>
            </div>
          )}
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={card} data-screen={card}
              initial={{ opacity: 0, x: back ? -28 : 28 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, transition: { duration: 0.12 } }}
              transition={{ duration: 0.28, ease: EASE }}>

              {card === 'welcome' && (
                <div className="space-y-6">
                  <div className="text-center">
                    <CardIcon><Sparkles /></CardIcon>
                    <StepTitle focus sub="Four short steps and you are ready to go.">{`Welcome${welcome.hello}`}</StepTitle>
                  </div>
                  <InvitationsFailed welcome={welcome} />
                  <div className="space-y-3">
                    <ChoiceCard icon={<Building2 />} title="Create an organization" text="For your company, your team or yourself" onClick={() => { go(welcome.startCreating); }} />
                    <ChoiceCard icon={<Mail />} title="Join your team" text="They already use this Stackweaver" onClick={welcome.ask} />
                  </div>
                </div>
              )}

              {card === 'name' && (
                <form className="space-y-8" onSubmit={(event) => { event.preventDefault(); if (welcome.name.canSubmit) go(() => { welcome.goTo('tools'); }); }}>
                  <div className="text-center"><CardIcon><Building2 /></CardIcon><StepTitle>What is it called?</StepTitle></div>
                  <OrganizationNameField organization={welcome.name} size="xl" autoFocus />
                  <Footer onBack={() => { go(welcome.stopCreating, true); }}>
                    <GradientButton ramp="app" type="submit" disabled={!welcome.name.canSubmit} className="w-auto px-6">Continue <ArrowRight className="ml-2 size-4" aria-hidden /></GradientButton>
                  </Footer>
                </form>
              )}

              {card === 'tools' && (
                <div className="space-y-8">
                  <div className="text-center"><CardIcon><Wrench /></CardIcon><StepTitle focus sub="Nothing is hidden later. It only decides where you start.">What do you start with?</StepTitle></div>
                  <div className="space-y-3">
                    {TOOLS.map(({ value, label, text }) => (
                      <ChoiceCard key={value} icon={<ToolIcon tool={value} />} title={label} text={text} disabled={creatingNow} busy={creatingNow && chosen?.length === 1 && chosen[0] === value} onClick={() => { choose([value]); }} />
                    ))}
                    <ChoiceCard icon={TOOLS.map(({ value }) => <ToolIcon key={value} tool={value} />)} title="Both" text="Build it with OpenTofu, set it up with Ansible" disabled={creatingNow} busy={creatingNow && chosen?.length === 2} onClick={() => { choose(['opentofu', 'ansible']); }} />
                  </div>
                  <InlineError>{welcome.createError}</InlineError>
                  <Footer onBack={() => { go(() => { welcome.goTo('name'); }, true); }} />
                </div>
              )}

              {card === 'git' && (
                <div className="space-y-8">
                  <div className="text-center"><CardIcon><GitBranch /></CardIcon><StepTitle focus sub={gitReason(tools)}>Where is your code?</StepTitle></div>
                  <GitProviders welcome={welcome} />
                  <Footer>
                    <GradientButton ramp="app" className="w-auto px-6" onClick={() => { go(() => { welcome.saveStep('people'); }); }}>{welcome.git.connections.length ? 'Continue' : 'Skip for now'} <ArrowRight className="ml-2 size-4" aria-hidden /></GradientButton>
                  </Footer>
                </div>
              )}

              {card === 'people' && (
                <div className="space-y-8">
                  <div className="text-center"><CardIcon><UsersRound /></CardIcon><StepTitle sub="You can also do this later, under Users and teams.">Who works with you?</StepTitle></div>
                  <InvitePeople welcome={welcome} autoFocus />
                  <Footer onBack={() => { go(() => { welcome.saveStep('git'); }, true); }}><FirstActions welcome={welcome} /></Footer>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </Surface>
      </div>
    </WelcomeFrame>
  );
}

function Footer({ onBack, children }: { onBack?: () => void; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      {onBack ? <Button type="button" variant="ghost" onClick={onBack}><ArrowLeft className="mr-2 size-4" aria-hidden /> Back</Button> : <span />}
      {children}
    </div>
  );
}
