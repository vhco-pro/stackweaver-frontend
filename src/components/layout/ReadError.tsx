// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { Button } from '@/components/ui/button';

export function ReadError({ message, retry, fetching }: {
  message: string;
  retry: () => void;
  fetching?: boolean;
}) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 p-3 text-sm text-destructive">
      <span>{message}</span>
      <Button type="button" variant="outline" size="sm" onClick={retry} disabled={fetching}>Try again</Button>
    </div>
  );
}
