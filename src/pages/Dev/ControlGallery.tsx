// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useState, type ReactNode } from 'react';
import { ChevronDown, Globe, Search } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { Combobox } from '@/components/ui/combobox';
import { Field, FieldHint } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioOption } from '@/components/ui/radio-group';
import { SearchField } from '@/components/ui/search-field';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { TimeInput } from '@/components/ui/time-input';
import { DateInput, DateTimeInput } from '@/components/ui/date-input';
import { ToggleChips } from '@/components/ui/toggle-chips';
import { ControlStyleScope } from '@/contexts/ControlStyleContext';
import type { ControlStyle } from '@/lib/controlStyles';
import { Surface } from '@/components/ui/surface';
import { cn } from '@/lib/utils';
import { LAB_REFERENCE_CSS } from './labReference';

/**
 * Development-only: every form-control primitive in both control styles and both themes, beside
 * the schedules lab's own controls, for side-by-side screenshots. Routed at /dev/controls only
 * in a development build (appRoutes.tsx).
 */

const NAME = 'Nightly patch window for the production web fleet in eu-west and eu-central';
const DESCRIPTION = 'Runs the security patch playbook against every web host, one availability zone at a time, and pages on-call if a host fails to come back.';
const EXTRA_VARS = 'serial: 1\nreboot_timeout: 900\nnotify_channel: "#ops-oncall"';
const ZONES = ['UTC', 'Europe/Brussels', 'Europe/London', 'America/New_York', 'Asia/Tokyo'];
const TEMPLATES = [
  { value: 'patch', label: 'Patch web fleet (security updates, rolling)', description: 'playbooks/patch.yml' },
  { value: 'rotate', label: 'Rotate TLS certificates', description: 'playbooks/certs.yml' },
  { value: 'backup', label: 'Back up PostgreSQL clusters', description: 'playbooks/backup.yml' },
];
const REPEATS = [
  { value: 'minutes', label: 'Minutes' },
  { value: 'hours', label: 'Hours' },
  { value: 'days', label: 'Days' },
  { value: 'weeks', label: 'Weeks' },
  { value: 'months', label: 'Months' },
  { value: 'cron', label: 'Cron' },
] as const;
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function Row({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-2 border-t border-slate-200/70 py-4 first:border-t-0 dark:border-white/8">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">{title}</div>
      {children}
    </div>
  );
}

