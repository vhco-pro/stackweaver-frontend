// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { BindingOption } from '@/hooks/useRunPlacement';

export const identityBindingOptions: BindingOption[] = [
  { id: 'deploy', poolId: 'pool-deploy', poolName: 'build-pool', hosted: false },
  { id: 'other', poolId: 'pool-other', poolName: 'other-pool', hosted: false },
  { id: 'hosted', poolId: 'pool-hosted', poolName: 'hosted capacity', hosted: true },
].map(({ id, poolId, poolName, hosted }) => ({
  poolName,
  binding: {
    id, name: id, agent_pool_id: poolId, hosted, deployment_managed: hosted,
    mechanism: 'aws-irsa', service_account: id, annotations: {}, azure_subscription_id: '',
    per_job_sa: false, reference: false, declared_externally: false, external_manager: '',
    object_present: null, reported_at: null, created_at: '',
  },
}));
