// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { ansibleInventorySourcesApi } from '@/api/ansible';
import { getAnsibleInventorySourceFromJsonApi } from '@/utils/ansible-jsonapi';

/** One inventory source by id. Everything that names one shares this cached object. */
export const inventorySourceQuery = (id: string) => ({
  queryKey: ['inventory-source', id],
  staleTime: 60_000,
  queryFn: async () => getAnsibleInventorySourceFromJsonApi((await ansibleInventorySourcesApi.get(id)).data),
});
