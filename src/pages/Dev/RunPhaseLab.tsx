// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ApplyOutputViewer } from '@/components/runs/ApplyOutputViewer';
import { ErrorDisplay } from '@/components/runs/ErrorDisplay';
import { PhaseBox } from '@/components/runs/PhaseBox';
import { resolveApplyRows } from '@/components/runs/applyOutputParsing';
import { applyCounts, planCounts } from '@/components/runs/phaseSummary';
import { Callout } from '@/components/ui/callout';
import { ControlStyleScope } from '@/contexts/ControlStyleContext';
import { RunDisplayPreferencesProvider } from '@/contexts/RunDisplayPreferencesContext';
import { VariantAlert, VariantSteps, VariantStrip } from './runPhaseLab/errorVariants';
import { APPLY_PLAN_OUTPUT, DESTROY_LOG_LINES, DESTROY_PLAN_OUTPUT, FAILED_APPLY_LOG, SUCCESSFUL_APPLY_LOG } from './runPhaseLab/fixtures';

type SampleStyle = 'modern' | 'classic';
type SampleTheme = 'light' | 'dark';

const planSummary = planCounts(APPLY_PLAN_OUTPUT);
const failedRows = resolveApplyRows({
  plan: APPLY_PLAN_OUTPUT, logs: FAILED_APPLY_LOG, logsComplete: true, isFailed: true, isCancelled: false,
}).rows;
const failedCounts = applyCounts(failedRows, true);
const successRows = resolveApplyRows({
  plan: APPLY_PLAN_OUTPUT, logs: SUCCESSFUL_APPLY_LOG, logsComplete: true, isFailed: false, isCancelled: false,
}).rows;
const successCounts = applyCounts(successRows, false);
const timeoutNote = 'This is a StackWeaver-specific feature. TFE-compatible clients will ignore this setting.';

function ThemeSample({ label, theme, style, children }: {
  label: string;
  theme: SampleTheme;
  style: SampleStyle;
  children: ReactNode;
}) {
  const [frame, setFrame] = useState<HTMLIFrameElement | null>(null);
  const target = frame?.contentDocument?.body;
  return (
    <>
      <iframe title={label} className="block w-full rounded-lg border" srcDoc="<!doctype html>" onLoad={event => {
        const iframe = event.currentTarget;
        const sample = iframe.contentDocument;
        if (!sample) return;
        // A separate document keeps dark selectors and theme tokens local to this example.
        sample.documentElement.className = theme;
        sample.documentElement.dataset.controlStyle = style;
        for (const sheet of document.head.querySelectorAll('style, link[rel="stylesheet"]')) {
          sample.head.append(sheet.cloneNode(true));
        }
        setFrame(iframe);
      }} />
      {target && createPortal(
        <div className="flow-root p-4" ref={element => {
          if (!frame || !element) return;
          const observer = new ResizeObserver(() => {
            frame.style.height = `${Math.ceil(element.getBoundingClientRect().height) + 2}px`;
          });
          observer.observe(element);
          return () => { observer.disconnect(); };
        }}>
          {children}
        </div>,
        target,
      )}
    </>
  );
}

function Comparison({ before, style }: { before?: boolean; style: SampleStyle }) {
  return (
    <ControlStyleScope style={before ? 'classic' : style}>
      <div className="min-w-0 space-y-3">
        <h3 className="font-medium">{before ? 'Before' : 'After'}</h3>
        <PhaseBox phase="planning" title="Plan Finished" status="completed" defaultExpanded={false}
          summary={before ? undefined : planSummary}>
          <p className="p-3 text-sm">Four resources to add.</p>
        </PhaseBox>
        <PhaseBox phase="applying" title="Applied" status="completed" defaultExpanded={false}
          summary={before ? undefined : successCounts}>
          <p className="p-3 text-sm">Four resources added.</p>
        </PhaseBox>
        <PhaseBox phase="applying" title="Apply Phase" status="running" collapsible={false}>
          <p className="p-3 text-sm">Apply output streams here while the apply runs.</p>
        </PhaseBox>
        {before ? (
          <p className="rounded-md bg-muted/50 p-3 text-sm text-muted-foreground"><strong>Note:</strong> {timeoutNote}</p>
        ) : (
          <Callout><strong>Note:</strong> {timeoutNote}</Callout>
        )}
      </div>
    </ControlStyleScope>
  );
}

function Example({ style, theme, label }: { style: SampleStyle; theme: SampleTheme; label: string }) {
  const [raw, setRaw] = useState(false);
  return (
    <ThemeSample theme={theme} style={style} label={label}>
      <ControlStyleScope style={style}>
        <section className="space-y-5">
          <h2 className="text-lg font-semibold">{label}</h2>
          <div className="space-y-3">
            <h2 className="font-semibold">Before and after</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Comparison before style={style} />
              <Comparison style={style} />
            </div>
          </div>
          <div className="space-y-3">
            <h2 className="font-semibold">Accepted design</h2>
            <PhaseBox phase="applying" title="Failed apply" status="failed" defaultExpanded={false}
              summary={failedCounts}
              onCollapse={() => { setRaw(false); }}
              collapsedContent={expand => <ErrorDisplay logs={FAILED_APPLY_LOG} title="Apply Error" collapsed
                onViewRawOutput={() => { setRaw(true); expand(); }} />}
            >
              <ApplyOutputViewer logs={FAILED_APPLY_LOG} isApplied={false} isFailed applyRows={failedRows}
                runId={`lab-${theme}-${style}`} openRawOutput={raw} onRawOutputChange={() => { setRaw(false); }} />
            </PhaseBox>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <PhaseBox phase="applying" title="Successful apply" status="completed" summary={successCounts}>
                <ApplyOutputViewer logs={SUCCESSFUL_APPLY_LOG} isApplied applyRows={successRows} />
              </PhaseBox>
              <PhaseBox phase="applying" title="Failed apply" status="failed" summary={failedCounts}>
                <ApplyOutputViewer logs={FAILED_APPLY_LOG} isApplied={false} isFailed applyRows={failedRows} />
              </PhaseBox>
              <PhaseBox phase="destroying" title="Running destroy" status="running">
                <ApplyOutputViewer logs={`${DESTROY_LOG_LINES.slice(0, 3).join('\n')}\n`}
                  planOutput={DESTROY_PLAN_OUTPUT} isApplied={false} isApplying />
              </PhaseBox>
            </div>
          </div>
          <details className="space-y-3">
            <summary className="cursor-pointer font-semibold">Earlier failed apply options</summary>
            <VariantAlert />
            <VariantStrip />
            <VariantSteps />
          </details>
        </section>
      </ControlStyleScope>
    </ThemeSample>
  );
}

export default function RunPhaseLab() {
  return (
    <RunDisplayPreferencesProvider>
      <main className="mx-auto max-w-7xl space-y-4 p-4">
        <h1 className="text-xl font-semibold">Run phases</h1>
        <Example style="modern" theme="light" label="Light, Modern" />
        <Example style="modern" theme="dark" label="Dark, Modern" />
        <Example style="classic" theme="light" label="Light, Classic" />
        <Example style="classic" theme="dark" label="Dark, Classic" />
      </main>
    </RunDisplayPreferencesProvider>
  );
}
