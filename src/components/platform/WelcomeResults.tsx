// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useQuery } from '@tanstack/react-query';
import { fetchWelcomeResults } from '@/api/welcome';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Surface } from '@/components/ui/surface';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { welcomeVariantLabel } from './welcomeVariants';

/** `12` or `12 (60%)`: the count, with its share of the people who started. */
const share = (count: number, started: number) => (started > 0 ? `${count} (${Math.round((count / started) * 100)}%)` : String(count));

function duration(seconds: number | null): string {
  if (seconds === null) return 'None yet';
  if (seconds < 60) return `${Math.round(seconds)} s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  return `${Math.round(seconds / 3600)} h`;
}

/** How the presentations of the welcome page compare. It shows nothing when the API has no results. */
export function WelcomeResults() {
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['welcome-results'], queryFn: fetchWelcomeResults });
  if (data === null) return null;
  return (
    <Surface variant="glass" as="section" aria-labelledby="welcome-results-heading" className="space-y-4 p-6">
      <div className="space-y-1">
        <h2 id="welcome-results-heading" className="text-lg font-semibold">Welcome page results</h2>
        <p className="text-sm text-muted-foreground">
          How many new people each page led to the end. With fewer than 500 people per page, even a difference of ten points is often chance.
        </p>
      </div>
      {isLoading ? (
        <Skeleton className="h-32 w-full" />
      ) : isError || !data ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          Could not load the results.
          <Button variant="outline" size="sm" onClick={() => { void refetch(); }}>Retry</Button>
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              {['Page', 'Started', 'Finished', 'Created an organization', 'Median time to it', 'Connected Git', 'Invited somebody'].map((title) => (
                <TableHead key={title}>{title}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.map((row) => (
              <TableRow key={row.variant}>
                <TableHead scope="row" className="text-foreground">{welcomeVariantLabel(row.variant)}</TableHead>
                <TableCell>{row.started}</TableCell>
                <TableCell>{share(row.finished, row.started)}</TableCell>
                <TableCell>{share(row.created, row.started)}</TableCell>
                <TableCell>{duration(row.medianSeconds)}</TableCell>
                <TableCell>{share(row.connectedGit, row.started)}</TableCell>
                <TableCell>{share(row.invited, row.started)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Surface>
  );
}
