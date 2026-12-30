// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState, type ReactNode } from 'react';
import { ArrowRight, Check, ChevronDown, ChevronRight, GitBranch, Lock, X } from 'lucide-react';
import { BrandIcon } from '@/components/brand/BrandIcon';
import { TerminalOutput } from '@/components/runs/TerminalOutput';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field } from '@/components/ui/field';
import { GradientButton } from '@/components/ui/gradient-button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Surface } from '@/components/ui/surface';
import { brandById } from '@/lib/brands';
import { COMMAND, PREPARE_ERROR, REPOSITORY, STACKS, TOOL } from './model';

/** The Create Workspace dialog's own frame, drawn in the page so the designs can be compared. */
export function DialogFrame({ title, description, children, footer }: { title: string; description: string; children: ReactNode; footer: ReactNode }) {
  return (
    <Surface variant="sheet" className="relative mx-auto w-full max-w-2xl p-6" role="group" aria-label={title}>
      <X className="absolute right-6 top-6 h-4 w-4 text-muted-foreground" aria-hidden="true" />
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mb-5 text-sm text-muted-foreground">{description}</p>
      <div className="space-y-4">{children}</div>
      <div className="mt-6 flex flex-wrap justify-end gap-2">{footer}</div>
    </Surface>
  );
}

function StaticSelect({ id, label, value, options = [value] }: { id: string; label: string; value: string; options?: string[] }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Select defaultValue={value}>
        <SelectTrigger id={id}><SelectValue /></SelectTrigger>
        <SelectContent>{options.map(o => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  );
}

/** Project, connection, repository and branch, as today's dialog asks for them. */
function SourceFields() {
  const github = brandById('github');
  return (
    <>
      <StaticSelect id="lab-project" label="Project *" value="platform" />
      <div className="space-y-2">
        <p className="text-sm font-medium leading-none">VCS Connection (Optional)</p>
        <div className="flex items-center gap-3 rounded-xl border-2 border-primary/50 p-3">
          {github && <BrandIcon brand={github} className="text-2xl" />}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">example-org</p>
            <p className="text-xs text-muted-foreground">GitHub App</p>
          </div>
          <Check className="h-4 w-4 text-primary" aria-label="Selected" />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <StaticSelect id="lab-repository" label="Repository *" value={REPOSITORY} />
        <StaticSelect id="lab-branch" label="Branch *" value="main" />
      </div>
    </>
  );
}

function ToolSettings() {
  return (
    <div className="space-y-4 border-t pt-4">
      <Field label="Directory" hint="Where the command starts"><Input defaultValue="." /></Field>
      <Field label="Command" hint="Runs before each plan, without cloud access, variables or state"><Input defaultValue={COMMAND} /></Field>
      <StaticSelect id="lab-image" label="Image" value="Node.js 26 (default)" options={['Node.js 26 (default)', 'platform-tools']} />
    </div>
  );
}

/** What Stackweaver recognized, or the question when it cannot read the repository's files. */
function ToolCard({ readable }: { readable: boolean }) {
  const [open, setOpen] = useState(false);
  if (!readable) {
    return (
      <div className="space-y-2">
        <Label htmlFor="lab-tool">What is in this repository?</Label>
        <Select defaultValue="cdk-terrain">
          <SelectTrigger id="lab-tool"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="opentofu">OpenTofu configuration</SelectItem>
            <SelectItem value="cdk-terrain">CDK Terrain</SelectItem>
            <SelectItem value="custom">Another tool that generates OpenTofu</SelectItem>
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">This Git server does not let Stackweaver read files before a run.</p>
      </div>
    );
  }
  return (
    <Surface variant="notice" tone="purple" className="space-y-4 p-4">
      <div className="flex flex-wrap items-start gap-3">
        <BrandIcon brand={TOOL} className="text-3xl" />
        <div className="min-w-48 flex-1">
          <p className="font-medium">CDK Terrain project</p>
          <p className="text-sm text-muted-foreground">TypeScript with npm, from <code>cdktf.json</code>. Stackweaver generates the configuration before each plan.</p>
        </div>
        <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => { setOpen(!open); }}>
          Customize{open ? <ChevronDown className="ml-1 h-4 w-4" /> : <ChevronRight className="ml-1 h-4 w-4" />}
        </Button>
      </div>
      {open && <ToolSettings />}
    </Surface>
  );
}

