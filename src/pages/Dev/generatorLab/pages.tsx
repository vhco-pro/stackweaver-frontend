// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState, type ReactNode } from 'react';
import { AlertTriangle, Clock, Copy, Edit, FolderOpen, Lock, Plus, Sparkles, Tag, Trash2, Unlock } from 'lucide-react';
import { BrandIcon } from '@/components/brand/BrandIcon';
import { PageHeader } from '@/components/layout/PageHeader';
import { MetaChip } from '@/components/runs/MetaChip';
import { PhaseBox } from '@/components/runs/PhaseBox';
import { ProviderIcon } from '@/components/runs/ProviderIcon';
import { StatusBadge } from '@/components/runs/StatusBadge';
import { TerminalOutput } from '@/components/runs/TerminalOutput';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Surface } from '@/components/ui/surface';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { metaIconTone } from '@/lib/metaChip';
import { dangerOutline, inlineLink } from '@/lib/surfaces';
import { cn } from '@/lib/utils';
import type { DisplayStatus } from '@/utils/runStatus';
import { RepositoryFacts, StackPicker, Summary } from './create';
import { COMMAND, PREPARE_ERROR, PREPARE_LOG, REPOSITORY, RESOURCES, STACKS, TOOL, type Design, type Resource } from './model';

function Fact({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return <div className="flex items-center gap-1.5 whitespace-nowrap text-muted-foreground">{icon}<span>{children}</span></div>;
}

function Crumbs({ parts }: { parts: string[] }) {
  return <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">{parts.map((p, i) => (
    <span key={p} className={cn(i === parts.length - 1 && 'font-medium text-foreground')}>{i > 0 && <span className="mr-2 font-normal text-muted-foreground">/</span>}{p}</span>
  ))}</div>;
}

/** The new and the vanished stack after the code changed. */
function ChangedStacks() {
  return (
    <Surface variant="notice" tone="amber" className="space-y-3 p-4 text-sm" role="status">
      <p className="flex items-center gap-2 font-medium"><AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />The stacks in the code changed</p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p><b>cache</b> is new and has no workspace.</p>
        <Button variant="outline" size="sm"><Plus className="mr-2 h-4 w-4" />Create workspace</Button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-amber-500/20 pt-3">
        <p><b>monitoring</b> is gone from the code. Its workspace and 6 resources still exist.</p>
        <Button variant="outline" size="sm">Open monitoring-prod</Button>
      </div>
    </Surface>
  );
}

const STATUS: Record<string, DisplayStatus> = { network: 'applied', database: 'applied', service: 'planned', monitoring: 'applied' };

/** The stacks of the repository with their workspaces, in run order. */
function StackList({ current, changed }: { current?: string; changed: boolean }) {
  const rows = changed ? STACKS.map(s => ({ ...s, gone: s.name === 'monitoring' })) : STACKS.map(s => ({ ...s, gone: false }));
  return (
    <ul className="divide-y divide-gray-200 dark:divide-white/5">
      {rows.map(stack => (
        <li key={stack.name} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-4 py-3 sm:grid-cols-[1fr_1fr_8rem]">
          <div>
            <p className="text-sm font-medium">{stack.name}{stack.name === current && <span className="ml-2 text-xs font-normal text-muted-foreground">This workspace</span>}</p>
            <p className={cn('text-xs text-muted-foreground', stack.gone && 'text-amber-700 dark:text-amber-400')}>{stack.gone ? 'No longer in the code' : stack.reads.length > 0 ? `Runs after ${stack.reads.join(' and ')}` : 'Runs on its own'}</p>
          </div>
          <Button variant="link" className={cn(inlineLink, 'justify-start max-sm:order-last')}>{stack.workspace}</Button>
          <span className="justify-self-end"><StatusBadge status={STATUS[stack.name]} /></span>
        </li>
      ))}
      {changed && (
        <li className="flex items-center justify-between gap-4 px-4 py-3">
          <div><p className="text-sm font-medium">cache</p><p className="text-xs text-amber-700 dark:text-amber-400">New in the code, runs after network</p></div>
          <Button variant="outline" size="sm"><Plus className="mr-2 h-4 w-4" />Create workspace</Button>
        </li>
      )}
    </ul>
  );
}

function LatestRun() {
  return (
    <div>
      <h2 className="mb-4 text-xl font-semibold">Latest Run</h2>
      <Surface variant="card" className="p-6">
        <div className="flex items-start justify-between gap-4">
          <div><p className="font-semibold">Use private subnets for the API</p><div className="mt-1"><MetaChip>main · 4f2a91c</MetaChip></div></div>
          <StatusBadge status="planned" />
        </div>
      </Surface>
    </div>
  );
}

const TABS = ['Overview', 'Runs', 'States', 'Variables', 'Tags', 'Notifications', 'Change Requests', 'Run Tasks', 'Team access'];

