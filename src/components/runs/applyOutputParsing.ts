// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { parseTerraformErrors } from '@/utils/terraformErrorParser';
import { resolveTerminalResourceStatus, type ResourceStatus } from './applyResourceStatus';

// Quoted keys may contain spaces, slashes, colons, brackets or escaped quotes.
export const ADDRESS_CHARS = String.raw`(?:[^\s"\[\]:]|\["(?:[^"\\]|\\.)*"\]|\[\d+\])+`;

export function stripAnsi(logs: string): string {
  // eslint-disable-next-line no-control-regex
  return logs.replace(/\x1b\[[0-9;]*m/g, '');
}

/**
 * Pull the resource ID out of an apply log line.
 *
 * Terraform appends `[id=...]` to completion lines. This used to be an optional group
 * on the end of each completion regex, sitting behind a lazy `.*?` - the lazy
 * quantifier matched zero characters, the optional group then matched empty, and the
 * capture was always undefined, so no log-parsed resource ever displayed an ID.
 * Extracting it separately keeps each completion regex simple and makes the ID
 * reachable.
 */
export function extractResourceId(line: string): string | undefined {
  const match = line.trimEnd().match(/\s\[id=(.+)\]$/);
  return match ? match[1] : undefined;
}

/**
 * Derive the provider prefix from a Terraform resource address.
 *
 * `address.split('.')[0]` is wrong for anything module-nested or for data sources:
 * `module.net.azurerm_subnet.main` yields "module" and `data.azurerm_subnet.main`
 * yields "data", neither of which resolves to a provider icon. Strip index brackets,
 * then walk past any `module.<name>` pairs and a leading `data` qualifier to reach the
 * resource-type segment, which is what ProviderIcon matches on.
 */
export function providerFromAddress(address: string): string {
  const segments = address.replace(/\[[^\]]*\]/g, '').split('.');
  let i = 0;
  while (segments[i] === 'module' && i + 2 < segments.length) {
    i += 2;
  }
  if (segments[i] === 'data') {
    i += 1;
  }
  return segments[i] ?? '';
}

export interface StoredApplyResource {
  address: string;
  resource_index?: number;
  status: string;
  action: string;
  resource_id?: string;
  created_at?: string;
  error_message?: string;
  details?: string;
}

export type ApplyAction = 'create' | 'update' | 'delete' | 'replace';

export interface ApplyRow {
  address: string;
  resourceIndex?: number;
  aggregate?: true;
  action: ApplyAction;
  status: ResourceStatus;
  type?: string;
  id?: string;
  details?: string;
  errorMessage?: string;
}

interface ResourceChange {
  address?: string;
  resource_index?: number;
  type?: string;
  mode?: string;
  change?: { actions?: string[] };
}

export function managedChanges(plan: Record<string, unknown> | null | undefined): ResourceChange[] {
  return Array.isArray(plan?.resource_changes)
    ? (plan.resource_changes as ResourceChange[]).filter(resource => resource.mode !== 'data')
    : [];
}

function actionFor(actions: string[]): ApplyAction | undefined {
  if (actions.includes('replace') || (actions.includes('create') && actions.includes('delete'))) return 'replace';
  if (actions.includes('create')) return 'create';
  if (actions.includes('update')) return 'update';
  if (actions.includes('delete')) return 'delete';
}

interface LogProgress {
  actions: Set<ApplyAction>;
  completed: Set<ApplyAction>;
  id?: string;
  details: string;
}

const lifecycleActions = {
  Creating: 'create',
  'Creation complete': 'create',
  Modifying: 'update',
  'Modification complete': 'update',
  'Modifications complete': 'update',
  Destroying: 'delete',
  'Destruction complete': 'delete',
} as const;

const lifecycle = new RegExp(
  `^\\s*(${ADDRESS_CHARS})(?: \\(deposed object [^)]+\\))?:\\s+(${Object.keys(lifecycleActions).join('|')})(?:\\.\\.\\.| after )`,
);

function scanProgress(logs: string, complete: boolean): Map<string, LogProgress> {
  const clean = stripAnsi(logs);
  const lines = clean.split('\n');
  if (!complete) lines.pop();
  const progress = new Map<string, LogProgress>();
  for (const line of lines) {
    const match = lifecycle.exec(line);
    if (!match) continue;
    const [, address, verb] = match;
    const action = lifecycleActions[verb as keyof typeof lifecycleActions];
    const entry = progress.get(address) ?? {
      actions: new Set<ApplyAction>(), completed: new Set<ApplyAction>(), details: line,
    };
    entry.actions.add(action);
    if (verb.endsWith(' complete')) {
      entry.completed.add(action);
      if (action !== 'delete') entry.id = extractResourceId(line) ?? entry.id;
    }
    entry.details = line;
    progress.set(address, entry);
  }
  return progress;
}

function rowForDiagnostic(address: string, rows: Map<string, ApplyRow>): string | undefined {
  if (rows.has(address)) return address;
  if (address.startsWith('module.')) return undefined;
  const candidates = [...rows.keys()].filter(candidate => candidate.endsWith(`.${address}`));
  if (candidates.length === 1) return candidates[0];
}

export function applyRowKey({ address, resourceIndex }: ApplyRow): string {
  return resourceIndex === undefined ? address : `${resourceIndex}:${address}`;
}

