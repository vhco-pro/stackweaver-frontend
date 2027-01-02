// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

/**
 * The schedule editor, one page for New and Edit, as the Schedules lab draws it
 * (docs/internal/design/schedules-decisions.md, Editor 1 to 6): About, What it runs, When (a
 * recurrence builder in plain fields, with Cron for anything else, and the time zone), the active
 * window, the launch values, and a preview of the next five runs computed by the scheduler for the
 * unsaved values (S3). It is built only from the form-field primitives in components/ui.
 */

import { useRef, useState } from 'react';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CalendarRange, CircleDot, Globe, Pencil, Repeat, SlidersHorizontal, Sun, TriangleAlert } from 'lucide-react';
import { usePermissions } from '@/hooks/usePermissions';
import { refusalsAt } from '@/lib/attributeRefusal';
import { fetchAllPages } from '@/lib/pagination';
import { toast } from '@/lib/toast';
import {
  ansibleInventorySourcesApi,
  ansibleSchedulesApi,
  type AnsibleSchedule,
  type CreateScheduleInput,
  type ScheduleType,
  type UpdateScheduleInput,
} from '@/api/ansible';
import { ExactNumber, getAnsibleInventorySourceFromJsonApi, getAnsibleScheduleFromJsonApi, parseExactNumbers } from '@/utils/ansible-jsonapi';
import { Page } from '@/components/layout/Page';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { Field, FieldHint } from '@/components/ui/field';
import { DateTimeInput } from '@/components/ui/date-input';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Combobox, type ComboboxOption } from '@/components/ui/combobox';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { ToggleChips } from '@/components/ui/toggle-chips';
import { TimeInput } from '@/components/ui/time-input';
import { useNow } from '@/hooks/useNow';
import { buildRecurrence, describeRecurrence, lastReachedHour, parseRecurrence, type RecurrenceFields } from '@/lib/schedules/recurrence';
import { invalidateScheduleQueries } from '@/lib/schedules/queries';
import { fetchSchedulePreview, scheduleListCapabilities, type Upcoming } from '@/lib/schedules/api';
import { containsNumericExtraVars, formatScheduleExtraVars, parseScheduleExtraVars } from '@/lib/schedules/extra-vars';
import { SCHEDULE_TYPE_LABEL, useTargetCatalogue } from '@/lib/schedules/targets';
import { scheduleWindowInstant, zonedParts } from '@/lib/schedules/time';
import { defaultScheduleZone, scheduleTimezones } from '@/lib/schedules/timezones';
import { upcomingFootnote, upcomingItems } from '@/lib/schedules/upcomingRows';
import { textScale } from '@/lib/controlStyles';
import { inlineLink } from '@/lib/surfaces';
import { cn } from '@/lib/utils';

type Mode = RecurrenceFields['mode'];

const MODES: { value: Mode; label: string }[] = [
  { value: 'minutes', label: 'Minutes' },
  { value: 'hours', label: 'Hours' },
  { value: 'days', label: 'Days' },
  { value: 'weeks', label: 'Weeks' },
  { value: 'months', label: 'Months' },
  { value: 'cron', label: 'Cron' },
];

/** Monday first, as the lab draws the chips; values are cron weekdays. */
const DAYS = [
  { value: '1', label: 'Mon' }, { value: '2', label: 'Tue' }, { value: '3', label: 'Wed' }, { value: '4', label: 'Thu' },
  { value: '5', label: 'Fri' }, { value: '6', label: 'Sat' }, { value: '0', label: 'Sun' },
];
const ALL_DAYS = DAYS.map((d) => d.value);

// What a VCS inventory sync schedule's form says about eligibility and what each sync does (#1112).
// Shown after NO_SCHEDULABLE_INVENTORY when no inventory reads as sync-schedulable (#1333).
const NO_SCHEDULABLE_INVENTORY = 'No inventory has synced successfully yet; sync one first.';
const INVENTORY_SYNC_NOTICE =
  'Only an inventory whose file has synced successfully once can be synced on a schedule. ' +
  'Each sync applies the file: hosts and groups it no longer lists are removed with their hand-set values, ' +
  'and hand-made hosts and variables from before this release are replaced. ' +
  'A successful hand edit is saved completely before or after a sync applies. ' +
  'An edit refused because a sync is applying can be repeated once the sync has ended. ' +
  'Sync by hand once and check the hosts before scheduling.';

const TYPE_LABEL: Record<ScheduleType, string> = {
  job_template: 'Job template',
  inventory_source: 'Inventory sync',
  playbook_sync: 'Playbook sync',
  workflow: 'Workflow',
  inventory_sync: 'VCS inventory sync',
};

const pad = (n: number) => String(n).padStart(2, '0');
const clock = (h: number, m: number) => `${pad(h)}:${pad(m)}`;
const hm = (text: string): [number, number] => {
  const [h, m] = text.split(':').map(Number);
  return [Number.isFinite(h) ? h : 0, Number.isFinite(m) ? m : 0];
};

/** The builder's working values: every mode's fields at once, so switching modes keeps them. */
interface Builder {
  mode: Mode;
  minutes: number;
  hoursEvery: number;
  hoursFrom: string;
  hoursTo: string;
  days: string[];
  at: string;
  dayOfMonth: number;
  cron: string;
}