export function WorkspaceScreen({ design, changed }: { design: Design; changed: boolean }) {
  if (design === 'b') return <RepositoryScreen changed={changed} />;
  return (
    <>
      <Crumbs parts={['example-org', 'Workspaces', 'service-prod']} />
      <PageHeader
        title="service-prod"
        subtitle={<div className="text-sm text-muted-foreground">ID: ws-NA6TrVpFfVpuuftl <Copy className="mx-1 inline h-3.5 w-3.5" aria-hidden="true" /> platform</div>}
        stats={<>
          <Fact icon={<BrandIcon brand={TOOL} className="text-base" />}>{design === 'c' ? 'CDK Terrain' : 'CDK Terrain: service'}</Fact>
          <Fact icon={<Unlock className="h-4 w-4" />}>Unlocked</Fact>
          <Fact icon={<FolderOpen className="h-4 w-4" />}>Resources 12</Fact>
          <Fact icon={<Tag className="h-4 w-4" />}>Outputs 3</Fact>
          <Fact>OpenTofu 1.13.14</Fact>
          <Fact icon={<Clock className="h-4 w-4" />}>Updated 4 minutes ago</Fact>
        </>}
        actions={<>
          <Button variant="outline" size="sm"><Edit className="mr-2 h-4 w-4" />Edit</Button>
          <Button variant="outline" size="sm"><Lock className="mr-2 h-4 w-4" />Lock</Button>
          <Button variant="outline" size="sm" className={dangerOutline}><Trash2 className="mr-2 h-4 w-4" />Delete</Button>
        </>}
        action={<GradientButton ramp="app" className="w-auto px-4 py-2"><Plus className="mr-2 h-4 w-4" />New run</GradientButton>}
      />
      <Tabs value="Overview">
        <TabsList className="w-full justify-start overflow-x-auto [&>[role=tab]]:shrink-0 [&>[role=tab]]:grow">
          {TABS.map(t => <TabsTrigger key={t} value={t}>{t}</TabsTrigger>)}
        </TabsList>
      </Tabs>
      {design === 'a' && changed && <ChangedStacks />}
      {design === 'c' && (
        <Surface variant="notice" tone="blue" className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm" role="status">
          <span className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-blue-600 dark:text-blue-400" />{changed ? 'This repository has 1 new stack without a workspace: cache.' : 'This repository has 3 more stacks.'}</span>
          <Button variant="outline" size="sm">Add workspaces</Button>
        </Surface>
      )}
      <LatestRun />
      {design === 'recommended' && (
        <div>
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xl font-semibold">Stacks in this repository</h2>
            <p className="text-sm text-muted-foreground">{REPOSITORY} at 4f2a91c</p>
          </div>
          <Surface variant="card">
            <StackList current="service" changed={changed} />
            {changed && <p className="border-t border-gray-200 px-4 py-3 text-xs text-muted-foreground dark:border-white/5">Stackweaver never deletes a workspace by itself. Destroy the resources of monitoring-prod first, then delete it.</p>}
          </Surface>
        </div>
      )}
    </>
  );
}

/** B: a page for the repository. */
export function RepositoryScreen({ changed, choosing = false, failed = false, onNext }: { changed: boolean; choosing?: boolean; failed?: boolean; onNext?: () => void }) {
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(STACKS.map(s => s.name)));
  return (
    <>
      <Crumbs parts={['example-org', 'Repositories', REPOSITORY]} />
      <PageHeader title={REPOSITORY} stats={<RepositoryFacts />}
        actions={<Button variant="outline" size="sm"><Edit className="mr-2 h-4 w-4" />Edit</Button>}
        action={choosing && !failed
          ? <GradientButton ramp="app" className="w-auto px-4 py-2" onClick={onNext}>Create {chosen.size} workspaces</GradientButton>
          : <GradientButton ramp="app" className="w-auto px-4 py-2">Prepare again</GradientButton>} />
      {changed && <ChangedStacks />}
      {failed
        ? <PhaseBox phase="planning" title="Prepare failed" status="failed"><TerminalOutput content={PREPARE_ERROR} /></PhaseBox>
        : <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
          <div>
            <h2 className="mb-4 text-xl font-semibold">Stacks</h2>
            {choosing ? <div className="space-y-3"><StackPicker chosen={chosen} onChange={setChosen} /><Summary chosen={chosen} /></div> : <Surface variant="card"><StackList changed={changed} /></Surface>}
          </div>
          <div>
            <h2 className="mb-4 text-xl font-semibold">Preparations</h2>
            <Surface variant="card" className="divide-y divide-gray-200 dark:divide-white/5">
              {['4f2a91c', 'b81d034', '09ce7aa'].map((c, i) => (
                <div key={c} className="flex items-center justify-between px-4 py-3 text-sm"><span className="font-mono">{c}</span><span className="text-muted-foreground">{12 + i} s, 4 stacks</span></div>
              ))}
            </Surface>
          </div>
        </div>}
    </>
  );
}

type Names = 'code' | 'opentofu';

