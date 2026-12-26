// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/**
 * The job template's Variables section, as the job template lab draws it: one table of what a
 * launch without overrides passes to Ansible, from the effective-variables preview, with filters
 * per source. All shows one row per name with the value that wins; "replaces N" opens what it
 * replaced; the variables a job sets itself sit behind a disclosure, by name and condition, and an entry
 * stored under one of their names is marked. An API without those lists its platform variables there. The Template variables view keeps the
 * existing edit and delete actions for every saved template variable. Against an API without the
 * preview the section falls back to separate lists.
 */

import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Edit, Lock, RefreshCw, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ansibleJobTemplatesApi, type EffectiveJobVariable, type EffectiveVariableEntry, type EffectiveVariableSource } from '@/api/ansible';
import { foot, head, row, table, td, th, tsub } from '@/components/ansible/playbook-detail/tableStyle';
import { pillBase, pillPlain } from '@/components/ansible/playbook-detail/pillStyle';
import { textScale } from '@/lib/controlStyles';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ToggleChips } from '@/components/ui/toggle-chips';
import { dangerGhostIcon } from '@/lib/surfaces';
import { cn } from '@/lib/utils';
import { effectiveVariablesKey } from './queries';

export interface SavedTemplateVariable {
  id: string;
  key: string;
  value: string;
  /** env when absent, as the API defaults it. */
  category?: string;
  sensitive: boolean;
  hcl?: boolean;
  encrypted?: boolean;
}

export interface FallbackVariableSet {
  id: string;
  name: string;
  variables?: { key: string; value?: string; category?: string; sensitive?: boolean }[];
}

export interface VariablesSectionProps<V extends SavedTemplateVariable = SavedTemplateVariable> {
  orgName: string;
  templateId: string;
  templateVariables: V[];
  /** The template's own extra vars, for the fallback lists. */
  extraVars: Record<string, unknown>;
  /** The variable sets that apply, for the fallback lists. */
  variableSets: FallbackVariableSet[];
  canManage: boolean;
  onEditVariable: (variable: V) => void;
  onDeleteVariable: (variable: V) => void;
}

type Filter = 'all' | EffectiveVariableSource;

const SOURCES: { value: EffectiveVariableSource; label: string; dot: string; chip: string }[] = [
  { value: 'template-extra-vars', label: 'Extra vars', dot: 'bg-blue-500', chip: 'border-blue-500/25 bg-blue-500/10 text-blue-700 dark:text-blue-300' },
  { value: 'template-variable', label: 'Template variables', dot: 'bg-violet-500', chip: 'border-violet-500/25 bg-violet-500/10 text-violet-700 dark:text-violet-300' },
  { value: 'variable-set', label: 'Variable sets', dot: 'bg-teal-500', chip: 'border-teal-500/25 bg-teal-500/10 text-teal-700 dark:text-teal-300' },
  { value: 'platform', label: 'Platform', dot: 'bg-slate-400', chip: 'border-slate-500/22 bg-slate-500/10 text-slate-600 dark:text-slate-300' },
];
const sourceMeta = (s: EffectiveVariableSource) => SOURCES.find((x) => x.value === s) ?? SOURCES[3];

const FOOTNOTE =
  'This previews what a launch without overrides passes to Ansible as extra vars. Platform variables come first. A priority variable set overrides everything, and among priority sets the last by name wins. A regular variable set fills only names nothing earlier set, so platform variables win over it and the first set by name wins among regular sets. Template variables, then the template\'s extra vars, override everything but priority sets. A launch\'s own extra vars come last, and a machine credential can add the become password at run time.';

const JOB_VARIABLES_FOOTNOTE =
  'This previews what a launch without overrides passes to Ansible as extra vars. A priority variable set overrides everything, and among priority sets the last by name wins. A regular variable set fills only names nothing earlier set, so the first set by name wins among regular sets. Template variables, then the template\'s extra vars, override everything but priority sets. A launch\'s own extra vars come after those. Last, the job adds the variables that describe it: only Stackweaver gives those names a value, so one stored under a reserved name is not passed to the job. A machine credential can add the become password at run time.';

