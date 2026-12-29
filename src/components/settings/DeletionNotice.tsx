// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { ReactNode } from 'react';

const deadlineFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short',
});

export function DeletionNotice({ days, children }: { days?: number; children?: ReactNode }) {
  if (days === undefined) return <>{children}</>;
  const deadline = new Date();
  deadline.setUTCDate(deadline.getUTCDate() + days);
  return <>This resource can be restored until its estimated purge time, <time dateTime={deadline.toISOString()}>{deadlineFormat.format(deadline)}</time>.</>;
}
