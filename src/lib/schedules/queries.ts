// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { QueryClient } from '@tanstack/react-query';

export function invalidateScheduleQueries(client: QueryClient, orgName: string, scheduleId: string) {
  for (const queryKey of [
    ['schedules', orgName],
    ['schedules-upcoming', orgName],
    ['ansible-schedules', orgName],
    ['templateSchedules', orgName],
    ['inventorySourceNextSyncs', orgName],
    ['schedule', scheduleId],
    ['schedule-upcoming', scheduleId],
    ['schedule-jobs', orgName, scheduleId],
  ]) {
    void client.invalidateQueries({ queryKey });
  }
}