function reads(names: readonly string[]) {
  return names.length === 0 ? 'Reads no other stack' : `Reads ${names.join(' and ')}`;
}

/** The stacks in run order, each with the workspace it becomes. */
export function StackPicker({ chosen, onChange }: { chosen: ReadonlySet<string>; onChange: (next: Set<string>) => void }) {
  const [names, setNames] = useState<Record<string, string>>({});
  return (
    <ul className="divide-y rounded-lg border">
      {STACKS.map(stack => {
        const on = chosen.has(stack.name);
        const name = names[stack.name] ?? stack.workspace;
        return (
          <li key={stack.name} className="grid gap-x-4 gap-y-2 p-3 sm:grid-cols-[1fr_15rem] sm:items-center">
            <div className="flex items-start gap-3">
              <Checkbox id={`lab-stack-${stack.name}`} className="mt-0.5" checked={on} onCheckedChange={() => {
                const next = new Set(chosen);
                if (on) next.delete(stack.name); else next.add(stack.name);
                onChange(next);
              }} />
              <label htmlFor={`lab-stack-${stack.name}`} className="min-w-0 cursor-pointer">
                <span className="block text-sm font-medium">{stack.name}</span>
                <span className="block text-xs text-muted-foreground">{reads(stack.reads)}</span>
              </label>
            </div>
            <div>
              <Input aria-label={`Workspace for ${stack.name}`} value={name} disabled={!on}
                onChange={e => { setNames({ ...names, [stack.name]: e.target.value }); }} />
              {on && name !== stack.workspace && <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">The code calls it {stack.workspace}. Other stacks look for that name.</p>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function triggers(chosen: ReadonlySet<string>) {
  return STACKS.filter(s => chosen.has(s.name)).flatMap(s => s.reads.filter(r => chosen.has(r))).length;
}

export function Summary({ chosen }: { chosen: ReadonlySet<string> }) {
  const n = triggers(chosen);
  return (
    <p className="text-sm text-muted-foreground">
      {n > 0 && `${n} run ${n === 1 ? 'trigger connects' : 'triggers connect'} them in this order. `}
      Nothing runs yet, and automatic apply is off.
    </p>
  );
}

const createLabel = (n: number) => `Create ${n} ${n === 1 ? 'workspace' : 'workspaces'}`;
const allStacks = () => new Set(STACKS.map(s => s.name));

function PrepareFailed({ onBack }: { onBack: () => void }) {
  return (
    <div className="space-y-3">
      <Surface variant="notice" tone="red" className="p-4 text-sm" role="alert">
        <p className="font-medium">The command failed with exit code 1</p>
        <p className="text-muted-foreground">Fix the code and push it, or change the command.</p>
      </Surface>
      <TerminalOutput content={PREPARE_ERROR} />
      <Button variant="outline" size="sm" onClick={onBack}>Change the command</Button>
    </div>
  );
}

const DESCRIPTION = 'Create a new OpenTofu workspace. Connect a VCS repository to enable automatic runs.';

/** Recommended: the first step asks for the repository only, because the stacks bring the names. */
export function RepositoryStep({ readable, onNext }: { readable: boolean; onNext: () => void }) {
  return (
    <DialogFrame title="Create Workspace" description={DESCRIPTION} footer={<>
      <Button variant="ghost">Use one workspace without the tool</Button>
      <GradientButton ramp="app" className="w-auto px-4 py-2" onClick={onNext}>Find stacks<ArrowRight className="ml-2 h-4 w-4" /></GradientButton>
    </>}>
      <SourceFields />
      <ToolCard readable={readable} />
    </DialogFrame>
  );
}

export function StacksStep({ failed, onBack, onNext }: { failed: boolean; onBack: () => void; onNext: () => void }) {
  const [chosen, setChosen] = useState<Set<string>>(allStacks);
  return (
    <DialogFrame title={failed ? 'Stackweaver could not read the stacks' : '4 stacks in example-org/platform'}
      description={failed ? 'Your code ran, but it stopped before it wrote the stacks.' : 'Each stack becomes a workspace with its own state. They are listed in the order they run.'}
      footer={<>
        <Button variant="outline" onClick={onBack}>Back</Button>
        {failed
          ? <GradientButton ramp="app" className="w-auto px-4 py-2">Try again</GradientButton>
          : <GradientButton ramp="app" className="w-auto px-4 py-2" disabled={chosen.size === 0} onClick={onNext}>{createLabel(chosen.size)}</GradientButton>}
      </>}>
      {failed ? <PrepareFailed onBack={onBack} /> : <><StackPicker chosen={chosen} onChange={setChosen} /><Summary chosen={chosen} /></>}
    </DialogFrame>
  );
}

/** A: one long dialog; the stacks appear below the repository. */
export function OneDialog({ readable, found, failed, onNext, onBack }: { readable: boolean; found: boolean; failed: boolean; onNext: () => void; onBack: () => void }) {
  const [chosen, setChosen] = useState<Set<string>>(allStacks);
  return (
    <DialogFrame title="Create Workspace" description={DESCRIPTION} footer={<>
      <Button variant="outline">Cancel</Button>
      <GradientButton ramp="app" className="w-auto px-4 py-2" disabled={found && failed} onClick={onNext}>{found ? createLabel(chosen.size) : 'Find stacks'}</GradientButton>
    </>}>
      <SourceFields />
      <ToolCard readable={readable} />
      {found && (failed ? <PrepareFailed onBack={onBack} /> : <div className="space-y-2">
        <p className="text-sm font-medium leading-none">Stacks</p>
        <StackPicker chosen={chosen} onChange={setChosen} />
        <Summary chosen={chosen} />
      </div>)}
      <StaticSelect id="lab-version" label="OpenTofu Version" value="Inherit" />
      <StaticSelect id="lab-mode" label="Execution Mode" value="Inherit" />
    </DialogFrame>
  );
}

/** C: today's dialog with one extra line and one stack to choose. */
export function QuietDialog({ readable, found, failed, onNext, onBack }: { readable: boolean; found: boolean; failed: boolean; onNext: () => void; onBack: () => void }) {
  return (
    <DialogFrame title="Create Workspace" description={DESCRIPTION} footer={<>
      <Button variant="outline">Cancel</Button>
      <GradientButton ramp="app" className="w-auto px-4 py-2" onClick={onNext}>Create Workspace</GradientButton>
    </>}>
      <Field label="Name *" hint="Alphanumeric characters, hyphens, and underscores only" hintSize="sm"><Input defaultValue={found && !failed ? 'network-prod' : 'platform'} /></Field>
      <SourceFields />
      {readable
        ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><BrandIcon brand={TOOL} className="text-base" />CDK Terrain is prepared before each plan.</p>
        : <ToolCard readable={false} />}
      {found && (failed ? <PrepareFailed onBack={onBack} /> : <StaticSelect id="lab-one-stack" label="Stack *" value="network" options={STACKS.map(s => s.name)} />)}
    </DialogFrame>
  );
}

/** Small facts shown beside a repository name. */
export function RepositoryFacts() {
  return (
    <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
      <span className="flex items-center gap-1.5"><BrandIcon brand={TOOL} className="text-base" />CDK Terrain</span>
      <span className="flex items-center gap-1.5"><GitBranch className="h-4 w-4" />main</span>
      <span className="flex items-center gap-1.5"><Lock className="h-4 w-4" />Runs without cloud access</span>
    </span>
  );
}
