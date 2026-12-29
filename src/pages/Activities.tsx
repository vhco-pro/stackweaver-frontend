// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { ReadError } from '@/components/layout/ReadError';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Loader2, Clock, Zap, CheckCircle2, XCircle, AlertCircle, Activity } from 'lucide-react';
import { activitiesApi, type Activity as ActivityData } from '@/api/client';
import { Button } from '@/components/ui/button';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { formatActivityDescription } from '@/utils/activityFormat';

export default function Activities() {
  const activityQuery = useInfiniteQuery({
    queryKey: ['activity-log'],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => activitiesApi.list({ page: pageParam, pageSize: 50 }),
    getNextPageParam: (lastPage) => lastPage.meta?.pagination?.['next-page'] ?? undefined,
  });
  const activities = activityQuery.data?.pages.flatMap((page) => page.data ?? []) ?? [];
  const loading = activityQuery.isLoading;
  const loadingMore = activityQuery.isFetchingNextPage;

  const getActivityIcon = (activity: ActivityData) => {
    const attrs = activity.attributes;
    const status = attrs.details?.status;

    if (attrs.action?.includes('run')) {
      if (status === 'completed' || status === 'success' || status === 'applied' || status === 'planned_and_finished') {
        return <CheckCircle2 className="h-5 w-5 text-green-500" />;
      } else if (status === 'failed' || status === 'error' || status === 'errored') {
        return <XCircle className="h-5 w-5 text-red-500" />;
      } else if (status === 'running' || status === 'pending') {
        return <Clock className="h-5 w-5 text-yellow-500" />;
      }
    }

    switch (attrs.action) {
      case 'create':
        return <Zap className="h-5 w-5 text-blue-500" />;
      case 'update':
        return <Activity className="h-5 w-5 text-purple-500" />;
      case 'delete':
        return <AlertCircle className="h-5 w-5 text-red-500" />;
      default:
        return <Activity className="h-5 w-5 text-gray-500" />;
    }
  };

  const formatTimestamp = (dateString: string): string => {
    const date = new Date(dateString);
    return date.toLocaleString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const listState = loading ? 'loading' : activityQuery.isError ? 'error' : activities.length === 0 ? 'empty' : 'ready';

  return (
    <Page>
      <PageHeader
        icon={Activity}
        title="Activity Log"
        subtitle="View all activities and events across your infrastructure"
        listState={listState}
      />

      {activityQuery.isError && !activityQuery.isFetchNextPageError && (
        <ReadError message="Could not load activities" retry={() => { void activityQuery.refetch(); }} fetching={activityQuery.isFetching} />
      )}
      {/* Activities List */}
      {listState === 'empty' ? (
        <PageEmptyState
          icon={Activity}
          title="No activities found"
          description="Activities will appear here as you use the platform"
        />
      ) : (
      <div className="rounded-xl bg-white/5 dark:bg-white/5 backdrop-blur-md border border-gray-300/80 dark:border-white/10 shadow-xs">
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-8 w-8 animate-spin text-purple-500" />
          </div>
        ) : (
          <>
            <div className="divide-y divide-gray-200 dark:divide-white/10">
              {activities.map((activity) => (
                <div
                  key={activity.id}
                  className="p-4 hover:bg-white/10 dark:hover:bg-white/5 transition-colors"
                >
                  <div className="flex items-start gap-4">
                    <div className="shrink-0 mt-0.5">
                      {getActivityIcon(activity)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-900 dark:text-white">
                        {formatActivityDescription(activity.attributes)}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-500 mt-1">
                        {formatTimestamp(activity.attributes.created_at)}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            {activityQuery.isFetchNextPageError ? (
              <ReadError message="Could not load more activities" retry={() => { void activityQuery.fetchNextPage(); }} fetching={activityQuery.isFetching} />
            ) : activityQuery.hasNextPage && (
              <div className="p-4 border-t border-gray-200 dark:border-white/10">
                <Button
                  variant="outline"
                  onClick={() => { void activityQuery.fetchNextPage(); }}
                  disabled={activityQuery.isFetching}
                  className="w-full"
                >
                  {loadingMore ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Loading...
                    </>
                  ) : (
                    'Load More'
                  )}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
      )}
    </Page>
  );
}