function ResourceRow({ resource, names, both }: { resource: Resource; names: Names; both: boolean }) {
  const code = <span className="font-medium text-foreground">service/{resource.construct}</span>;
  const address = <span className="font-mono text-muted-foreground">{resource.address}</span>;
  return (
    <div className="rounded-lg border px-4 py-3">
      <div className="flex items-start gap-2">
        <span className="mt-0.5"><ProviderIcon providerName={resource.provider} resourceType={resource.type} className="h-4 w-4" /></span>
        <span className="rounded-md bg-green-500/10 px-1.5 py-0.5 text-xs font-medium text-green-700 dark:text-green-400">Create</span>
        <div className="min-w-0 text-sm">
          <p className="wrap-anywhere">{names === 'code' ? code : address}</p>
          {both && <p className="mt-0.5 text-xs wrap-anywhere">{names === 'code' ? address : code}</p>}
        </div>
      </div>
    </div>
  );
}

function PlanContent({ design }: { design: Design }) {
  const [names, setNames] = useState<Names>(design === 'c' || design === 'a' ? 'opentofu' : 'code');
  const groups = [...new Set(RESOURCES.map(r => r.construct.split('/')[0]))];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm"><b className="text-lg">4</b> to create, <b className="text-lg">0</b> to change, <b className="text-lg">0</b> to destroy</p>
        {design === 'c' && <SegmentedControl aria-label="Resource names" value={names} onValueChange={setNames} options={[{ value: 'opentofu', label: 'OpenTofu names' }, { value: 'code', label: 'Names in code' }]} />}
      </div>
      {design === 'b' ? groups.map(g => (
        <div key={g} className="space-y-2 border-l-2 border-violet-500/40 pl-4">
          <h3 className="text-sm font-semibold">service/{g}</h3>
          {RESOURCES.filter(r => r.construct.startsWith(`${g}/`)).map(r => <ResourceRow key={r.address} resource={r} names="code" both />)}
        </div>
      )) : <div className="space-y-2">{RESOURCES.map(r => <ResourceRow key={r.address} resource={r} names={names} both={design !== 'c'} />)}</div>}
    </div>
  );
}

const SHARED = 'Shared with the runs of network-prod, database-prod and monitoring-prod for this commit.';

export function RunScreen({ design, failed }: { design: Design; failed: boolean }) {
  const title = <>Prepare {failed ? 'failed' : 'finished'}</>;
  const label = failed ? 'Prepare failed' : 'Prepared';
  const mark = <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><BrandIcon brand={TOOL} className="text-base" /><span className="max-sm:hidden">CDK Terrain · 12 s</span></span>;
  return (
    <>
      <Crumbs parts={['example-org', 'service-prod', 'run-ToiFFd25aGL1EuUq']} />
      <PageHeader title="Plan and Apply" backTo={{ to: '#', label: 'Back to workspace' }}
        subtitle={<div className="flex items-center gap-3"><StatusBadge status={failed ? 'errored' : 'planned'} /><span className="text-sm text-muted-foreground">4m ago</span></div>}
        stats={<div className="flex flex-wrap items-center gap-2">
          <MetaChip>main · 4f2a91c</MetaChip>
          <MetaChip icon={<BrandIcon brand={TOOL} className="text-sm" />}>CDK Terrain</MetaChip>
          <MetaChip icon={<Clock className={cn('h-3.5 w-3.5', metaIconTone.launcher)} />}>hosted</MetaChip>
          <MetaChip><span className="font-mono">run-ToiFFd25aGL1EuUq</span></MetaChip>
        </div>} />
      <div className="space-y-6">
        {design !== 'c' && (
          <PhaseBox phase="planning" title={label} status={failed ? 'failed' : 'completed'} defaultExpanded={failed || design === 'a'} headerActions={mark}>
            <div className="space-y-3">
              {failed
                ? <p className="text-sm" role="alert">The command ended with exit code 1. No plan ran, and nothing changed.</p>
                : <p className="text-sm text-muted-foreground">{SHARED}</p>}
              <TerminalOutput content={failed ? PREPARE_ERROR : PREPARE_LOG} />
              <p className="text-xs text-muted-foreground">Ran <code>{COMMAND}</code> in Node.js 26, without cloud access, variables or state.</p>
            </div>
          </PhaseBox>
        )}
        <PhaseBox phase="planning" title={failed ? 'Plan Phase' : 'Plan Finished'} status={failed ? (design === 'c' ? 'failed' : 'cancelled') : 'completed'} defaultExpanded={!failed || design === 'c'}
          actionButtons={failed ? undefined : <div className="flex gap-2"><GradientButton ramp="app" className="w-auto px-4 py-2">Apply</GradientButton><Button variant="outline">Discard</Button></div>}>
          <div className="space-y-4">
            {design === 'c' && <details className="rounded-lg border px-4 py-3 text-sm" open={failed}>
              <summary className="cursor-pointer text-muted-foreground"><BrandIcon brand={TOOL} className="mx-1 text-base" />{title} in 12 s</summary>
              <div className="mt-3"><TerminalOutput content={failed ? PREPARE_ERROR : PREPARE_LOG} /></div>
            </details>}
            {failed ? design !== 'c' && <p className="text-sm text-muted-foreground">Not started.</p> : <PlanContent design={design} />}
          </div>
        </PhaseBox>
      </div>
    </>
  );
}
