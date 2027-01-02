// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useMemo, useState } from 'react';
import { ActionFilterSelect } from '@/components/runs/ActionFilterSelect';
import { isImported, isMoved, type StateChangeResource } from './planStateChanges';
import { applyRowKey, providerFromAddress, resolveApplyRows, stripAnsi, type ApplyRow, type StoredApplyResource } from './applyOutputParsing';
import {
  Plus,
  Minus,
  ArrowRight,
  CheckCircle2,
  Package,
  FileText,
  ChevronRight,
  ChevronDown,
  XCircle,
  RotateCw,
  Copy
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { SearchField } from '@/components/ui/search-field';
import { toast } from '@/lib/toast';
import { JsonViewer } from './JsonViewer';
import { TerminalOutput } from './TerminalOutput';
import { ProviderIcon } from './ProviderIcon';
import { useRunDisplayPreferences } from '@/contexts/RunDisplayPreferencesContext';

interface ApplyOutputViewerProps {
  logs: string;
  showJsonViewer?: boolean;
  resourceReadFailed?: boolean;
  outputReady?: boolean;
  planOutput?: Record<string, unknown>; // Plan output to show staged resources
  refreshedResourceCount?: number;
  isApplied: boolean;
  isApplying?: boolean; // Whether apply is currently running (to show all resources as applying initially)
  isCancelled?: boolean; // Whether apply was cancelled (marks applying resources as cancelled)
  isFailed?: boolean; // Whether apply has failed (marks applying resources as failed)
  applyState?: { resources?: StoredApplyResource[] } | null;
  runId?: string;
  runOutputs?: Array<{ key: string; value: unknown; type?: string; sensitive?: boolean }>;
  logsComplete?: boolean;
  applyRows?: ApplyRow[];
  openRawOutput?: boolean;
  onRawOutputChange?: () => void;
}

function getActionColor(action: string): string {
  switch (action) {
    case 'create':
      return 'text-green-600 dark:text-green-400 bg-green-500/10';
    case 'update':
      return 'text-blue-600 dark:text-blue-400 bg-blue-500/10';
    case 'delete':
      return 'text-red-600 dark:text-red-400 bg-red-500/10';
    case 'replace':
      return 'text-orange-600 dark:text-orange-400 bg-orange-500/10';
    default:
      return 'text-gray-600 dark:text-gray-400 bg-gray-500/10';
  }
}

function getActionIcon(action: string) {
  switch (action) {
    case 'create':
      return <Plus className="h-4 w-4" />;
    case 'update':
      return <ArrowRight className="h-4 w-4" />;
    case 'delete':
      return <Minus className="h-4 w-4" />;
    case 'replace':
      return <RotateCw className="h-4 w-4" />;
    default:
      return <Package className="h-4 w-4" />;
  }
}

function formatAction(action: string): string {
  return action.charAt(0).toUpperCase() + action.slice(1);
}

// describeStateOnlyChanges is the sentence for an apply whose plan only moves or imports resources.
function describeStateOnlyChanges({ moved, imported }: { moved: number; imported: number }): string {
  const parts: string[] = [];
  if (moved > 0) parts.push(`moves ${moved} resource${moved === 1 ? '' : 's'} to a new address`);
  if (imported > 0) parts.push(`imports ${imported} resource${imported === 1 ? '' : 's'}`);
  return `The plan ${parts.join(' and ')} in the state.`;
}

function AppliedResourceCard({ resource }: { resource: ApplyRow }) {
  const [userExpanded, setExpanded] = useState<boolean | undefined>(undefined);
  const expanded = userExpanded ?? (resource.status === 'failed' && !!resource.errorMessage);
  const { preferences } = useRunDisplayPreferences();

  // Determine status indicator - blue spinning circle for applying, green checkmark for completed
  // The action badge keeps its original color (green for create, red for delete, etc.)
  const statusIndicator = useMemo(() => {
    switch (resource.status) {
      case 'applying':
        return (
          <div className="relative h-4 w-4">
            <div className="absolute inset-0 rounded-full border-2 border-blue-500 border-t-transparent animate-spin motion-reduce:animate-none" />
          </div>
        );
      case 'completed':
        // Always show green checkmark for successfully completed resources
        return <CheckCircle2 className="h-4 w-4 text-green-500" />;
      case 'failed':
        return <XCircle className="h-4 w-4 text-red-500" />;
      case 'cancelled':
        // Show grey X icon for cancelled resources (consistent with cancelled phases)
        return <XCircle className="h-4 w-4 text-gray-400" />;
      case 'pending':
      default:
        return <div className="h-4 w-4 rounded-full border-2 border-muted-foreground/30" />;
    }
  }, [resource.status]);

  return (
    <div
      // Stable hooks for tests/automation to assert the per-resource rendered status
      // (the box color/icon) deterministically, since that status is parsed client-side
      // from the apply log and is the surface where bugs like the never-resolving
      // "applying" spinner on a cancelled run show up.
      data-resource-address={resource.address}
      data-resource-status={resource.status}
      className={cn(
        "border rounded-lg overflow-hidden hover:border-primary/50 transition-colors",
        resource.status === 'applying' && "border-blue-500/30 bg-blue-500/5",
        resource.status === 'completed' && "border-green-500/30 bg-green-500/5",
        resource.status === 'failed' && "border-red-500/30 bg-red-500/5",
        resource.status === 'cancelled' && "border-gray-400 bg-gray-400/5",
        (resource.details || resource.errorMessage) && "cursor-pointer"
      )}
      // a11y: pointer shortcut for expand-resource
      onClick={() => (resource.details || resource.errorMessage) && setExpanded(!expanded)}
    >
      <div className={cn(
        "px-4",
        expanded || resource.id ? "py-4" : "py-3"
      )}>
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              {/* Provider Icon */}
              <ProviderIcon providerName={providerFromAddress(resource.address)} resourceType={resource.type} className="h-4 w-4" />

              {/* Action badge - always shown so users can see what action is being attempted */}
              <span className={cn(
                "px-2 py-1 rounded-md text-xs font-medium flex items-center",
                preferences.showActionText ? "gap-1" : "justify-center",
                getActionColor(resource.action)
              )}>
                {getActionIcon(resource.action)}
                {preferences.showActionText && formatAction(resource.action)}
              </span>
              <span className="text-sm font-mono text-muted-foreground truncate">
                {resource.address}
              </span>
            </div>
            {resource.status === 'pending' && <p className="mt-1 text-xs text-muted-foreground">Not started</p>}
            {resource.id && (
              <div className="text-sm text-muted-foreground mt-1">
                ID: <span className="font-mono">{resource.id}</span>
              </div>
            )}
            {resource.errorMessage && expanded && (
              <div className="mt-2 text-xs font-mono bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400 p-2 rounded-sm whitespace-pre-wrap">
                Error: {resource.errorMessage}
              </div>
            )}
            {resource.details && expanded && (
              <div className="mt-2 text-xs text-muted-foreground font-mono bg-muted/30 p-2 rounded-sm">
                {resource.details}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={(e) => {
                e.stopPropagation();
                void (async () => {
                  try {
                    await navigator.clipboard.writeText(resource.address);
                    toast.success(`Copied resource address: ${resource.address}`);
                  } catch {
                    toast.error('Copying resource address failed');
                  }
                })();
              }}
              className="p-1 hover:bg-muted rounded-sm transition-colors max-sm:inline-flex max-sm:size-11 max-sm:items-center max-sm:justify-center"
              title={`Copy resource address: ${resource.address}`}
              aria-label={`Copy address ${resource.address}`}
            >
              <Copy className="h-4 w-4 text-muted-foreground" />
            </button>
            {/* Status indicator */}
            {statusIndicator}
            {(resource.details || resource.errorMessage) && (
              <button
                data-a11y-control="expand-resource"
                onClick={(e) => {
                  e.stopPropagation();
                  setExpanded(!expanded);
                }}
                aria-label={`${expanded ? 'Collapse' : 'Expand'} details for ${resource.address}`}
                aria-expanded={expanded}
                className="text-sm text-primary hover:underline flex items-center gap-1 max-sm:size-11 max-sm:justify-center"
              >
                {expanded ? <ChevronDown className="h-4 w-4 rotate-180 transition-transform" /> : <ChevronDown className="h-4 w-4 transition-transform" />}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function ApplyOutputViewer({
  logs, showJsonViewer = true, resourceReadFailed = false, outputReady = true, planOutput, refreshedResourceCount = 0,
  isApplied, isApplying = false, isCancelled = false, isFailed = false, applyState, runId, runOutputs,
  logsComplete = !isApplying, applyRows, openRawOutput = false, onRawOutputChange,
}: ApplyOutputViewerProps) {
  const [storedUI] = useState(() => {
    try {
      const stored = runId && localStorage.getItem(`run-${runId}-apply-ui-state`);
      if (stored) return JSON.parse(stored) as { jsonExpanded?: boolean; rawOutputView?: 'json' | 'terminal' };
    } catch {
      // The viewer still works if browser storage is unavailable.
    }
    return {};
  });
  const [jsonExpanded, setJsonExpanded] = useState(openRawOutput || storedUI.jsonExpanded === true);
  const [rawOutputView, setRawOutputView] = useState(openRawOutput ? 'terminal' : storedUI.rawOutputView ?? 'terminal');
  const [addressFilter, setAddressFilter] = useState('');
  const [actionFilter, setActionFilter] = useState<string | null>(null);
  const { preferences } = useRunDisplayPreferences();

  const saveRawView = (expanded: boolean, view: 'json' | 'terminal') => {
    setJsonExpanded(expanded);
    setRawOutputView(view);
    onRawOutputChange?.();
    if (!runId) return;
    try {
      localStorage.setItem(`run-${runId}-apply-ui-state`, JSON.stringify({ jsonExpanded: expanded, rawOutputView: view }));
    } catch {
      // This page keeps the chosen view even when browser storage is unavailable.
    }
  };

  const resources = useMemo(() => applyRows ?? resolveApplyRows({
    plan: planOutput, stored: applyState?.resources, logs, logsComplete, isApplied, isFailed, isCancelled,
  }).rows, [applyRows, planOutput, applyState, logs, logsComplete, isApplied, isFailed, isCancelled]);

  // Resources the plan only moves or imports: no action of their own and no line in the apply
  // log, but the apply still changes the state for them, so the view must not say it changed
  // nothing.
  const stateOnlyChanges = useMemo(() => {
    const resourceChanges = (planOutput?.resource_changes as Array<StateChangeResource & { change?: { actions?: string[] } }> | undefined) || [];
    let moved = 0;
    let imported = 0;
    for (const resource of resourceChanges) {
      const actions = resource.change?.actions || [];
      if (actions.length > 0 && !actions.every(a => a === 'no-op')) continue;
      if (isImported(resource)) imported++;
      else if (isMoved(resource)) moved++;
    }
    return { moved, imported };
  }, [planOutput]);

  const cleanedLogs = useMemo(() => stripAnsi(logs), [logs]);

  // Parse outputs from apply logs
  // Terraform outputs can be in format:
  //   key = value
  //   key = {
  //     field = value
  //   }
  // Or JSON format when using -json flag
  const outputs = useMemo(() => {
    if (!cleanedLogs || cleanedLogs.trim().length === 0) return [];

    const lines = cleanedLogs.split('\n');
    const parsedOutputs: Array<{ key: string; value: unknown; type?: unknown; sensitive?: boolean }> = [];
    let inOutputsSection = false;
    let currentOutput: { key: string; valueLines: string[] } | null = null;
    let braceDepth = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();

      // Detect start of outputs section
      if (trimmed === 'Outputs:' || trimmed.match(/^Outputs:\s*$/)) {
        inOutputsSection = true;
        continue;
      }

      if (!inOutputsSection) continue;

      // Parse output lines: "key = value" or multiline values
      if (trimmed.includes('=') && !currentOutput) {
        const match = trimmed.match(/^([a-zA-Z_][a-zA-Z0-9_-]*)\s*=\s*(.*)$/);
        if (match) {
          const key = match[1];
          const value = match[2].trim();

          // Check if value is a JSON object/array starting on same line, or a function call with brackets
          // This handles cases like: tolist([...]), toset({...}), etc.
          const hasOpenBracket = value.includes('[') || value.includes('{');
          const hasCloseBracket = value.includes(']') || value.includes('}');
          const hasFunctionCall = /\w+\s*\(/.test(value); // Matches function calls like "tolist(", "toset("
          
          if ((value === '{' || value === '[' || value.startsWith('{') || value.startsWith('[')) ||
              (hasFunctionCall && hasOpenBracket && !hasCloseBracket)) {
            // Multiline value - track brace depth
            currentOutput = { key, valueLines: [line] };
            braceDepth = (value.match(/\{/g) || []).length - (value.match(/\}/g) || []).length;
            braceDepth += (value.match(/\[/g) || []).length - (value.match(/\]/g) || []).length;
            // Also track parentheses for function calls like tolist(...)
            braceDepth += (value.match(/\(/g) || []).length - (value.match(/\)/g) || []).length;
          } else if (value && value !== '') {
            // Single line value - try to parse as JSON first, otherwise use as string
            let parsedValue: unknown = value;
            try {
              // Try parsing as JSON
              parsedValue = JSON.parse(value);
            } catch {
              // Not JSON, remove quotes if present
              if ((value.startsWith('"') && value.endsWith('"')) ||
                (value.startsWith("'") && value.endsWith("'"))) {
                parsedValue = value.slice(1, -1);
              }
            }
            parsedOutputs.push({ key, value: parsedValue });
          } else {
            // Empty value, might be multiline starting on next line
            currentOutput = { key, valueLines: [line] };
            braceDepth = 0;
          }
        }
      } else if (currentOutput) {
        // Continuation of multiline value
        currentOutput.valueLines.push(line);

        // Track brace depth (including parentheses for function calls)
        braceDepth += (trimmed.match(/\{/g) || []).length - (trimmed.match(/\}/g) || []).length;
        braceDepth += (trimmed.match(/\[/g) || []).length - (trimmed.match(/\]/g) || []).length;
        braceDepth += (trimmed.match(/\(/g) || []).length - (trimmed.match(/\)/g) || []).length;

        // If we've closed all braces and parentheses, parse the value
        if (braceDepth <= 0 && (trimmed === '}' || trimmed === ']' || trimmed === ')' || trimmed.endsWith('}') || trimmed.endsWith(']') || trimmed.endsWith(')'))) {
          const valueText = currentOutput.valueLines.join('\n');
          // Extract just the value part (after =)
          const valueMatch = valueText.match(/=\s*(.+)$/s);
          if (valueMatch) {
            const valueStr = valueMatch[1].trim();
            let parsedValue: unknown;
            try {
              // First try as JSON
              parsedValue = JSON.parse(valueStr);
            } catch {
              // Not JSON, convert HCL format to JSON
              // HCL format uses newlines: { key = "value"\n key2 = "value2" }
              const hclToJson = (hcl: string): unknown => {
                let cleaned = hcl.trim();
                if (cleaned.startsWith('{') && cleaned.endsWith('}')) {
                  cleaned = cleaned.slice(1, -1).trim();
                }
                if (!cleaned) return hcl; // Return original if empty

                const result: Record<string, unknown> = {};
                // HCL uses newlines to separate key-value pairs, not commas
                const lines = cleaned.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('//'));

                for (const line of lines) {
                  const match = line.match(/^(\w+)\s*=\s*(.+)$/);
                  if (match) {
                    const key = match[1];
                    let val = match[2].trim();

                    // Remove quotes
                    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
                      val = val.slice(1, -1);
                    } else if (val === 'true') {
                      result[key] = true;
                      continue;
                    } else if (val === 'false') {
                      result[key] = false;
                      continue;
                    } else if (!isNaN(Number(val)) && val.trim() !== '' && !val.includes('.')) {
                      result[key] = parseInt(val, 10);
                      continue;
                    } else if (!isNaN(Number(val)) && val.includes('.')) {
                      result[key] = parseFloat(val);
                      continue;
                    }

                    // If value looks like nested object, recurse
                    if (val.startsWith('{')) {
                      result[key] = hclToJson(val);
                    } else {
                      result[key] = val;
                    }
                  }
                }

                // If we couldn't parse anything, return the original HCL string instead of empty object
                if (Object.keys(result).length === 0) {
                  return valueStr; // Return original string if parsing failed
                }
                return result;
              };

              try {
                parsedValue = hclToJson(valueStr);
                // If parsing returned a string (meaning it failed), keep it as string
                // If it returned empty object, also keep original string
                if (typeof parsedValue === 'string' || (typeof parsedValue === 'object' && parsedValue !== null && Object.keys(parsedValue).length === 0)) {
                  parsedValue = valueStr;
                }
              } catch {
                parsedValue = valueStr;
              }
            }
            parsedOutputs.push({ key: currentOutput.key, value: parsedValue });
          }
          currentOutput = null;
          braceDepth = 0;
        }
      } else if (trimmed === '' && parsedOutputs.length > 0 && !currentOutput) {
        // Empty line after outputs - might be end of section
        let nextNonEmpty = i + 1;
        while (nextNonEmpty < lines.length && lines[nextNonEmpty].trim() === '') {
          nextNonEmpty++;
        }
        if (nextNonEmpty < lines.length && !lines[nextNonEmpty].trim().includes('=') && !lines[nextNonEmpty].trim().startsWith('{')) {
          break;
        }
      }
    }

    // Save any remaining output
    if (currentOutput) {
      const valueText = currentOutput.valueLines.join('\n');
      const valueMatch = valueText.match(/=\s*(.+)$/s);
      if (valueMatch) {
        const valueStr = valueMatch[1].trim();
        let parsedValue: unknown;

        try {
          parsedValue = JSON.parse(valueStr);
        } catch {
          // Convert HCL format to JSON
          // HCL format uses newlines: { key = "value"\n key2 = "value2" }
          const hclToJson = (hcl: string): unknown => {
            let cleaned = hcl.trim();
            if (cleaned.startsWith('{') && cleaned.endsWith('}')) {
              cleaned = cleaned.slice(1, -1).trim();
            }
            if (!cleaned) return {};

            const result: Record<string, unknown> = {};
            // HCL uses newlines to separate key-value pairs
            const lines = cleaned.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('//'));

            for (const line of lines) {
              const match = line.match(/^(\w+)\s*=\s*(.+)$/);
              if (match) {
                const key = match[1];
                let val = match[2].trim();
                if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
                  val = val.slice(1, -1);
                } else if (val === 'true') {
                  result[key] = true;
                  continue;
                } else if (val === 'false') {
                  result[key] = false;
                  continue;
                } else if (!isNaN(Number(val)) && val.trim() !== '' && !val.includes('.')) {
                  result[key] = parseInt(val, 10);
                  continue;
                } else if (!isNaN(Number(val)) && val.includes('.')) {
                  result[key] = parseFloat(val);
                  continue;
                }
                if (val.startsWith('{')) {
                  result[key] = hclToJson(val);
                } else {
                  result[key] = val;
                }
              }
            }
            return Object.keys(result).length > 0 ? result : hcl;
          };

          try {
            parsedValue = hclToJson(valueStr);
          } catch {
            parsedValue = valueStr;
          }
        }
        parsedOutputs.push({ key: currentOutput.key, value: parsedValue });
      }
    }

    return parsedOutputs;
  }, [cleanedLogs]);

  // Prefer runOutputs from state (GET /runs/:id/outputs) when available; otherwise use parsed apply log
  const outputsToShow = runOutputs !== undefined ? runOutputs : outputs;

  const summary = { add: 0, change: 0, destroy: 0, replace: 0, failed: 0 };
  for (const resource of resources) {
    if (resource.status === 'failed') summary.failed++;
    if (resource.status !== 'completed') continue;
    if (resource.action === 'create') summary.add++;
    if (resource.action === 'update') summary.change++;
    if (resource.action === 'delete') summary.destroy++;
    if (resource.action === 'replace') summary.replace++;
  }
  const visibleResources = resources.filter(resource => !resource.aggregate &&
    resource.address.toLowerCase().includes(addressFilter.trim().toLowerCase())
    && (!actionFilter || resource.action === actionFilter)
  );
  const aggregate = resources.filter(resource => resource.aggregate);
  const aggregateCounts = { completed: 0, applying: 0, failed: 0, cancelled: 0, pending: 0 };
  for (const resource of aggregate) aggregateCounts[resource.status]++;
  const totalResources = resources.length;

  return (
    <div className="space-y-6">

      {/* Summary - Compact horizontal layout */}
      <div className="flex flex-wrap items-center gap-3 pt-4">
        {preferences.showTotalChangesBadge && (totalResources > 0 || (outputReady && !resourceReadFailed)) && (
          <div className="flex items-center gap-2 px-3 py-2 border rounded-md bg-background">
            <span className="text-xl font-bold text-foreground">{totalResources}</span>
            <span className="text-sm text-muted-foreground">Total Resources</span>
          </div>
        )}
        {summary.add > 0 && (
          <div className="flex items-center gap-2 px-3 py-2 border rounded-md bg-green-500/10 border-green-500/20">
            <Plus className="h-4 w-4 text-green-600 dark:text-green-400" />
            <span className="text-xl font-bold text-green-600 dark:text-green-400">{summary.add}</span>
            <span className="text-sm text-muted-foreground">Added</span>
          </div>
        )}
        {summary.change > 0 && (
          <div className="flex items-center gap-2 px-3 py-2 border rounded-md bg-blue-500/10 border-blue-500/20">
            <ArrowRight className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <span className="text-xl font-bold text-blue-600 dark:text-blue-400">{summary.change}</span>
            <span className="text-sm text-muted-foreground">Changed</span>
          </div>
        )}
        {summary.destroy > 0 && (
          <div className="flex items-center gap-2 px-3 py-2 border rounded-md bg-red-500/10 border-red-500/20">
            <Minus className="h-4 w-4 text-red-600 dark:text-red-400" />
            <span className="text-xl font-bold text-red-600 dark:text-red-400">{summary.destroy}</span>
            <span className="text-sm text-muted-foreground">Destroyed</span>
          </div>
        )}
        {summary.replace > 0 && (
          <div className="flex items-center gap-2 px-3 py-2 border rounded-md bg-orange-500/10 border-orange-500/20">
            <RotateCw className="h-4 w-4 text-orange-600 dark:text-orange-400" />
            <span className="text-xl font-bold text-orange-600 dark:text-orange-400">{summary.replace}</span>
            <span className="text-sm text-muted-foreground">Replaced</span>
          </div>
        )}
        {summary.failed > 0 && (
          <div className="flex items-center gap-2 px-3 py-2 border rounded-md bg-red-500/10 border-red-500/20">
            <XCircle className="h-4 w-4 text-red-600 dark:text-red-400" />
            <span className="text-xl font-bold text-red-600 dark:text-red-400">{summary.failed}</span>
            <span className="text-sm text-muted-foreground">Failed</span>
          </div>
        )}
      </div>

      {aggregate.length > 0 && (
        <div className="space-y-1 text-sm">
          <h4 className="font-semibold">Progress for {aggregate.length} {aggregate.length === 1 ? 'resource' : 'resources'} with hidden instance keys</h4>
          <p className="text-muted-foreground">
            {[
              [aggregateCounts.completed, 'completed'],
              [aggregateCounts.applying, 'in progress'],
              [aggregateCounts.failed, 'failed'],
              [aggregateCounts.cancelled, 'cancelled'],
              [aggregateCounts.pending, 'not started'],
            ].filter(([count]) => count).map(([count, label]) => `${count} ${label}`).join(' · ')}
          </p>
        </div>
      )}
      {totalResources > aggregate.length ? (
        <div className="space-y-4">
          <h4 className="text-md font-semibold flex items-center gap-2">
            <Package className="h-4 w-4" />
            Resources ({visibleResources.length})
          </h4>
          <div className="flex flex-wrap items-center gap-3">
            <SearchField
              id="apply-address-filter"
              name="apply-address-filter"
              placeholder="Filter resources by address..."
              aria-label="Filter resources by address"
              value={addressFilter}
              onChange={(e) => setAddressFilter(e.target.value)}
              classicInset="pl-9"
              className="flex-1 min-w-[200px]"
            />
            <ActionFilterSelect id="apply-action-filter" value={actionFilter} onChange={setActionFilter} />
          </div>
          <div className="space-y-3">
            {visibleResources.map(resource => <AppliedResourceCard key={applyRowKey(resource)} resource={resource} />)}
          </div>
        </div>
      ) : totalResources === 0 && ((isApplied || isFailed) && !outputReady ? (
        <p className="py-4 text-sm text-muted-foreground">
          {resourceReadFailed ? 'Apply resource results are unavailable.' : 'Loading apply output...'}
        </p>
      ) : isApplied && !resourceReadFailed && (
        <div className="border rounded-lg p-8 text-center text-muted-foreground">
          <CheckCircle2 className="h-12 w-12 mx-auto mb-3 opacity-50" />
          {refreshedResourceCount > 0 ? (
            <p className="font-medium">
              Updated the state for {refreshedResourceCount} drifted {refreshedResourceCount === 1 ? 'resource' : 'resources'}.
            </p>
          ) : stateOnlyChanges.moved + stateOnlyChanges.imported > 0 ? (
            <>
              <p className="font-medium">No resources to create, change or destroy</p>
              <p className="text-sm mt-1">{describeStateOnlyChanges(stateOnlyChanges)}</p>
            </>
          ) : (
            <>
              <p className="font-medium">No resources were modified</p>
              <p className="text-sm mt-1">This apply made no changes to your infrastructure.</p>
            </>
          )}
        </div>
      ))}

      {/* Outputs Section - Show after resources */}
      {outputsToShow.length > 0 && (
        <div className="space-y-4">
          <h4 className="text-md font-semibold flex items-center gap-2">
            <FileText className="h-4 w-4" />
            Outputs ({outputsToShow.length})
          </h4>
          <div className="space-y-3">
            {outputsToShow.map((output) => {
              // Format value for display
              let displayValue: string;
              if (output.sensitive) {
                displayValue = '***';
              } else if (output.value === null || output.value === undefined) {
                displayValue = 'null';
              } else if (typeof output.value === 'object' && output.value !== null) {
                // Already parsed object - stringify it
                displayValue = JSON.stringify(output.value, null, 2);
              } else if (typeof output.value === 'string') {
                // String value - check if it's a stringified object/HCL that needs parsing
                const strValue = output.value;
                // Check if it looks like HCL format (contains "key = value" pattern)
                if (strValue.includes('=') && (strValue.includes('{') || strValue.trim().startsWith('{'))) {
                  // Try to parse as HCL and convert to JSON
                  try {
                    // Remove outer quotes if present
                    let cleaned = strValue.trim();
                    if ((cleaned.startsWith('"') && cleaned.endsWith('"')) || (cleaned.startsWith("'") && cleaned.endsWith("'"))) {
                      cleaned = cleaned.slice(1, -1);
                    }
                    // Unescape newlines
                    cleaned = cleaned.replace(/\\n/g, '\n');

                    // Try parsing as JSON first
                    try {
                      const parsed: unknown = JSON.parse(cleaned);
                      displayValue = JSON.stringify(parsed, null, 2);
                    } catch {
                      // Not JSON, try HCL parsing
                      const hclToJson = (hcl: string): unknown => {
                        let hclCleaned = hcl.trim();
                        if (hclCleaned.startsWith('{') && hclCleaned.endsWith('}')) {
                          hclCleaned = hclCleaned.slice(1, -1).trim();
                        }
                        if (!hclCleaned) return {};

                        const result: Record<string, unknown> = {};
                        const lines = hclCleaned.split('\n').map(l => l.trim()).filter(l => l);

                        for (const line of lines) {
                          const match = line.match(/^(\w+)\s*=\s*(.+)$/);
                          if (match) {
                            const key = match[1];
                            let val = match[2].trim();
                            // Remove quotes
                            if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
                              val = val.slice(1, -1);
                            }
                            result[key] = val;
                          }
                        }
                        // If we couldn't parse anything, return the original string instead of empty object
                        if (Object.keys(result).length === 0) {
                          return cleaned;
                        }
                        return result;
                      };

                      const parsed = hclToJson(cleaned);
                      // If parsing resulted in empty object or string, use the original
                      if (typeof parsed === 'string') {
                        displayValue = parsed;
                      } else if (typeof parsed === 'object' && parsed !== null && Object.keys(parsed).length === 0) {
                        displayValue = cleaned;
                      } else {
                        displayValue = JSON.stringify(parsed, null, 2);
                      }
                    }
                  } catch {
                    // If all parsing fails, just show the string
                    displayValue = strValue;
                  }
                } else {
                  // Plain string value
                  displayValue = strValue;
                }
              } else {
                // Primitive value (number, boolean) or other types
                const value = output.value;
                if (value === null) {
                  displayValue = 'null';
                } else if (value === undefined) {
                  displayValue = 'undefined';
                } else if (typeof value === 'object') {
                  // Objects (including arrays)
                  displayValue = JSON.stringify(value, null, 2);
                } else if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
                  displayValue = String(value);
                } else if (typeof value === 'symbol') {
                  displayValue = value.toString();
                } else if (typeof value === 'function') {
                  displayValue = value.toString();
                } else {
                  // Fallback - should never reach here, but handle gracefully
                  // At this point, value cannot be an object (already checked above)
                  // TypeScript doesn't know this, so we use a type assertion
                  const safeValue = value as string | number | boolean | null | undefined;
                  displayValue = safeValue === null || safeValue === undefined
                    ? String(safeValue)
                    : String(safeValue);
                }
              }

              return (
                <div key={output.key} className="border rounded-lg p-4 bg-background hover:border-primary/50 transition-colors">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-2">
                        <span className="px-2 py-1 rounded-md text-xs font-medium bg-blue-500/10 text-blue-600 dark:text-blue-400">
                          {output.key}
                        </span>
                        {output.sensitive && (
                          <span className="text-xs px-2 py-0.5 rounded-sm bg-yellow-500/10 text-yellow-600 dark:text-yellow-400">
                            Sensitive
                          </span>
                        )}
                      </div>
                      <div className="text-sm font-mono text-foreground bg-muted/30 p-2 rounded-sm whitespace-pre-wrap break-all">
                        {displayValue}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Raw Output Viewer Toggle - Same styling as plan outputs with toggle buttons */}
      {showJsonViewer && (
        <div className="border-t pt-4">
          <button
            onClick={() => saveRawView(!jsonExpanded, rawOutputView)}
            className="w-full flex items-center justify-between p-3 text-sm text-muted-foreground hover:text-foreground hover:bg-muted/50 rounded-lg transition-colors"
          >
            <span className="flex items-center gap-2">
              <FileText className="h-4 w-4" />
              View Raw Output
            </span>
            {jsonExpanded ? (
              <ChevronDown className="h-4 w-4" />
            ) : (
              <ChevronRight className="h-4 w-4" />
            )}
          </button>
          {jsonExpanded && (
            <div className="mt-3 space-y-3">
              {/* Toggle buttons for JSON vs Terminal view - Terminal first */}
              {/* Always show toggle buttons, even if logs are empty */}
              <div className="flex items-center gap-2 border-b pb-2">
                <button
                  onClick={() => saveRawView(true, 'terminal')}
                  className={cn(
                    "px-3 py-1.5 text-sm rounded-md transition-colors max-sm:min-h-11 max-sm:min-w-11",
                    rawOutputView === 'terminal'
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted hover:bg-muted/80 text-muted-foreground"
                  )}
                >
                  Terminal
                </button>
                <button
                  onClick={() => saveRawView(true, 'json')}
                  className={cn(
                    "px-3 py-1.5 text-sm rounded-md transition-colors max-sm:min-h-11 max-sm:min-w-11",
                    rawOutputView === 'json'
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted hover:bg-muted/80 text-muted-foreground"
                  )}
                >
                  JSON
                </button>
              </div>
              {/* Show JSON or Terminal view based on selection */}
              {rawOutputView === 'terminal' && logs && logs.trim().length > 0 ? (
                <TerminalOutput content={logs} isStreaming={false} />
              ) : rawOutputView === 'json' && logs && logs.trim().length > 0 ? (
                (() => {
                  // Extract only JSON objects from JSONL format (skip plain text lines)
                  const lines = logs.split('\n');
                  const jsonObjects: unknown[] = [];
                  for (const line of lines) {
                    const trimmed = line.trim();
                    if (!trimmed) continue;
                    try {
                      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
                      const parsed = JSON.parse(trimmed);
                      jsonObjects.push(parsed);
                    } catch {
                      // Skip plain text lines - only show JSON objects in JSON tab
                      continue;
                    }
                  }
                  // Pass array of JSON objects to JsonViewer
                  // This will render as a JSON array, showing only structured logs (no plain text section)
                  return (
                    <JsonViewer
                      data={jsonObjects}
                      title=""
                      defaultExpanded={true}
                      maxHeight="600px"
                      showControls={true}
                    />
                  );
                })()
              ) : (
                // Show message when no raw output is available (e.g., cancelled before streaming)
                <div className="border rounded-lg p-8 text-center text-muted-foreground">
                  <FileText className="h-12 w-12 mx-auto mb-3 opacity-50" />
                  <p className="font-medium">No raw output was generated</p>
                  <p className="text-sm mt-1">
                    {isCancelled 
                      ? "The run was cancelled before any output could be generated."
                      : "No output logs are available for this apply phase."}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

