// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { ReactNode } from 'react';
import { Info } from 'lucide-react';
import { Surface } from './surface';

export function Callout({ children }: { children: ReactNode }) {
  return (
    <Surface variant="notice" tone="blue" role="note" className="flex items-start gap-2 p-3 text-sm">
      <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-blue-700 dark:text-blue-300" />
      <div>{children}</div>
    </Surface>
  );
}