/** The primitives in one style. */
function Primitives({ style }: { style: ControlStyle }) {
  const [name, setName] = useState(NAME);
  const [description, setDescription] = useState(DESCRIPTION);
  const [zone, setZone] = useState('Europe/Brussels');
  const [template, setTemplate] = useState<string | undefined>('patch');
  const [repeat, setRepeat] = useState<(typeof REPEATS)[number]['value']>('weeks');
  const [days, setDays] = useState<string[]>(['Mon', 'Wed', 'Fri']);
  const [enabled, setEnabled] = useState(true);
  const [notify, setNotify] = useState(true);
  const [scope, setScope] = useState('all');
  const [from, setFrom] = useState('09:00');
  const [to, setTo] = useState('17:00');
  const [starts, setStarts] = useState('');
  const [ends, setEnds] = useState('2027-03-31T18:00');
  const [expires, setExpires] = useState('2027-01-15');
  return (
    <ControlStyleScope style={style}>
      <Row title="Text fields">
        <div className="flex flex-wrap gap-x-3.5 gap-y-3">
          <Field label="Name" required className="min-w-[220px] flex-1">
            <Input value={name} onChange={(e) => { setName(e.target.value); }} />
          </Field>
          <Field label="Description" className="min-w-[220px] flex-[2]">
            <Input value={description} onChange={(e) => { setDescription(e.target.value); }} placeholder="Optional" />
          </Field>
        </div>
      </Row>
      <Row title="Number and time">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13.5px] text-slate-700 dark:text-slate-300">Every</span>
          <Input type="number" defaultValue={2} aria-label="Every how many hours" className="w-16" />
          <span className="text-[13.5px] text-slate-700 dark:text-slate-300">hours from</span>
          <TimeInput value={from} onValueChange={setFrom} aria-label="First run" className="w-[92px]" />
          <span className="text-[13.5px] text-slate-700 dark:text-slate-300">to</span>
          <TimeInput value={to} onValueChange={setTo} aria-label="Last run" className="w-[92px]" />
        </div>
      </Row>
      <Row title="Dates">
        <div className="flex flex-wrap gap-x-3.5 gap-y-3">
          <Field label="Starts" className="min-w-[200px] flex-1"><DateTimeInput value={starts} onValueChange={setStarts} placeholder="Now" /></Field>
          <Field label="Ends" className="min-w-[200px] flex-1"><DateTimeInput value={ends} onValueChange={setEnds} placeholder="Never" /></Field>
          <Field label="Expires" className="min-w-[160px] flex-1"><DateInput value={expires} onValueChange={setExpires} placeholder="Never" /></Field>
        </div>
      </Row>
      <Row title="Select and combobox">
        <div className="grid gap-3">
          <Field label="Job template">
            <Combobox
              options={TEMPLATES}
              value={template}
              onValueChange={setTemplate}
              icon={<Search />}
              searchPlaceholder="Search job templates"
              placeholder="Pick a job template"
            />
          </Field>
          <Field label="Time zone" hint="Run times follow this zone's clock.">
            <Select value={zone} onValueChange={setZone}>
              <SelectTrigger icon={<Globe />}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ZONES.map((z) => <SelectItem key={z} value={z}>{z}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
        </div>
      </Row>
      <Row title="Segmented and day chips">
        <div className="flex flex-col items-start gap-3">
          <SegmentedControl aria-label="Repeat" options={[...REPEATS]} value={repeat} onValueChange={setRepeat} />
          <ToggleChips multiple aria-label="On days" options={DAYS.map((d) => ({ value: d, label: d }))} value={days} onValueChange={setDays} />
        </div>
      </Row>
      <Row title="Textarea, code">
        <Field label="Extra vars (YAML)">
          <Textarea mono defaultValue={EXTRA_VARS} />
        </Field>
      </Row>
      <Row title="Switch, checkbox, radio">
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Switch id={`enabled-${style}`} checked={enabled} onCheckedChange={setEnabled} />
            <Label variant="choice" htmlFor={`enabled-${style}`}>{enabled ? 'Enabled' : 'Disabled'}</Label>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id={`notify-${style}`} checked={notify} onCheckedChange={(v) => { setNotify(v === true); }} />
            <Label variant="choice" htmlFor={`notify-${style}`}>Notify on failure</Label>
          </div>
          <RadioGroup aria-label="Scope" value={scope} onValueChange={setScope}>
            <RadioOption value="all" label="Apply to all projects and workspaces" description="Current and future workspaces read it." />
            <RadioOption value="some" label="Apply to specific projects and workspaces" />
          </RadioGroup>
        </div>
      </Row>
      <Row title="Search, error, disabled">
        <div className="grid gap-3">
          <SearchField aria-label="Search schedules" placeholder="Search schedules or targets" />
          <Field label="Cron expression" error="Five fields: minute hour day month weekday.">
            <Input mono defaultValue="0 2 * *" />
          </Field>
          <Field label="Inventory">
            <Input disabled defaultValue="Comes from the template" />
          </Field>
          <FieldHint>A hint on its own, under a group of choices.</FieldHint>
        </div>
      </Row>
    </ControlStyleScope>
  );
}

