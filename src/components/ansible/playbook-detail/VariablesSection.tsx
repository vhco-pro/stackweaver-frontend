// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

/** Variables: the keys the playbook's plays declare, their defaults and the templates that set them. */

import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Fragment } from 'react';
import { Link } from 'react-router-dom';
import type { AnsibleJobTemplate } from '@/api/ansible';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import type { PlaybookVariable } from './playbookFile';
import { foot, head, row, table, td, tdRight, th } from './tableStyle';
import { pageText } from './pageText';

export function VariablesSection({
  orgName,
  variables,
  missing,
  templates,
  loading,
  error,
  onRetry,
}: {
  orgName: string;
  variables: PlaybookVariable[];
  missing: { variable: PlaybookVariable; templates: AnsibleJobTemplate[] }[];
  templates: AnsibleJobTemplate[];
  loading: boolean;
  error: Error | null;
  onRetry: () => void;
}) {
  const templateLinks = (list: AnsibleJobTemplate[]) =>
    list.map((t, i) => (
      <Fragment key={t.id}>
        {i > 0 && ', '}
        <Link to={`/app/${orgName}/ansible/job-templates/${t.id}`} className="font-medium underline-offset-2 hover:underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center">
          {t.name}
        </Link>
      </Fragment>
    ));

  if (loading) {
    return (
      <Card className="space-y-3 p-4" data-testid="variables-loading">
        <Skeleton className="h-5 w-1/3" />
        <Skeleton className="h-5 w-1/2" />
        <Skeleton className="h-5 w-2/5" />
      </Card>
    );
  }
  if (error) {
    return (
      <Card className="flex flex-wrap items-center gap-3 p-4 text-sm text-muted-foreground">
        <span>The variables are not available: {error.message}{error.message.endsWith('.') ? '' : '.'}</span>
        <Button variant="outline" size="sm" className="min-h-11 sm:min-h-8" onClick={onRetry}>
          <RefreshCw aria-hidden="true" className="mr-2 h-4 w-4" />
          Retry
        </Button>
      </Card>
    );
  }
  return (
    <Card className="overflow-hidden">
      {missing.map(({ variable, templates: unset }) => (
        <div
          key={variable.key}
          role="status"
          className={`mx-[18px] mb-1.5 mt-3.5 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] px-3 py-2 ${pageText.control} text-slate-700 dark:text-slate-300`}
        >
          <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
          <span>
            <span className="font-mono">{variable.key}</span> has no default and {templateLinks(unset)}{' '}
            {unset.length === 1 ? 'does' : 'do'} not set it, so {unset.length === 1 ? 'its' : 'their'} jobs stop at the prompt.
          </span>
        </div>
      ))}
      {variables.length === 0 ? (
        <p className="px-4 py-6 text-sm text-muted-foreground">The file's plays declare no variables.</p>
      ) : (
        <Table className={table}>
          <TableHeader className={head}>
            <TableRow>
              <TableHead className={th}>Variable</TableHead>
              <TableHead className={th}>Default in the file</TableHead>
              <TableHead className={cn(th, 'text-right')}>Set by template</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {variables.map((v) => (
              <TableRow key={v.key} data-testid={`variable-${v.key}`} className={row}>
                <TableCell className={cn(td, `font-mono ${pageText.mono} font-semibold`)}>{v.key}</TableCell>
                <TableCell className={td}>
                  {v.defaultValue === null ? (
                    <span className="text-amber-700 dark:text-amber-400">required{v.prompted ? ', prompted' : ''}</span>
                  ) : (
                    <span className={`break-all font-mono ${pageText.mono}`}>{v.defaultValue}</span>
                  )}
                </TableCell>
                <TableCell className={cn(td, tdRight, 'text-right')}>
                  {templates.length === 0 ? (
                    <span className="text-muted-foreground">-</span>
                  ) : v.setBy.length > 0 ? (
                    templateLinks(v.setBy)
                  ) : (
                    <span className="text-muted-foreground">default only</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <p className={foot}>
        Read from the file's <span className="font-mono">vars</span> and <span className="font-mono">vars_prompt</span>, matched
        against each template's extra vars. Variable sets, template variables and values given at launch are not considered.
      </p>
    </Card>
  );
}
