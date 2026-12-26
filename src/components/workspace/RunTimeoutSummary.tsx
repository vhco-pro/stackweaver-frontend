// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import type { EffectiveSetting } from '@/api/runPlacement';
import { InheritedHint } from '@/components/settings/RunPlacementFields';
import { FieldHint } from '@/components/ui/field';
import { formatSeconds } from '@/lib/runPlacement';

interface RunTimeoutSummaryProps {
  /** The workspace's own timeout in seconds; 0 or unset inherits. */
  own: number | undefined;
  /** The timeout its runs get, once it is read. */
  effective: EffectiveSetting<number> | undefined;
}

/**
 * RunTimeoutSummary shows the timeout a workspace's runs get. The installation's maximum can be lower
 * than what the workspace sets, so the workspace's own value is shown as the one that applies only
 * while the effective one is unknown.
 */
export function RunTimeoutSummary({ own, effective }: RunTimeoutSummaryProps) {
  const applies = effective?.value ?? own;
  return (
    <>
      <div className="font-medium" data-testid="workspace-run-timeout">
        {applies ? formatSeconds(applies) : 'Inherited'}
      </div>
      {!own && (
        <InheritedHint
          setting={effective}
          ownLevel="workspace"
          describe={formatSeconds}
          testId="workspace-run-timeout-inherited"
        />
      )}
      {!!own && effective?.level === 'maximum' && (
        <FieldHint size="sm" data-testid="workspace-run-timeout-capped">
          The workspace sets {formatSeconds(own)}, which is above the installation&apos;s maximum.
        </FieldHint>
      )}
    </>
  );
}
