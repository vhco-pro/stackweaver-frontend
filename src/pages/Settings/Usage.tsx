// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChartColumn } from 'lucide-react';
import { Page } from '@/components/layout/Page';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { PageHeader } from '@/components/layout/PageHeader';
import { isNotFound } from '@/components/platform/notFound';
import { Button } from '@/components/ui/button';
import { UsageLoading, UsageSummaryPanel } from '@/components/usage/UsageSummaryPanel';
import { usageSummaryQuery } from '@/lib/usageQueries';

export default function Usage() {
  const { orgName = '' } = useParams<{ orgName: string }>();
  const { data, error, isError, refetch } = useQuery(usageSummaryQuery('organization', orgName));

  if (!orgName || isNotFound(error)) return null;
  if (!data && !isError) return <UsageLoading />;

  return (
    <Page ramp="app" className="space-y-6">
      <PageHeader
        icon={ChartColumn}
        title="Usage"
        backTo={{ to: `/app/${encodeURIComponent(orgName)}/settings`, label: 'Back to Settings' }}
      />
      {isError ? (
        <PageEmptyState
          icon={ChartColumn}
          title="Could not load usage"
          action={<Button variant="outline" onClick={() => { void refetch(); }}>Retry</Button>}
        />
      ) : data ? (
        <UsageSummaryPanel key={orgName} current={data} scope="organization" organization={orgName} />
      ) : null}
    </Page>
  );
}
