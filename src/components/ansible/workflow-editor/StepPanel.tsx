// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { ListPlus, Trash2, X } from 'lucide-react';
import { ReadError } from '@/components/layout/ReadError';
import { Button } from '@/components/ui/button';
import { Callout } from '@/components/ui/callout';
import { Combobox } from '@/components/ui/combobox';
import { Field, FieldError, FieldHint } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioOption } from '@/components/ui/radio-group';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { textScale } from '@/lib/controlStyles';
import { rampVars, useRamp } from '@/lib/ramps';
import { dangerOutline } from '@/lib/surfaces';
import { cn } from '@/lib/utils';
import type { WorkflowEdgeCondition } from '@/api/ansible';
import type { Mark } from './drafts';
import { changeStep, freeName, inRunOrder, linksTo, nameOf, neverStarts, setLinksTo, startWords, stepsBehind, type Graph, type Link, type Step } from './graph';
import { useSourceOptions, type Templates } from './lookups';
import { changeType, cleared, possibleParents, STEP_TYPES, stepType, takes, unusedSettings, type PromptedSetting } from './settings';
import { storedVariables } from './variables';

interface StepPanelProps {
  graph: Graph;
  step: Step;
  marks: Mark[];
  orgName: string;
  templates: Templates;
  sourceName?: string | null;
  /** The workflow's own limit, which wins over that of a step. */
  workflowLimit?: string;
  canEdit: boolean;
  onChange: (graph: Graph) => void;
  onInsert: (link: Link) => void;
  onRemove: () => void;
  onClose: () => void;
}

