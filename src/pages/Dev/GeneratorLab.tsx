// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useSearchParams } from 'react-router-dom';
import { Page } from '@/components/layout/Page';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Surface } from '@/components/ui/surface';
import { useMountEffect } from '@/hooks/useMountEffect';
import { OneDialog, QuietDialog, RepositoryStep, StacksStep } from './generatorLab/create';
import { DESIGNS, SITUATIONS, STEPS, type Design, type Situation, type Step } from './generatorLab/model';
import { RepositoryScreen, RunScreen, WorkspaceScreen } from './generatorLab/pages';

/**
 * Development-only: the design lab for tools that generate OpenTofu configuration, with CDK Terrain
 * (docs/internal/plans/features/terraform/cdk-terrain-runs.md, D8). Three designs and the recommended
 * one, on the app's real components with fixed data. The address holds the choice, so a link opens
 * exactly one screen. Routed at /dev/generator-tools only in a development build (appRoutes.tsx).
 */

const DESIGN_ORDER: readonly Design[] = ['recommended', 'a', 'b', 'c'];
const THEMES = [{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }] as const;
type LabTheme = (typeof THEMES)[number]['value'];

function pick<T extends string>(value: string | null, allowed: readonly T[]): T {
  return allowed.find(a => a === value) ?? allowed[0];
}

/** The theme sits on the root element, as in the app, because the colour tokens are resolved there. */
function RootTheme({ dark }: { dark: boolean }) {
  useMountEffect(() => { document.documentElement.classList.toggle('dark', dark); });
  return null;
}

function Screen({ design, step, situation, go }: { design: Design; step: Step; situation: Situation; go: (step: Step) => void }) {
  const other = situation === 'other';
  const back = () => { go('repository'); };
  const done = () => { go('workspace'); };
  if (step === 'workspace') return <WorkspaceScreen design={design} changed={other} />;
  if (step === 'run') return <RunScreen design={design} failed={other} />;
  const found = step === 'stacks';
  const readable = found || !other;
  const next = () => { go(found ? 'workspace' : 'stacks'); };
  if (design === 'a') return <OneDialog readable={readable} found={found} failed={found && other} onNext={next} onBack={back} />;
  if (design === 'c') return <QuietDialog readable={readable} found={found} failed={found && other} onNext={next} onBack={back} />;
  if (!found) return <RepositoryStep readable={readable} onNext={next} />;
  if (design === 'b') return <RepositoryScreen changed={false} choosing failed={other} onNext={done} />;
  return <StacksStep failed={other} onBack={back} onNext={done} />;
}

export default function GeneratorLab() {
  const [params, setParams] = useSearchParams();
  const design = pick(params.get('design'), DESIGN_ORDER);
  const step = pick(params.get('step'), STEPS.map(s => s.value));
  const situation = pick<Situation>(params.get('situation'), ['normal', 'other']);
  const theme = pick<LabTheme>(params.get('theme'), ['light', 'dark']);
  const set = (change: Record<string, string>) => { setParams({ design, step, situation, theme, ...change }, { replace: true }); };
  const dark = theme === 'dark';

  return (
    <div>
      <RootTheme key={theme} dark={dark} />
      <div className="min-h-screen text-foreground" style={{ background: dark ? 'linear-gradient(to bottom right,#0b1020,#141a36 55%,#0b1020)' : 'linear-gradient(to bottom right,#f8fafc,#e7eefc 55%,#f8fafc)' }}>
        <header className="z-20 space-y-3 border-b bg-background px-4 py-3 sm:sticky sm:top-0 sm:px-6">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <h1 className="text-sm font-semibold">Design lab: CDK Terrain</h1>
            <SegmentedControl aria-label="Design" value={design} onValueChange={v => { set({ design: v }); }} options={DESIGN_ORDER.map(d => ({ value: d, label: DESIGNS[d].label }))} />
            <SegmentedControl aria-label="Theme" value={theme} onValueChange={v => { set({ theme: v }); }} options={[...THEMES]} />
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <SegmentedControl aria-label="Step" value={step} onValueChange={v => { set({ step: v, situation: 'normal' }); }} options={[...STEPS]} />
            <SegmentedControl aria-label="Situation" value={situation} onValueChange={v => { set({ situation: v }); }}
              options={[{ value: 'normal', label: SITUATIONS[step].normal }, { value: 'other', label: SITUATIONS[step].other }]} />
          </div>
        </header>
        <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
          <Surface variant="plain" className="space-y-1 p-4 text-sm">
            <p><b>{DESIGNS[design].name}.</b> {DESIGNS[design].idea}</p>
            <p className="text-muted-foreground">{DESIGNS[design].cost}</p>
          </Surface>
          <Page key={`${design}-${step}-${situation}`}>
            <Screen design={design} step={step} situation={situation} go={s => { set({ step: s, situation: 'normal' }); }} />
          </Page>
        </main>
      </div>
    </div>
  );
}
