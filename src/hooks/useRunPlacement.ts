// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useQuery } from '@tanstack/react-query';
import { identityBindingsApi, runImagesApi, type IdentityBinding } from '@/api/runPlacement';
import { bindingOptions } from '@/lib/runPlacement';

/** The run images of an organization, shared by every control on the page. */
export function useRunImages(orgName: string) {
  return useQuery({
    queryKey: ['runImages', orgName],
    queryFn: () => runImagesApi.list(orgName),
    enabled: !!orgName,
  });
}

/** A binding offered by one of the organization's pools, with that pool's name. */
export interface BindingOption {
  binding: IdentityBinding;
  poolName: string;
}

/**
 * Every identity binding the organization's objects may select: its pools' and the hosted one
 * (#1113, D3, D5). With an inventory, only those that inventory may use. Each is named by the pool
 * the list carries, so reading needs membership only, not the permission to manage pools. The cache
 * is keyed by organization and inventory, so no inventory reuses another's choices.
 */
export function useIdentityBindingOptions(orgName: string, inventoryId?: string) {
  return useQuery({
    queryKey: ['identityBindingOptions', orgName, inventoryId ?? null],
    queryFn: async (): Promise<BindingOption[]> => {
      const bindings = await identityBindingsApi.listOrganization(orgName, inventoryId);
      const poolNames = new Map<string, string>();
      for (const b of bindings) if (b.agent_pool_name) poolNames.set(b.agent_pool_id, b.agent_pool_name);
      return bindingOptions(bindings, poolNames);
    },
    enabled: !!orgName,
  });
}
