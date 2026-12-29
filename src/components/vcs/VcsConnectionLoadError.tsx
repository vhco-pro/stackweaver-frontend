// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { Button } from '@/components/ui/button';

export function VcsConnectionLoadError({ retry, isFetching = false, message = 'Could not load VCS connections.' }: {
  retry: () => void;
  message?: string;
  isFetching?: boolean;
}) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
      <span>{message}</span>
      <Button type="button" variant="outline" size="sm" onClick={retry} disabled={isFetching}>
        {isFetching ? 'Retrying…' : 'Retry'}
      </Button>
    </div>
  );
}
