// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useId } from 'react';
import type { Run } from '@/api/client';

interface RunOptionsNoticeProps {
  run: Run;
  planOutput?: Record<string, unknown>;
}

export function RunOptionsNotice({ run, planOutput }: RunOptionsNoticeProps) {
  const title = useId();
  const targets = run['target-addrs'] ?? [];
  const replacements = run['replace-addrs'] ?? [];
  const refreshOnly = run['refresh-only'] === true;
  const skipRefresh = run.refresh === false;
  const variables = run.variables ?? [];
  if (!targets.length && !replacements.length && !refreshOnly && !skipRefresh && !variables.length) return null;

  const drift = planOutput?.resource_drift_count;
  return (
    <section aria-labelledby={title} className="space-y-2 rounded-lg border p-4 text-sm">
      <h2 id={title} className="font-medium">Run options</h2>
      {targets.length > 0 && (
        <div>
          <p>Targeted plan. <span className="text-muted-foreground">This plan covers only part of the configuration.</span></p>
          <ul className="list-disc pl-5">
            {targets.map((address, index) => <li key={index}><code className="break-all">{address}</code></li>)}
          </ul>
        </div>
      )}
      {replacements.length > 0 && (
        <div>
          <p>Force replacements</p>
          <ul className="list-disc pl-5">
            {replacements.map((address, index) => <li key={index}><code className="break-all">{address}</code></li>)}
          </ul>
        </div>
      )}
      {run['addresses-redacted'] && <p className="text-muted-foreground">Some instance keys are hidden.</p>}
      {refreshOnly && (
        <div>
          <p>Refresh only</p>
          {typeof drift === 'number' && (
            <p className="text-muted-foreground">{drift === 1 ? '1 resource drifted.' : `${drift} resources drifted.`}</p>
          )}
        </div>
      )}
      {skipRefresh && <p>Refresh skipped</p>}
      {variables.length > 0 && (
        <div>
          <p>Run variables</p>
          <ul className="list-disc pl-5">
            {variables.map(({ key }) => <li key={key}><code className="break-all">{key}</code></li>)}
          </ul>
        </div>
      )}
    </section>
  );
}
