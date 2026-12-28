// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { UsageSummary } from '@/api/client';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Surface } from '@/components/ui/surface';
import { glassDivider } from '@/lib/surfaces';
import { usageSummaryQuery } from '@/lib/usageQueries';
import { cn } from '@/lib/utils';

const monthFormat = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
const numberFormat = new Intl.NumberFormat();
const columns = [
  { key: 'runs', label: 'Runs' },
  { key: 'jobs', label: 'Ansible jobs' },
  { key: 'syncs', label: 'Syncs' },
  { key: 'minutes', label: 'Minutes' },
] as const;

function monthOptions(currentMonth: string) {
  const current = new Date(`${currentMonth}-01T00:00:00Z`);
  // The oldest retained record can land in the partial month 13 months before this one.
  return Array.from({ length: 14 }, (_, offset) => {
    const date = new Date(current);
    date.setUTCMonth(current.getUTCMonth() - offset);
    return { value: date.toISOString().slice(0, 7), label: monthFormat.format(date) };
  });
}

export function UsageLoading() {
  return <Skeleton role="status" aria-label="Loading usage" className="h-28 w-full" />;
}

export function UsageLoadError({ retry }: { retry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
      <p>Could not load usage.</p>
      <Button variant="outline" size="sm" onClick={retry}>Retry</Button>
    </div>
  );
}

export function UsageSummaryPanel({
  current, scope, organization,
}: {
  current: UsageSummary;
  scope: 'organization' | 'platform';
  organization: string;
}) {
  const monthId = useId();
  const [month, setMonth] = useState('');
  const selectedMonth = month === current.month ? '' : month;
  const selected = useQuery({ ...usageSummaryQuery(scope, organization, selectedMonth), enabled: !!selectedMonth });
  const summary = selectedMonth ? selected.data : current;

  return (
    <Surface variant="glass" className="space-y-4 p-3 sm:p-6">
      {scope === 'platform' && <h2 className="text-base font-semibold">Usage for {current.organizationName}</h2>}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="w-48 space-y-2">
          <Label htmlFor={monthId}>Month (UTC)</Label>
          <Select value={selectedMonth || current.month} onValueChange={setMonth}>
            <SelectTrigger id={monthId}><SelectValue /></SelectTrigger>
            <SelectContent>
              {monthOptions(current.month).map(({ value, label }) => (
                <SelectItem key={value} value={value}>{label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <dl className="flex items-baseline gap-2 text-sm">
          <dt className="text-muted-foreground">Current members</dt>
          <dd className="font-medium tabular-nums">{numberFormat.format(summary?.memberCount ?? current.memberCount)}</dd>
        </dl>
      </div>
      {selectedMonth && selected.isError ? (
        <UsageLoadError retry={() => { void selected.refetch(); }} />
      ) : summary ? (
        <div className="overflow-x-auto">
          <table aria-label="Monthly execution usage" className="w-full text-sm">
            <thead>
              <tr className={cn('border-b text-muted-foreground', glassDivider)}>
                <th scope="col" className="py-2 pr-2 text-left font-medium">Capacity</th>
                {columns.map(({ key, label }) => (
                  <th key={key} scope="col" className="px-1 py-2 text-right sm:px-2 font-medium">{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(['hosted', 'own'] as const).map((capacity) => (
                <tr key={capacity} className={cn('border-b last:border-0', glassDivider)}>
                  <th scope="row" className="py-3 pr-2 text-left font-medium">
                    {capacity === 'hosted' ? 'Hosted' : 'Own launchers'}
                  </th>
                  {columns.map(({ key }) => (
                    <td key={key} className="px-1 py-3 text-right sm:px-2 tabular-nums">{numberFormat.format(summary[capacity][key])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <UsageLoading />}
    </Surface>
  );
}