function maskedAddress(address: string): boolean {
  // A quoted key in an unprotected address can contain the same characters.
  return address.includes('[…]') && address.replace(/\["(?:[^"\\]|\\.)*"\]/g, '').includes('[…]');
}

/** Reconcile each rendered row once, so phase counts, badges and errors read the same result. */
export function resolveApplyRows({
  plan, stored, logs, logsComplete, isApplied = false, isFailed, isCancelled,
}: {
  plan?: Record<string, unknown> | null;
  stored?: StoredApplyResource[];
  logs: string;
  logsComplete: boolean;
  isApplied?: boolean;
  isFailed: boolean;
  isCancelled: boolean;
}) {
  const parsed = parseTerraformErrors(logs);
  const progress = scanProgress(logs, logsComplete);
  const rows = new Map<string, ApplyRow>();
  const planned = managedChanges(plan).flatMap((resource): ApplyRow[] => {
    const action = actionFor(resource.change?.actions ?? []);
    if (!resource.address || !action) return [];
    return [{
      address: resource.address, type: resource.type, action, status: 'pending',
      resourceIndex: maskedAddress(resource.address) ? resource.resource_index : undefined,
    }];
  });
  const storedRows = stored ?? [];
  const ambiguous = new Set(planned
    .filter(row => row.resourceIndex === undefined && maskedAddress(row.address))
    .map(row => row.address));
  for (const resource of storedRows) {
    if (resource.resource_index === undefined && maskedAddress(resource.address)) ambiguous.add(resource.address);
  }

  // Older progress has only the display address. Count those observations as a group
  // and count outstanding plan actions without assigning a status to any plan row.
  const aggregate: ApplyRow[] = [];
  const observed = new Map<string, number>();
  const storedByKey = new Map<string, { resource: StoredApplyResource; row: ApplyRow }>();
  for (const resource of storedRows) {
    const action = actionFor([resource.action]);
    if (!action) continue;
    const { address } = resource;
    const resourceIndex = maskedAddress(address) ? resource.resource_index : undefined;
    if (ambiguous.has(address)) {
      const group = `${action}:${address}`;
      observed.set(group, (observed.get(group) ?? 0) + 1);
      const status = storedStatus(resource);
      aggregate.push({ address, action, aggregate: true, status: resolveTerminalResourceStatus(status, { isFailed, isCancelled }) });
      continue;
    }
    const row: ApplyRow = { address, resourceIndex, action, status: 'pending' };
    storedByKey.set(applyRowKey(row), { resource, row });
  }
  for (const row of planned) {
    if (ambiguous.has(row.address)) {
      const group = `${row.action}:${row.address}`;
      const count = observed.get(group) ?? 0;
      if (count > 0) observed.set(group, count - 1);
      else aggregate.push({ ...row, aggregate: true, status: isCancelled ? 'cancelled' : 'pending' });
    } else {
      rows.set(applyRowKey(row), row);
    }
  }
  for (const [key, { resource, row }] of storedByKey) {
    if (rows.has(key) || (Array.isArray(plan?.resource_changes) && resource.resource_index === undefined)) continue;
    rows.set(key, row);
  }
  if (!Array.isArray(plan?.resource_changes)) {
    for (const [address, entry] of progress) {
      const action = actionFor([...entry.actions]);
      if (action && !rows.has(address)) rows.set(address, { address, action, status: 'pending' });
    }
  }
  const rowErrors = new Map<string, string[]>();
  let allErrorsOnRows = parsed.errors.length > 0;
  for (const error of parsed.errors) {
    const address = error.resource && rowForDiagnostic(error.resource.trim(), rows);
    if (!address) {
      allErrorsOnRows = false;
      continue;
    }
    const messages = rowErrors.get(address) ?? [];
    messages.push(error.message);
    rowErrors.set(address, messages);
  }
  const anonymousFailure = isFailed && parsed.errors.length > 0 && !parsed.errors.some(error => error.resource);
  for (const [key, row] of rows) {
    const storedRow = storedByKey.get(key)?.resource;
    const log = progress.get(row.address);
    const messages = rowErrors.get(key);
    const completed = row.action === 'replace'
      ? log?.completed.has('create') && log.completed.has('delete')
      : log?.completed.has(row.action);
    if (completed) row.status = 'completed';
    else if (log) row.status = 'applying';
    else if (storedRow) row.status = storedStatus(storedRow);

    if (isCancelled) {
      row.status = row.status === 'completed' ? 'completed' : 'cancelled';
    } else {
      if (messages || (!completed && storedRow?.status === 'failed')
        || (row.status !== 'completed' && anonymousFailure)) row.status = 'failed';
      row.status = resolveTerminalResourceStatus(row.status, { isFailed });
      row.errorMessage = messages?.join('\n\n') ?? storedRow?.error_message;
    }
    row.id = storedRow?.resource_id || log?.id;
    row.details = storedRow?.details || log?.details;
  }
  const resolved = [...rows.values(), ...aggregate];
  if (isApplied && !isCancelled && !isFailed) {
    for (const row of resolved) {
      if (row.status === 'pending' || row.status === 'applying') row.status = 'completed';
    }
  }
  return { rows: resolved, allErrorsOnRows, hasDiagnostics: parsed.errors.length > 0 };
}

function storedStatus(resource: StoredApplyResource): ResourceStatus {
  const { status } = resource;
  if (status === 'completed' || status === 'applying' || status === 'failed' || status === 'cancelled') return status;
  return 'pending';
}