/** What one step does and when it starts. Changes go into the draft as they are made. */
export function StepPanel(props: StepPanelProps) {
  const { graph, step, canEdit, onRemove, onClose } = props;
  const ramp = useRamp();
  return (
    <Sheet open onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-lg" style={rampVars(ramp)}>
        <SheetHeader className="border-b px-5 py-4 pr-12 text-left">
          <SheetTitle className="break-words">{step.name || 'New step'}</SheetTitle>
          <SheetDescription>{startWords(graph, step)}</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5">
          <StepFields {...props} />
        </div>
        <div className="flex items-center justify-between gap-2 border-t px-5 py-3">
          {canEdit ? (
            <Button variant="outline" className={dangerOutline} onClick={onRemove}>
              <Trash2 className="size-4" />
              Remove step
            </Button>
          ) : <span />}
          <Button variant="outline" onClick={onClose}>{canEdit ? 'Done' : 'Close'}</Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

const variablesError = (text: string) => {
  try {
    storedVariables(text);
    return undefined;
  } catch (err: unknown) {
    return err instanceof Error ? err.message : 'These variables cannot be read.';
  }
};

const PROMPTED: { setting: Exclude<PromptedSetting, 'variables'>; label: string; field: string; hint?: string }[] = [
  { setting: 'limit', label: 'Limit', field: 'limit' },
  { setting: 'tags', label: 'Tags', field: 'tags' },
  { setting: 'skipTags', label: 'Skip tags', field: 'skip-tags' },
];

function StepFields({ graph, step, marks, orgName, templates, sourceName, workflowLimit, canEdit, onChange, onInsert }: StepPanelProps) {
  const [clearedNote, setClearedNote] = useState<string>();
  const type = stepType(step.type);
  const editable = canEdit && type.known;
  const template = templates.templateOf(step);
  const sources = useSourceOptions(orgName, editable && step.type === 'inventory_sync');
  const unused = unusedSettings(step, template);
  const set = (change: Partial<Step>) => { onChange(changeStep(graph, step.key, change)); };
  const errorAt = (field: string) => marks.filter((mark) => mark.field === field).map((mark) => mark.text).join(' ') || undefined;
  const placed = new Set(['identifier', 'node-type', 'job-template', 'inventory-source', 'extra-vars', 'limit', 'tags', 'skip-tags', 'approval-timeout', 'approval-message', 'links']);
  const others = marks.filter((mark) => !placed.has(mark.field));

  const chooseType = (next: string) => {
    const { change, cleared: names } = changeType(step, next);
    set(change);
    setClearedNote(names.length ? `Cleared, because this type does not use it: ${names.join(', ')}.` : undefined);
  };
  const chooseTemplate = (id: string) => {
    const name = templates.data?.get(id)?.name ?? '';
    set({ templateId: id, templateName: name, ...(step.name.trim() ? {} : { name: freeName(graph, name, step.key) }) });
  };
  const chooseSource = (id: string) => {
    const name = sources.options.find((option) => option.value === id)?.label.split(' / ').pop() ?? '';
    set({ sourceId: id, sourceDeleted: false, inventoryId: undefined, ...(step.name.trim() ? {} : { name: freeName(graph, `Sync ${name}`, step.key) }) });
  };
  const templateOptions = [...(templates.data?.values() ?? [])].map((t) => ({ value: t.id, label: t.name }));
  if (step.templateId && !templateOptions.some((option) => option.value === step.templateId)) {
    templateOptions.unshift({ value: step.templateId, label: step.templateName || 'A job template you may not view' });
  }
  const sourceOptions = [...sources.options];
  if (step.sourceId && !step.sourceDeleted && !sourceOptions.some((option) => option.value === step.sourceId)) {
    sourceOptions.unshift({ value: step.sourceId, label: sourceName ?? (sourceName === null ? 'An inventory source you may not view' : 'Loading') });
  }

  return (
    <>
      {others.length > 0 && <FieldError>{others.map((mark) => mark.text).join(' ')}</FieldError>}
      {!type.known && <Callout>This page does not know steps of the type {step.type}. The step stays as it is when you save.</Callout>}
      <fieldset disabled={!editable} className="min-w-0 space-y-5">
        <legend className="sr-only">What the step does</legend>
        {type.known && (
          <div className="space-y-2">
            <SegmentedControl
              aria-label="Type of step"
              value={step.type}
              disabled={!editable}
              onValueChange={chooseType}
              options={Object.entries(STEP_TYPES).map(([value, { word }]) => ({ value, label: word }))}
            />
            {clearedNote && <FieldHint size="sm" role="status">{clearedNote}</FieldHint>}
            {errorAt('node-type') && <FieldError>{errorAt('node-type')}</FieldError>}
          </div>
        )}
        {step.type === 'job_template' && (
          <div className="space-y-2">
            <Field label="Job template" required error={errorAt('job-template')}>
              <Combobox
                options={templateOptions}
                value={step.templateId}
                onValueChange={chooseTemplate}
                placeholder={templates.isLoading ? 'Loading job templates' : 'Choose a job template'}
                searchPlaceholder="Search job templates"
              />
            </Field>
            {templates.isError && <ReadError message="The job templates could not be loaded." retry={() => { void templates.refetch(); }} fetching={templates.isFetching} />}
          </div>
        )}
        {step.type === 'inventory_sync' && (
          <div className="space-y-2">
            <Field
              label="Inventory source"
              required
              error={errorAt('inventory-source') ?? (step.sourceDeleted ? 'The inventory source of this step was deleted. Choose another one.' : undefined)}
            >
              <Combobox
                options={sourceOptions}
                value={step.sourceDeleted ? undefined : step.sourceId}
                onValueChange={chooseSource}
                placeholder={sources.loading ? 'Loading inventory sources' : 'Choose an inventory source'}
                searchPlaceholder="Search inventory sources"
                emptyMessage={sources.loading ? 'Loading' : undefined}
              />
            </Field>
            {sources.failed && <ReadError message="Not every inventory source could be loaded." retry={sources.retry} />}
          </div>
        )}
        <Field label="Name" required={type.known} hint="Other steps and the run show this name." hintSize="sm" error={errorAt('identifier')}>
          <Input value={step.name} onChange={(event) => { set({ name: event.target.value }); }} />
        </Field>
        {step.type === 'approval' && (
          <>
            <Field label="Text" hint="What the person who approves reads." hintSize="sm" error={errorAt('approval-message')}>
              <Textarea value={step.approvalMessage} rows={3} onChange={(event) => { set({ approvalMessage: event.target.value }); }} />
            </Field>
            <Field
              label="Time limit in seconds"
              hint={step.approvalTimeout ? 'Without an answer within this time the step fails.' : '0 waits without a limit.'}
              hintSize="sm"
              error={errorAt('approval-timeout')}
            >
              <Input
                type="number"
                inputMode="numeric"
                min={0}
                value={String(step.approvalTimeout)}
                onChange={(event) => { set({ approvalTimeout: Math.max(0, Math.trunc(event.target.valueAsNumber) || 0) }); }}
              />
            </Field>
          </>
        )}
        {takes(template, 'variables') && (
          <Field label="Variables (YAML or JSON)" error={errorAt('extra-vars') ?? variablesError(step.variables)}>
            <Textarea value={step.variables} rows={4} mono placeholder="key: value" onChange={(event) => { set({ variables: event.target.value }); }} />
          </Field>
        )}
        {PROMPTED.filter(({ setting }) => takes(template, setting)).map(({ setting, label, field }) => (
          <Field
            key={setting}
            label={label}
            hint={setting === 'limit' && workflowLimit ? `The workflow has the limit ${workflowLimit}, which wins over this one.` : undefined}
            hintSize="sm"
            error={errorAt(field)}
          >
            <Input value={step[setting]} onChange={(event) => { set({ [setting]: event.target.value }); }} />
          </Field>
        ))}
        {typeof template === 'object' && !(['variables', 'limit', 'tags', 'skipTags'] as const).some((setting) => takes(template, setting)) && (
          <FieldHint size="sm">This job template asks for no values, so the step runs it as it is.</FieldHint>
        )}
        {unused.length > 0 && (
          <section className="space-y-3">
            <h3 className={cn('font-semibold', textScale.label)}>{template === 'unreadable' ? 'Stored values' : 'Stored values that are not used'}</h3>
            <ul className="divide-y rounded-lg border">
              {unused.map(({ setting, label, value, reason }) => (
                <li key={setting} className="flex items-start justify-between gap-3 px-3 py-2.5">
                  <div className="min-w-0 text-sm">
                    <p className="break-words"><span className="font-medium">{label}</span>{value !== undefined && <>: <code className="break-all">{value}</code></>}</p>
                    <p className="text-muted-foreground">{reason}</p>
                  </div>
                  {editable && <Button variant="outline" size="sm" aria-label={`Clear ${label.toLowerCase()}`} onClick={() => { set(cleared(setting)); }}>Clear</Button>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </fieldset>
      <StartFields graph={graph} step={step} canEdit={editable} error={errorAt('links')} onChange={onChange} onInsert={onInsert} />
    </>
  );
}

const RESULTS: { value: WorkflowEdgeCondition; label: string }[] = [
  { value: 'on_success', label: 'succeeds' },
  { value: 'on_failure', label: 'fails' },
  { value: 'always', label: 'ends either way' },
];

function StartFields({ graph, step, canEdit, error, onChange, onInsert }: Pick<StepPanelProps, 'graph' | 'step' | 'canEdit' | 'onChange' | 'onInsert'> & { error?: string }) {
  const links = linksTo(graph, step.key);
  const behind = stepsBehind(graph, step.key);
  const parents = possibleParents({ ...graph, steps: inRunOrder(graph) }, behind).map(({ key, name }) => ({ value: key, label: name || 'Step without a name' }));
  const setLinks = (next: Omit<Link, 'to'>[]) => { onChange(setLinksTo(graph, step.key, next)); };
  const replace = (place: number, change: Partial<Link>) => { setLinks(links.map((link, at) => (at === place ? { ...link, ...change } : link))); };
  return (
    <section className="space-y-3">
      <h3 className={cn('font-semibold', textScale.label)}>When it starts</h3>
      {error && <FieldError>{error}</FieldError>}
      {links.length === 0 && <p className="text-sm text-muted-foreground">With the workflow.</p>}
      {links.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {links.map((link, place) => {
            const name = nameOf(graph, link.from);
            return (
              <li key={`${link.from} ${link.when}`} className="space-y-2 px-3 py-3">
                <div className="flex items-center gap-2">
                  <span className="shrink-0 text-sm text-muted-foreground">After</span>
                  <Combobox
                    className="min-w-0 flex-1"
                    aria-label="Step before this one"
                    disabled={!canEdit}
                    options={parents}
                    value={link.from}
                    onValueChange={(from) => { replace(place, { from }); }}
                    searchPlaceholder="Search steps"
                  />
                  {canEdit && (
                    <Button variant="ghost" size="icon" className="shrink-0 max-sm:size-11" aria-label={`Remove the link after ${name}`} onClick={() => { setLinks(links.filter((_, at) => at !== place)); }}>
                      <X className="size-4" />
                    </Button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Select value={link.when} disabled={!canEdit} onValueChange={(when) => { replace(place, { when: when as WorkflowEdgeCondition }); }}>
                    <SelectTrigger className="w-44" aria-label={`Result of ${name}`}><SelectValue /></SelectTrigger>
                    <SelectContent>{RESULTS.map(({ value, label }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
                  </Select>
                  {canEdit && (
                    <Button variant="ghost" size="sm" className="gap-1.5 max-sm:h-11" onClick={() => { onInsert(link); }}>
                      <ListPlus className="size-4" />
                      Insert a step here
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {canEdit && (parents.length > 0 ? (
        <Combobox
          aria-label="Add a step that comes before this one"
          options={parents}
          value={undefined}
          placeholder={links.length ? 'Add another step before this one' : 'Start after another step'}
          searchPlaceholder="Search steps"
          onValueChange={(from) => {
            // A step already chosen gets its other result.
            const used = new Set(links.filter((link) => link.from === from).map((link) => link.when));
            const when = RESULTS.find(({ value }) => !used.has(value))?.value;
            if (when) setLinks([...links, { from, when }]);
          }}
        />
      ) : <FieldHint size="sm">Every other step comes after this one, so it cannot wait for any of them.</FieldHint>)}
      {links.length > 1 && (
        <div className="space-y-3 pt-1">
          <RadioGroup
            aria-label="How many of these have to apply"
            value={step.waitsForAll ? 'all' : 'any'}
            disabled={!canEdit}
            onValueChange={(value) => { onChange(changeStep(graph, step.key, { waitsForAll: value === 'all' })); }}
          >
            <RadioOption value="any" label="At least one applies" />
            <RadioOption value="all" label="All of them apply" />
          </RadioGroup>
          <FieldHint size="sm">In both cases it waits until every step before it has ended.</FieldHint>
          {neverStarts(graph, step) && (
            <FieldError>This step never starts: a step cannot both succeed and fail. Choose at least one, or remove one of the two.</FieldError>
          )}
        </div>
      )}
    </section>
  );
}
