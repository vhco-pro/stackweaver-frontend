// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The job templates and inventory sources a workflow's steps name.

import { useQueries, useQuery } from '@tanstack/react-query';
import { ansibleInventoriesApi, ansibleInventorySourcesApi, ansibleJobTemplatesApi } from '@/api/ansible';
import type { ComboboxOption } from '@/components/ui/combobox';
import { inventorySourceQuery } from '@/lib/inventorySourceQuery';
import { fetchAllPages } from '@/lib/pagination';
import { getAnsibleInventoryFromJsonApi, getAnsibleInventorySourceFromJsonApi, getAnsibleJobTemplateFromJsonApi } from '@/utils/ansible-jsonapi';
import type { Step } from './graph';
import type { TemplateState } from './settings';

/** Every job template of the organization that the caller may view. */
export function useTemplates(orgName: string) {
  const query = useQuery({
    queryKey: ['workflow-step-templates', orgName],
    enabled: !!orgName,
    staleTime: 60_000,
    queryFn: async () => {
      const { items } = await fetchAllPages((page, pageSize) => ansibleJobTemplatesApi.listByOrganization(orgName, { page, pageSize }));
      return new Map(items.map(getAnsibleJobTemplateFromJsonApi).map((template) => [template.id, template]));
    },
  });
  const templateOf = (step: Step): TemplateState => {
    if (step.type !== 'job_template' || !step.templateId) return undefined;
    // Nothing is claimed about a template while the list is not there.
    return query.data ? query.data.get(step.templateId) ?? 'unreadable' : 'loading';
  };
  return { ...query, templateOf };
}
export type Templates = ReturnType<typeof useTemplates>;

/** The names of the inventory sources that steps name, by id. Null is one the caller may not view. */
export function useSourceNames(steps: Step[]) {
  const ids = [...new Set(steps.flatMap((step) => (step.sourceId && !step.sourceDeleted ? [step.sourceId] : [])))];
  const queries = useQueries({ queries: ids.map((id) => ({ ...inventorySourceQuery(id), retry: false })) });
  return new Map(ids.map((id, place) => {
    const { data, error } = queries[place];
    const refused = [403, 404].includes((error as { status?: number } | null)?.status ?? 0);
    return [id, data?.name ?? (refused ? null : undefined)];
  }));
}

/** Every inventory source as "inventory / source", read while the picker is shown. */
export function useSourceOptions(orgName: string, shown: boolean) {
  const inventories = useQuery({
    queryKey: ['workflow-step-inventories', orgName],
    enabled: shown && !!orgName,
    staleTime: 60_000,
    queryFn: async () => (await fetchAllPages((page, pageSize) => ansibleInventoriesApi.list(orgName, { page, pageSize }))).items.map(getAnsibleInventoryFromJsonApi),
  });
  const lists = useQueries({
    queries: (shown ? inventories.data ?? [] : []).map((inventory) => ({
      queryKey: ['inventory-sources', inventory.id],
      staleTime: 60_000,
      queryFn: async () => (await fetchAllPages((page, pageSize) => ansibleInventorySourcesApi.list(inventory.id, { page, pageSize }))).items.map(getAnsibleInventorySourceFromJsonApi),
    })),
  });
  const options: ComboboxOption[] = lists.flatMap((list, place) => (list.data ?? []).map((source) => ({
    value: source.id, label: `${inventories.data?.[place]?.name ?? ''} / ${source.name}`, keywords: source.name,
  })));
  const failed = [inventories, ...lists].filter((query) => query.isError);
  return {
    options,
    loading: inventories.isLoading || lists.some((list) => list.isPending && !list.isError),
    failed: failed.length > 0,
    retry: () => { for (const query of failed) void query.refetch(); },
  };
}
