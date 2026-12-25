// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

// A plan's `moved` and `import` blocks change the state without changing infrastructure: OpenTofu
// marks such a resource no-op when nothing else about it changes, yet applying the plan still
// writes the state, and the run waits for a confirmation like any other plan with changes.

export interface StateChangeResource {
  address: string;
  previous_address?: string;
  change?: { importing?: unknown };
}

// isMoved reports whether the plan moves the resource to a new address.
export function isMoved(resource: StateChangeResource): boolean {
  return typeof resource.previous_address === 'string' && resource.previous_address !== resource.address;
}

// isImported reports whether the plan imports the resource into the state.
export function isImported(resource: StateChangeResource): boolean {
  const importing = resource.change?.importing;
  return typeof importing === 'object' && importing !== null && !Array.isArray(importing);
}
