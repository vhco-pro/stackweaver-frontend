// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import type { NodeArtifactNames } from '@/components/ansible/nodeArtifactNames';

const REASONS: Partial<Record<string, string>> = {
  'other-project': 'published in another project',
  'not-prompted': 'the template does not prompt for variables',
  'launch-rule': 'a launch may not set it',
  'too-large': 'together over 256 KiB',
};

/** The lines a workflow run shows under a node that earlier nodes handed something. */
export function WorkflowNodeArtifacts({ names }: { names: NodeArtifactNames | undefined }) {
  if (!names || (names.received.length === 0 && names.withheld.size === 0 && names.hidden === 0)) return null;
  return (
    <div className="mt-1 space-y-0.5 break-words text-xs text-muted-foreground">
      {names.received.length > 0 && (
        <p>Accepted from earlier nodes: <span className="font-mono text-foreground">{names.received.join(', ')}</span></p>
      )}
      {[...names.withheld].map(([reason, withheld]) => (
        <p key={reason}>Not passed: <span className="font-mono text-foreground">{withheld.join(', ')}</span> ({REASONS[reason] ?? reason})</p>
      ))}
      {names.omitted > 0 && <p>Not passed: {names.omitted} more {names.omitted === 1 ? 'value' : 'values'}</p>}
      {names.hidden > 0 && (
        <p>
          {names.hidden === 1 ? '1 value that is not to be logged is' : `${String(names.hidden)} values that are not to be logged are`} not named here.
        </p>
      )}
    </div>
  );
}