function builderFrom(cron: string): Builder {
  const base: Builder = { mode: 'hours', minutes: 15, hoursEvery: 2, hoursFrom: '06:00', hoursTo: '20:00', days: ALL_DAYS, at: '02:00', dayOfMonth: 1, cron };
  const f = parseRecurrence(cron);
  if (!f || buildRecurrence(f) !== cron.trim().split(/\s+/).join(' ')) return { ...base, mode: 'cron' };
  switch (f.mode) {
    case 'minutes':
      return { ...base, mode: 'minutes', minutes: f.every };
    case 'hours':
      return { ...base, mode: 'hours', hoursEvery: f.every, hoursFrom: clock(f.from, f.minute), hoursTo: clock(f.to, f.minute), days: f.days.length ? f.days.map(String) : ALL_DAYS };
    case 'days':
      return { ...base, mode: 'days', at: clock(f.hour, f.minute) };
    case 'weeks':
      return { ...base, mode: 'weeks', at: clock(f.hour, f.minute), days: f.days.map(String) };
    case 'months':
      return { ...base, mode: 'months', at: clock(f.hour, f.minute), dayOfMonth: f.day };
  }
}

/**
 * The Hours builder's last run as the schedule fires it: at the first run's minute (one expression
 * gives every run in the range the same minute) and on the last hour the step reaches, so the field
 * shows the time the schedule really runs last. It is derived for display from the hour the user
 * entered, which the builder keeps as entered, so an interval being retyped cannot move it.
 */
function lastRunOf(last: string, first: string, every: number): string {
  if (!last) return '';
  const [lh] = hm(last);
  const [fh, fm] = hm(first);
  // While the interval is being typed (empty or zero), the hour entered stands.
  return clock(every >= 1 ? lastReachedHour(fh, lh, every) : lh, fm);
}

function cronOf(b: Builder): string {
  const days = b.days.length === 7 ? [] : b.days.map(Number);
  switch (b.mode) {
    case 'minutes':
      return buildRecurrence({ mode: 'minutes', every: b.minutes });
    case 'hours': {
      if (!b.hoursFrom || !b.hoursTo) return '';
      const [fh, fm] = hm(b.hoursFrom);
      const [th] = hm(b.hoursTo);
      return buildRecurrence({ mode: 'hours', every: b.hoursEvery, minute: fm, from: fh, to: th, days });
    }
    case 'days': {
      if (!b.at) return '';
      const [h, m] = hm(b.at);
      return buildRecurrence({ mode: 'days', hour: h, minute: m });
    }
    case 'weeks': {
      if (!b.at) return '';
      const [h, m] = hm(b.at);
      return buildRecurrence({ mode: 'weeks', hour: h, minute: m, days: b.days.map(Number) });
    }
    case 'months': {
      if (!b.at) return '';
      const [h, m] = hm(b.at);
      return buildRecurrence({ mode: 'months', day: b.dayOfMonth, hour: h, minute: m });
    }
    case 'cron':
      return b.cron.trim().split(/\s+/).join(' ');
  }
}

/** "8 runs a day", "5 runs a week", "1 run a month", or nothing for a custom expression. */
function runsPerPeriod(b: Builder): string | null {
  const plural = (n: number, unit: string) => `${n} run${n === 1 ? '' : 's'} a ${unit}`;
  switch (b.mode) {
    case 'minutes':
      return plural(24 * Math.ceil(60 / Math.max(1, b.minutes)), 'day');
    case 'hours': {
      const [fh] = hm(b.hoursFrom);
      const [th] = hm(b.hoursTo);
      const perDay = Math.floor((th - fh) / Math.max(1, b.hoursEvery)) + 1;
      return b.days.length === 7 ? plural(perDay, 'day') : plural(perDay * b.days.length, 'week');
    }
    case 'days':
      return plural(1, 'day');
    case 'weeks':
      return plural(b.days.length, 'week');
    case 'months':
      return plural(1, 'month');
    case 'cron':
      return null;
  }
}

/** The zone's current offset as "UTC+1". */
function offsetNow(zone: string, now: number): string {
  try {
    const name = new Intl.DateTimeFormat('en-GB', { timeZone: zone, timeZoneName: 'shortOffset' }).formatToParts(new Date(now)).find((p) => p.type === 'timeZoneName')?.value ?? '';
    return name.replace('GMT', 'UTC') === 'UTC' ? 'UTC' : name.replace('GMT', 'UTC');
  } catch {
    return '';
  }
}

function windowInput(iso: string | undefined, timezone: string): string {
  if (!iso) return '';
  const { day, time } = zonedParts(iso, timezone);
  return `${day.padStart(10, '0')}T${time}`;
}

/** The API's default limit on a late occurrence, in seconds. */
const DEFAULT_GRACE = 3600;
const GRACE_CHOICES: ComboboxOption[] = [
  { value: '300', label: '5 minutes' },
  { value: '900', label: '15 minutes' },
  { value: '3600', label: '1 hour' },
  { value: '21600', label: '6 hours' },
  { value: '86400', label: '24 hours' },
  { value: '0', label: 'Never skip a late occurrence' },
];

/** The choices, with a stored limit that is none of them (set through the API) as its own: "90 seconds". */
function graceChoices(stored: number | undefined): ComboboxOption[] {
  if (stored === undefined || GRACE_CHOICES.some((c) => c.value === String(stored))) return GRACE_CHOICES;
  const label = stored % 3600 === 0 ? `${stored / 3600} hours` : stored % 60 === 0 && stored > 60 ? `${stored / 60} minutes` : `${stored} seconds`;
  return [{ value: String(stored), label }, ...GRACE_CHOICES];
}

type FieldKey = 'name' | 'target' | 'cron' | 'timezone' | 'grace' | 'window' | 'windowEnd' | LaunchValueKey | 'form';

