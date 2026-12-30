// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { AlertCircle } from 'lucide-react';
import { textScale } from '@/lib/controlStyles';
import { cn } from '@/lib/utils';

/**
 * Why the last launch an inventory change started was refused. The change is not tried again, so the
 * page says so until a later change launches the template.
 */
export function InventoryLaunchError({ error }: { error: { message: string; at: string } }) {
  return (
    <div
      role="status"
      data-testid="inventory-launch-error"
      className="flex items-start gap-3 rounded-[14px] border border-red-500/35 bg-red-500/[0.08] px-3.5 py-3"
    >
      <AlertCircle aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />
      <div className="min-w-0 flex-1">
        <p className="font-[650]">The last inventory change did not launch this template</p>
        <p className={cn('mt-0.5 text-slate-600 [overflow-wrap:anywhere] dark:text-slate-300', textScale.control)}>
          {error.message} (<time dateTime={error.at}>{new Date(error.at).toLocaleString()}</time>). The next change tries again.
        </p>
      </div>
    </div>
  );
}
