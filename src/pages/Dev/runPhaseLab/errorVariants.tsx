// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { CheckCircle2, CircleDashed, Download, FileCode2, ScrollText, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Surface } from '@/components/ui/surface';
import { cn } from '@/lib/utils';
import { parseTerraformErrors, type ParsedError } from '@/utils/terraformErrorParser';
import { FAILED_APPLY_LOG, RESOURCES } from './fixtures';

/**
 * Development-only: candidate designs for a failed apply's content in the run phase lab. Each one
 * reads the same OpenTofu log through the real parser, and uses only what a failed run already has:
 * the parsed error (message, resource, file and line) and each planned resource's apply status.
 */

function firstError(): ParsedError {
  return parseTerraformErrors(FAILED_APPLY_LOG).errors[0] ?? { message: 'The apply failed.' };
}

function Actions() {
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" size="sm" disabled><Download className="mr-1.5 h-3.5 w-3.5" />Download full trace</Button>
      <Button variant="ghost" size="sm" disabled><ScrollText className="mr-1.5 h-3.5 w-3.5" />View raw output</Button>
    </div>
  );
}

function Location({ error }: { error: ParsedError }) {
  if (!error.resource && !error.file) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {error.resource && (
        <code className="rounded-md bg-red-600/10 px-1.5 py-0.5 font-mono text-red-800 dark:bg-red-400/15 dark:text-red-200">{error.resource}</code>
      )}
      {error.file && (
        <span className="inline-flex items-center gap-1 text-muted-foreground">
          <FileCode2 aria-hidden="true" className="h-3.5 w-3.5" />{error.file}{error.line ? `:${error.line}` : ''}
        </span>
      )}
    </div>
  );
}

/** A: one alert panel in the callout language, red, with the location and the next steps in it. */
export function VariantAlert() {
  const error = firstError();
  return (
    <div role="alert" className="space-y-3 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm shadow-xs backdrop-blur-md">
      <div className="flex items-start gap-3">
        <XCircle aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-red-700 dark:text-red-400" />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="font-semibold text-red-700 dark:text-red-400">Apply failed</div>
          <p className="text-red-900 dark:text-red-200">{error.message}</p>
          <Location error={error} />
        </div>
      </div>
      <p className="ml-8 text-xs text-red-800/80 dark:text-red-300/80">
        Open this phase to see each resource: what was applied before the error, and what was never started.
      </p>
      <div className="ml-8"><Actions /></div>
    </div>
  );
}

/** B: a progress strip (what got done) above a glass error card with a red accent. */
export function VariantStrip() {
  const error = firstError();
  const done = RESOURCES.filter(r => r.state === 'done').length;
  const skipped = RESOURCES.filter(r => r.state === 'skipped').length;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs" aria-label={`${done} applied, 1 failed, ${skipped} not started`}>
        <span className="rounded-full bg-green-600/10 px-2 py-0.5 font-medium text-green-700 dark:bg-green-400/15 dark:text-green-300">{done} applied</span>
        <span className="rounded-full bg-red-600/10 px-2 py-0.5 font-medium text-red-700 dark:bg-red-400/15 dark:text-red-300">1 failed</span>
        <span className="rounded-full bg-gray-500/10 px-2 py-0.5 font-medium text-gray-700 dark:bg-white/10 dark:text-gray-300">{skipped} not started</span>
        <span className="text-muted-foreground">of {RESOURCES.length} planned</span>
      </div>
      <Surface variant="glass" className="relative overflow-hidden p-4 pl-5">
        <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1 bg-gradient-to-b from-red-500 to-rose-500" />
        <div className="space-y-2">
          <div className="bg-gradient-to-r from-red-600 to-rose-600 bg-clip-text font-semibold text-transparent dark:from-red-400 dark:to-rose-400">
            Apply stopped at {error.resource ?? 'a resource'}
          </div>
          <p className="text-sm">{error.message}</p>
          <Location error={error} />
          <div className="pt-1"><Actions /></div>
        </div>
      </Surface>
    </div>
  );
}

/** C: the apply as a list of resources, with the error opened under the one that failed. */
export function VariantSteps() {
  const error = firstError();
  return (
    <Surface variant="glass" className="p-4">
      <ol className="space-y-3 text-sm">
        {RESOURCES.map(r => (
          <li key={r.address} className="flex items-start gap-3">
            {r.state === 'done' && <CheckCircle2 aria-label="Applied" className="mt-0.5 h-4 w-4 shrink-0 text-green-600 dark:text-green-400" />}
            {r.state === 'failed' && <XCircle aria-label="Failed" className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />}
            {r.state === 'skipped' && <CircleDashed aria-label="Not started" className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />}
            <div className="min-w-0 flex-1">
              <code className={cn('font-mono text-xs', r.state === 'skipped' && 'text-muted-foreground')}>{r.address}</code>
              {r.state === 'failed' && (
                <div className="mt-2 space-y-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3">
                  <p className="text-red-900 dark:text-red-200">{error.message}</p>
                  {error.file && <div className="text-xs text-muted-foreground">{error.file}{error.line ? `:${error.line}` : ''}</div>}
                </div>
              )}
              {r.state === 'skipped' && <div className="text-xs text-muted-foreground">Not started: the apply stopped first.</div>}
            </div>
          </li>
        ))}
      </ol>
      <div className="mt-4 border-t border-gray-200 pt-3 dark:border-white/5"><Actions /></div>
    </Surface>
  );
}