/** Which field a server 400 is about, from its sentence, when the API does not point at one. */
function fieldOf(message: string): FieldKey {
  const m = message.toLowerCase();
  // The sentence about a launch value starts with it, and can name any variable after that.
  const value = /^(limit|tags|skip[-_]tags|extra[-_]vars|extra variable)\b/.exec(m)?.[1];
  if (value) return value.startsWith('extra') ? 'extra_vars' : (value.replace('-', '_') as LaunchValueKey);
  if (m.includes('timezone') || m.includes('time zone')) return 'timezone';
  if (m.includes('cron') || m.includes('matches no date')) return 'cron';
  if (m.includes('date-time')) return 'window';
  if (m.includes('extra_vars')) return 'extra_vars';
  if (m.includes('config')) return 'form';
  if (m.includes('name')) return 'name';
  if (m.includes('template') || m.includes('inventory') || m.includes('playbook') || m.includes('workflow') || m.includes('source') || m.includes('target')) return 'target';
  return 'form';
}

/** The launch values as the form holds them, extra vars as YAML. An unset one is not in the config. */
interface LaunchValues {
  limit?: string;
  tags?: string;
  skip_tags?: string;
  extra_vars?: string;
}
type LaunchValueKey = keyof LaunchValues;
/** What the browser can find wrong with a typed value. Each keeps the form from saving. */
const INVALID_INPUT = ['customError', 'badInput', 'valueMissing', 'rangeUnderflow', 'rangeOverflow', 'stepMismatch'] as const;

const LAUNCH_VALUE_KEYS: LaunchValueKey[] = ['limit', 'tags', 'skip_tags', 'extra_vars'];
/** Where the API points at a refused launch value or a refused limit on a late occurrence. */
const REFUSAL_PLACES: Record<string, FieldKey> = {
  ...Object.fromEntries(LAUNCH_VALUE_KEYS.map((key) => [`config/${key}`, key])),
  'misfire-grace': 'grace',
};

/** The launch values of a stored config. An empty limit or tags value is kept: it clears the template's own. */
function launchValuesOf(config: Record<string, unknown>): LaunchValues {
  const text = (key: string) => (typeof config[key] === 'string' ? config[key] : undefined);
  const vars = config.extra_vars;
  return {
    limit: text('limit'),
    tags: text('tags'),
    skip_tags: text('skip_tags'),
    extra_vars: vars && typeof vars === 'object' && Object.keys(vars).length ? formatScheduleExtraVars(vars) : undefined,
  };
}

interface LaunchValueFieldProps {
  id: string;
  label: string;
  /** The value in a sentence: "limit" names the button "Remove limit". */
  noun: string;
  value: string | undefined;
  /** Whether the template lets a launch set the value. */
  prompted: boolean;
  onChange: (value: string | undefined) => void;
  error?: string;
  /** Extra vars take several lines. */
  multiline?: boolean;
  className?: string;
}

/**
 * One launch value. It is disabled while the template does not prompt for it; a value stored before
 * that stays visible and can be removed, as can a stored empty one, which typing cannot reach.
 */
function LaunchValueField({ id, label, noun, value, prompted, onChange, error, multiline, className }: LaunchValueFieldProps) {
  const removable = value !== undefined && (!prompted || value === '');
  const control = {
    id,
    value: value ?? '',
    disabled: !prompted,
    onChange: (event: { target: { value: string } }) => { onChange(event.target.value || undefined); },
  };
  const hint = (removable || !prompted) && (
    <>
      {value === '' && <span className="block">Stored empty: scheduled runs use no {noun}, whatever the template has.</span>}
      {!prompted && <span className="block">The template does not prompt for it on launch.</span>}
      {removable && (
        <Button variant="link" size="sm" className={cn(inlineLink, textScale.label)} aria-label={`Remove ${noun}`} onClick={() => { onChange(undefined); }}>
          Remove
        </Button>
      )}
    </>
  );
  return (
    <Field label={label} error={error} hint={hint} className={className}>
      {multiline ? <Textarea {...control} spellCheck={false} /> : <Input {...control} />}
    </Field>
  );
}

// The zone field's icon, made once outside the field so the field itself carries no styling.
const globeIcon = <Globe className="h-4 w-4" />;

const sectionTitle = cn('mb-3.5 flex items-center gap-2 font-[650]', textScale.control);

export default function ScheduleEditor() {
  const { orgName = '', scheduleId } = useParams<{ orgName: string; scheduleId?: string }>();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const now = useNow(true, 60_000);
  const editing = !!scheduleId;
  const sourceId = scheduleId ?? search.get('duplicate') ?? undefined;

  const loaded = useQuery({
    queryKey: ['schedule', sourceId],
    enabled: !!sourceId,
    queryFn: async () => getAnsibleScheduleFromJsonApi((await ansibleSchedulesApi.get(sourceId!)).data),
  });
  const capabilities = useQuery({
    queryKey: ['schedule-capabilities', orgName],
    enabled: !!orgName,
    staleTime: 300_000,
    queryFn: async () => {
      const res = await ansibleSchedulesApi.list(orgName, { page: 1, pageSize: 1 });
      return scheduleListCapabilities((res as { meta?: Record<string, unknown> }).meta);
    },
  });
  const catalogue = useTargetCatalogue(orgName);

  if (sourceId && !loaded.data) {
    const missing = loaded.error && 'status' in loaded.error && loaded.error.status === 404;
    return (
      <Page>
        <PageHeader title={editing ? 'Edit schedule' : 'New schedule'} backTo={{ to: `/app/${orgName}/ansible/schedules`, label: 'Back to schedules' }} />
        {loaded.isError ? (
          <PageEmptyState
            icon={CalendarRange}
            title={missing ? 'Schedule not found' : 'Could not load the schedule'}
            action={missing ? undefined : <Button variant="outline" onClick={() => { void loaded.refetch(); }}>Retry</Button>}
          />
        ) : <Skeleton className="h-96 rounded-xl" aria-busy="true" />}
      </Page>
    );
  }
  return (
    <EditorForm
      key={loaded.data?.id ?? 'new'}
      orgName={orgName}
      editing={editing}
      initial={loaded.data}
      duplicate={!editing && !!loaded.data}
      prefillType={search.get('type') as ScheduleType | null}
      prefillTarget={search.get('target')}
      types={capabilities.data?.types ?? ['job_template', 'inventory_source', 'playbook_sync', 'workflow']}
      patchesWindow={capabilities.data?.patchesWindow ?? false}
      createsDisabled={capabilities.data?.createsDisabled ?? false}
      takesGrace={(editing ? capabilities.data?.patchesGrace : capabilities.data?.createsGrace) ?? false}
      catalogue={catalogue.data}
      now={now}
      onSaved={async (id) => {
        const list = { queryKey: ['schedules', orgName] };
        const listForecast = { queryKey: ['schedules-upcoming', orgName] };
        const detailForecast = { queryKey: ['schedule-upcoming', id] };
        // A refresh that started before the save can mark stale list data or forecasts fresh.
        await Promise.all([
          queryClient.cancelQueries(list),
          queryClient.cancelQueries(listForecast),
          queryClient.cancelQueries(detailForecast),
        ]);
        invalidateScheduleQueries(queryClient, orgName, id);
        void navigate(`/app/${orgName}/ansible/schedules/${id}`);
      }}
    />
  );
}

