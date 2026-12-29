// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { ProviderLockMode } from '@/api/client';
import type { ReactNode } from 'react';
import { Layers } from 'lucide-react';
import type { EffectiveSetting, RunImageKind, SettingLevel } from '@/api/runPlacement';
import { useIdentityBindingOptions, useRunImages } from '@/hooks/useRunPlacement';
import { INHERIT, bindingLabel, bindingsForPool } from '@/lib/runPlacement';
import { ReadError } from '@/components/layout/ReadError';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { FieldHint } from '@/components/ui/field';

const LEVEL_LABELS: Record<SettingLevel, string> = {
  workspace: 'the workspace',
  'job-template': 'the job template',
  'inventory-source': 'the inventory source',
  inventory: 'the inventory',
  project: 'the project',
  organization: 'the organization',
  deployment: 'the platform default',
  maximum: "the installation's maximum",
};

/**
 * InheritedHint names the value a launching object gets when it sets none, and the level it comes
 * from, in the "Inherited from ..." pattern of the workspace tags. It renders nothing when the
 * object's own level supplies the value. A note, when given, follows the value.
 */
export function InheritedHint<T>({
  setting,
  ownLevel,
  describe,
  note,
  testId,
}: {
  setting: EffectiveSetting<T> | undefined;
  ownLevel: SettingLevel;
  describe: (value: T) => string;
  note?: ReactNode;
  testId?: string;
}) {
  if (!setting || setting.level === ownLevel) return null;
  const from = setting.level ? LEVEL_LABELS[setting.level] : 'nothing';
  return (
    <FieldHint size="sm" className="flex items-center gap-1.5" data-testid={testId}>
      <Layers className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>
        Inherited from {from}: <span className="font-medium text-foreground">{describe(setting.value)}</span>
        {note && <> {note}</>}
      </span>
    </FieldHint>
  );
}

/**
 * InheritedBindingHint is the inherited hint of an identity binding. It names the binding by name
 * and pool from the organization's whole list, so a binding the inventory's pool restriction keeps
 * out of its options is still named, and then says the inventory may not use it (#1113, D5).
 */
export function InheritedBindingHint({
  orgName,
  inventoryId,
  setting,
  ownLevel,
  testId,
}: {
  orgName: string;
  /** The inventory whose pool restriction narrows the options; without it no note is added. */
  inventoryId?: string;
  setting: EffectiveSetting<string | null> | undefined;
  ownLevel: SettingLevel;
  testId?: string;
}) {
  const { data: all } = useIdentityBindingOptions(orgName);
  const { data: usable } = useIdentityBindingOptions(inventoryId ? orgName : '', inventoryId);
  const id = setting?.value ?? null;
  // A binding missing from the unfiltered list no longer exists (deleted, or a hosted binding the
  // deployment renamed or disabled); only a binding that exists can be excluded by the restriction.
  const gone = !!id && !!all && !all.some(o => o.binding.id === id);
  const excluded = !gone && !!inventoryId && !!id && !!usable && !usable.some(o => o.binding.id === id);
  const note = gone
    ? 'This binding no longer exists; clear the selection where it is set.'
    : excluded && "The inventory's pool restriction does not let it use this binding.";
  return (
    <InheritedHint
      setting={setting}
      ownLevel={ownLevel}
      describe={v => bindingLabel(all, v)}
      note={note}
      testId={testId}
    />
  );
}

interface RunImageSelectProps {
  id: string;
  orgName: string;
  kind: RunImageKind;
  /** The selected run image id, or '' to inherit. */
  value: string;
  onChange: (value: string) => void;
  label?: string;
  /** The hint under the control: what an inherit resolves to. */
  hint?: ReactNode;
  inheritLabel?: string;
}