/** The lab's own markup for the same controls, styled by the lab's CSS. */
function LabControls({ dark }: { dark: boolean }) {
  const [repeat, setRepeat] = useState('weeks');
  const [days, setDays] = useState<string[]>(['Mon', 'Wed', 'Fri']);
  const [on, setOn] = useState(true);
  return (
    <div className={cn('lab-ref', dark && 'dark')} style={{ background: 'transparent' }}>
      <Row title="Text fields">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px 14px' }}>
          <div className="fld" style={{ flex: '1 1 220px' }}><label htmlFor={`lab-name-${dark}`}>Name *</label><div className="inp wide"><input id={`lab-name-${dark}`} defaultValue={NAME} /></div></div>
          <div className="fld" style={{ flex: '2 1 220px' }}><label htmlFor={`lab-desc-${dark}`}>Description</label><div className="inp wide"><input id={`lab-desc-${dark}`} defaultValue={DESCRIPTION} placeholder="Optional" /></div></div>
        </div>
      </Row>
      <Row title="Number and time">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <span className="inline-t">Every</span><div className="inp num"><input defaultValue="2" aria-label="Every how many hours" /></div>
          <span className="inline-t">hours from</span><div className="inp time"><input defaultValue="09:00" aria-label="First run" /></div>
          <span className="inline-t">to</span><div className="inp time"><input defaultValue="17:00" aria-label="Last run" /></div>
        </div>
      </Row>
      <Row title="Select and combobox">
        <div style={{ display: 'grid', gap: 12 }}>
          <div className="fld"><label>Job template</label><div className="inp sel wide" role="combobox" aria-expanded="false" tabIndex={0}><span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Search className="h-4 w-4" style={{ color: 'var(--muted)' }} />{TEMPLATES[0].label}</span><ChevronDown className="h-3.5 w-3.5" /></div></div>
          <div className="fld"><label>Time zone</label><div className="inp sel wide" role="combobox" aria-expanded="false" tabIndex={0}><span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Globe className="h-4 w-4" style={{ color: 'var(--muted)' }} />Europe/Brussels</span><ChevronDown className="h-3.5 w-3.5" /></div><span className="hint">Run times follow this zone&apos;s clock.</span></div>
        </div>
      </Row>
      <Row title="Segmented and day chips">
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 12 }}>
          <div className="seg ed-seg">
            {REPEATS.map((r) => (
              <button key={r.value} type="button" aria-pressed={repeat === r.value} onClick={() => { setRepeat(r.value); }}>{r.label}</button>
            ))}
          </div>
          <div className="daychips">
            {DAYS.map((d) => (
              <button key={d} type="button" className="dchip" aria-pressed={days.includes(d)} onClick={() => { setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d]); }}>{d}</button>
            ))}
          </div>
        </div>
      </Row>
      <Row title="Textarea, code">
        <div className="fld"><label htmlFor={`lab-ev-${dark}`}>Extra vars (YAML)</label><textarea id={`lab-ev-${dark}`} className="inp" defaultValue={EXTRA_VARS} /></div>
      </Row>
      <Row title="Switch, checkbox, radio">
        <button type="button" className="sw" role="switch" aria-checked={on} onClick={() => { setOn(!on); }}><span className="trk" />{on ? 'Enabled' : 'Disabled'}</button>
        <p className="hint">The lab has no checkbox or radio; theirs use the same tokens.</p>
      </Row>
      <Row title="Search, error, disabled">
        <p className="hint">The lab&apos;s search box is SearchField&apos;s recipe; it has no error or disabled field.</p>
      </Row>
    </div>
  );
}

function Column({ title, dark, children }: { title: string; dark: boolean; children: ReactNode }) {
  return (
    <Surface variant="glass" as="section" aria-label={title} className="min-w-0 px-[18px] py-2">
      <h2 className="pt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h2>
      {children}
      <span className="sr-only">{dark ? 'dark' : 'light'}</span>
    </Surface>
  );
}

function Theme({ dark }: { dark: boolean }) {
  return (
    <div
      className={cn(dark && 'dark', 'rounded-3xl p-4 text-foreground sm:p-6')}
      style={{
        backgroundImage: dark
          ? 'linear-gradient(to bottom right,#0b1020,#141a36 55%,#0b1020)'
          : 'linear-gradient(to bottom right,#f8fafc,#e7eefc 55%,#f8fafc)',
      }}
      data-gallery-theme={dark ? 'dark' : 'light'}
    >
      <h2 className="mb-4 text-lg font-bold text-slate-900 dark:text-slate-100">{dark ? 'Dark' : 'Light'}</h2>
      <div className="grid gap-4 lg:grid-cols-3">
        <Column title="Lab (schedules-lab CSS)" dark={dark}><LabControls dark={dark} /></Column>
        <Column title="Modern" dark={dark}><Primitives style="modern" /></Column>
        <Column title="Classic" dark={dark}><Primitives style="classic" /></Column>
      </div>
    </div>
  );
}

export default function ControlGallery() {
  return (
    <div className="min-h-screen space-y-6 bg-slate-50 p-3 text-slate-900 sm:p-6">
      <style>{LAB_REFERENCE_CSS}</style>
      <header>
        <h1 className="text-2xl font-extrabold tracking-tight">Form control gallery</h1>
        <p className="text-sm text-slate-500">Every form-control primitive in both control styles and both themes, beside the schedules lab&apos;s own controls.</p>
      </header>
      <Theme dark={false} />
      <Theme dark />
    </div>
  );
}
