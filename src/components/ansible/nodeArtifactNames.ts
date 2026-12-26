// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { getAttribute, type JsonApiResource } from '@/utils/jsonapi';

/** Which values of earlier nodes the launch of a node's job accepted and did not, by name; never a value. */
export interface NodeArtifactNames {
  received: string[];
  /** The names that were not passed, by reason. */
  withheld: Map<string, string[]>;
  /** How many values were not passed whose names withheld does not hold. */
  omitted: number;
  /** How many values that are not to be logged there are besides, given or not. */
  hidden: number;
}

/** Undefined from an API that does not report them. */
export function nodeArtifactNames(node: JsonApiResource): NodeArtifactNames | undefined {
  const received = getAttribute<string[]>(node, 'received-artifact-names');
  if (!received) return undefined;
  const withheld = new Map<string, string[]>();
  for (const { name, reason } of getAttribute<{ name: string; reason: string }[]>(node, 'withheld-artifact-names') ?? []) {
    const names = withheld.get(reason);
    if (names) names.push(name);
    else withheld.set(reason, [name]);
  }
  return {
    received,
    withheld,
    omitted: getAttribute<number>(node, 'omitted-artifact-count') ?? 0,
    hidden: getAttribute<number>(node, 'hidden-artifact-count') ?? 0,
  };
}
