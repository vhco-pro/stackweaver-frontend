// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { Filter } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const ALL = 'all';

const ACTIONS = [
  { value: 'create', label: 'Create' },
  { value: 'update', label: 'Update' },
  { value: 'delete', label: 'Delete' },
  { value: 'replace', label: 'Replace' },
];

/**
 * The plan and apply viewers' resource action filter, on the shared Select so it follows the
 * control style. `null` means every action.
 */
export function ActionFilterSelect({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  return (
    <Select value={value ?? ALL} onValueChange={(next) => { onChange(next === ALL ? null : next); }}>
      <SelectTrigger ref={setTrigger} id={id} aria-label="Filter by action" className="w-auto min-w-[11rem] gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Filter className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <SelectValue />
        </div>
      </SelectTrigger>
      <SelectContent portalContainer={trigger?.ownerDocument.body}>
        <SelectItem value={ALL}>Filter by action</SelectItem>
        {ACTIONS.map((action) => (
          <SelectItem key={action.value} value={action.value}>
            {action.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