const idOf = (k: string) => `schedule-${k}`;

interface EditorFormProps {
  orgName: string;
  editing: boolean;
  initial?: AnsibleSchedule;
  duplicate: boolean;
  prefillType: ScheduleType | null;
  prefillTarget: string | null;
  types: ScheduleType[];
  patchesWindow: boolean;
  /** Whether the API accepts a status on create, so a new schedule can start disabled (#1324). */
  createsDisabled: boolean;
  /** Whether the API takes the limit on a late occurrence for this operation. */
  takesGrace: boolean;
  catalogue: ReturnType<typeof useTargetCatalogue>['data'];
  now: number;
  onSaved: (id: string) => Promise<void>;
}

function targetOfSchedule(s: AnsibleSchedule): string {
  switch (s.type) {
    case 'job_template':
      return s.job_template_id ?? '';
    case 'inventory_source':
      return s.inventory_source_id ?? '';
    case 'playbook_sync':
      return s.playbook_id ?? '';
    case 'workflow':
      return s.workflow_id ?? '';
    case 'inventory_sync':
      return s.inventory_id ?? '';
  }
}

function EditorForm({ orgName, editing, initial, duplicate, prefillType, prefillTarget, types, patchesWindow, createsDisabled, takesGrace, catalogue, now, onSaved }: EditorFormProps) {
  const { canManageAnsible, loading: permissionsLoading } = usePermissions(orgName);
  const showSavePermission = !permissionsLoading && !canManageAnsible;
  const cfg = initial?.config ?? {};
  const [name, setName] = useState(initial ? (duplicate ? `${initial.name} copy` : initial.name) : '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [type, setType] = useState<ScheduleType>(initial?.type ?? (prefillType && types.includes(prefillType) ? prefillType : 'job_template'));
  const [target, setTarget] = useState(initial ? targetOfSchedule(initial) : prefillTarget ?? '');
  const [builder, setBuilder] = useState<Builder>(() => builderFrom(initial?.cron ?? '0 6-20/2 * * *'));
  const [timezone, setTimezone] = useState(initial?.timezone ?? defaultScheduleZone());
  const [start, setStart] = useState(windowInput(initial?.start_date_time, timezone));
  const [end, setEnd] = useState(windowInput(initial?.end_date_time, timezone));
  const storedValues = launchValuesOf(cfg);
  const [values, setValues] = useState<LaunchValues>(storedValues);
  const [errors, setErrors] = useState<Partial<Record<FieldKey, string>>>({});
  const [saving, setSaving] = useState(false);
  const [startEnabled, setStartEnabled] = useState(true);
  const [grace, setGrace] = useState(initial?.misfire_grace ?? DEFAULT_GRACE);

  const cron = cronOf(builder);
  const cronLengthError = [...cron].length > 100 ? 'Cron expression must be at most 100 characters.' : undefined;
  const windowEditable = !editing || patchesWindow;
  const setB = (patch: Partial<Builder>) => { setBuilder((b) => ({ ...b, ...patch })); };

  // The preview of the unsaved values, 300 ms after the last change; an older answer is never
  // shown for newer input, because the query is keyed by the input and a superseded one aborts.
  const instantOf = (value: string, stored: string | undefined) =>
    stored && timezone === initial?.timezone && windowInput(stored, timezone) === value
      ? stored : scheduleWindowInstant(value, timezone);
  const startAt = instantOf(start, initial?.start_date_time);
  const endAt = instantOf(end, initial?.end_date_time);
  const previewInput = {
    cron, timezone,
    start: windowEditable ? startAt ?? undefined : initial?.start_date_time,
    end: windowEditable ? endAt ?? undefined : initial?.end_date_time,
  };
  const preview = useQuery<Upcoming | null>({
    queryKey: ['schedule-preview', orgName, previewInput],
    enabled: !!orgName && !cronLengthError && cron.split(' ').length === 5,
    retry: false,
    placeholderData: (prev) => prev,
    queryFn: async ({ signal }) => {
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(resolve, 300);
        signal.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('aborted', 'AbortError')); });
      });
      return fetchSchedulePreview(orgName, { ...previewInput, count: 5 });
    },
  });

  // The inventory sources, one list per inventory, for the inventory sync picker.
  const inventories = catalogue?.inventories ?? [];
  const sourceLists = useQueries({
    queries: (type === 'inventory_source' ? inventories : []).map((inv) => ({
      queryKey: ['inventory-sources', inv.id],
      staleTime: 60_000,
      queryFn: async () => {
        const { items } = await fetchAllPages((page, pageSize) => ansibleInventorySourcesApi.list(inv.id, { page, pageSize }));
        return items.map(getAnsibleInventorySourceFromJsonApi);
      },
    })),
  });
  const failedSourceLists = sourceLists.filter((query) => query.isError);
  const sourceLoadError = failedSourceLists.length > 0;
  const sourcesLoading = sourceLists.some((query) => query.isPending);

  const schedulableInventories = inventories.filter((i) => i.type === 'vcs' && (i.syncSchedulable ?? true));
  const options: ComboboxOption[] = (() => {
    switch (type) {
      case 'job_template':
        return (catalogue?.templates ?? []).map((t) => ({ value: t.id, label: t.name, description: t.enabled ? undefined : 'Disabled' }));
      case 'playbook_sync':
        return (catalogue?.playbooks ?? []).map((p) => ({ value: p.id, label: p.name }));
      case 'workflow':
        return (catalogue?.workflows ?? []).map((w) => ({ value: w.id, label: w.name }));
      case 'inventory_sync':
        // An API that reports sync-schedulable narrows the picker to the inventories a schedule may
        // target; one without it offers every VCS inventory (#1333).
        return schedulableInventories.map((i) => ({ value: i.id, label: i.name }));
      case 'inventory_source':
        return sourceLists.flatMap((q) => q.data ?? []).map((s) => ({
          value: s.id,
          label: `${inventories.find((i) => i.id === s.inventory_id)?.name ?? ''} / ${s.name}`,
          keywords: s.name,
        }));
    }
  })();
  const targetLabel = TYPE_LABEL[type];
  // What the chosen template lets a launch set. Everything while no template is chosen or read yet,
  // and against an API without launch prompts (#1118).
  const prompts = catalogue?.templates.find((t) => t.id === target)?.prompts;
  const launchField = (key: LaunchValueKey, prompted: boolean | undefined) => ({
    id: idOf(key),
    value: values[key],
    prompted: prompted ?? true,
    error: errors[key],
    onChange: (value: string | undefined) => { setValues((current) => ({ ...current, [key]: value })); },
  });
  const zones = scheduleTimezones([initial?.timezone ?? '', defaultScheduleZone()].filter(Boolean)).map((z) => ({ value: z, label: z, description: offsetNow(z, now) }));
  const items = preview.data ? upcomingItems(preview.data, now).filter((i) => i.kind === 'run' || i.kind === 'change') : [];
  const footnote = preview.data ? upcomingFootnote(preview.data, now) : null;
  const perPeriod = runsPerPeriod(builder);

  const fields = useRef<HTMLDivElement>(null);
  const recurrenceFields = useRef<HTMLElement>(null);
  const changeMode = (mode: Mode) => {
    if (mode === builder.mode) return;
    if (mode !== 'cron') {
      setB({ mode });
      return;
    }
    const timeInputs = recurrenceFields.current?.querySelectorAll<HTMLInputElement>('input[required]') ?? [];
    const invalidTime = Array.from(timeInputs).find((input) => !input.validity.valid);
    if (!cron || invalidTime) {
      setErrors((previous) => ({ ...previous, cron: invalidTime?.validationMessage || 'Enter a time.' }));
      return;
    }
    setErrors((previous) => ({ ...previous, cron: undefined }));
    setB({ mode, cron });
  };
  const save = async () => {
    const next: Partial<Record<FieldKey, string>> = {};
    if (!name.trim()) next.name = 'Give the schedule a name.';
    if (!editing && !target) next.target = `Pick the ${targetLabel.toLowerCase()} this schedule runs.`;
    const changed = LAUNCH_VALUE_KEYS.filter((key) => values[key] !== storedValues[key]);
    let extra: Record<string, unknown> | undefined;
    if (type === 'job_template' && changed.includes('extra_vars') && values.extra_vars?.trim()) {
      try {
        extra = parseScheduleExtraVars(values.extra_vars);
      } catch {
        next.extra_vars = 'Extra vars must be a YAML mapping of names to values.';
      }
    }
    for (const input of fields.current?.querySelectorAll('input') ?? []) {
      if (input.disabled || !INVALID_INPUT.some(reason => input.validity[reason])) continue;
      const key = input.id === idOf('start') ? 'window' : input.id === idOf('end') ? 'windowEnd' : 'cron';
      next[key] ??= input.validationMessage;
    }
    const skipped = `The clocks in ${timezone} skip this time.`;
    if (windowEditable && start && !startAt) next.window ??= skipped;
    if (windowEditable && end && !endAt) next.windowEnd ??= skipped;
    setErrors(next);
    if (Object.keys(next).length) return;

    const config: Record<string, unknown> = {};
    if (type === 'job_template') {
      // A value left alone goes as it is stored, so an empty one that clears the template's stays.
      for (const key of LAUNCH_VALUE_KEYS) {
        const value = !changed.includes(key) ? cfg[key] : key === 'extra_vars' ? extra : values[key];
        if (value !== undefined) config[key] = value;
      }
    }
    // Saving any launch override replaces the entire config, including numbers left alone.
    if ((!editing || changed.length > 0) && !(parseExactNumbers('1.0') instanceof ExactNumber) &&
      containsNumericExtraVars(config.extra_vars)) {
      setErrors({ extra_vars: 'Use a browser that preserves exact numbers to save these overrides.' });
      return;
    }
    setSaving(true);
    try {
      let id: string;
      if (editing && initial) {
        const patch: UpdateScheduleInput = {};
        if (name !== initial.name) patch.name = name;
        if (description !== (initial.description ?? '')) patch.description = description;
        if (cron !== initial.cron) patch.cron = cron;
        if (timezone !== initial.timezone) patch.timezone = timezone;
        if (type === 'job_template' && changed.length) patch.config = config;
        if (takesGrace && grace !== initial.misfire_grace) patch.misfire_grace = grace;
        if (patchesWindow) {
          if (startAt !== (initial.start_date_time ?? null)) patch.start_date_time = startAt;
          if (endAt !== (initial.end_date_time ?? null)) patch.end_date_time = endAt;
        }
        await ansibleSchedulesApi.update(initial.id, patch);
        id = initial.id;
      } else {
        const input: CreateScheduleInput = {
          name, description, type, cron, timezone,
          start_date_time: startAt ?? undefined,
          end_date_time: endAt ?? undefined,
          config,
          job_template_id: type === 'job_template' ? target : undefined,
          inventory_source_id: type === 'inventory_source' ? target : undefined,
          playbook_id: type === 'playbook_sync' ? target : undefined,
          workflow_id: type === 'workflow' ? target : undefined,
          inventory_id: type === 'inventory_sync' ? target : undefined,
          // Sent only to an API that accepts it; an older one would ignore it and enable the schedule.
          status: createsDisabled && !startEnabled ? 'disabled' : undefined,
          misfire_grace: takesGrace ? grace : undefined,
        };
        id = getAnsibleScheduleFromJsonApi((await ansibleSchedulesApi.create(orgName, input)).data).id;
      }
      toast.success(editing ? 'Schedule saved' : 'Schedule created');
      await onSaved(id);
    } catch (err: unknown) {
      const { fields, summary } = refusalsAt(err, REFUSAL_PLACES, 'The schedule could not be saved');
      setErrors(summary ? { [fieldOf(summary)]: summary, ...fields } : fields);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Page>
      <PageHeader
        title={editing ? 'Edit schedule' : duplicate ? 'Duplicate schedule' : 'New schedule'}
        subtitle={editing ? initial?.name : undefined}
        backTo={{ to: editing && initial ? `/app/${orgName}/ansible/schedules/${initial.id}` : `/app/${orgName}/ansible/schedules`, label: editing ? 'Back to the schedule' : 'Back to schedules' }}
      />
      <div ref={fields} className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Card className="p-0">
          {errors.form && (
            <div role="alert" className={cn('m-4 mb-0 flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/[0.06] px-3.5 py-2.5', textScale.control)}>
              <TriangleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              {errors.form}
            </div>
          )}
          <section className="border-b border-slate-200 p-[18px] dark:border-white/10" aria-labelledby="sec-about">
            <h2 id="sec-about" className={sectionTitle}><Pencil aria-hidden="true" className="h-4 w-4" />About</h2>
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
              <Field label="Name" required htmlFor={idOf('name')} error={errors.name}>
                <Input id={idOf('name')} value={name} onChange={(e) => { setName(e.target.value); }} aria-invalid={!!errors.name} />
              </Field>
              <Field label="Description" htmlFor={idOf('description')}>
                <Input id={idOf('description')} value={description} onChange={(e) => { setDescription(e.target.value); }} />
              </Field>
            </div>
            {!editing && createsDisabled && (
              <div className="mt-3.5 flex items-center justify-between gap-4">
                <div>
                  <Label htmlFor={idOf('start-enabled')}>Start enabled</Label>
                  <FieldHint>Off creates the schedule disabled: it does not run until you enable it.</FieldHint>
                </div>
                <Switch id={idOf('start-enabled')} checked={startEnabled} onCheckedChange={setStartEnabled} />
              </div>
            )}
          </section>

          <section className="border-b border-slate-200 p-[18px] dark:border-white/10" aria-labelledby="sec-what">
            <h2 id="sec-what" className={sectionTitle}><CircleDot aria-hidden="true" className="h-4 w-4" />What it runs</h2>
            {editing ? (
              <div className={cn('space-y-1', textScale.control)}>
                <div><span className="text-muted-foreground">{SCHEDULE_TYPE_LABEL[type]}: </span><span className="font-semibold">{options.find((o) => o.value === target)?.label ?? (target || 'Not available from this API version')}</span></div>
                <FieldHint>To run something else, create a new schedule.</FieldHint>
              </div>
            ) : (
              <div className="space-y-3.5">
                <SegmentedControl
                  aria-label="Schedule type"
                  options={types.map((t) => ({ value: t, label: TYPE_LABEL[t] }))}
                  value={type}
                  onValueChange={(t) => { setType(t); setTarget(''); }}
                />
                <Field
                  label={targetLabel}
                  required
                  htmlFor={idOf('target')}
                  error={errors.target}
                  hint={type === 'inventory_sync' ? (schedulableInventories.length === 0 ? `${NO_SCHEDULABLE_INVENTORY} ${INVENTORY_SYNC_NOTICE}` : INVENTORY_SYNC_NOTICE) : undefined}
                >
                  <Combobox
                    id={idOf('target')}
                    options={options}
                    value={target || undefined}
                    onValueChange={setTarget}
                    placeholder={`Pick a ${targetLabel.toLowerCase()}`}
                    searchPlaceholder={`Search ${targetLabel.toLowerCase()}s`}
                    emptyMessage={sourcesLoading ? 'Loading inventory sources…' : sourceLoadError ? 'Some inventory sources are unavailable' : 'Nothing matches'}
                  />
                  {sourceLoadError && (
                    <div className={cn('flex flex-wrap items-center gap-x-2', textScale.label)}>
                      <p role="alert" className="text-red-600 dark:text-red-400">Some inventory sources could not be loaded.</p>
                      <Button type="button" variant="link" size="sm" className={cn(inlineLink, textScale.label)} onClick={() => {
                        failedSourceLists.forEach((query) => { void query.refetch(); });
                      }}>
                        Retry loading inventory sources
                      </Button>
                    </div>
                  )}
                </Field>
              </div>
            )}
          </section>

          <section ref={recurrenceFields} className="border-b border-slate-200 p-[18px] dark:border-white/10" aria-labelledby="sec-when">
            <h2 id="sec-when" className={sectionTitle}><Repeat aria-hidden="true" className="h-4 w-4" />When</h2>
            <div className="space-y-3.5">
              <SegmentedControl aria-label="Repeat" options={MODES} value={builder.mode} onValueChange={changeMode} />
              {builder.mode === 'minutes' && (
                <div className={cn('flex flex-wrap items-center gap-2.5', textScale.control)}>
                  <span>Every</span>
                  <span className="block w-20"><Input aria-label="Minutes between runs" type="number" min={1} max={59} value={builder.minutes} onChange={(e) => { setB({ minutes: Number(e.target.value) }); }} /></span>
                  <span>minutes</span>
                </div>
              )}
              {builder.mode === 'hours' && (
                <>
                  <div className={cn('flex flex-wrap items-center gap-2.5', textScale.control)}>
                    <span>Every</span>
                    <span className="block w-20"><Input aria-label="Hours between runs" type="number" min={1} max={23} value={builder.hoursEvery} onChange={(e) => { setB({ hoursEvery: Number(e.target.value) }); }} /></span>
                    <span>hours from</span>
                    <span className="block w-28"><TimeInput required aria-label="First run" value={builder.hoursFrom} onValueChange={(v) => { setB({ hoursFrom: v }); }} /></span>
                    <span>to</span>
                    <span className="block w-28"><TimeInput required aria-label="Last run" value={lastRunOf(builder.hoursTo, builder.hoursFrom, builder.hoursEvery)} onValueChange={(v) => { setB({ hoursTo: v }); }} /></span>
                  </div>
                  <Field label="On">
                    <ToggleChips multiple aria-label="On days" options={DAYS} value={builder.days} onValueChange={(days) => { setB({ days }); }} />
                  </Field>
                </>
              )}
              {(builder.mode === 'days' || builder.mode === 'weeks' || builder.mode === 'months') && (
                <div className={cn('flex flex-wrap items-center gap-2.5', textScale.control)}>
                  {builder.mode === 'months' && (
                    <>
                      <span>On day</span>
                      <span className="block w-20"><Input aria-label="Day of the month" type="number" min={1} max={31} value={builder.dayOfMonth} onChange={(e) => { setB({ dayOfMonth: Number(e.target.value) }); }} /></span>
                    </>
                  )}
                  <span>At</span>
                  <span className="block w-28"><TimeInput required aria-label="Run time" value={builder.at} onValueChange={(v) => { setB({ at: v }); }} /></span>
                </div>
              )}
              {builder.mode === 'weeks' && (
                <Field label="On">
                  <ToggleChips multiple aria-label="On days" options={DAYS} value={builder.days} onValueChange={(days) => { setB({ days }); }} />
                </Field>
              )}
              {builder.mode === 'cron' && (
                <Field label="Cron expression" error={cronLengthError ?? errors.cron} hint={describeRecurrence(builder.cron)}>
                  <Input id={idOf('cron')} mono value={builder.cron} onChange={(e) => { setB({ cron: e.target.value }); }} aria-invalid={!!errors.cron} spellCheck={false} />
                </Field>
              )}
              <Field label="Time zone" htmlFor={idOf('timezone')} error={errors.timezone} hint={`Every zone your browser knows. ${offsetNow(timezone, now)} now. Run times follow this zone's clock.`}>
                <Combobox id={idOf('timezone')} icon={globeIcon} options={zones} value={timezone} onValueChange={setTimezone} searchPlaceholder="Search time zones" emptyMessage="No zone matches" />
              </Field>
              {builder.mode !== 'cron' && (
                <div className={cn('flex flex-wrap items-center gap-2 text-muted-foreground', textScale.label)}>
                  <span>Cron</span>
                  {cron && <code className={cn('rounded-md border border-slate-200 bg-slate-900/[0.03] px-1.5 py-0.5 font-mono text-foreground dark:border-white/10 dark:bg-white/5', textScale.mono)}>{cron}</code>}
                  <Button variant="link" size="sm" className={cn(inlineLink, textScale.label)} onClick={() => { changeMode('cron'); }}>Edit as cron</Button>
                </div>
              )}
              {errors.cron && builder.mode !== 'cron' && <p role="alert" className={cn('text-red-600 dark:text-red-400', textScale.label)}>{errors.cron}</p>}
              {takesGrace && (
                <Field
                  label="Skip an occurrence that is more than"
                  error={errors.grace}
                  hint="Used when the scheduler reaches an occurrence late, for example after an outage. A job that was launched in time can still start later."
                >
                  <Combobox id={idOf('grace')} options={graceChoices(initial?.misfire_grace)} value={String(grace)} onValueChange={(v) => { setGrace(Number(v)); }} />
                </Field>
              )}
            </div>
          </section>

          <section className="border-b border-slate-200 p-[18px] dark:border-white/10" aria-labelledby="sec-window">
            <h2 id="sec-window" className={sectionTitle}><CalendarRange aria-hidden="true" className="h-4 w-4" />Active window <span className="font-normal text-muted-foreground">optional</span></h2>
            <div className="grid grid-cols-1 gap-3.5 sm:max-w-[480px] sm:grid-cols-2">
              <Field label="Starts" htmlFor={idOf('start')} error={errors.window}>
                <DateTimeInput id={idOf('start')} value={start} disabled={!windowEditable} onValueChange={setStart} placeholder="Now" />
              </Field>
              <Field label="Ends" htmlFor={idOf('end')} error={errors.windowEnd}>
                <DateTimeInput id={idOf('end')} value={end} disabled={!windowEditable} onValueChange={setEnd} placeholder="Never" />
              </Field>
            </div>
            {windowEditable && <FieldHint className="mt-2">Times are in {timezone}.</FieldHint>}
            {!windowEditable && <FieldHint className="mt-2">This API sets the active window when a schedule is created; it cannot change it here.</FieldHint>}
          </section>

          {type === 'job_template' && (
            <section className="border-b border-slate-200 p-[18px] dark:border-white/10" aria-labelledby="sec-values">
              <h2 id="sec-values" className={sectionTitle}><SlidersHorizontal aria-hidden="true" className="h-4 w-4" />Launch values <span className="font-normal text-muted-foreground">optional</span></h2>
              <FieldHint className="mb-3.5">Set one only to change it for scheduled runs. Empty fields use the template&apos;s own value. Inventory and credentials always come from the template.</FieldHint>
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-[1.2fr_1fr_1fr]">
                <LaunchValueField label="Limit" noun="limit" {...launchField('limit', prompts?.ask_limit_on_launch)} />
                <LaunchValueField label="Tags" noun="tags" {...launchField('tags', prompts?.ask_tags_on_launch)} />
                <LaunchValueField label="Skip tags" noun="skip tags" {...launchField('skip_tags', prompts?.ask_skip_tags_on_launch)} />
              </div>
              <LaunchValueField
                label="Extra vars (YAML)"
                noun="extra vars"
                {...launchField('extra_vars', prompts?.ask_variables_on_launch)}
                multiline
                className="mt-3.5"
              />
            </section>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2.5 p-[18px]">
            {showSavePermission && (
              <p id="schedule-save-permission" className="mr-auto text-sm text-muted-foreground">
                Saving a schedule requires Manage Ansible.
              </p>
            )}
            <Button asChild variant="outline">
              <Link to={editing && initial ? `/app/${orgName}/ansible/schedules/${initial.id}` : `/app/${orgName}/ansible/schedules`}>Cancel</Link>
            </Button>
            <GradientButton
              ramp="app"
              disabled={!canManageAnsible || saving || !!cronLengthError}
              aria-describedby={showSavePermission ? 'schedule-save-permission' : undefined}
              onClick={() => { void save(); }}
              className="w-auto px-4 py-2"
            >
              {editing ? 'Save schedule' : 'Create schedule'}
            </GradientButton>
          </div>
        </Card>

        <Card className="p-0 lg:sticky lg:top-4" aria-label="Preview" data-testid="schedule-preview">
          <div className="border-b border-slate-200 px-[18px] py-3.5 dark:border-white/10">
            <div className={cn('font-[650]', textScale.value)}>{cron ? `${describeRecurrence(cron)}, ${timezone}` : 'Enter a recurrence to preview it.'}</div>
            {cron && !cronLengthError && <div className={cn('text-muted-foreground', textScale.meta)}>{perPeriod ? `${perPeriod} · next five below` : 'Next five below'}</div>}
          </div>
          {!cron || cronLengthError ? null : preview.isError ? (
            <div className={cn('px-[18px] py-4', textScale.control)}>
              <span className="text-red-600 dark:text-red-400">{preview.error instanceof Error ? preview.error.message : 'The preview could not be computed.'}</span>
            </div>
          ) : preview.data === null ? (
            <div className={cn('px-[18px] py-4 text-muted-foreground', textScale.control)}>This API version does not preview runs. The words above and the cron expression show what will run.</div>
          ) : !preview.data ? (
            <div className="h-48 animate-pulse" aria-busy="true" />
          ) : (
            <ul>
              {items.map((item) =>
                item.kind === 'change' ? (
                  <li key={item.key} role="note" className={cn('flex items-start gap-2 border-b border-slate-200 bg-blue-500/[0.05] px-[18px] py-2.5 dark:border-white/10', textScale.meta)}>
                    <Sun aria-hidden="true" className="mt-px h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />{item.text}
                  </li>
                ) : (
                  <li key={item.key} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 border-b border-slate-200 px-[18px] py-2.5 dark:border-white/10">
                    <span className={cn('font-semibold', textScale.control)}>{item.day}</span>
                    <span className="text-right">
                      <span className={cn('block font-[650] tabular-nums', textScale.value)}>{item.local} <span className={cn('font-semibold text-muted-foreground', textScale.meta)}>{item.run.zoneAbbreviation}</span></span>
                      <span className={cn('block tabular-nums text-muted-foreground', textScale.meta)}>{item.utc}</span>
                    </span>
                    <span className={cn('text-right text-muted-foreground', textScale.meta)}>{item.distance}</span>
                    {item.note && <span className={cn('col-span-3 mt-1 text-amber-700 dark:text-amber-400', textScale.meta)}>{item.note.text}</span>}
                  </li>
                ),
              )}
            </ul>
          )}
          {cron && footnote && (
            <div className={cn('flex items-start gap-2 px-[18px] py-3 text-muted-foreground', textScale.meta)}>
              <Sun aria-hidden="true" className="mt-px h-3.5 w-3.5 shrink-0" />{footnote}
            </div>
          )}
        </Card>
      </div>
    </Page>
  );
}