/** RunImageSelect picks one of the organization's run images of one engine, or inherits. */
export function RunImageSelect({ id, orgName, kind, value, onChange, label = 'Run image', hint, inheritLabel = 'Inherit' }: RunImageSelectProps) {
  const { data: images = [], isLoading } = useRunImages(orgName);
  const ofKind = images.filter(i => i.kind === kind);
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value || INHERIT} onValueChange={v => { onChange(v === INHERIT ? '' : v); }} disabled={isLoading}>
        <SelectTrigger id={id} aria-label={label}>
          <SelectValue placeholder={isLoading ? 'Loading run images...' : inheritLabel} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={INHERIT}>{inheritLabel}</SelectItem>
          {ofKind.map(img => (
            <SelectItem key={img.id} value={img.id}>
              {img.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {hint}
      {!isLoading && ofKind.length === 0 && (
        <FieldHint size="sm">
          No {kind === 'tofu' ? 'OpenTofu' : 'Ansible'} run images yet. Add one in Settings &gt; Run Images.
        </FieldHint>
      )}
    </div>
  );
}

interface IdentityBindingSelectProps {
  id: string;
  orgName: string;
  /** Scope to the effective pool. A null ID is hosted capacity and an undefined ID is unresolved. */
  pool?: { id: string | null | undefined };
  /** The inventory the binding is for; only the bindings of pools it may use, and the hosted one, are offered. */
  inventoryId?: string;
  /** The selected binding id, or '' to inherit. */
  value: string;
  onChange: (value: string) => void;
  hint?: ReactNode;
  inheritLabel?: string;
  disabled?: boolean;
}

/** IdentityBindingSelect picks an identity binding one of the organization's pools offers, or inherits. */
export function IdentityBindingSelect({ id, orgName, pool, inventoryId, value, onChange, hint, inheritLabel = 'Inherit', disabled = false }: IdentityBindingSelectProps) {
  const { data: all = [], isLoading, isSuccess, isError, isFetching, refetch } = useIdentityBindingOptions(orgName, inventoryId);
  const poolUnknown = pool !== undefined && pool.id === undefined;
  const options = poolUnknown ? [] : bindingsForPool(all, pool?.id);
  const selectedOutsideOptions = value && !options.some(o => o.binding.id === value);
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>Identity binding</Label>
      <Select value={value || INHERIT} onValueChange={v => { onChange(v === INHERIT ? '' : v); }} disabled={isLoading || isError || disabled}>
        <SelectTrigger id={id} aria-label="Identity binding">
          <SelectValue placeholder={isLoading ? 'Loading identity bindings...' : inheritLabel}>
            {selectedOutsideOptions && (pool || isError) ? bindingLabel(all, value) : undefined}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={INHERIT}>{inheritLabel}</SelectItem>
          {options.map(o => (
            <SelectItem key={o.binding.id} value={o.binding.id}>
              {o.binding.name} ({o.poolName})
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {hint}
      {isError && <ReadError message="Could not load identity bindings" retry={() => { void refetch(); }} fetching={isFetching} />}
      {poolUnknown && <FieldHint size="sm">Choose a binding once the execution pool is known.</FieldHint>}
      {isSuccess && pool && !poolUnknown && selectedOutsideOptions && <FieldHint size="sm">The selected binding is unavailable on this pool. Choose another binding or inherit.</FieldHint>}
      <FieldHint size="sm">
        The cloud identity jobs run as. A binding belongs to a pool and applies when the job runs on that pool.
      </FieldHint>
    </div>
  );
}

export function ProviderLockSelect({ level, value, effective, onChange, disabled }: {
  level: 'organization' | 'project' | 'workspace';
  value: ProviderLockMode;
  effective?: EffectiveSetting<string>;
  onChange: (mode: ProviderLockMode) => void;
  disabled?: boolean;
}) {
  const id = level + '-provider-lock-mode';
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>Provider lock file</Label>
      <Select value={value} disabled={disabled} onValueChange={mode => {
        if (mode === 'inherit' || mode === 'readonly' || (mode === 'update' && level === 'organization')) onChange(mode);
      }}>
        <SelectTrigger id={id} aria-label="Provider lock file"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="inherit">Inherit</SelectItem>
          {level === 'organization' && <SelectItem value="update">Allow changes</SelectItem>}
          <SelectItem value="readonly">Use the committed lock file only</SelectItem>
        </SelectContent>
      </Select>
      {effective?.level && <FieldHint size="sm">
        {effective.value === 'readonly' ? 'Read-only' : 'Allow changes'} set by {LEVEL_LABELS[effective.level]}.
      </FieldHint>}
    </div>
  );
}