/** The mark of an entry whose name only the platform gives a value. */
function ReservedMark() {
  return <span className={cn(tsub, 'block text-amber-700 dark:text-amber-300')}>Reserved: not passed to the job</span>;
}

/** The variables a job sets itself, by name and the condition under which a job has each. */
function JobVariables({ variables }: { variables: EffectiveJobVariable[] }) {
  return (
    <details data-testid="job-variables" className="border-t border-slate-200 dark:border-white/8">
      <summary className={cn("flex min-h-11 cursor-pointer flex-wrap items-center gap-2 px-[18px] font-semibold", textScale.bodySm)}>
        <ChevronDown aria-hidden="true" className="h-4 w-4" />
        <span>Set by the job when it runs</span>
        <span className="font-normal text-muted-foreground">{variables.length} variables</span>
      </summary>
      <Table className={table}>
        <TableHeader className={head}>
          <TableRow>
            <TableHead className={th}>Variable</TableHead>
            <TableHead className={th}>Present</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {variables.map((v) => (
            <TableRow key={v.name} data-testid={`job-variable-${v.name}`} className={row}>
              <TableCell className={td}>
                <span className={cn("font-mono font-semibold [overflow-wrap:anywhere]", textScale.mono)}>{v.name}</span>
              </TableCell>
              <TableCell className={td}>{v.condition}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </details>
  );
}

/** A value as text. A string that reads as another type, such as "3", keeps its quotes. */
function valueText(v: unknown): string {
  if (typeof v !== 'string') return JSON.stringify(v);
  try {
    return typeof JSON.parse(v) === 'string' ? v : JSON.stringify(v);
  } catch {
    return v;
  }
}

/** A source chip in the colour of its filter, linking a variable set to its page. */
function SourceChip({ entry, orgName }: { entry: EffectiveVariableEntry; orgName: string }) {
  const meta = sourceMeta(entry.source);
  const label = entry.source === 'variable-set' ? entry['source-name'] ?? 'Variable set' : meta.label;
  const pill = (
    <span className={cn(pillBase, meta.chip)}>
      <span className="group-hover:underline group-hover:underline-offset-2">{label}</span>
      {entry.priority && <span className="font-semibold">priority</span>}
    </span>
  );
  if (entry.source !== 'variable-set' || !entry['source-id']) return pill;
  // The link wraps the pill so a phone gets a 44 px target without a taller pill.
  return (
    <Link to={`/app/${orgName}/settings/variable-sets`} className="group inline-flex items-center max-sm:min-h-11 max-sm:min-w-11">
      {pill}
    </Link>
  );
}

function ValueCell({ entry }: { entry: { sensitive: boolean; value: unknown } }) {
  if (entry.sensitive) {
    return (
      <span className="inline-flex items-center gap-1 text-muted-foreground">
        <Lock aria-hidden="true" className="h-3.5 w-3.5" />
        sensitive
      </span>
    );
  }
  const text = valueText(entry.value);
  return (
    <span className={cn("line-clamp-2 break-all font-mono", textScale.meta)} title={text}>
      {text}
    </span>
  );
}

function overriddenBy(entry: EffectiveVariableEntry): string {
  const w = entry['overridden-by'];
  if (!w) return '';
  return w.source === 'variable-set' ? (w['source-name'] ?? 'a variable set') : sourceMeta(w.source).label;
}

function AllView({ entries, jobVariables, orgName }: { entries: EffectiveVariableEntry[]; jobVariables?: EffectiveJobVariable[]; orgName: string }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const winners = entries.filter((e) => e.wins).sort((a, b) => a.name.localeCompare(b.name));
  const own = winners.filter((e) => e.source !== 'platform');
  const platform = winners.filter((e) => e.source === 'platform');
  const replaced = (name: string) => entries.filter((e) => e.name === name && !e.wins);
  const toggle = (name: string) => {
    const next = new Set(open);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    setOpen(next);
  };
  const rows = (list: EffectiveVariableEntry[], kind: 'effective' | 'platform' = 'effective') =>
    list.flatMap((e) => {
      const lost = replaced(e.name);
      const isOpen = open.has(e.name);
      const out: ReactNode[] = [
        <TableRow key={e.name} data-testid={`${kind}-row-${e.name}`} data-name={e.name} className={row}>
          <TableCell className={td}>
            <span className={cn("font-mono font-semibold [overflow-wrap:anywhere]", textScale.mono)}>{e.name}</span>
            {lost.length > 0 && (
              <button
                type="button"
                aria-expanded={isOpen}
                title={`${isOpen ? 'Hide' : 'Show'} the ${lost.length} value${lost.length > 1 ? 's' : ''} ${e.name} replaces`}
                onClick={() => { toggle(e.name); }}
                className={cn(
                  pillBase,
                  pillPlain,
                  textScale.meta,
                  'ml-2 cursor-pointer align-[1px] font-normal text-muted-foreground transition-colors duration-150 hover:text-foreground',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  'max-sm:ml-0 max-sm:mt-1.5 max-sm:flex max-sm:min-h-11 max-sm:w-fit max-sm:px-3',
                )}
              >
                replaces {lost.length}
                <ChevronDown aria-hidden="true" className={cn('h-3 w-3 transition-transform', isOpen && 'rotate-180')} />
              </button>
            )}
            {e.reserved && <ReservedMark />}
          </TableCell>
          <TableCell className={td}>
            <ValueCell entry={e} />
          </TableCell>
          <TableCell className={td}>
            <SourceChip entry={e} orgName={orgName} />
          </TableCell>
        </TableRow>,
      ];
      if (isOpen) {
        lost.forEach((x, i) => {
          out.push(
            <TableRow key={`${e.name}-replaced-${i}`} className={cn(row, 'bg-slate-900/[0.02] text-muted-foreground dark:bg-white/[0.02]')}>
              <TableCell className={cn(td, tsub)}>replaced</TableCell>
              <TableCell className={td}>
                <ValueCell entry={x} />
              </TableCell>
              <TableCell className={td}>
                <SourceChip entry={x} orgName={orgName} />
              </TableCell>
            </TableRow>,
          );
        });
      }
      return out;
    });
  return (
    <div data-testid="variables-all">
      <Table className={table}>
        <TableHeader className={head}>
          <TableRow>
            <TableHead className={th}>Variable</TableHead>
            <TableHead className={th}>Value a job receives</TableHead>
            <TableHead className={th}>Source</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>{rows(own)}</TableBody>
      </Table>
      {platform.length > 0 && (
        <details className="border-t border-slate-200 dark:border-white/8">
          <summary className={cn("flex min-h-11 cursor-pointer items-center gap-2 px-[18px] font-semibold", textScale.bodySm)}>
            <ChevronDown aria-hidden="true" className="h-4 w-4" />
            {platform.length} platform variables
            <span className="font-normal text-muted-foreground">set by Stackweaver at launch</span>
          </summary>
          <Table className={table}>
            <TableBody>{rows(platform, 'platform')}</TableBody>
          </Table>
        </details>
      )}
      {jobVariables && <JobVariables variables={jobVariables} />}
    </div>
  );
}

function SourceView({ entries, source, orgName }: { entries: EffectiveVariableEntry[]; source: EffectiveVariableSource; orgName: string }) {
  const list = entries.filter((e) => e.source === source).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Table className={table} data-testid="variables-source">
      <TableHeader className={head}>
        <TableRow>
          <TableHead className={th}>Variable</TableHead>
          <TableHead className={th}>Value</TableHead>
          <TableHead className={th}>Source</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {list.map((e, i) => (
          <TableRow key={`${e.name}-${i}`} className={cn(row, !e.wins && 'text-muted-foreground')}>
            <TableCell className={td}>
              <span className={cn("font-mono font-semibold [overflow-wrap:anywhere]", textScale.mono)}>{e.name}</span>
              {e.reserved && <ReservedMark />}
            </TableCell>
            <TableCell className={td}>
              <ValueCell entry={e} />
            </TableCell>
            <TableCell className={td}>
              <span className="flex flex-wrap items-center gap-1.5">
                <SourceChip entry={e} orgName={orgName} />
                {!e.wins && <span className={tsub}>overridden by {overriddenBy(e)}</span>}
              </span>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function TemplateVariablesView<V extends SavedTemplateVariable>({
  variables,
  entries,
  canManage,
  onEdit,
  onDelete,
}: {
  variables: V[];
  /** The preview's entries, to mark the saved variables a launch does not pass as saved. */
  entries?: EffectiveVariableEntry[];
  canManage: boolean;
  onEdit: (v: V) => void;
  onDelete: (v: V) => void;
}) {
  if (variables.length === 0) {
    return <p className="px-[18px] py-6 text-sm text-muted-foreground">No template variables. Add one to pass it to every launch.</p>;
  }
  return (
    <ul>
      {[...variables].sort((a, b) => a.key.localeCompare(b.key)).map((v) => {
        const passed = entries?.find((e) => e.source === 'template-variable' && e.name === v.key);
        const overridden = passed && !passed.wins ? passed : undefined;
        return (
        <li
          key={v.id}
          data-testid={`template-variable-${v.id}`}
          className="flex min-h-[52px] items-center gap-2.5 border-t border-slate-200 px-[18px] py-2 first:border-t-0 dark:border-white/8 max-sm:px-4"
        >
          <div className="min-w-0 flex-1">
            <div className={cn("font-mono font-semibold [overflow-wrap:anywhere]", textScale.mono)}>{v.key}</div>
            <div className={cn(tsub, 'flex flex-wrap items-center gap-1.5')}>
              <ValueCell entry={{ sensitive: v.sensitive, value: v.value }} />
              {(v.category ?? 'env') !== 'env' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>not passed to Ansible</span>
                </>
              )}
              {overridden && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>overridden by {overriddenBy(overridden)}</span>
                </>
              )}
            </div>
            {passed?.reserved && <ReservedMark />}
          </div>
          {canManage && (
            <>
              <Button variant="ghost" size="icon" aria-label={`Edit ${v.key}`} onClick={() => { onEdit(v); }}>
                <Edit aria-hidden="true" className="h-4 w-4" />
              </Button>
              <Button variant="ghost" size="icon" className={dangerGhostIcon} aria-label={`Delete ${v.key}`} onClick={() => { onDelete(v); }}>
                <Trash2 aria-hidden="true" className="h-4 w-4" />
              </Button>
            </>
          )}
        </li>
        );
      })}
    </ul>
  );
}

/** The separate lists, for an API without the preview. */
function FallbackLists<V extends SavedTemplateVariable>({
  props,
}: {
  props: VariablesSectionProps<V>;
}) {
  const extra = Object.entries(props.extraVars ?? {});
  return (
    <div data-testid="variables-fallback" className="space-y-4">
      <Card className="overflow-hidden p-0">
        <h3 className={cn("px-[18px] pt-3 font-semibold", textScale.bodySm)}>Extra vars</h3>
        {extra.length === 0 ? (
          <p className="px-[18px] py-3 text-sm text-muted-foreground">None</p>
        ) : (
          <ul>
            {extra.map(([k, v]) => (
              <li key={k} className="flex gap-3 border-t border-slate-200 px-[18px] py-2 first:border-t-0 dark:border-white/8">
                <span className={cn("font-mono font-semibold", textScale.mono)}>{k}</span>
                <span className={cn("font-mono text-muted-foreground", textScale.meta)}>{valueText(v)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card className="overflow-hidden p-0">
        <h3 className={cn("px-[18px] pt-3 font-semibold", textScale.bodySm)}>Template variables</h3>
        <TemplateVariablesView variables={props.templateVariables} canManage={props.canManage} onEdit={props.onEditVariable} onDelete={props.onDeleteVariable} />
      </Card>
      <Card className="overflow-hidden p-0">
        <h3 className={cn("px-[18px] pt-3 font-semibold", textScale.bodySm)}>Variable sets</h3>
        {props.variableSets.length === 0 ? (
          <p className="px-[18px] py-3 text-sm text-muted-foreground">None apply to this template's project.</p>
        ) : (
          <ul>
            {props.variableSets.map((vs) => (
              <li key={vs.id} className="border-t border-slate-200 px-[18px] py-2 first:border-t-0 dark:border-white/8">
                <div className={cn("font-semibold", textScale.control)}>{vs.name}</div>
                <div className={tsub}>{(vs.variables ?? []).map((v) => v.key).join(', ')}</div>
              </li>
            ))}
          </ul>
        )}
        <div className={foot}>{FOOTNOTE}</div>
      </Card>
    </div>
  );
}

export function VariablesSection<V extends SavedTemplateVariable>(props: VariablesSectionProps<V>) {
  const { orgName, templateId } = props;
  const [filter, setFilter] = useState<Filter>('all');
  const preview = useQuery({
    queryKey: effectiveVariablesKey(templateId),
    queryFn: async () => {
      try {
        const res = await ansibleJobTemplatesApi.effectiveVariables(templateId);
        return res.meta?.['effective-variables'] ?? null;
      } catch (err) {
        // An API without the preview answers 404: show the separate lists instead.
        if ((err as { status?: number }).status === 404) return null;
        throw err;
      }
    },
    enabled: !!templateId,
  });

  if (preview.isLoading) return <Skeleton className="h-40 w-full rounded-2xl" data-testid="variables-loading" />;
  if (preview.isError) {
    return (
      <Card className={cn('flex flex-wrap items-center gap-3 p-4 text-muted-foreground', textScale.bodySm)}>
        <span>Stackweaver could not load the variables a launch passes: {preview.error.message}.</span>
        <Button variant="outline" size="sm" className="min-h-11 sm:min-h-8" onClick={() => { void preview.refetch(); }}>
          <RefreshCw aria-hidden="true" className="mr-2 h-4 w-4" />
          Retry
        </Button>
      </Card>
    );
  }
  if (!preview.data) return <FallbackLists props={props} />;

  const { entries, 'job-variables': jobVariables } = preview.data;
  // An API whose jobs set their own variables has no entries of the platform's.
  const sources = SOURCES.filter((s) => s.value !== 'template-variable' && !(jobVariables && s.value === 'platform'));
  const names = (s: EffectiveVariableSource) => new Set(entries.filter((e) => e.source === s).map((e) => e.name)).size;
  const allCount = new Set(entries.filter((e) => e.wins).map((e) => e.name)).size;
  const options = [
    { value: 'all' as Filter, label: 'All', count: allCount },
    { value: 'template-variable' as Filter, label: <SourceLabel source="template-variable" />, count: props.templateVariables.length, 'aria-label': `Template variables ${props.templateVariables.length}` },
    ...sources.map((s) => ({ value: s.value, label: <SourceLabel source={s.value} />, count: names(s.value), 'aria-label': `${s.label} ${names(s.value)}` })),
  ].sort((a, b) => order(a.value) - order(b.value));

  return (
    <Card className="overflow-hidden p-0">
      <div className="flex flex-wrap items-center gap-2 px-[18px] py-3">
        <ToggleChips aria-label="Filter by source" options={options} value={filter} onValueChange={setFilter} />
      </div>
      {!preview.data.complete && (
        <p role="status" className={cn("mx-[18px] mb-2 rounded-lg border border-amber-500/30 bg-amber-500/[0.08] px-3 py-2", textScale.bodySm)}>
          This preview is incomplete: {preview.data.reason}. A launch may pass different values.
        </p>
      )}
      {preview.data.withheld && (
        <p className={cn("mx-[18px] mb-2 text-muted-foreground", textScale.bodySm)}>Some variables come from variable sets you cannot read and are not shown.</p>
      )}
      {filter === 'all' && <AllView entries={entries} jobVariables={jobVariables} orgName={orgName} />}
      {filter === 'template-variable' && (
        <TemplateVariablesView variables={props.templateVariables} entries={entries} canManage={props.canManage} onEdit={props.onEditVariable} onDelete={props.onDeleteVariable} />
      )}
      {filter !== 'all' && filter !== 'template-variable' && <SourceView entries={entries} source={filter} orgName={orgName} />}
      <div className={foot}>{jobVariables ? JOB_VARIABLES_FOOTNOTE : FOOTNOTE}</div>
    </Card>
  );
}

function order(f: Filter): number {
  return ['all', 'template-extra-vars', 'template-variable', 'variable-set', 'platform'].indexOf(f);
}

function SourceLabel({ source }: { source: EffectiveVariableSource }) {
  const meta = sourceMeta(source);
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden="true" className={cn('h-2 w-2 rounded-full', meta.dot)} />
      {meta.label}
    </span>
  );
}
